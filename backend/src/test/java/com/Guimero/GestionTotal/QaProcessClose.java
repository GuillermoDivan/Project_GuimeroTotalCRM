package com.Guimero.GestionTotal;

import java.io.IOException;
import java.nio.file.Path;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/** Registry of objects returned by creation. No discovery/descendant/PID action targets. */
final class QaProcessClose {
    @FunctionalInterface interface Cleanup { void run() throws Exception; }
    interface Root { Object identity(); boolean alive(); }
    @FunctionalInterface interface Factory { Root start() throws Exception; }
    @FunctionalInterface interface Installer { void install(Resource resource) throws Exception; }
    static final class Resource implements AutoCloseable {
        private final QaDirectShutdown.Control control;
        private Root root;
        private Object capturedIdentity;
        private String phase = "PREPARED";
        private boolean exited, bound, acknowledged, failed;
        private String receiver;
        private final CompletableFuture<Void> stream = new CompletableFuture<>();
        private Resource(QaDirectShutdown.Control control) { this.control = control; }
        Path path() { return control.path; }
        Object identity() { return capturedIdentity; }
        void environment(Map<String, String> env) { control.environment(env); }
        synchronized boolean request(Object exactRoot, boolean held) throws Exception {
            if (held || root == null || exactRoot != capturedIdentity || exited || !root.alive()) return false;
            if (!control.stop()) return false;
            phase = "STOP_REQUESTED"; return true; // Own channel write, not a native process signal.
        }
        synchronized void exited() { exited = true; }
        void readerFinished() { stream.complete(null); }
        void awaitReader() throws Exception { stream.get(10, TimeUnit.SECONDS); }
        synchronized void readerFailed() { failed = true; stream.complete(null); }
        synchronized boolean verified() { return exited && stream.isDone() && bound && acknowledged && !failed; }
        synchronized void observe(String line) {
            String prefix = "CRM_QA_CONTROL run=" + control.run + " resource=" + control.resource + " controlHash=" + control.controlHash + " receiver=";
            if (line.startsWith(prefix) && line.substring(prefix.length()).matches("[0-9]+ phase=(BOUND|CLOSED)")) {
                String current = line.substring(prefix.length(), line.indexOf(" phase="));
                if (line.endsWith("phase=BOUND")) {
                    if (receiver != null && !receiver.equals(current)) { failed = true; phase = "UNCONFIRMED"; return; }
                    receiver = current; bound = true; if (!phase.equals("STOP_REQUESTED")) phase = "BOUND";
                } else if (bound && current.equals(receiver)) acknowledged = true;
                else { failed = true; phase = "UNCONFIRMED"; }
            }
        }
        @Override public void close() throws Exception { control.close(); } // Idempotent FD disposal even after exit/denial.
    }
    private static final Map<Object, Resource> ROOTS = Collections.synchronizedMap(new IdentityHashMap<>());
    static Resource prepare(Path path) throws Exception { return new Resource(QaDirectShutdown.Control.create(path, QaDirectShutdown.runId())); }
    static Root start(Resource resource, Factory factory, Installer installer) throws Exception {
        if (!resource.phase.equals("PREPARED")) throw new IllegalStateException("Resource already launched");
        resource.phase = "SPAWNING";
        try {
            Root root = factory.start();
            resource.root = root; resource.capturedIdentity = root.identity(); ROOTS.put(resource.capturedIdentity, resource); // Immediately after creation, BEFORE install/queries.
            installer.install(resource);
            if (!resource.phase.equals("STOP_REQUESTED")) resource.phase = "RUNNING";
            return root;
        } catch (Throwable failure) {
            resource.failed = true; resource.phase = "UNCONFIRMED";
            if (resource.root != null) preserve(failure, () -> resource.request(resource.capturedIdentity, false));
            preserve(failure, resource::close); // Retain registered live root, never discover/kill by PID.
            throw failure;
        }
    }
    static Process launch(Resource resource, ProcessBuilder builder, Installer installer) throws Exception {
        try { QaBoundary.requireFixtureEffectsActive(); }
        catch (Exception failure) { preserve(failure, resource::close); throw failure; }
        return launchCaptured(resource, builder, installer);
    }
    // Fixed no-business target. This never lowers the general fixture hold or accepts a user-selected main.
    static Process launchSafetyDummy(Resource resource, String scenario, Installer installer) throws Exception {
        if (!Set.of("normal", "mismatch", "startup-error").contains(scenario)) throw new IllegalArgumentException("Unknown Java native dummy");
        Path java = Path.of(System.getProperty("java.home"), "bin", System.getProperty("os.name").startsWith("Windows") ? "java.exe" : "java");
        var builder = new ProcessBuilder().directory(QaDirectShutdown.checkoutRoot().resolve("backend").toFile()).redirectErrorStream(true);
        var childEnvironment = QaJavaArguments.processEnvironment(builder.environment());
        builder.environment().clear(); builder.environment().putAll(childEnvironment);
        var arguments = new QaJavaArguments(resource.path().getParent(), List.of("-Dqa.safety.option=" + System.getProperty("qa.safety.option", ""),
                "-cp", System.getProperty("java.class.path"), "com.Guimero.GestionTotal.QaDirectShutdown", "native-control-dummy", scenario));
        try {
            var command = scenario.equals("startup-error") ? List.of(resource.path().getParent().resolve("nonexistent-native-java-" + UUID.randomUUID()).toString()) : arguments.invocation(java.toString());
            builder.command(command);
            return launchCaptured(resource, builder, installer);
        } finally { arguments.close(); }
    }
    private static Process launchCaptured(Resource resource, ProcessBuilder builder, Installer installer) throws Exception {
        resource.environment(builder.environment());
        final Process[] captured = new Process[1];
        start(resource, () -> {
            Process process = builder.start(); captured[0] = process;
            return new Root() { public Object identity() { return process; } public boolean alive() { return process.isAlive(); } };
        }, registered -> {
            captured[0].onExit().thenRun(registered::exited); // Before hooks/readers that can fail.
            installer.install(registered);
        });
        return captured[0];
    }
    static void preserve(Throwable primary, Cleanup cleanup) {
        try { cleanup.run(); } catch (Throwable secondary) { if (secondary != primary) primary.addSuppressed(secondary); }
    }
    static boolean requestDirect(Process process, Path stop) throws Exception {
        Resource resource = ROOTS.get(process);
        return resource != null && resource.path().equals(stop) && resource.request(process, QaBoundary.PROCESS_SAFETY_REVIEW_REQUIRED);
    }
    static void observe(Process process, String line) { Resource resource = ROOTS.get(process); if (resource != null) resource.observe(line); }
    static void close(Process process, Path stop, Thread hook) throws Exception {
        Resource resource = ROOTS.get(process); if (resource == null) throw new IOException("Unregistered direct root");
        Exception failure = null;
        try {
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
            if (process.isAlive()) {
                if (!requestDirect(process, stop)) throw new IOException("Cooperative shutdown denied");
                if (!process.waitFor(10, TimeUnit.SECONDS)) throw new IOException("Direct fixture remains UNCONFIRMED; no forced fallback");
            }
            resource.exited();
            long remaining = deadline - System.nanoTime();
            if (!resource.stream.isDone() && remaining > 0) resource.stream.get(remaining, TimeUnit.NANOSECONDS);
            if (!resource.verified()) throw new IOException("Direct root exit without bound closure acknowledgement");
        } catch (Exception error) { failure = error; throw error; }
        finally {
            Exception primary = failure;
            if (primary != null) {
                if (hook != null) preserve(primary, () -> Runtime.getRuntime().removeShutdownHook(hook));
                preserve(primary, resource::close);
            } else {
                try { if (hook != null) Runtime.getRuntime().removeShutdownHook(hook); }
                finally { resource.close(); }
            }
            if (!process.isAlive()) ROOTS.remove(process);
        }
    }
}
