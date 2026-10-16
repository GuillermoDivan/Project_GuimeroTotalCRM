package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.dockerjava.api.DockerClient;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.dockerclient.DockerClientProviderStrategy;
import org.testcontainers.utility.ResourceReaper;
import org.testcontainers.utility.TestcontainersConfiguration;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.regex.Pattern;
import static com.Guimero.GestionTotal.PrivacyCase.require;

/** One real factory call, readonly daemon commands, no containers, no default runner selection. */
public final class PrivacyDockerReadProbe {
    enum Phase { CAPTURE, ADMISSION, METADATA, GUARDS, CLIENT_FACTORY, DAEMON_INFO, DAEMON_VERSION, CLIENT_CLOSE }
    enum Signal { API_TOO_OLD, DOCKER_ENV_NOT_FOUND, AUTH_REJECTED, SOCKET_FAILURE, HOST_ROUTE_REJECTED, UNCLASSIFIED }
    static final String SERVICE = "META-INF/services/org.testcontainers.dockerclient.DockerClientProviderStrategy";
    static final Pattern API = Pattern.compile("client version (1\\.[0-9]{1,3}) is too old\\.\\s*Minimum supported API version is (1\\.[0-9]{1,3})", Pattern.CASE_INSENSITIVE);
    static final Set<String> PROVIDERS = Set.of("TestcontainersHostPropertyClientProviderStrategy", "EnvironmentAndSystemPropertyClientProviderStrategy",
            "NpipeSocketClientProviderStrategy", "UnixSocketClientProviderStrategy", "DockerDesktopClientProviderStrategy", "RootlessDockerClientProviderStrategy", "DockerMachineClientProviderStrategy");
    static final class Signals implements java.util.function.Consumer<String> {
        final EnumSet<Signal> found = EnumSet.noneOf(Signal.class);
        int characters; boolean incomplete; String clientApi = "UNKNOWN", minimumApi = "UNKNOWN";
        @Override public synchronized void accept(String text) {
            if (text == null || incomplete) return;
            if (text.length() > 1024 * 1024 || text.length() > 4 * 1024 * 1024 - characters) { incomplete = true; return; }
            characters += text.length(); var match = API.matcher(text);
            if (match.find()) { found.add(Signal.API_TOO_OLD); clientApi = match.group(1); minimumApi = match.group(2); }
            if (text.contains("Could not find a valid Docker environment") || text.contains("Previous attempts to find a Docker environment failed")) found.add(Signal.DOCKER_ENV_NOT_FOUND);
            if (text.contains("Status 401") || text.contains("Status 403") || text.contains("UnauthorizedException")) found.add(Signal.AUTH_REJECTED);
            if (text.contains("SocketException") || text.contains("ConnectException") || text.contains("NoSuchFileException") || text.contains("Connection refused")) found.add(Signal.SOCKET_FAILURE);
        }
        void throwable(Throwable failure, PrivacyCanaries.Capture capture) {
            var seen = Collections.newSetFromMap(new IdentityHashMap<Throwable, Boolean>());
            var queue = new ArrayDeque<Throwable>(); if (failure != null) queue.add(failure);
            while (!queue.isEmpty()) {
                if (seen.size() >= 64) { incomplete = true; return; }
                var value = queue.remove(); if (!seen.add(value)) { incomplete = true; continue; }
                try {
                    accept(value.getClass().getName());
                    String message = value.getMessage(); accept(message);
                    if (capture != null) {
                        capture.stream(PrivacyCanaries.Sink.DIAGNOSTIC).write(value.getClass().getName().getBytes(StandardCharsets.UTF_8));
                        if (message != null && message.length() <= 4096) capture.stream(PrivacyCanaries.Sink.DIAGNOSTIC).write(message.getBytes(StandardCharsets.UTF_8));
                        else if (message != null) incomplete = true;
                        var stack = value.getStackTrace(); if (stack.length > 256) { incomplete = true; return; }
                        for (var entry : stack) {
                            String text = entry.toString(); if (text.length() > 4096) { incomplete = true; return; }
                            capture.stream(PrivacyCanaries.Sink.DIAGNOSTIC).write(text.getBytes(StandardCharsets.UTF_8));
                        }
                    }
                    if (value instanceof java.net.SocketException || value instanceof java.nio.file.NoSuchFileException) found.add(Signal.SOCKET_FAILURE);
                    var suppressed = value.getSuppressed(); if (suppressed.length > 16) { incomplete = true; return; }
                    if (value.getCause() != null) queue.add(value.getCause()); Collections.addAll(queue, suppressed);
                } catch (Throwable rejected) { incomplete = true; }
            }
        }
        Signal cause() {
            for (var signal : List.of(Signal.API_TOO_OLD, Signal.AUTH_REJECTED, Signal.HOST_ROUTE_REJECTED, Signal.SOCKET_FAILURE, Signal.DOCKER_ENV_NOT_FOUND)) if (found.contains(signal)) return signal;
            return Signal.UNCLASSIFIED;
        }
    }
    static String digest(String text) throws Exception { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8))); }
    static ClassLoader endpointOnlyLoader(ClassLoader parent) {
        return new ClassLoader(parent) {
            @Override public Enumeration<URL> getResources(String name) throws IOException {
                // Factory prepends its genuine environment provider. Do not probe default pipes/machines on failure.
                return name.equals(SERVICE) ? Collections.emptyEnumeration() : super.getResources(name);
            }
        };
    }
    static void noResourceReaper() throws Exception {
        // Audited prepared 1.21.3: base init() is a no-op; JVMHook variant would prune at shutdown.
        var slot = ResourceReaper.class.getDeclaredField("instance"); slot.setAccessible(true); require(slot.get(null) == null);
        var constructor = ResourceReaper.class.getDeclaredConstructor(); constructor.setAccessible(true);
        var guard = constructor.newInstance(); require(guard.getClass() == ResourceReaper.class); slot.set(null, guard);
    }
    static void controls() throws Exception {
        var signals = new Signals(); String secret = "fixture-private-do-not-publish";
        signals.accept("Status 400 client version 1.32 is too old. Minimum supported API version is 1.40. " + secret);
        signals.throwable(new IllegalStateException("Could not find a valid Docker environment " + secret), null);
        require(signals.cause() == Signal.API_TOO_OLD && signals.found.contains(Signal.DOCKER_ENV_NOT_FOUND) && !signals.incomplete);
        var hostile = new Signals(); hostile.accept("x".repeat(1024 * 1024 + 1)); require(hostile.incomplete);
        require(!endpointOnlyLoader(PrivacyDockerReadProbe.class.getClassLoader()).getResources(SERVICE).hasMoreElements());
        var unknown = new Signals(); unknown.throwable(new IllegalStateException(secret), null); require(unknown.cause() == Signal.UNCLASSIFIED);
    }
    public static void main(String[] args) {
        PrintStream output = System.out; var signals = new Signals(); var streams = new PrivacyCanaries.Capture(Set.of());
        PrivacyLogCapture logs = null; DockerClient client = null; var loader = Thread.currentThread().getContextClassLoader();
        Phase phase = Phase.CAPTURE, failedAt = null; boolean capturesSafe = false, clientClosed = false, daemonVerified = false, guards = false;
        boolean factoryCalled = false, infoCalled = false, versionCalled = false; var providers = new ArrayList<String>();
        String serverApi = "UNKNOWN"; boolean failed = false;
        try {
            streams.installSystemStreams(); logs = new PrivacyLogCapture(signals); require(logs.installed());
            phase = Phase.ADMISSION; QaBoundary.require21(); require(args.length == 1 && args[0].equals("read-only"));
            require("CRM052_DOCKER_READONLY".equals(System.getenv("CRM_QA_PRIVACY_SCOPE")) && System.getProperty("api.version") == null);
            require(System.getenv("DOCKER_API_VERSION") == null && System.getenv("TESTCONTAINERS_RYUK_DISABLED") == null);
            String endpoint = System.getenv("DOCKER_HOST");
            if (!"npipe:////./pipe/dockerDesktopLinuxEngine".equals(endpoint)) { signals.found.add(Signal.HOST_ROUTE_REJECTED); throw new IllegalStateException("PROBE_ADMISSION_REJECTED"); }
            require(Files.isDirectory(Path.of(System.getProperty("user.home"))) && !Files.exists(Path.of(System.getProperty("user.home"), ".testcontainers.properties")));
            phase = Phase.METADATA;
            Path preparedJar = Path.of(java.net.URI.create(System.getenv("CRM_QA_TESTCONTAINERS_URL"))).toRealPath();
            require(Path.of(DockerClientFactory.class.getProtectionDomain().getCodeSource().getLocation().toURI()).toRealPath().equals(preparedJar));
            var resources = loader.getResources(SERVICE); int resourceCount = 0;
            while (resources.hasMoreElements()) {
                var resource = resources.nextElement(); require(++resourceCount <= 4 && resource.getProtocol().equals("jar"));
                var connection = (java.net.JarURLConnection) resource.openConnection();
                require(Path.of(connection.getJarFileURL().toURI()).toRealPath().equals(preparedJar));
                try (var in = resource.openStream()) {
                    byte[] bytes = in.readNBytes(16385); require(bytes.length <= 16384);
                    for (String line : new String(bytes, StandardCharsets.UTF_8).split("\\R")) {
                        line = line.split("#", 2)[0].trim(); if (line.isBlank()) continue;
                        require(line.startsWith("org.testcontainers.dockerclient.")); String name = line.substring("org.testcontainers.dockerclient.".length());
                        require(PROVIDERS.contains(name)); providers.add(name);
                    }
                }
            }
            require(resourceCount == 1 && !providers.isEmpty());
            var config = TestcontainersConfiguration.getInstance();
            require(config.getUserProperty("tc.host", null) == null && config.getDockerClientStrategyClassName() == null && "httpclient5".equals(config.getTransportType()));
            phase = Phase.GUARDS; noResourceReaper(); Thread.currentThread().setContextClassLoader(endpointOnlyLoader(loader)); guards = true;
            phase = Phase.CLIENT_FACTORY; factoryCalled = true; client = DockerClientFactory.instance().client();
            phase = Phase.DAEMON_INFO; infoCalled = true; daemonVerified = digest(client.infoCmd().exec().getId()).equals(System.getenv("CRM_QA_DAEMON_SHA256")); require(daemonVerified);
            phase = Phase.DAEMON_VERSION; versionCalled = true; var api = client.versionCmd().exec().getApiVersion();
            if (api != null && api.matches("1\\.[0-9]{1,3}")) serverApi = api;
        } catch (Throwable failure) {
            failed = true; failedAt = phase; signals.throwable(failure, streams);
        } finally {
            try { if (client != null) { client.close(); clientClosed = true; } }
            catch (Throwable failure) { failed = true; if (failedAt == null) failedAt = Phase.CLIENT_CLOSE; signals.throwable(failure, streams); }
            try { if (logs != null) logs.close(); streams.close(); capturesSafe = logs != null && logs.safeForPublication() && streams.safeForPublication() && !signals.incomplete; }
            catch (Throwable failure) { failed = true; capturesSafe = false; }
            Thread.currentThread().setContextClassLoader(loader);
        }
        var report = new LinkedHashMap<String, Object>(); report.put("schema", 1); report.put("scope", "REAL_DOCKER_CLIENT_READONLY_NOT_HISTORICAL_CAUSE");
        report.put("phase", (failedAt == null ? phase : failedAt).name()); report.put("cause", signals.cause().name());
        report.put("signals", signals.found.stream().map(Enum::name).sorted().toList()); report.put("clientApi", signals.clientApi); report.put("minimumApi", signals.minimumApi); report.put("serverApi", serverApi);
        report.put("factoryCalled", factoryCalled); report.put("infoCalled", infoCalled); report.put("versionCalled", versionCalled); report.put("daemonVerified", daemonVerified);
        report.put("clientClosed", clientClosed); report.put("captureSafe", capturesSafe); report.put("readOnlyGuards", guards); report.put("providers", providers);
        report.put("result", failed || !capturesSafe ? "REJECTED" : "CONNECTED");
        try { output.println(new ObjectMapper().writeValueAsString(report)); } catch (Throwable failure) { output.println("{\"schema\":1,\"result\":\"REJECTED\"}"); failed = true; }
        System.exit(failed || !capturesSafe ? 1 : 0);
    }
}
