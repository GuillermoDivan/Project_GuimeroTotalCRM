package com.Guimero.GestionTotal;

import java.io.ByteArrayInputStream;
import java.io.OutputStream;
import java.lang.reflect.InvocationTargetException;
import java.net.ServerSocket;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import org.springframework.mail.javamail.JavaMailSenderImpl;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import java.io.PrintStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Socket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Predicate;
import static com.Guimero.GestionTotal.PrivacyCase.expect;
import static com.Guimero.GestionTotal.PrivacyCase.require;
import static com.Guimero.GestionTotal.PrivacyCanaries.Capture;
import static com.Guimero.GestionTotal.PrivacyCanaries.Kind;
import static com.Guimero.GestionTotal.PrivacyCanaries.Sink;
import static com.Guimero.GestionTotal.PrivacyCanaries.State;

/** Real loopback SMTP component, not HTTP+MySQL acceptance. One send attempt per wire case. */
public class PrivacySmtpWireTest {
    private PrivacyCase c;
    private Capture debug;
    private PrintStream debugOutput;
    @BeforeEach void setup() {
        c = new PrivacyCase(); debug = new Capture(Set.of());
        debugOutput = new PrintStream(debug.stream(Sink.MAIL_DEBUG), true, StandardCharsets.UTF_8);
    }
    @AfterEach void cleanup() {
        try {
            if (debugOutput != null) debugOutput.close();
            if (debug != null) { debug.close(); require(debug.evaluateOperation(c.registry).state() == State.CLEAN); }
        } finally { if (c != null) c.close(); }
    }
    private SimpleMailMessage message() {
        var mail = new SimpleMailMessage(); mail.setFrom("fixture@example.invalid"); mail.setTo(c.email);
        mail.setSubject("Prueba local"); mail.setText(c.body); return mail;
    }
    private JavaMailSenderImpl sender(LoopbackSmtpFixture fixture) {
        var sender = fixture.privacySender(debugOutput);
        c.registry.register(Kind.EMAIL, sender.getUsername()); c.registry.register(Kind.PASSWORD, sender.getPassword());
        return sender; // Register effective dummy credentials too, not only the message canaries.
    }
    private void wire(LoopbackSmtpFixture.Mode mode, LoopbackSmtpFixture.Status expected, boolean success) throws Exception {
        var fixture = new LoopbackSmtpFixture(mode);
        try (fixture) {
            var sender = sender(fixture); fixture.requirePrivacySender(sender);
            var message = message();
            if (success) sender.send(message); else expect(MailException.class, () -> sender.send(message));
            var attempt = fixture.takeAttempt();
            require(attempt != null && attempt.status() == expected && attempt.payload() != null
                    && attempt.payload().contains(c.body) && attempt.payload().contains(c.email) && fixture.attemptCount() == 1);
        }
        require(fixture.closureVerified()); fixture.close(); // Idempotent only after observed termination.
    }
    @Test void w01Accept250() throws Exception { wire(LoopbackSmtpFixture.Mode.ACCEPT, LoopbackSmtpFixture.Status.ACCEPTED, true); }
    @Test void w02Reject451() throws Exception { wire(LoopbackSmtpFixture.Mode.REJECT_DATA, LoopbackSmtpFixture.Status.REJECTED, false); }
    @Test void w03Timeout() throws Exception { wire(LoopbackSmtpFixture.Mode.TIMEOUT_DATA, LoopbackSmtpFixture.Status.TIMED_OUT, false); }
    @Test void w04ConnectionClosed() throws Exception { wire(LoopbackSmtpFixture.Mode.CLOSE_DATA, LoopbackSmtpFixture.Status.CONNECTION_CLOSED, false); }
    @Test void w05DataLimit() throws Exception {
        var fixture = new LoopbackSmtpFixture(LoopbackSmtpFixture.Mode.ACCEPT);
        try (fixture) {
            var sender = sender(fixture); var message = message(); message.setText(c.body + "x".repeat(64 * 1024));
            expect(MailException.class, () -> sender.send(message));
            var attempt = fixture.takeAttempt(); require(attempt != null && attempt.status() == LoopbackSmtpFixture.Status.TOO_LARGE && attempt.payload() == null);
        }
        require(fixture.closureVerified());
    }
    @Test void w06SenderAdmissionAndLegacyHolds() throws Exception {
        var fixture = new LoopbackSmtpFixture(LoopbackSmtpFixture.Mode.ACCEPT);
        try (fixture) {
            var sender = sender(fixture);
            sender.setHost("smtp.gmail.com"); expect(IllegalStateException.class, () -> fixture.requirePrivacySender(sender));
            sender.setHost("127.0.0.1"); sender.setPort(0); expect(IllegalStateException.class, () -> fixture.requirePrivacySender(sender));
            var other = sender(fixture); other.getJavaMailProperties().setProperty("mail.smtp.auth", "true");
            expect(IllegalStateException.class, () -> fixture.requirePrivacySender(other));
            other.getJavaMailProperties().setProperty("mail.smtp.auth", "false"); other.getJavaMailProperties().setProperty("mail.smtp.starttls.enable", "true");
            expect(IllegalStateException.class, () -> fixture.requirePrivacySender(other));
            var third = sender(fixture); third.getSession().setDebug(true);
            expect(IllegalStateException.class, () -> fixture.requirePrivacySender(third)); third.getSession().setDebug(false);
            require(fixture.attemptCount() == 0); // Rejections above happen before connecting/sending.
            expect(IllegalStateException.class, () -> QaBoundary.mysql("unadmitted_privacy"));
            expect(IllegalStateException.class, () -> QaBoundary.requireFixtureLayer("browser-h2"));
            expect(IllegalStateException.class, () -> QaBoundary.validateMysqlDescriptor("jdbc:mysql://127.0.0.1:3306/foreign", "127.0.0.1", 3307, "owned", "a".repeat(64), "127.0.0.1"));
        }
        require(fixture.closureVerified());
    }
    private record Frame(int response, int completeData, boolean closure, boolean closeRejected, LoopbackSmtpFixture.Attempt attempt) { }
    private int response(InputStream input) throws IOException {
        var line = new StringBuilder(); int value;
        while ((value = input.read()) != -1 && value != '\n') {
            if (line.length() >= 512) throw new IOException("SMTP_RESPONSE_LIMIT"); line.append((char) value);
        }
        if (value == -1 && line.isEmpty()) return -1;
        require(value == '\n' && line.length() >= 3); return Integer.parseInt(line.substring(0, 3));
    }
    private Frame frame(boolean complete) throws Exception {
        var fixture = new LoopbackSmtpFixture(LoopbackSmtpFixture.Mode.ACCEPT);
        int code = -2; boolean closeRejected = false;
        try {
            var sender = sender(fixture); fixture.requirePrivacySender(sender);
            try (var socket = new Socket(InetAddress.getByAddress(new byte[]{127, 0, 0, 1}), sender.getPort())) {
                socket.setSoTimeout(2000); var input = socket.getInputStream(); var output = socket.getOutputStream();
                require(response(input) == 220);
                for (String command : new String[]{"EHLO fixture", "MAIL FROM:<fixture@example.invalid>", "RCPT TO:<" + c.email + ">"}) {
                    output.write((command + "\r\n").getBytes(StandardCharsets.UTF_8)); output.flush(); require(response(input) == 250);
                }
                output.write("DATA\r\n".getBytes(StandardCharsets.UTF_8)); output.flush(); require(response(input) == 354);
                output.write(("To: " + c.email + "\r\n\r\n" + c.body + "\r\n." + (complete ? "\r\n" : "")).getBytes(StandardCharsets.UTF_8));
                output.flush(); socket.shutdownOutput(); // Keep input open; a partial dot must never receive250.
                code = response(input);
            }
        } finally {
            try { fixture.close(); }
            catch (IOException failure) { require("SMTP_CLOSURE_UNVERIFIED".equals(failure.getMessage())); closeRejected = true; }
        }
        // Future completion in close precedes these observations, including the worker's counters/queue.
        return new Frame(code, fixture.attemptCount(), fixture.closureVerified(), closeRejected,
                complete ? fixture.takeAttempt() : null);
    }
    @Test void w07RejectPartialDotAtEofAndAcceptCompleteFrame() throws Exception {
        var partial = frame(false);
        require(partial.response() == -1 && partial.completeData() == 0 && !partial.closure() && partial.closeRejected());
        var valid = frame(true);
        require(valid.response() == 250 && valid.completeData() == 1 && valid.closure() && !valid.closeRejected()
                && valid.attempt() != null && valid.attempt().status() == LoopbackSmtpFixture.Status.ACCEPTED
                && valid.attempt().payload().contains(c.body));
    }
    // QA126 publisher controls: genuine loopback SMTP/worker/Observation, no SQL or fake publisher.
    // The original one-attempt note applies to w01-w07; these bounded controls use at most three DATA publications.
    // The seven preceding regression methods and their helpers remain unchanged.
    private static void observed(boolean value) {
        if (!value) throw new AssertionError("SMTP_OBSERVATION_CONTROL");
    }
    private static void signal(CountDownLatch latch) throws InterruptedException {
        observed(latch.await(2, TimeUnit.SECONDS)); // Existing wire observation bound, not a larger retry window.
    }
    private record CloseResult(boolean peerReturned, boolean sourceReturned, boolean sourceRejectedWithFixedCode) { }
    /** Only the two already-owned test resources; a thrown peer close never skips its source sibling. */
    private static CloseResult closeObservationPair(AutoCloseable peer, AutoCloseable source) {
        boolean peerReturned = false, sourceReturned = false, fixed = false;
        try { peer.close(); peerReturned = true; } catch (Exception failure) { /* Never dump a close diagnostic. */ }
        try { source.close(); sourceReturned = true; }
        catch (Exception failure) {
            fixed = failure instanceof IOException && "SMTP_CLOSURE_UNVERIFIED".equals(failure.getMessage())
                    && failure.getCause() == null;
        }
        return new CloseResult(peerReturned, sourceReturned, fixed);
    }
    private final class ObservationWire implements AutoCloseable {
        final LoopbackSmtpFixture fixture = new LoopbackSmtpFixture(LoopbackSmtpFixture.Mode.ACCEPT);
        final Socket socket = new Socket(); // Retain before connect/handshake can fail.
        InputStream input;
        OutputStream output;
        boolean sourceFailureExpected;
        ObservationWire() throws Exception {
            try {
                var sender = sender(fixture); fixture.requirePrivacySender(sender);
                socket.connect(new InetSocketAddress(InetAddress.getByAddress(new byte[]{127, 0, 0, 1}), sender.getPort()), 2000);
                socket.setSoTimeout(2000); input = socket.getInputStream(); output = socket.getOutputStream();
                observed(response(input) == 220);
                command("EHLO fixture", 250);
            } catch (Exception | AssertionError failure) {
                var close = closeObservationPair(socket, fixture);
                observed(close.peerReturned() && socket.isClosed() && close.sourceReturned() && fixture.closureVerified());
                throw new AssertionError("SMTP_OBSERVATION_SETUP_FAILED"); // No private cause/SMTP response dump.
            }
        }
        void write(String text) throws IOException {
            output.write(text.getBytes(StandardCharsets.UTF_8)); output.flush();
        }
        void command(String text, int expected) throws IOException {
            write(text + "\r\n"); observed(response(input) == expected);
        }
        void beginData() throws IOException {
            command("MAIL FROM:<fixture@example.invalid>", 250); command("RCPT TO:<" + c.email + ">", 250);
            command("DATA", 354);
        }
        void completeData() throws IOException {
            write("To: " + c.email + "\r\nSubject: Observacion propia\r\n\r\n" + c.body + "\r\n.\r\n");
            dataPublished();
        }
        void dataPublished() throws IOException {
            observed(response(input) == 250);
            // DATA's250 precedes record() in the genuine worker. NOOP's response is the subsequent publication barrier.
            command("NOOP", 250);
        }
        void sendData() throws IOException { beginData(); completeData(); }
        @Override public void close() {
            var close = closeObservationPair(socket, fixture);
            observed(close.peerReturned() && socket.isClosed());
            if (sourceFailureExpected) {
                observed(!close.sourceReturned() && close.sourceRejectedWithFixedCode() && !fixture.closureVerified());
            } else observed(close.sourceReturned() && !close.sourceRejectedWithFixedCode() && fixture.closureVerified());
        }
    }
    private String normalizedObservationMime() {
        // Private expected representation only in RAM. The source normalizes CRLF to LF; this is not raw-wire equivalence.
        return "To: " + c.email + "\nSubject: Observacion propia\n\n" + c.body + "\n";
    }
    private LoopbackSmtpFixture.Observation awaitObservation(LoopbackSmtpFixture fixture,
                                                            Predicate<LoopbackSmtpFixture.Observation> ready) {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(2);
        do {
            var value = fixture.observation();
            if (ready.test(value)) return value;
            Thread.onSpinWait(); // Observe a genuine published byte/framing flag, never sleep to fabricate stability.
        } while (deadline - System.nanoTime() > 0);
        throw new AssertionError("SMTP_OBSERVATION_PUBLICATION_NOT_REACHED");
    }
    private LoopbackSmtpFixture.Attempt consumePublished(ObservationWire wire, int count) throws Exception {
        var before = wire.fixture.observation();
        observed(before.dataAttempts() == count && before.queued() == 1 && before.last() != null
                && before.last().status() == LoopbackSmtpFixture.Status.ACCEPTED
                && normalizedObservationMime().equals(before.last().payload())
                && !before.failed() && !before.closed() && !before.dataPending() && !before.framingPending());
        var attempt = wire.fixture.takeAttempt(); // Exactly one take for this distinct genuine DATA publication.
        var after = wire.fixture.observation();
        observed(attempt == before.last() && after.last() == attempt && after.consumed() == attempt
                && after.last().payload() == before.last().payload() && after.dataAttempts() == count
                && after.queued() == 0 && wire.fixture.noPendingAttempts());
        return attempt;
    }
    @Test void w08PublisherObservationIsEmptyAndNonConsumingBeforeData() throws Exception {
        try (var wire = new ObservationWire()) {
            var first = wire.fixture.observation(); var second = wire.fixture.observation();
            observed(first != second && first.equals(second) && first.dataAttempts() == 0 && first.queued() == 0
                    && first.last() == null && first.consumed() == null && !first.failed() && !first.closed()
                    && !first.dataPending() && !first.framingPending() && wire.fixture.noPendingAttempts());
            wire.command("NOOP", 250);
            observed(first.equals(wire.fixture.observation()) && wire.fixture.attemptCount() == 0);
        }
    }
    @Test void w09PublisherRetainsExactAttemptMimeToStatusAcrossOneTakeWithoutSnapshotAliasing() throws Exception {
        try (var wire = new ObservationWire()) {
            var empty = wire.fixture.observation(); wire.sendData();
            var queued = wire.fixture.observation(); var again = wire.fixture.observation();
            observed(queued != again && queued.equals(again) && queued.queued() == 1 && queued.consumed() == null
                    && queued.last() != null && queued.last() == again.last()
                    && queued.last().payload() == again.last().payload() && !wire.fixture.noPendingAttempts());
            var attempt = consumePublished(wire, 1); var consumed = wire.fixture.observation();
            observed(consumed.last() == queued.last() && consumed.consumed() == attempt
                    && consumed.last().status() == LoopbackSmtpFixture.Status.ACCEPTED
                    && consumed.last().payload().contains("To: " + c.email + "\n")
                    && normalizedObservationMime().equals(consumed.last().payload()));
            observed(empty.dataAttempts() == 0 && empty.last() == null && empty.consumed() == null && empty.queued() == 0
                    && queued.dataAttempts() == 1 && queued.queued() == 1 && queued.consumed() == null
                    && queued.last() == attempt && !queued.equals(consumed));
            for (int read = 0; read < 3; read++) {
                var fresh = wire.fixture.observation();
                observed(fresh != consumed && fresh.equals(consumed) && fresh.last() == attempt && fresh.consumed() == attempt
                        && fresh.last().payload() == attempt.payload() && fresh.queued() == 0);
            }
            // No second take to prove empty: snapshots/counter/queue are the non-consuming observation under test.
        }
    }
    @Test void w10NewGenuineDataDeniesOldEquivalenceEvenWithIdenticalMimeAndConsumedQueue() throws Exception {
        try (var wire = new ObservationWire()) {
            wire.sendData(); var first = consumePublished(wire, 1); var retained = wire.fixture.observation();
            wire.sendData(); var second = consumePublished(wire, 2); var current = wire.fixture.observation();
            observed(first != second && first.payload().equals(second.payload()) && retained.dataAttempts() == 1
                    && current.dataAttempts() == 2 && current.last() == second && current.consumed() == second
                    && retained.last() == first && retained.consumed() == first && retained.queued() == 0
                    && current.queued() == 0 && wire.fixture.noPendingAttempts() && !current.equals(retained));
        }
    }
    @Test void w11PendingDataAndPartialFramingNeverAppearStableWithoutEof() throws Exception {
        try (var wire = new ObservationWire()) {
            wire.sendData(); var original = consumePublished(wire, 1); var baseline = wire.fixture.observation();
            wire.beginData(); var pending = wire.fixture.observation();
            observed(pending.dataPending() && !pending.framingPending() && !pending.failed() && !pending.closed()
                    && pending.dataAttempts() == 1 && pending.queued() == 0 && pending.last() == original
                    && pending.consumed() == original && wire.fixture.noPendingAttempts() && !pending.equals(baseline));
            wire.write("To: " + c.email + "\r"); // Deliberately neither LF nor EOF; own peer remains open.
            var partial = awaitObservation(wire.fixture, value -> value.framingPending());
            observed(partial.dataPending() && partial.framingPending() && !partial.failed() && !partial.closed()
                    && partial.dataAttempts() == 1 && partial.last() == original && partial.consumed() == original
                    && partial.queued() == 0 && wire.fixture.noPendingAttempts() && !partial.equals(baseline));
            wire.write("\nSubject: Observacion propia\r\n\r\n" + c.body + "\r\n.\r\n"); wire.dataPublished();
            consumePublished(wire, 2);
            observed(partial.dataPending() && partial.framingPending() && !baseline.dataPending() && !baseline.framingPending());
        }
    }
    @Test void w12IncompleteDataEofPreservesOriginalReferencesButRejectsSourceAndClose() throws Exception {
        try (var wire = new ObservationWire()) {
            wire.sendData(); var original = consumePublished(wire, 1); var baseline = wire.fixture.observation();
            wire.beginData(); wire.write("To: " + c.email + "\r\n\r\n" + c.body + "\r\n.");
            wire.sourceFailureExpected = true; wire.socket.shutdownOutput(); observed(response(wire.input) == -1);
            var failed = wire.fixture.observation();
            observed(failed.failed() && failed.dataPending() && failed.framingPending() && !failed.closed()
                    && failed.dataAttempts() == 1 && failed.last() == original && failed.consumed() == original
                    && failed.queued() == 0 && wire.fixture.noPendingAttempts() && !failed.equals(baseline));
            var failure = expect(IOException.class, wire.fixture::close);
            observed("SMTP_CLOSURE_UNVERIFIED".equals(failure.getMessage()) && failure.getCause() == null
                    && !wire.fixture.closureVerified() && wire.fixture.observation().failed() && wire.fixture.observation().closed());
            var repeated = expect(IOException.class, wire.fixture::close);
            observed("SMTP_CLOSURE_UNVERIFIED".equals(repeated.getMessage()) && !wire.fixture.closureVerified());
        }
    }
    @Test void w13WorkerUtf8FailureIsNotHealthyMerelyBecauseNoMailIsQueued() throws Exception {
        decoderPublishesUtf8FailureBeforeUnwind(); // Genuine helper, explicit in-memory input; no socket close can publish on its behalf.
        var wire = new ObservationWire();
        try (wire) {
            wire.sendData(); var original = consumePublished(wire, 1); var baseline = wire.fixture.observation();
            wire.sourceFailureExpected = true;
            wire.output.write(new byte[]{(byte) 0xc3, (byte) '\n'}); wire.output.flush(); observed(response(wire.input) == -1);
            var failed = wire.fixture.observation();
            observed(failed.failed());
            observed(failed.framingPending());
            observed(!failed.dataPending()); observed(!failed.closed());
            observed(failed.dataAttempts() == 1);
            observed(failed.last() == original); observed(failed.consumed() == original);
            observed(failed.queued() == 0); observed(wire.fixture.noPendingAttempts()); observed(!failed.equals(baseline));
        }
        observed(sourceKernelsClosed(wire.fixture)); // Source rejection is not an unobserved server/worker lifetime.
    }
    @Test void w14ClosedHealthySourceIsNotTheEarlierOpenConsumedSnapshot() throws Exception {
        try (var wire = new ObservationWire()) {
            wire.sendData(); var original = consumePublished(wire, 1); var baseline = wire.fixture.observation();
            wire.command("QUIT", 221); observed(response(wire.input) == -1); wire.socket.close(); wire.fixture.close();
            var closed = wire.fixture.observation();
            observed(wire.fixture.closureVerified() && closed.closed() && !closed.failed() && !closed.dataPending()
                    && !closed.framingPending() && closed.dataAttempts() == 1 && closed.last() == original
                    && closed.consumed() == original && closed.queued() == 0 && wire.fixture.noPendingAttempts()
                    && !baseline.closed() && !closed.equals(baseline));
        }
    }
    @Test void w15GatedRealConcurrentPublisherKeepsCountQueueAndRetainedSnapshotsCoherent() throws Exception {
        var started = new CountDownLatch[]{new CountDownLatch(1), new CountDownLatch(1), new CountDownLatch(1)};
        var release = new CountDownLatch[]{new CountDownLatch(1), new CountDownLatch(1), new CountDownLatch(1)};
        var committed = new CountDownLatch[]{new CountDownLatch(1), new CountDownLatch(1), new CountDownLatch(1)};
        var consumed = new CountDownLatch[]{new CountDownLatch(1), new CountDownLatch(1), new CountDownLatch(1)};
        try (var wire = new ObservationWire()) {
            var publisher = Executors.newSingleThreadExecutor();
            try {
                var work = publisher.submit(() -> {
                    try {
                        for (int round = 0; round < 3; round++) {
                            wire.beginData(); started[round].countDown(); signal(release[round]);
                            wire.completeData(); committed[round].countDown(); signal(consumed[round]);
                        }
                    } catch (Exception | AssertionError failure) { throw new AssertionError("SMTP_OBSERVATION_PUBLISHER_FAILED"); }
                });
                var initial = wire.fixture.observation(); LoopbackSmtpFixture.Attempt previous = null;
                for (int round = 0; round < 3; round++) {
                    signal(started[round]); var pending = wire.fixture.observation();
                    observed(pending.dataAttempts() == round && pending.dataPending() && pending.queued() == 0
                            && pending.last() == previous && pending.consumed() == previous && !pending.failed() && !pending.closed());
                    release[round].countDown(); signal(committed[round]); var published = wire.fixture.observation();
                    observed(published.dataAttempts() == round + 1 && published.queued() == 1 && !published.dataPending()
                            && !published.framingPending() && published.last() != null && published.last() != previous
                            && published.consumed() == previous && published.last().status() == LoopbackSmtpFixture.Status.ACCEPTED);
                    previous = consumePublished(wire, round + 1);
                    observed(pending.dataAttempts() == round && pending.queued() == 0 && pending.dataPending()
                            && published.queued() == 1 && initial.dataAttempts() == 0 && initial.last() == null);
                    consumed[round].countDown();
                }
                try { work.get(2, TimeUnit.SECONDS); }
                catch (Exception failure) { if (failure instanceof InterruptedException) Thread.currentThread().interrupt();
                    throw new AssertionError("SMTP_OBSERVATION_PUBLISHER_NOT_JOINED"); }
                observed(wire.fixture.observation().dataAttempts() == 3 && wire.fixture.observation().queued() == 0);
            } finally {
                for (var latch : release) latch.countDown(); for (var latch : consumed) latch.countDown();
                // Close only this own peer to unblock failed reads before joining the known publisher; no thread kill/retry.
                try { wire.socket.close(); }
                finally { publisher.shutdown(); observed(publisher.awaitTermination(5, TimeUnit.SECONDS)); }
            }
        }
    }
    @Test void w16CleanupSiblingControlsAreExplicitFakesNotSmtpPublisherEvidence() {
        var calls = new AtomicInteger();
        var sourceAfterPeerFailure = closeObservationPair(
                () -> { calls.incrementAndGet(); throw new IOException("OWN_FAKE_PEER_CLOSE"); },
                () -> { calls.incrementAndGet(); });
        observed(calls.get() == 2 && !sourceAfterPeerFailure.peerReturned() && sourceAfterPeerFailure.sourceReturned()
                && !sourceAfterPeerFailure.sourceRejectedWithFixedCode());
        var twoFailures = closeObservationPair(
                () -> { calls.incrementAndGet(); throw new IOException("OWN_FAKE_PEER_CLOSE"); },
                () -> { calls.incrementAndGet(); throw new IOException("SMTP_CLOSURE_UNVERIFIED"); });
        observed(calls.get() == 4 && !twoFailures.peerReturned() && !twoFailures.sourceReturned()
                && twoFailures.sourceRejectedWithFixedCode());
    }
    private void decoderPublishesUtf8FailureBeforeUnwind() throws Exception {
        var fixture = new LoopbackSmtpFixture(LoopbackSmtpFixture.Mode.ACCEPT); // Real owned fixture, no server replacement or constructor hook.
        try {
            var baseline = fixture.observation();
            var read = LoopbackSmtpFixture.class.getDeclaredMethod("readLine", InputStream.class, int.class); read.setAccessible(true);
            observed("NOOP".equals(read.invoke(fixture,new ByteArrayInputStream(new byte[]{'N','O','O','P','\r','\n'}),512)));
            observed(String.valueOf((char)241).equals(read.invoke(fixture,new ByteArrayInputStream(new byte[]{(byte)0xc3,(byte)0xb1,'\n'}),512)));
            observed(((String)read.invoke(fixture,new ByteArrayInputStream(("x".repeat(512)+"\n").getBytes(StandardCharsets.UTF_8)),512)).length()==512);
            observed(fixture.observation().equals(baseline)); // Valid CRLF/UTF8/exact bound must not change source health or publication.
            Throwable caught = null;
            try { read.invoke(fixture, new ByteArrayInputStream(new byte[]{(byte)0xc3,(byte)'\n'}), 512); }
            catch (InvocationTargetException failure) { caught = failure.getCause(); }
            observed(caught instanceof IOException && "SMTP_UTF8_INVALID".equals(caught.getMessage()) && caught.getCause() == null);
            var failed = fixture.observation(); // Synchronous: decoder returned its error, no fixture/socket unwind or close occurred.
            observed(failed.failed());
            observed(failed.framingPending()); observed(!failed.dataPending()); observed(!failed.closed());
            observed(failed.dataAttempts() == baseline.dataAttempts()); observed(failed.last() == baseline.last());
            observed(failed.consumed() == baseline.consumed()); observed(failed.queued() == baseline.queued());
            observed(failed.queued() == 0); observed(fixture.noPendingAttempts());
        } finally {
            // Cleanup follows observed source health even for the deliberately failing pre-fix probe, never replaces its assertion.
            boolean publishedFailure = fixture.observation().failed(), returned = false, fixed = false;
            try { fixture.close(); returned = true; }
            catch (IOException failure) { fixed = "SMTP_CLOSURE_UNVERIFIED".equals(failure.getMessage()) && failure.getCause() == null; }
            observed(fixture.observation().closed());
            observed(publishedFailure ? !returned && fixed && !fixture.closureVerified() : returned && !fixed && fixture.closureVerified());
            observed(sourceKernelsClosed(fixture));
        }
    }
    private static boolean sourceKernelsClosed(LoopbackSmtpFixture fixture) throws Exception {
        var type = LoopbackSmtpFixture.class;
        var server = type.getDeclaredField("server"); server.setAccessible(true);
        var worker = type.getDeclaredField("worker"); worker.setAccessible(true);
        var task = type.getDeclaredField("task"); task.setAccessible(true);
        var active = type.getDeclaredField("active"); active.setAccessible(true);
        return ((ServerSocket)server.get(fixture)).isClosed()
                && ((ExecutorService)worker.get(fixture)).isTerminated()
                && ((Future<?>)task.get(fixture)).isDone() && active.get(fixture) == null;
    }
}
