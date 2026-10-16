package com.Guimero.GestionTotal;

import org.junit.jupiter.api.*;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import java.io.PrintStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Socket;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import static com.Guimero.GestionTotal.PrivacyCase.*;
import static com.Guimero.GestionTotal.PrivacyCanaries.*;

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
    private org.springframework.mail.javamail.JavaMailSenderImpl sender(LoopbackSmtpFixture fixture) {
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
}
