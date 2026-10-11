package com.Guimero.GestionTotal;

import org.springframework.mail.javamail.JavaMailSenderImpl;
import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Properties;
import java.util.concurrent.*;

/** Real SMTP wire protocol, loopback ephemeral port only; messages never printed or written to disk. */
final class LoopbackSmtpFixture implements AutoCloseable {
    private final ServerSocket server;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> { var t = new Thread(r, "ddos-smtp-fixture"); t.setDaemon(true); return t; });
    private final BlockingQueue<String> messages = new ArrayBlockingQueue<>(8);
    private final boolean failFirst;
    private volatile boolean closed;
    private int deliveries;

    LoopbackSmtpFixture(boolean failFirst) throws IOException {
        this.failFirst = failFirst;
        server = new ServerSocket(0, 8, InetAddress.getByAddress(new byte[]{127, 0, 0, 1}));
        worker.submit(() -> {
            while (!closed) {
                try (Socket socket = server.accept()) {
                    socket.setSoTimeout(5000);
                    var reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
                    var writer = new PrintWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8), true);
                    writer.print("220 fixture SMTP\r\n"); writer.flush();
                    String line;
                    while ((line = reader.readLine()) != null) {
                        if (line.startsWith("DATA")) {
                            writer.print("354 data\r\n"); writer.flush();
                            var body = new StringBuilder();
                            while ((line = reader.readLine()) != null && !line.equals(".")) body.append(line).append('\n');
                            messages.add(body.toString());
                            deliveries++;
                            writer.print(failFirst && deliveries == 1 ? "451 transient fixture failure\r\n" : "250 accepted\r\n");
                        } else if (line.startsWith("QUIT")) { writer.print("221 bye\r\n"); writer.flush(); break; }
                        else writer.print("250 ok\r\n");
                        writer.flush();
                    }
                } catch (IOException exception) { if (!closed) throw new UncheckedIOException(exception); }
            }
        });
    }

    JavaMailSenderImpl sender(boolean debug, PrintStream debugOutput) {
        var sender = new JavaMailSenderImpl();
        sender.setHost("127.0.0.1"); sender.setPort(server.getLocalPort());
        var properties = new Properties();
        properties.setProperty("mail.debug", Boolean.toString(debug));
        properties.setProperty("mail.debug.auth", "false");
        properties.setProperty("mail.smtp.auth", "false");
        properties.setProperty("mail.smtp.starttls.enable", "false"); // Owned plaintext loopback, not external SMTP/TLS evidence.
        properties.setProperty("mail.smtp.connectiontimeout", "3000");
        properties.setProperty("mail.smtp.timeout", "3000");
        sender.setJavaMailProperties(properties);
        sender.getSession().setDebugOut(debugOutput);
        sender.getSession().setDebug(debug);
        return sender;
    }
    String take() throws InterruptedException { return messages.poll(5, TimeUnit.SECONDS); }
    @Override public void close() throws IOException { closed = true; server.close(); worker.shutdownNow(); }
}
