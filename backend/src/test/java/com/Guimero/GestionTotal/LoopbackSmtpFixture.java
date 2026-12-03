package com.Guimero.GestionTotal;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStreamWriter;
import java.io.PrintStream;
import java.io.PrintWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.springframework.mail.javamail.JavaMailSenderImpl;

/** Real SMTP wire protocol, loopback ephemeral port only; messages never printed or written to disk. */
final class LoopbackSmtpFixture implements AutoCloseable {
    enum Mode { ACCEPT, REJECT_DATA, TIMEOUT_DATA, CLOSE_DATA }
    enum Status { ACCEPTED, REJECTED, TIMED_OUT, CONNECTION_CLOSED, TOO_LARGE }
    record Attempt(Status status, String payload) { } // Functional SMTP payload, RAM only; never a report object.
    /** Original LF-normalized payload references, NOT byte-for-byte SMTP wire evidence. Never a report object. */
    record Observation(int dataAttempts, Attempt last, Attempt consumed, int queued, boolean failed, boolean closed,
                       boolean dataPending, boolean framingPending) {
        @Override public String toString() { return "SMTP_OBSERVATION_PRIVATE"; }
    }
    private static final int DATA_LIMIT = 64 * 1024;
    private final ServerSocket server;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> { var t = new Thread(r, "ddos-smtp-fixture"); t.setDaemon(true); return t; });
    private final BlockingQueue<Attempt> attempts = new ArrayBlockingQueue<>(8);
    private final Map<JavaMailSenderImpl, PrintStream> senders = Collections.synchronizedMap(new IdentityHashMap<>());
    private final CountDownLatch releaseTimeout = new CountDownLatch(1);
    private final Future<?> task;
    private final boolean failFirst;
    private final Object sockets = new Object();
    private final String dummyPassword = UUID.randomUUID().toString();
    private volatile Mode mode;
    private volatile Socket active;
    private volatile boolean closed;
    private volatile boolean workerFailed, closureVerified;
    private int dataAttempts;
    private final Object observation = new Object();
    private Attempt lastAttempt, consumedAttempt;
    private int queuedAttempts;
    private boolean dataPending, framingPending;

    LoopbackSmtpFixture(boolean failFirst) throws IOException {
        this(Mode.ACCEPT, failFirst);
    }
    LoopbackSmtpFixture(Mode mode) throws IOException { this(mode, false); }
    private LoopbackSmtpFixture(Mode mode, boolean failFirst) throws IOException {
        QaBoundary.require21(); // Existing test boundary; no Spring or datasource bootstrap.
        this.mode = Objects.requireNonNull(mode); this.failFirst = failFirst;
        server = new ServerSocket(0, 8, InetAddress.getByAddress(new byte[]{127, 0, 0, 1}));
        task = worker.submit(() -> {
            while (!closed) {
                try (Socket socket = server.accept()) {
                    synchronized (sockets) { if (closed) return; active = socket; }
                    socket.setSoTimeout(5000);
                    var input = socket.getInputStream();
                    var writer = new PrintWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8), true);
                    reply(writer, "220 fixture SMTP");
                    String line;
                    while ((line = readLine(input, 512)) != null) {
                        if (line.equals("DATA")) {
                            synchronized(observation) { dataPending = true; }
                            reply(writer, "354 data");
                            var body = new StringBuilder();
                            int bytes = 0;
                            try {
                                while ((line = readLine(input, Math.max(2, DATA_LIMIT - bytes))) != null && !line.equals(".")) {
                                    int length = line.getBytes(StandardCharsets.UTF_8).length + 2;
                                    if (length > DATA_LIMIT - bytes) throw new DataLimit();
                                    bytes += length; body.append(line).append('\n');
                                }
                            } catch (DataLimit overflow) { reply(writer, "552 fixture DATA limit"); record(Status.TOO_LARGE, null); break; }
                            if (line == null) { failSource(); break; } // Never accept an incomplete body.
                            int count; synchronized(observation) { count = ++dataAttempts; }
                            Mode selected = failFirst && count == 1 ? Mode.REJECT_DATA : this.mode;
                            if (selected == Mode.CLOSE_DATA) { record(Status.CONNECTION_CLOSED, body.toString()); break; }
                            if (selected == Mode.TIMEOUT_DATA) {
                                record(Status.TIMED_OUT, body.toString());
                                releaseTimeout.await(5, TimeUnit.SECONDS); // No reply; close() wakes this owned worker.
                                break;
                            }
                            reply(writer, selected == Mode.REJECT_DATA ? "451 transient fixture failure" : "250 accepted");
                            record(selected == Mode.REJECT_DATA ? Status.REJECTED : Status.ACCEPTED, body.toString());
                        } else if (line.startsWith("QUIT")) { reply(writer, "221 bye"); break; }
                        else reply(writer, "250 ok");
                    }
                } catch (Exception failure) { if (!closed) { failSource(); return; } }
                finally { synchronized (sockets) { active = null; } }
            }
        });
    }
    private void record(Status status, String payload) throws IOException {
        var attempt = new Attempt(status, payload);
        synchronized(observation) {
            if (!attempts.offer(attempt)) { workerFailed = true; throw new IOException("SMTP_QUEUE_LIMIT"); }
            queuedAttempts++; lastAttempt = attempt; dataPending = false;
        }
    }
    private void failSource() { synchronized(observation) { workerFailed = true; } }
    private static void reply(PrintWriter writer, String line) throws IOException {
        writer.print(line + "\r\n"); writer.flush(); if (writer.checkError()) throw new IOException("SMTP_REPLY_INCOMPLETE");
    }
    private static final class DataLimit extends IOException { }
    private String readLine(InputStream input, int limit) throws IOException {
        var bytes = new ByteArrayOutputStream(Math.min(128, Math.max(0, limit)));
        int value;
        while ((value = input.read()) != -1) {
            if (bytes.size() == 0) synchronized(observation) { framingPending = true; }
            if (value == '\n') break;
            if (bytes.size() >= limit) throw new DataLimit(); // Before grow/append.
            bytes.write(value);
        }
        if (value == -1) {
            if (bytes.size() == 0) return null;
            // Mark before unwinding/closing the socket, so a concurrent owner close cannot erase
            // the framing failure. A dot prefix without LF is not an admitted DATA terminator.
            failSource();
            throw new IOException("SMTP_FRAME_INCOMPLETE");
        }
        byte[] data = bytes.toByteArray(); int length = data.length;
        if (length > 0 && data[length - 1] == '\r') length--;
        try { String line = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(data, 0, length)).toString();
            synchronized(observation) { if(line.equals("DATA"))dataPending=true;framingPending = false; } return line; }
        catch (CharacterCodingException failure) {
            failSource(); // Publish under the same lock BEFORE exception unwind can close the peer and expose EOF.
            throw new IOException("SMTP_UTF8_INVALID");
        }
    }

    JavaMailSenderImpl sender(boolean debug, PrintStream debugOutput) {
        return sender(debug, debugOutput, 3000);
    }
    JavaMailSenderImpl privacySender(PrintStream debugOutput) {
        var sender = sender(false, debugOutput, 250); requirePrivacySender(sender); return sender;
    }
    private JavaMailSenderImpl sender(boolean debug, PrintStream debugOutput, int timeout) {
        var sender = new JavaMailSenderImpl();
        sender.setHost("127.0.0.1"); sender.setPort(server.getLocalPort());
        sender.setProtocol("smtp"); sender.setUsername("fixture@example.invalid"); sender.setPassword(dummyPassword);
        var properties = new Properties();
        properties.setProperty("mail.debug", Boolean.toString(debug));
        properties.setProperty("mail.debug.auth", "false");
        properties.setProperty("mail.smtp.auth", "false");
        properties.setProperty("mail.smtp.starttls.enable", "false"); // Owned plaintext loopback, not external SMTP/TLS evidence.
        properties.setProperty("mail.smtp.starttls.required", "false");
        properties.setProperty("mail.smtp.ssl.enable", "false");
        properties.setProperty("mail.smtp.connectiontimeout", Integer.toString(timeout));
        properties.setProperty("mail.smtp.timeout", Integer.toString(timeout));
        properties.setProperty("mail.smtp.writetimeout", Integer.toString(timeout));
        sender.setJavaMailProperties(properties);
        sender.getSession().setDebugOut(debugOutput);
        sender.getSession().setDebug(debug);
        senders.put(sender, debugOutput);
        return sender;
    }
    void requirePrivacySender(JavaMailSenderImpl sender) {
        if (closed || server.isClosed() || !server.getInetAddress().isLoopbackAddress() || !senders.containsKey(sender)
                || !"127.0.0.1".equals(sender.getHost()) || sender.getPort() <= 0 || sender.getPort() != server.getLocalPort()
                || !"smtp".equals(sender.getProtocol()) || !"fixture@example.invalid".equals(sender.getUsername()) || !dummyPassword.equals(sender.getPassword())
                || sender.getSession().getDebug() || sender.getSession().getDebugOut() != senders.get(sender)) throw new IllegalStateException("SMTP_BINDING_REJECTED_BEFORE_CONNECT");
        var props = sender.getJavaMailProperties();
        var expected = Set.of("mail.debug", "mail.debug.auth", "mail.smtp.auth", "mail.smtp.starttls.enable", "mail.smtp.starttls.required", "mail.smtp.ssl.enable");
        var allowed = new HashSet<>(expected); allowed.addAll(Set.of("mail.smtp.connectiontimeout", "mail.smtp.timeout", "mail.smtp.writetimeout"));
        if (!props.stringPropertyNames().equals(allowed) || expected.stream().anyMatch(key -> !"false".equals(props.getProperty(key)))
                || !props.equals(sender.getSession().getProperties())) throw new IllegalStateException("SMTP_SESSION_REJECTED_BEFORE_CONNECT");
        for (String key : Set.of("mail.smtp.connectiontimeout", "mail.smtp.timeout", "mail.smtp.writetimeout"))
            if (!Set.of("250", "3000").contains(props.getProperty(key))) throw new IllegalStateException("SMTP_TIMEOUT_REJECTED_BEFORE_CONNECT");
    }
    Attempt takeAttempt() throws InterruptedException {
        var attempt = attempts.poll(5, TimeUnit.SECONDS); // No blocking IO/poll under the publication lock.
        synchronized(observation) { if (attempt != null) { queuedAttempts--; consumedAttempt = attempt; } return attempt; }
    }
    boolean noPendingAttempts() { synchronized(observation) { return queuedAttempts == 0; } }
    int attemptCount() { synchronized(observation) { return dataAttempts; } }
    Observation observation() {
        synchronized(observation) { return new Observation(dataAttempts,lastAttempt,consumedAttempt,queuedAttempts,workerFailed,closed,dataPending,framingPending); }
    }
    void nextMode(Mode next) throws IOException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(6);
        while (active != null && System.nanoTime() < deadline) {
            try { Thread.sleep(10); } catch (InterruptedException failure) { Thread.currentThread().interrupt(); throw new IOException("SMTP_IDLE_INTERRUPTED"); }
        }
        synchronized (sockets) {
            if (closed || workerFailed || active != null) throw new IOException("SMTP_NOT_IDLE");
            mode = Objects.requireNonNull(next);
        }
    }
    /** Historical API: returns an ATTEMPT payload, not proof of acceptance; new tests use typed status. */
    String take() throws InterruptedException { var attempt = takeAttempt(); return attempt == null ? null : attempt.payload(); }
    boolean closureVerified() { return closureVerified; }
    @Override public void close() throws IOException {
        if (closed) { if (!closureVerified) throw new IOException("SMTP_CLOSURE_UNVERIFIED"); return; }
        synchronized(observation) { closed = true; }
        boolean failed = false;
        try { server.close(); } catch (IOException failure) { failed = true; }
        synchronized (sockets) { if (active != null) try { active.close(); } catch (IOException failure) { failed = true; } }
        releaseTimeout.countDown(); worker.shutdown();
        try {
            if (!worker.awaitTermination(5, TimeUnit.SECONDS)) failed = true;
            else task.get(1, TimeUnit.SECONDS);
        } catch (Exception failure) { failed = true; if (failure instanceof InterruptedException) Thread.currentThread().interrupt(); }
        closureVerified = !failed && !workerFailed && server.isClosed() && active == null && task.isDone() && worker.isTerminated();
        if (!closureVerified) throw new IOException("SMTP_CLOSURE_UNVERIFIED");
    }
}
