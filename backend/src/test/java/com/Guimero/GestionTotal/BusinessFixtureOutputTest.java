package com.Guimero.GestionTotal;

import java.net.URLEncoder;
import java.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import static com.Guimero.GestionTotal.PrivacyCanaries.State.CLEAN;
import static com.Guimero.GestionTotal.PrivacyCanaries.State.INCOMPLETE;
import static com.Guimero.GestionTotal.PrivacyCanaries.State.LEAK;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** CRM-054 only. Assertions/reporter never export raw captured data or exception messages. */
class BusinessFixtureOutputTest {
    static final List<String> METHODS = List.of("benignOriginalStreamsStayPrivateAndRestore", "canariesAndSplitUtf8AreObserved",
            "missingMalformedAndOverflowStayIncomplete", "invalidIdsCannotInstall", "overlappingScopesAndPrematureSnapshotsReject",
            "replacedStreamsAndInvalidNoticesReject", "metadataQuotaIncludesInstallationAndClosure",
            "transportFailuresStayPrivateAndReleaseRestoredScope", "closeIsIdempotentAndClosedScopeCannotPublish",
            "lateWritersCannotKeepCachedCleanSnapshot", "boundarySinkCannotFollowAnotherScope", "resourceMetadataRejectsUnboundValues");
    private PrintStream previousOut, previousErr;
    private ByteArrayOutputStream metadata, diagnostics;
    private BusinessFixtureOutput scope;

