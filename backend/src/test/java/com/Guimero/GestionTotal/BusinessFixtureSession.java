package com.Guimero.GestionTotal;

import java.nio.file.Path;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.platform.launcher.LauncherSession;

/** A bound receiver and actual JUnit session, not a flag/profile/selection capability. */
final class BusinessFixtureSession implements AutoCloseable {
    private static BusinessFixtureSession current;
    final BusinessFixtureOutput.Ids ids;
    final PrivacyCanaries registry;
    private final BusinessFixtureOutput output;
    private final QaDirectShutdown.Receiver control;
    private final AtomicBoolean cancelled = new AtomicBoolean();
    private final AtomicBoolean controlCancelled = new AtomicBoolean();
    private final java.util.concurrent.CountDownLatch stopReceived = new java.util.concurrent.CountDownLatch(1);
    private final java.util.concurrent.CountDownLatch watcherFinished = new java.util.concurrent.CountDownLatch(1);
    private final Thread watcher;
    private volatile LauncherSession junit;
    private AutoCloseable resource;
    private volatile boolean closed, closeFailed;

    private BusinessFixtureSession(BusinessFixtureOutput.Ids ids, PrivacyCanaries registry,
                                   BusinessFixtureOutput output, QaDirectShutdown.Receiver control) {
        this.ids = ids; this.registry = registry; this.output = output; this.control = control;
        watcher = new Thread(() -> {
            try {
                while (!cancelled.get()) {
                    if (control.stopped() || !control.bootstrapAllowed()) {
                        controlCancelled.set(true); cancelled.set(true); stopReceived.countDown(); closeResources(); return;
                    }
                    watcherFinished.await(100, java.util.concurrent.TimeUnit.MILLISECONDS);
                }
            } catch (InterruptedException stopped) { Thread.currentThread().interrupt(); }
            catch (Exception failure) { cancelled.set(true); closeFailed = true; }
        }, "crm054-bound-control");
        watcher.setDaemon(true);
    }

    static synchronized BusinessFixtureSession open(BusinessFixtureOutput.Ids ids, PrivacyCanaries registry,
                                                     BusinessFixtureOutput output) throws Exception {
        require(current == null && ids.run().equals(System.getenv("CRM_QA_RUN_ID"))
                && ids.operation().toString().equals(System.getenv("CRM_QA_BUSINESS_OPERATION")));
        output.requireActive(ids);
        QaBoundary.requireRuntime21();
        String file = System.getenv("CRM_QA_STOP_FILE");
        require(file != null && ids.resource().toString().equals(System.getenv("CRM_QA_CONTROL_RESOURCE")));
        var receiver = QaDirectShutdown.Receiver.open(Path.of(file), ids.run(), ids.resource().toString(), System.getenv("CRM_QA_CONTROL_HASH"));
        try {
            require(!receiver.stopped() && receiver.bootstrapAllowed());
            var session = new BusinessFixtureSession(ids, registry, output, receiver);
            current = session;
            output.control(receiver, false);
            session.watcher.start();
            return session;
        } catch (Throwable failure) { receiver.close(); current = null; throw failure; }
    }
    static synchronized boolean present() { return current != null; }
    static synchronized BusinessFixtureSession current() {
        require(current != null); return current;
    }
    synchronized void opened(LauncherSession session) throws Exception {
        active(false); require(junit == null && session != null); junit = session;
    }
    void finished(LauncherSession session) throws Exception {
        synchronized (this) { require(junit == session); }
        closeResources();
        synchronized (this) { junit = null; }
    }
    synchronized void register(AutoCloseable next) throws Exception {
        active(true); require(resource == null && next != null); resource = next;
    }
    synchronized void released(AutoCloseable owned) {
        require(resource == owned); resource = null;
    }
    void active(boolean requireJUnit) throws Exception {
        require(!closed && !cancelled.get() && !closeFailed && BusinessFixtureMain.captureHealthy() && (!requireJUnit || junit != null));
        output.requireActive(ids);
        require(!control.stopped() && control.bootstrapAllowed());
    }
    void closeResources() throws Exception {
        AutoCloseable owned;
        synchronized (this) { owned = resource; }
        if (owned != null) {
            try { owned.close(); }
            catch (Exception failure) { closeFailed = true; throw new IllegalStateException("BUSINESS_RESOURCE_CLOSE_INCOMPLETE"); }
            synchronized (this) { require(resource == null); }
        }
    }
    @Override public void close() throws Exception {
        if (closed) return;
        if (control.stopped() || !control.bootstrapAllowed()) controlCancelled.set(true);
        // Interrupting a FileChannel read closes the shared receiver channel. Wake only our
        // bounded wait and join the reader before CLOSED/receiver.close, never interrupt I/O.
        cancelled.set(true); watcherFinished.countDown(); watcher.join(5000);
        closeResources();
        synchronized (this) {
            require(!watcher.isAlive() && junit == null && !closeFailed);
            output.control(control, true); control.close(); closed = true;
        }
        synchronized (BusinessFixtureSession.class) { require(current == this); current = null; }
    }
    boolean cancelledByControl() { return controlCancelled.get(); }
    boolean awaitBoundStop() throws InterruptedException { return stopReceived.await(10, java.util.concurrent.TimeUnit.SECONDS); }
    static void require(boolean value) { if (!value) throw new IllegalStateException("BUSINESS_SESSION_REJECTED"); }
}
