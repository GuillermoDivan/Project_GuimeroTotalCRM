package com.Guimero.GestionTotal;

import java.io.PrintStream;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/** Original stream capture for the future CRM-054 bootstrap, not a runtime admission capability.
 * Install before loading QaBoundary, logging or JUnit. No launcher/fixture is started here.
 * The caller must drain its owned writers before close; this scope does not join workers.
 * Logback/JUL continuity and resource/control binding still require separate integration. */
final class BusinessFixtureOutput implements AutoCloseable {
    record Ids(String run, UUID operation, UUID resource) {
        Ids {
            if (run == null || !run.matches("[0-9]{17}-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")
                    || operation == null || resource == null) {
                throw new IllegalArgumentException("BUSINESS_OUTPUT_IDS_INVALID");
            }
        }
    }

    enum Notice {
        RUNTIME_NOT_READY, CONTROL_REJECTED, BOOTSTRAP_REJECTED, FINALIZATION_INCOMPLETE,
        RUNTIME_OBSERVED, CONTROL_BOUND, CONTROL_CLOSED, CONTEXT_REGISTERED, CONTEXT_CLOSED,
        CONTAINER_POOLS_CLOSED, SESSION_INTENT, RESOURCE_INTENT, RESOURCE_OBSERVED,
        SQL_IDENTITY_OBSERVED, DATABASE_OBSERVED, BOUNDARY_OBSERVED, CONTAINER_STOPPED
    }
    // Stream-only observations: never a fixture readiness, cleanup or business PASS verdict.
    record Snapshot(PrivacyCanaries.State streams, boolean restored, boolean metadataHealthy, int observedSinks) { }

    private static final Object LOCK = new Object();
    private static BusinessFixtureOutput active;
    private static final int MAX_METADATA_EVENTS = 64;
    private final Ids ids;
    private final PrivacyCanaries registry;
    private final PrivacyCanaries.Capture capture;
    private final PrintStream originalOut, originalErr;
    private PrintStream installedOut, installedErr;
    private boolean invalid, closed, metadataHealthy = true;
    private int metadataEvents;
    private Snapshot snapshot;

    private BusinessFixtureOutput(Ids ids, PrivacyCanaries registry) {
        this.ids = Objects.requireNonNull(ids, "BUSINESS_OUTPUT_IDS_REQUIRED");
        this.registry = Objects.requireNonNull(registry, "BUSINESS_OUTPUT_REGISTRY_REQUIRED");
        originalOut = System.out;
        originalErr = System.err;
        // Reuse the existing whole-UTF-8/EOF capture and cumulative operation budget; no reset.
        capture = new PrivacyCanaries.Capture(Set.of(PrivacyCanaries.Sink.STDOUT, PrivacyCanaries.Sink.STDERR));
    }

    static BusinessFixtureOutput install(Ids ids, PrivacyCanaries registry) {
        synchronized (LOCK) {
            if (active != null) throw new IllegalStateException("BUSINESS_OUTPUT_ALREADY_INSTALLED");
            var output = new BusinessFixtureOutput(ids, registry);
            active = output;
            try {
                output.capture.installSystemStreams();
                output.installedOut = System.out;
                output.installedErr = System.err;
                output.requireInstalled();
                output.writeMetadata("STREAMS_INSTALLED");
                return output;
            } catch (Throwable failure) {
                output.invalid = true;
                output.close();
                throw new IllegalStateException("BUSINESS_OUTPUT_INSTALL_INCOMPLETE");
            }
        }
    }

    /** Bind once when QaBoundary initializes. This is an output route, never runtime admission.
     * A closed/invalid scope rejects later events; it cannot fall back to a raw process stream. */
    static final class BoundarySink {
        private final BusinessFixtureOutput owner;
        private BoundarySink(BusinessFixtureOutput owner) { this.owner = owner; }
        void notice(Notice notice) { owner.notice(notice); }
    }

    static BoundarySink bindBoundarySink() {
        synchronized (LOCK) {
            if (active == null) return null; // Legacy runs retain their existing protocol destination.
            active.requireInstalled();
            return new BoundarySink(active);
        }
    }

    void notice(Notice notice) {
        synchronized (LOCK) {
            if (notice == null) {
                invalid = true;
                throw new IllegalArgumentException("BUSINESS_OUTPUT_NOTICE_INVALID");
            }
            requireInstalled();
            writeMetadata(notice.name());
        }
    }

    private void requireInstalled() {
        if (closed || invalid || System.out != installedOut || System.err != installedErr || !capture.accepting()) {
            invalid = true;
            throw new IllegalStateException("BUSINESS_OUTPUT_CAPTURE_INCOMPLETE");
        }
    }

    private void writeMetadata(String event) {
        // Private callers supply fixed literals or enum names only. No line/Throwable/data forwarding API.
        try {
            if (++metadataEvents > MAX_METADATA_EVENTS || originalOut.checkError()) {
                throw new IllegalStateException();
            }
            originalOut.println("CRM_QA_BUSINESS_OUTPUT schema=1 run=" + ids.run()
                    + " operation=" + ids.operation() + " resource=" + ids.resource() + " event=" + event);
            if (originalOut.checkError()) throw new IllegalStateException();
        } catch (Throwable failure) {
            invalid = true; metadataHealthy = false;
            throw new IllegalStateException("BUSINESS_OUTPUT_METADATA_INCOMPLETE");
        }
    }

    @Override public void close() {
        synchronized (LOCK) {
            if (closed) return;
            if (System.out != installedOut || System.err != installedErr) invalid = true;
            try { capture.close(); }
            catch (Throwable failure) { invalid = true; }
            boolean restored = System.out == originalOut && System.err == originalErr;
            PrivacyCanaries.Result result = null;
            try { result = capture.evaluateOperation(registry); }
            catch (Throwable failure) { invalid = true; }
            try { writeMetadata(restored ? "STREAMS_RESTORED" : "STREAM_RESTORATION_INCOMPLETE"); }
            catch (Throwable failure) { invalid = true; }
            snapshot = new Snapshot(invalid || !restored || result == null ? PrivacyCanaries.State.INCOMPLETE : result.state(),
                    restored, metadataHealthy, result == null ? 0 : result.observedSinks());
            closed = true;
            // An uncertain restoration retains this lease; never admit another scope over unknown streams.
            if (active == this && restored) active = null;
        }
    }

    Snapshot snapshot() {
        synchronized (LOCK) {
            if (!closed) throw new IllegalStateException("BUSINESS_OUTPUT_NOT_CLOSED");
            // Retained PrintStreams may still be written by a late worker after close. Capture
            // irreversibly records that violation; never return a stale CLEAN verdict for it.
            try {
                var result = capture.evaluateOperation(registry);
                if (result.state() != snapshot.streams() && snapshot.streams() != PrivacyCanaries.State.INCOMPLETE)
                    snapshot = new Snapshot(result.state(), snapshot.restored(), snapshot.metadataHealthy(), result.observedSinks());
            } catch (Throwable failure) {
                snapshot = new Snapshot(PrivacyCanaries.State.INCOMPLETE, snapshot.restored(), snapshot.metadataHealthy(), snapshot.observedSinks());
            }
            return snapshot;
        }
    }
}