    @BeforeEach void isolateDestinations() {
        previousOut = System.out; previousErr = System.err;
        metadata = new ByteArrayOutputStream(); diagnostics = new ByteArrayOutputStream();
        System.setOut(new PrintStream(metadata, true, StandardCharsets.UTF_8));
        System.setErr(new PrintStream(diagnostics, true, StandardCharsets.UTF_8));
    }
    @AfterEach void restoreDestinations() {
        try { if (scope != null) scope.close(); }
        finally { System.setOut(previousOut); System.setErr(previousErr); }
    }
    private BusinessFixtureOutput open(PrivacyCanaries registry) {
        scope = BusinessFixtureOutput.install(ids(), registry); return scope;
    }
    private static BusinessFixtureOutput.Ids ids() {
        return new BusinessFixtureOutput.Ids("20261018000000000-" + UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
    }
    private static void benign() { System.out.print("bootstrap-benign"); System.err.print("diagnostic-benign"); }
    private static void check(boolean value) { assertTrue(value, "BUSINESS_OUTPUT_ASSERTION"); }
    private static void rejects(Runnable action) {
        boolean rejected = false;
        try { action.run(); } catch (IllegalArgumentException | IllegalStateException | NullPointerException expected) { rejected = true; }
        check(rejected);
    }
    @FunctionalInterface private interface Checked { void run() throws Exception; }
    private static void safe(Checked action) {
        try { action.run(); }
        catch (Throwable failure) { throw new AssertionError("BUSINESS_OUTPUT_CONTROL_FAILED"); }
    }

    @Test void benignOriginalStreamsStayPrivateAndRestore() { safe(() -> {
        var output = System.out; var error = System.err;
        open(new PrivacyCanaries()); benign(); scope.notice(BusinessFixtureOutput.Notice.RUNTIME_NOT_READY); scope.close();
        var result = scope.snapshot();
        check(result.streams() == CLEAN && result.restored() && result.metadataHealthy() && result.observedSinks() == 2);
        check(System.out == output && System.err == error);
        String text = metadata.toString(StandardCharsets.UTF_8);
        check(text.lines().count() == 3 && text.contains("event=STREAMS_INSTALLED") && text.contains("event=STREAMS_RESTORED"));
        check(!text.contains("bootstrap-benign") && !text.contains("diagnostic-benign") && diagnostics.size() == 0);
    }); }

    @Test void canariesAndSplitUtf8AreObserved() { safe(() -> {
        var registry = new PrivacyCanaries(); String secret = "capture-" + UUID.randomUUID() + "-á";
        registry.register(PrivacyCanaries.Kind.BODY, secret);
        for (String value : List.of(secret, URLEncoder.encode(secret, StandardCharsets.UTF_8),
                Base64.getEncoder().encodeToString(secret.getBytes(StandardCharsets.UTF_8)))) {
            open(registry); byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
            for (byte item : bytes) System.out.write(item & 0xff);
            System.err.print("benign"); scope.close();
            check(scope.snapshot().streams() == LEAK && scope.snapshot().restored());
            check(!metadata.toString(StandardCharsets.UTF_8).contains(value));
        }
        // The canary belongs to the earlier scope; an empty local registry must not hide it.
        open(new PrivacyCanaries()); System.out.print(secret); System.err.print("benign"); scope.close();
        check(scope.snapshot().streams() == LEAK);
    }); }

    @Test void missingMalformedAndOverflowStayIncomplete() { safe(() -> {
        open(new PrivacyCanaries()); System.out.print("only-one-sink"); scope.close(); check(scope.snapshot().streams() == INCOMPLETE);
        open(new PrivacyCanaries()); System.out.write(0xc3); System.err.print("benign"); scope.close(); check(scope.snapshot().streams() == INCOMPLETE);
        open(new PrivacyCanaries()); System.out.write(new byte[1024 * 1024 + 1]); System.err.print("benign"); scope.close();
        check(scope.snapshot().streams() == INCOMPLETE && scope.snapshot().restored());
    }); }

    @Test void invalidIdsCannotInstall() { safe(() -> {
        var output = System.out; var error = System.err;
        for (String run : new String[]{null, "direct-local", "wrong\nmetadata"})
            rejects(() -> new BusinessFixtureOutput.Ids(run, UUID.randomUUID(), UUID.randomUUID()));
        rejects(() -> new BusinessFixtureOutput.Ids(ids().run(), null, UUID.randomUUID()));
        rejects(() -> new BusinessFixtureOutput.Ids(ids().run(), UUID.randomUUID(), null));
        rejects(() -> BusinessFixtureOutput.install(null, new PrivacyCanaries()));
        rejects(() -> BusinessFixtureOutput.install(ids(), null));
        check(System.out == output && System.err == error && metadata.size() == 0);
    }); }

    @Test void overlappingScopesAndPrematureSnapshotsReject() { safe(() -> {
        open(new PrivacyCanaries()); rejects(scope::snapshot);
        rejects(() -> BusinessFixtureOutput.install(ids(), new PrivacyCanaries()));
        benign(); scope.close(); check(scope.snapshot().streams() == CLEAN);
        open(new PrivacyCanaries()); benign(); scope.close(); check(scope.snapshot().streams() == CLEAN);
    }); }

    @Test void replacedStreamsAndInvalidNoticesReject() { safe(() -> {
        open(new PrivacyCanaries()); benign();
        System.setOut(new PrintStream(new ByteArrayOutputStream()));
        rejects(() -> scope.notice(BusinessFixtureOutput.Notice.BOOTSTRAP_REJECTED));
        scope.close(); check(scope.snapshot().streams() == INCOMPLETE && scope.snapshot().restored());
        open(new PrivacyCanaries()); benign(); rejects(() -> scope.notice(null)); scope.close();
        check(scope.snapshot().streams() == INCOMPLETE);
    }); }

    @Test void metadataQuotaIncludesInstallationAndClosure() { safe(() -> {
        open(new PrivacyCanaries()); benign();
        for (int i = 0; i < 62; i++) scope.notice(BusinessFixtureOutput.Notice.CONTROL_REJECTED);
        scope.close(); check(scope.snapshot().streams() == CLEAN && scope.snapshot().metadataHealthy());
        check(metadata.toString(StandardCharsets.UTF_8).lines().count() == 64);
        metadata.reset(); open(new PrivacyCanaries()); benign();
        for (int i = 0; i < 63; i++) scope.notice(BusinessFixtureOutput.Notice.CONTROL_REJECTED);
        scope.close(); check(scope.snapshot().streams() == INCOMPLETE && !scope.snapshot().metadataHealthy() && scope.snapshot().restored());
        check(metadata.toString(StandardCharsets.UTF_8).lines().count() == 64);
    }); }

    @Test void transportFailuresStayPrivateAndReleaseRestoredScope() { safe(() -> {
        String secret = "transport-" + UUID.randomUUID();
        for (boolean unchecked : List.of(false, true)) {
            System.setOut(new PrintStream(new OutputStream() {
                @Override public void write(int value) throws IOException {
                    if (unchecked) throw new IllegalStateException(secret);
                    throw new IOException(secret);
                }
            }));
            boolean rejected = false;
            try { BusinessFixtureOutput.install(ids(), new PrivacyCanaries()); }
            catch (IllegalStateException failure) {
                rejected = "BUSINESS_OUTPUT_INSTALL_INCOMPLETE".equals(failure.getMessage()) && failure.getCause() == null;
            }
            check(rejected);
            System.setOut(new PrintStream(metadata, true, StandardCharsets.UTF_8));
            open(new PrivacyCanaries()); benign(); scope.close(); check(scope.snapshot().streams() == CLEAN);
        }
        check(!metadata.toString(StandardCharsets.UTF_8).contains(secret) && diagnostics.size() == 0);
    }); }

    @Test void closeIsIdempotentAndClosedScopeCannotPublish() { safe(() -> {
        open(new PrivacyCanaries()); benign(); scope.close(); var result = scope.snapshot(); int length = metadata.size();
        scope.close(); rejects(() -> scope.notice(BusinessFixtureOutput.Notice.RUNTIME_NOT_READY));
        check(scope.snapshot() == result && metadata.size() == length && result.streams() == CLEAN);
    }); }

    @Test void lateWritersCannotKeepCachedCleanSnapshot() { safe(() -> {
        open(new PrivacyCanaries()); var retained = System.out; benign(); scope.close();
        check(scope.snapshot().streams() == CLEAN);
        retained.print("late-worker");
        check(scope.snapshot().streams() == INCOMPLETE && scope.snapshot().restored());
        check(!metadata.toString(StandardCharsets.UTF_8).contains("late-worker"));
    }); }

    @Test void boundarySinkCannotFollowAnotherScope() { safe(() -> {
        check(BusinessFixtureOutput.bindBoundarySink() == null);
        open(new PrivacyCanaries()); var sink = BusinessFixtureOutput.bindBoundarySink();
        check(sink != null); sink.notice(BusinessFixtureOutput.Notice.RUNTIME_OBSERVED); benign(); scope.close();
        open(new PrivacyCanaries()); benign();
        rejects(() -> sink.notice(BusinessFixtureOutput.Notice.RUNTIME_OBSERVED));
        scope.close(); check(scope.snapshot().streams() == CLEAN);
    }); }

    @Test void resourceMetadataRejectsUnboundValues() { safe(() -> {
        var identity = ids(); scope = BusinessFixtureOutput.install(identity, new PrivacyCanaries()); benign();
        rejects(() -> scope.requireActive(ids()));
        rejects(() -> scope.resource(ids(), "a".repeat(64), UUID.randomUUID().toString(), List.of(), "CREATED"));
        rejects(() -> scope.resource(identity, "raw-data", UUID.randomUUID().toString(), List.of(), "CREATED"));
        rejects(() -> scope.resource(identity, "a".repeat(64), UUID.randomUUID().toString(), List.of(), "raw-data"));
        scope.close(); check(scope.snapshot().streams() == CLEAN);
        check(!metadata.toString(StandardCharsets.UTF_8).contains("raw-data"));
    }); }

    /** Fixed technical selection, reusing the existing private JUnit executor; no XML/raw reporters. */
    public static void main(String[] args) {
        PrintStream output = System.out;
        var capture = new PrivacyCanaries.Capture(Set.of(PrivacyCanaries.Sink.STDOUT));
        int tests = 0, failed = 0, skipped = 0; boolean complete = false, safeOutput = false;
        try {
            capture.installSystemStreams();
            if (args.length != 0) throw new IllegalArgumentException("CLOSED_SELECTOR_ONLY");
            var current = PrivacyTestLauncher.execute(BusinessFixtureOutputTest.class, METHODS, null);
            var regression = PrivacyTestLauncher.execute(BusinessApiContractTest.class, List.of(
                    "exactManifestBindsThreeMethodsNotRequests", "alteredIdentityFieldsOrderAndTypesRejected",
                    "missingExtraDuplicateAndTrailingJsonRejected", "exactSuccessfulTerminalsAcceptedOnlyAsTechnicalOutcome",
                    "zeroMissingExtraDuplicateAndForeignTerminalsRejected", "failSkipAbortNeverBecomeAccepted",
                    "incompletePlanContainerFailureAndRerunStayRejected", "nullObservationDoesNotManufactureSuccess"), null);
            tests = current.tests() + regression.tests(); failed = current.failed() + regression.failed(); skipped = current.skipped() + regression.skipped();
            complete = current.complete() && regression.complete() && !current.secondaryFailure() && !regression.secondaryFailure() && tests == 20;
        } catch (Throwable failure) { failed++; }
        finally { try { capture.close(); safeOutput = capture.safeForPublication(); } catch (Throwable failure) { safeOutput = false; } }
        boolean passed = complete && failed == 0 && skipped == 0 && safeOutput;
        output.println("{\"scope\":\"CRM-054-output-and-contract\",\"tests\":" + tests + ",\"failed\":" + failed
                + ",\"skipped\":" + skipped + ",\"complete\":" + complete + ",\"captureSafe\":" + safeOutput + ",\"passed\":" + passed + "}");
        System.exit(passed ? 0 : 1);
    }
}
