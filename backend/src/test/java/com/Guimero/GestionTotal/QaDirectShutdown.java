package com.Guimero.GestionTotal;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.jar.JarFile;

/** Cooperative protocol only. All I/O stays on the channel captured at creation/open. No PID signal API. */
final class QaDirectShutdown {
    public static void main(String[] args) throws Exception {
        if (Runtime.version().feature() != 21) throw new IllegalStateException("Control helper requires runtime21");
        if (args.length == 2 && args[0].equals("inspect-booter")) { inspectBooter(Path.of(args[1])); return; }
        if (args.length == 2 && args[0].equals("native-control-dummy") && Set.of("normal", "prebound", "partial", "invalid", "exit", "replacement", "mismatch", "reader-error", "hook-error", "write-error", "java-parent", "java-parent-mismatch", "java-parent-startup").contains(args[1])) {
            try { nativeDummy(args[1]); }
            catch (Exception failure) { System.out.println("CRM_QA_DUMMY_FAILURE cause=CONTROL_OR_LIFECYCLE_INVALID"); System.exit(2); }
            return;
        }
        throw new IllegalArgumentException("Only fixed booter diagnostic/native dummy targets are available");
    }
    static String runId() { String run = System.getenv("CRM_QA_RUN_ID"); return run != null && run.matches("[a-zA-Z0-9-]{1,100}") ? run : "direct-local"; }
    private static void nativeDummy(String scenario) throws Exception {
        String cp = System.getProperty("java.class.path"), option = System.getProperty("qa.safety.option", "");
        System.out.println("CRM_QA_DUMMY java=21 cpChars=" + cp.length() + " cpHash=" + hash(cp) + " optionHash=" + hash(option));
        try (var receiver = Receiver.open(Path.of(System.getenv("CRM_QA_STOP_FILE")), runId(), System.getenv("CRM_QA_CONTROL_RESOURCE"), System.getenv("CRM_QA_CONTROL_HASH"))) {
            boolean initiallyPartial = !receiver.bootstrapAllowed() && !receiver.stopped();
            System.out.println(receiver.ack("BOUND"));
            if (scenario.startsWith("java-parent")) { nativeParent(receiver, scenario); return; }
            if (initiallyPartial) System.out.println("CRM_QA_DUMMY_WAIT phase=PARTIAL");
            if (scenario.equals("exit")) { receiver.close(); System.out.println(receiver.ack("CLOSED")); return; }
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
            while (!receiver.stopped()) {
                if (System.nanoTime() > deadline) throw new IOException("Own dummy timed out; no signal to another process");
                Thread.sleep(20);
            }
            receiver.close();
            if (scenario.equals("mismatch")) {
                String wrong = receiver.ack("CLOSED").replace("receiver=" + ProcessHandle.current().pid(), "receiver=" + (ProcessHandle.current().pid() + 1));
                System.out.println(wrong); // Negative metadata ONLY. Never an action target.
            } else System.out.println(receiver.ack("CLOSED"));
        }
    }
    private static void nativeParent(Receiver outer, String scenario) throws Exception {
        Path directory = checkoutRoot().resolve("reports/tool-cache/j").resolve(hash(UUID.randomUUID().toString()).substring(0, 12)).resolve("java-native");
        validate(directory); Files.createDirectories(directory);
        try (var resource = QaProcessClose.prepare(directory.resolve("control.ctl"))) {
            Process child;
            try {
                child = QaProcessClose.launchSafetyDummy(resource, scenario.equals("java-parent-startup") ? "startup-error" : scenario.equals("java-parent-mismatch") ? "mismatch" : "normal", registered -> {
                    Process captured = (Process) registered.identity();
                    Thread reader = new Thread(() -> {
                        try (var input = new BufferedReader(new InputStreamReader(captured.getInputStream(), StandardCharsets.UTF_8))) {
                            String line;
                            while ((line = input.readLine()) != null) registered.observe(line);
                        } catch (Exception failure) { registered.readerFailed(); }
                        finally { registered.readerFinished(); }
                    }, "native-dummy-own-reader");
                    reader.setDaemon(true); reader.start();
                });
            } catch (Exception failure) {
                if (!scenario.equals("java-parent-startup")) throw failure;
                resource.close(); outer.close();
                System.out.println("CRM_QA_NATIVE_RESULT verified=false observedExit=true startupFailure=true");
                System.out.println(outer.ack("CLOSED")); return;
            }
            if (!resource.request(child, false)) throw new IOException("Own child stop request denied");
            if (!child.waitFor(10, TimeUnit.SECONDS)) throw new IOException("Own Java dummy still alive pid=" + child.pid());
            resource.exited(); resource.awaitReader();
            boolean verified = resource.verified();
            resource.close(); outer.close();
            System.out.println("CRM_QA_NATIVE_RESULT verified=" + verified + " observedExit=true startupFailure=false");
            if (verified) System.out.println(outer.ack("CLOSED"));
            else throw new IOException("BOUND/CLOSED receiver mismatch retained as incomplete");
        }
    }
    private static boolean loadsBooter(URL jar) {
        try (var loader = new URLClassLoader(new URL[]{jar}, null)) {
            loader.loadClass("org.apache.maven.surefire.booter.ForkedBooter"); return true;
        } catch (Throwable failure) { return false; }
    }
    private static void inspectBooter(Path input) throws Exception {
        validate(input);
        Path normal = input.toAbsolutePath().normalize();
        int entries = 0, malformed = 0, missing = 0;
        boolean mainMatches, manifestExtended = false;
        try (var jar = new JarFile(normal.toFile())) {
            var attributes = jar.getManifest().getMainAttributes();
            mainMatches = "org.apache.maven.surefire.booter.ForkedBooter".equals(attributes.getValue("Main-Class"));
            String cp = attributes.getValue("Class-Path");
            if (cp != null) for (String entry : cp.trim().split("\\s+")) {
                entries++;
                manifestExtended |= entry.contains("%3F") || entry.contains("%3f") || entry.contains("\\\\?\\");
                try {
                    var uri = normal.toUri().resolve(URI.create(entry));
                    if (!"file".equals(uri.getScheme()) || !Files.exists(Path.of(uri))) missing++;
                } catch (Exception invalid) { malformed++; }
            }
        }
        boolean normalLoads = loadsBooter(normal.toUri().toURL());
        boolean windows = System.getProperty("os.name").startsWith("Windows");
        boolean extendedLoads = false, sameBytes = false;
        if (windows) {
            var extended = new File("\\\\?\\" + normal);
            sameBytes = Arrays.equals(Files.readAllBytes(normal), Files.readAllBytes(extended.toPath()));
            extendedLoads = loadsBooter(extended.toURI().toURL());
        }
        System.out.println("{\"mainMatches\":" + mainMatches + ",\"manifestEntries\":" + entries + ",\"malformedUris\":" + malformed
                + ",\"missingEntries\":" + missing + ",\"manifestExtended\":" + manifestExtended + ",\"normalLoads\":" + normalLoads
                + ",\"extendedLoads\":" + extendedLoads + ",\"sameJarBytes\":" + sameBytes + ",\"jarPathChars\":" + normal.toString().length() + "}");
    }
    static String header(String run, String resource, String nonce) {
        for (String value : List.of(run, resource, nonce)) if (!value.matches("[a-zA-Z0-9-]{1,100}")) throw new IllegalArgumentException("Invalid control identity");
        return "CRMCTRL1 INIT " + run + " " + resource + " " + nonce + "\n";
    }
    static String hash(String header) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(header.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception failure) { throw new IllegalStateException("Control digest unavailable", failure); }
    }
    static boolean stopped(String text, String header) {
        if (!text.startsWith(header)) throw new IllegalStateException("Control binding changed");
        String[] parts = header.trim().split(" ");
        String frames = text.substring(header.length());
        boolean stopped = false;
        int end;
        while ((end = frames.indexOf('\n')) >= 0) {
            String frame = frames.substring(0, end);
            if (!frame.equals("CRMCTRL1 STOP_RESOURCE " + parts[2] + " " + parts[3] + " " + parts[4])
                    && !frame.equals("CRMCTRL1 STOP_RUN " + parts[2] + " " + parts[3] + " " + parts[4])) throw new IllegalStateException("Invalid control frame");
            stopped = true; frames = frames.substring(end + 1);
        }
        return stopped; // Unterminated frame never acts.
    }
    static void validate(Path path) throws Exception {
        Path root = checkoutRoot(), target = path.toAbsolutePath().normalize();
        if (!target.startsWith(root) || !root.toRealPath().equals(root)) throw new IllegalStateException("Unowned control root");
        Path current = root;
        for (Path part : root.relativize(target)) {
            current = current.resolve(part);
            if (Files.isSymbolicLink(current) || Files.exists(current) && !current.toRealPath().equals(current)) throw new IllegalStateException("Linked control path");
        }
    }
    static Path checkoutRoot() throws Exception {
        Path classes = Path.of(QaDirectShutdown.class.getProtectionDomain().getCodeSource().getLocation().toURI()).toRealPath();
        Path derived = classes.getParent().getParent().getParent(); // <checkout>/backend/target/test-classes, independent of cwd.
        String captured = System.getenv("CRM_QA_CHECKOUT_ROOT");
        Path root = captured == null ? derived : Path.of(captured).toAbsolutePath().normalize();
        if (!root.toRealPath().equals(root) || !root.equals(derived) || !classes.equals(root.resolve("backend/target/test-classes").toRealPath())
                || !Files.isRegularFile(root.resolve("backend/pom.xml")) || !Files.isRegularFile(root.resolve("scripts/qa.mjs"))) throw new IllegalStateException("Control checkout binding does not match loaded factory origin");
        return root;
    }
    static final class Control implements AutoCloseable {
        final Path path;
        final String run, resource, header, controlHash;
        private final FileChannel channel; // Origin = CREATE_NEW, not a later pathname fileKey.
        private boolean sent;
        private boolean failed;
        private Control(Path path, String run, String resource, String nonce, FileChannel channel) {
            this.path = path; this.run = run; this.resource = resource; this.channel = channel;
            this.header = header(run, resource, nonce); this.controlHash = hash(header);
        }
        static Control create(Path path, String run) throws Exception {
            validate(path);
            var channel = FileChannel.open(path, StandardOpenOption.CREATE_NEW, StandardOpenOption.READ, StandardOpenOption.WRITE);
            Control result = new Control(path, run, UUID.randomUUID().toString(), UUID.randomUUID().toString(), channel);
            try { result.append(result.header, 0); return result; }
            catch (Throwable failure) { try { channel.close(); } catch (Throwable secondary) { failure.addSuppressed(secondary); } throw failure; }
        }
        private void append(String frame, long position) throws Exception {
            var bytes = ByteBuffer.wrap(frame.getBytes(StandardCharsets.UTF_8));
            while (bytes.hasRemaining()) { int count = channel.write(bytes, position); if (count <= 0) throw new IOException("Incomplete control write"); position += count; }
            channel.force(true);
        }
        synchronized boolean stop() throws Exception {
            if (!channel.isOpen() || failed) return false;
            if (!sent) {
                String[] parts = header.trim().split(" ");
                try { append("CRMCTRL1 STOP_RESOURCE " + run + " " + resource + " " + parts[4] + "\n", header.getBytes(StandardCharsets.UTF_8).length); }
                catch (Exception failure) { failed = true; throw failure; }
                sent = true;
            }
            return true;
        }
        void environment(Map<String, String> environment) {
            environment.put("CRM_QA_STOP_FILE", path.toAbsolutePath().toString());
            environment.put("CRM_QA_CONTROL_RESOURCE", resource); environment.put("CRM_QA_CONTROL_HASH", controlHash);
            try { environment.put("CRM_QA_CHECKOUT_ROOT", checkoutRoot().toString()); }
            catch (Exception failure) { throw new IllegalStateException("Control origin root unavailable", failure); }
        }
        @Override public synchronized void close() throws Exception { channel.close(); } // No unsafe pathname unlink; retain internal artifact.
    }
    static final class Receiver implements AutoCloseable {
        private final FileChannel channel;
        private final String header;
        final String run, resource, controlHash;
        private Receiver(FileChannel channel, String header, String run, String resource, String controlHash) {
            this.channel = channel; this.header = header; this.run = run; this.resource = resource; this.controlHash = controlHash;
        }
        static Receiver open(Path path, String run, String resource, String controlHash) throws Exception {
            validate(path);
            var channel = FileChannel.open(path, StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS);
            try {
                String text = read(channel); int end = text.indexOf('\n');
                if (end < 0) throw new IllegalStateException("Incomplete INIT");
                String header = text.substring(0, end + 1); String[] parts = header.trim().split(" ");
                if (parts.length != 5 || !header.equals(header(run, resource, parts[4])) || !hash(header).equals(controlHash)) throw new IllegalStateException("Unbound control receiver");
                QaDirectShutdown.stopped(text, header);
                return new Receiver(channel, header, run, resource, controlHash);
            } catch (Throwable failure) { try { channel.close(); } catch (Throwable secondary) { failure.addSuppressed(secondary); } throw failure; }
        }
        private static String read(FileChannel channel) throws Exception {
            long size = channel.size(); if (size > 65536) throw new IOException("Invalid control size");
            var bytes = ByteBuffer.allocate((int) size); long position = 0;
            while (bytes.hasRemaining()) { int count = channel.read(bytes, position); if (count <= 0) throw new IOException("Incomplete control read"); position += count; }
            return new String(bytes.array(), StandardCharsets.UTF_8);
        }
        synchronized boolean stopped() throws Exception { return QaDirectShutdown.stopped(read(channel), header); }
        synchronized boolean bootstrapAllowed() throws Exception { return read(channel).equals(header); }
        String ack(String phase) { return "CRM_QA_CONTROL run=" + run + " resource=" + resource + " controlHash=" + controlHash + " receiver=" + ProcessHandle.current().pid() + " phase=" + phase; }
        @Override public synchronized void close() throws Exception { channel.close(); }
    }
}
