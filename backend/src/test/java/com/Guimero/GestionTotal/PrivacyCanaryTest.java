package com.Guimero.GestionTotal;

import java.io.PrintStream;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.platform.launcher.LauncherSession;
import org.junit.platform.launcher.LauncherSessionListener;
import org.mockito.Mockito;
import org.mockito.MockitoSession;
import org.mockito.quality.Strictness;
import static com.Guimero.GestionTotal.PrivacyCanaries.Capture;
import static com.Guimero.GestionTotal.PrivacyCanaries.Kind;
import static com.Guimero.GestionTotal.PrivacyCanaries.State;
import static com.Guimero.GestionTotal.PrivacyCanaries.Sink.STDERR;
import static com.Guimero.GestionTotal.PrivacyCanaries.Sink.STDOUT;

/** Eight methods; internal positive controls must reject, not certify application privacy. */
class PrivacyCanaryTest {
    static void require(boolean condition) { if (!condition) throw new AssertionError("PRIVACY_CONTROL_FAILED"); }
    private void variants(int representation) throws Exception {
        for (var kind : Kind.values()) {
            // Transformation vectors only: not valid DTOs/JWTs or application-flow fixtures.
            String value = kind.name() + UUID.randomUUID() + "\"\\\né\uffff?";
            var registry = new PrivacyCanaries(); registry.register(kind, value);
            byte[] raw = value.getBytes(StandardCharsets.UTF_8);
            var encoded = switch (representation) {
                case 0 -> List.of(value);
                case 1 -> { String json = new ObjectMapper().writeValueAsString(value); yield List.of(json.substring(1, json.length() - 1)); }
                case 2 -> List.of(URLEncoder.encode(value, StandardCharsets.UTF_8));
                default -> List.of(Base64.getEncoder().encodeToString(raw), Base64.getEncoder().withoutPadding().encodeToString(raw),
                        Base64.getUrlEncoder().encodeToString(raw), Base64.getUrlEncoder().withoutPadding().encodeToString(raw));
            };
            if (representation != 0) require(encoded.stream().noneMatch(value::equals));
            if (representation == 3) require(!encoded.get(0).equals(encoded.get(2)));
            for (String text : encoded) {
                var capture = new Capture(Set.of(STDOUT));
                byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
                // Bytewise writes split both canary and multibyte UTF-8; no trailing LF.
                for (byte part : bytes) capture.stream(STDOUT).write(part);
                capture.close();
                var result = capture.evaluate(registry);
                require(result.state() == State.LEAK && result.kinds().equals(Set.of(kind)));
            }
            // Misaligned/truncated representation is not claimed as an exact whole-canary match.
            var partial = new Capture(Set.of(STDOUT));
            partial.stream(STDOUT).write(encoded.getFirst().substring(1, encoded.getFirst().length() - 1).getBytes(StandardCharsets.UTF_8));
            partial.close(); require(partial.evaluate(registry).state() == State.CLEAN);
        }
    }
    @Test void rawVariants() throws Exception { variants(0); }
    @Test void jsonVariants() throws Exception { variants(1); }
    @Test void urlVariants() throws Exception { variants(2); }
    @Test void base64Variants() throws Exception { variants(3); }
    @Test void observedBenignStreams() throws Exception {
        var capture = new Capture(Set.of(STDOUT, STDERR));
        try {
            capture.installSystemStreams();
            byte[] text = "observación-界".getBytes(StandardCharsets.UTF_8);
            for (byte part : text) System.out.write(part);
            System.err.print("control-benigno");
        } finally { capture.close(); }
        var registry = new PrivacyCanaries();
        var result = capture.evaluate(registry);
        require(result.state() == State.CLEAN && result.observedSinks() == 2);
        String value = "split-" + UUID.randomUUID(); registry.register(Kind.BODY, value);
        var independent = new Capture(Set.of(STDOUT, STDERR));
        independent.stream(STDOUT).write(value.substring(0, 10).getBytes(StandardCharsets.UTF_8));
        independent.stream(STDERR).write(value.substring(10).getBytes(StandardCharsets.UTF_8));
        independent.close(); require(independent.evaluate(registry).state() == State.CLEAN);
        // A token registered after emission is still found in retained original bytes.
        var late = new Capture(Set.of(STDOUT)); late.stream(STDOUT).write(value.getBytes(StandardCharsets.UTF_8)); late.close();
        var lateRegistry = new PrivacyCanaries(); lateRegistry.register(Kind.BODY, value);
        require(late.evaluate(lateRegistry).state() == State.LEAK);
    }
    @Test void missingCaptureRejected() throws Exception {
        var registry = new PrivacyCanaries();
        var missing = new Capture(Set.of(STDOUT)); missing.close(); require(missing.evaluate(registry).state() == State.INCOMPLETE);
        var open = new Capture(Set.of(STDOUT)); open.stream(STDOUT).write('x'); require(open.evaluate(registry).state() == State.INCOMPLETE); open.close();
        var invalid = new Capture(Set.of(STDERR)); invalid.stream(STDERR).write(new byte[]{(byte) 0xc3}); invalid.close();
        require(invalid.evaluate(registry).state() == State.INCOMPLETE);
    }
    @Test void overflowRejected() throws Exception {
        var registry = new PrivacyCanaries();
        var boundary = new Capture(Set.of(STDOUT), 32); boundary.stream(STDOUT).write(new byte[32]); boundary.close();
        require(boundary.evaluate(registry).state() == State.CLEAN);
        var overflow = new Capture(Set.of(STDOUT, STDERR), 32);
        overflow.stream(STDOUT).write(new byte[16]); overflow.stream(STDERR).write(new byte[16]); overflow.stream(STDERR).write('x');
        overflow.close(); require(overflow.evaluate(registry).state() == State.INCOMPLETE);
        overflow.stream(STDOUT).write('y'); require(overflow.evaluate(registry).state() == State.INCOMPLETE);
        var operation = new PrivacyCanaries.Budget();
        require(operation.admit(4 * 1024 * 1024 - 1) && operation.admit(1));
        require(!operation.admit(1) && !operation.admit(0)); // Actual fixed budget component, never reset global quota.
    }
    @Test void lifecycleFailuresStayPrivate() {
        FailureControl.value = "failure-" + UUID.randomUUID();
        var registry = new PrivacyCanaries(); registry.register(Kind.PASSWORD, FailureControl.value);
        var capture = new Capture(Set.of());
        try {
            capture.installSystemStreams();
            for (Class<?> fixture : List.of(SetupFailure.class, AssertionFailure.class, MockitoFailure.class, CleanupFailure.class, CombinedFailure.class)) {
                var result = PrivacyTestLauncher.execute(fixture, List.of("exercise"), null);
                require(result.rejected() && result.failed() > 0);
                if (fixture == CombinedFailure.class) require(result.secondaryFailure());
            }
            var closeFailure = PrivacyTestLauncher.execute(BenignControl.class, List.of("exercise"), new LauncherSessionListener() {
                @Override public void launcherSessionClosed(LauncherSession session) { throw new IllegalStateException(FailureControl.value); }
            });
            require(closeFailure.rejected() && !closeFailure.complete());
            var missing = PrivacyTestLauncher.execute(BenignControl.class, List.of("missingMethod"), null);
            require(missing.rejected());
            var discovery = PrivacyTestLauncher.discoveryFailureControl();
            require(discovery.rejected() && discovery.tests() == 0 && !discovery.complete());
            var restoration = new Capture(Set.of(STDOUT));
            var previous = System.out;
            try {
                restoration.installSystemStreams(); System.out.print("restore-control");
                System.setOut(new PrintStream(restoration.stream(STDOUT), true, StandardCharsets.UTF_8));
            } finally { restoration.close(); }
            require(System.out == previous && restoration.evaluate(registry).state() == State.INCOMPLETE);
        } finally { capture.close(); FailureControl.value = null; }
        require(capture.evaluate(registry).state() == State.CLEAN && capture.safeForPublication());
    }
    static class FailureControl { static String value; }
    static class SetupFailure {
        @BeforeEach void setup() { throw new IllegalStateException(FailureControl.value); }
        @Test void exercise() { require(false); }
    }
    static class AssertionFailure {
        @Test void exercise() { Assertions.assertEquals(FailureControl.value, "different"); }
    }
    static class MockitoFailure {
        MockitoSession session;
        @BeforeEach void setup() { session = Mockito.mockitoSession().strictness(Strictness.STRICT_STUBS).startMocking(); }
        @Test @SuppressWarnings("unchecked") void exercise() {
            Function<String, String> mock = Mockito.mock(Function.class);
            Mockito.when(mock.apply(FailureControl.value)).thenReturn(FailureControl.value);
        }
        @AfterEach void cleanup() { session.finishMocking(); }
    }
    static class CleanupFailure {
        @Test void exercise() { }
        @AfterEach void cleanup() { throw new IllegalStateException(FailureControl.value); }
    }
    static class CombinedFailure {
        @Test void exercise() { throw new IllegalStateException(FailureControl.value); }
        @AfterEach void cleanup() { throw new IllegalArgumentException(FailureControl.value); }
    }
    static class BenignControl { @Test void exercise() { } }
}
