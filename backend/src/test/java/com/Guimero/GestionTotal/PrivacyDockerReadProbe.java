package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.dockerjava.api.DockerClient;
import com.github.dockerjava.api.exception.BadRequestException;
import com.github.dockerjava.api.exception.UnauthorizedException;
import java.io.IOException;
import java.io.PrintStream;
import java.net.JarURLConnection;
import java.net.SocketException;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumSet;
import java.util.Enumeration;
import java.util.HexFormat;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.regex.Pattern;
import org.slf4j.LoggerFactory;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.dockerclient.EnvironmentAndSystemPropertyClientProviderStrategy;
import org.testcontainers.utility.ResourceReaper;
import org.testcontainers.utility.TestcontainersConfiguration;

import static com.Guimero.GestionTotal.PrivacyCase.require;

/** One real factory call, readonly daemon commands, no containers, no default runner selection. */
public final class PrivacyDockerReadProbe {
    enum Phase { CAPTURE, ADMISSION, METADATA, GUARDS, CLIENT_FACTORY, SELECTED_ENDPOINT, DAEMON_INFO, DAEMON_VERSION, CLIENT_CLOSE }
    enum Signal { API_TOO_OLD, DOCKER_ENV_NOT_FOUND, AUTH_REJECTED, SOCKET_FAILURE, HOST_ROUTE_REJECTED, UNCLASSIFIED }
    enum Ownership { NOT_OBTAINED, GLOBAL_FACTORY_NONOWNED, PRIVATE_OWNED }
    enum CloseState { NOT_OBTAINED, NOT_OWNED_NOT_CLOSED, OPEN, CLOSED, FAILED }
    enum RootClass { NONE, ILLEGAL_STATE, BAD_REQUEST, SOCKET, IO, AUTH, LINKAGE, OTHER }
    static final String PROVIDER_LOGGER = "org.testcontainers.dockerclient.DockerClientProviderStrategy";
    static final class Lease {
        final Ownership ownership; private final AutoCloseable resource; CloseState state;
        Lease(Ownership ownership, AutoCloseable resource) {
            require(ownership == Ownership.NOT_OBTAINED ? resource == null : resource != null);
            this.ownership = ownership; this.resource = resource;
            state = ownership == Ownership.NOT_OBTAINED ? CloseState.NOT_OBTAINED : ownership == Ownership.GLOBAL_FACTORY_NONOWNED ? CloseState.NOT_OWNED_NOT_CLOSED : CloseState.OPEN;
        }
        void finish() throws Exception {
            if (ownership != Ownership.PRIVATE_OWNED || state == CloseState.CLOSED) return;
            require(state == CloseState.OPEN); // No retry of an uncertain private close.
            state = CloseState.FAILED; resource.close(); state = CloseState.CLOSED; // Throwable propagates unchanged; uncertain close never retries.
        }
        boolean closed() { return state == CloseState.CLOSED; }
    }
    static final class ProviderLogging implements AutoCloseable {
        private final ch.qos.logback.classic.Logger logger = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(PROVIDER_LOGGER);
        private final ch.qos.logback.classic.Level previous = logger.getLevel();
        ProviderLogging() { logger.setLevel(ch.qos.logback.classic.Level.DEBUG); }
        @Override public void close() { logger.setLevel(previous); require(logger.getLevel() == previous); }
    }
    static final String SERVICE = "META-INF/services/org.testcontainers.dockerclient.DockerClientProviderStrategy";
    static final Pattern API = Pattern.compile("client version (1\\.[0-9]{1,3}) is too old\\.\\s*Minimum supported API version is (1\\.[0-9]{1,3})", Pattern.CASE_INSENSITIVE);
    static final Set<String> PROVIDERS = Set.of("TestcontainersHostPropertyClientProviderStrategy", "EnvironmentAndSystemPropertyClientProviderStrategy",
            "NpipeSocketClientProviderStrategy", "UnixSocketClientProviderStrategy", "DockerDesktopClientProviderStrategy", "RootlessDockerClientProviderStrategy", "DockerMachineClientProviderStrategy");
    static final class Signals implements Consumer<String> {
        final EnumSet<Signal> found = EnumSet.noneOf(Signal.class);
        int characters; boolean incomplete; String clientApi = "UNKNOWN", minimumApi = "UNKNOWN";
        String applicable = "UNKNOWN", configuredEndpoint = "UNKNOWN", selectedStrategy = "UNKNOWN", selectedEndpoint = "UNKNOWN", endpointKind = "UNKNOWN";
        String transport = "UNKNOWN", firstInfo = "UNKNOWN", ownInfo = "NOT_CALLED";
        RootClass rootClass = RootClass.NONE; private boolean primarySeen;
        @Override public synchronized void accept(String text) {
            if (text == null || incomplete) return;
            if (text.length() > 1024 * 1024 || text.length() > 4 * 1024 * 1024 - characters) { incomplete = true; return; }
            characters += text.length();
            if (text.contains("Could not find a valid Docker environment") || text.contains("Previous attempts to find a Docker environment failed")) found.add(Signal.DOCKER_ENV_NOT_FOUND);
            if (text.contains("Status 401") || text.contains("Status 403") || text.contains("UnauthorizedException")) found.add(Signal.AUTH_REJECTED);
            if (text.contains("SocketException") || text.contains("ConnectException") || text.contains("NoSuchFileException") || text.contains("Connection refused")) found.add(Signal.SOCKET_FAILURE);
        }
        synchronized void log(String logger, ch.qos.logback.classic.spi.ILoggingEvent event) {
            if (!PROVIDER_LOGGER.equals(logger)) return;
            String formatted = event.getFormattedMessage(); loggedText(formatted); if (incomplete) return;
            // API rejection only from an original captured SDK log event, never from config, version metadata or a fabricated default.
            loggedThrowable(event.getThrowableProxy(), Collections.newSetFromMap(new IdentityHashMap<>()), 0);
            String template = event.getMessage();
            if ("Trying out strategy: {}".equals(template) && formatted.contains("EnvironmentAndSystemPropertyClientProviderStrategy")) transport = "ATTEMPTED";
            if ("DOCKER_HOST {} is not listening".equals(template) || "strategy {} did not pass the test".equals(template)) transport = "UNAVAILABLE";
            if ("Found Docker environment with {}".equals(template)) { transport = "AVAILABLE"; firstInfo = "SUCCEEDED"; }
        }
        private void loggedText(String text) {
            accept(text); if (text == null || incomplete) return;
            var match = API.matcher(text);
            if (match.find()) { found.add(Signal.API_TOO_OLD); clientApi = match.group(1); minimumApi = match.group(2); }
        }
        private void loggedThrowable(ch.qos.logback.classic.spi.IThrowableProxy value, Set<ch.qos.logback.classic.spi.IThrowableProxy> seen, int depth) {
            if (value == null) return;
            if (depth > 16 || seen.size() >= 64 || !seen.add(value)) { incomplete = true; return; }
            loggedText(value.getMessage()); loggedThrowable(value.getCause(), seen, depth + 1);
            var suppressed = value.getSuppressed();
            if (suppressed != null) { if (suppressed.length > 16) { incomplete = true; return; } for (var item : suppressed) loggedThrowable(item, seen, depth + 1); }
        }
        void configured(boolean isApplicable, URI actual, URI expected) {
            applicable = isApplicable ? "YES" : "NO"; configuredEndpoint = actual.equals(expected) ? "MATCH" : "MISMATCH";
            endpointKind = switch (Objects.toString(actual.getScheme(), "")) { case "npipe" -> "NPIPE"; case "unix" -> "UNIX"; case "tcp" -> "TCP"; default -> "OTHER"; };
        }
        Map<String, String> discovery() {
            return Map.of("applicable", applicable, "configuredEndpoint", configuredEndpoint, "selectedStrategy", selectedStrategy,
                    "selectedEndpoint", selectedEndpoint, "endpointKind", endpointKind, "transport", transport, "firstInfo", firstInfo, "ownInfo", ownInfo, "rootClass", rootClass.name());
        }
        void throwable(Throwable failure, PrivacyCanaries.Capture capture) {
            boolean primary = !primarySeen; primarySeen = true;
            var primarySignals = found.clone();
            if (primary) {
                var chain = Collections.newSetFromMap(new IdentityHashMap<Throwable, Boolean>());
                try {
                    for (Throwable current = failure; current != null; current = current.getCause()) {
                        if (chain.size() >= 16 || !chain.add(current)) { incomplete = true; break; }
                        rootClass = current instanceof SocketException ? RootClass.SOCKET : current instanceof IOException ? RootClass.IO
                                : current instanceof BadRequestException ? RootClass.BAD_REQUEST
                                : current instanceof UnauthorizedException ? RootClass.AUTH
                                : current instanceof LinkageError ? RootClass.LINKAGE : current instanceof IllegalStateException ? RootClass.ILLEGAL_STATE : RootClass.OTHER;
                    }
                } catch (Throwable rejected) { incomplete = true; }
            }
            try {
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
                    if (value instanceof SocketException || value instanceof NoSuchFileException) found.add(Signal.SOCKET_FAILURE);
                    var suppressed = value.getSuppressed(); if (suppressed.length > 16) { incomplete = true; return; }
                    if (value.getCause() != null) queue.add(value.getCause()); Collections.addAll(queue, suppressed);
                } catch (Throwable rejected) { incomplete = true; }
            }
            } finally { if (!primary) { found.clear(); found.addAll(primarySignals); } } // Secondary diagnostics never replace primary classification.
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
        require(!signals.found.contains(Signal.API_TOO_OLD)); // Not an observed SDK log event.
        var registry = new PrivacyCanaries(); registry.register(PrivacyCanaries.Kind.BODY, secret);
        PrivacyLogCapture captured;
        var logger = LoggerFactory.getLogger(PROVIDER_LOGGER);
        var classic = (ch.qos.logback.classic.Logger) logger; var level = classic.getLevel();
        try (var scope = new ProviderLogging()) {
            captured = new PrivacyLogCapture(signals::log);
            try (captured) {
                logger.debug("Trying out strategy: {}", "EnvironmentAndSystemPropertyClientProviderStrategy");
                logger.error("client version 1.32 is too old. Minimum supported API version is 1.40. {}", secret);
            }
        }
        require(classic.getLevel() == level && captured.evaluate(registry).state() == PrivacyCanaries.State.LEAK);
        require(signals.transport.equals("ATTEMPTED"));
        var flow = new Signals(); PrivacyLogCapture flowWindow;
        try (var scope = new ProviderLogging()) {
            flowWindow = new PrivacyLogCapture(flow::log);
            try (flowWindow) {
                logger.debug("strategy {} did not pass the test", "EnvironmentAndSystemPropertyClientProviderStrategy"); require(flow.transport.equals("UNAVAILABLE"));
                logger.info("Found Docker environment with {}", "pure fixture"); require(flow.transport.equals("AVAILABLE") && flow.firstInfo.equals("SUCCEEDED"));
            }
        }
        require(flowWindow.evaluate(registry).state() == PrivacyCanaries.State.CLEAN && classic.getLevel() == level);
        for (int field = 0; field < 3; field++) {
            var checked = new Signals(); PrivacyLogCapture window;
            try (var scope = new ProviderLogging()) {
                window = new PrivacyLogCapture(checked::log);
                try (window) {
                    if (field == 0) logger.error("SDK failure", new BadRequestException("client version 1.32 is too old. Minimum supported API version is 1.40. " + secret));
                    if (field == 1) logger.atError().addKeyValue("fixture", secret).log("Unknown provider event");
                    if (field == 2) LoggerFactory.getLogger("com.Guimero.GestionTotal.probe-control").error("client version 1.32 is too old. Minimum supported API version is 1.40. {}", secret);
                }
            }
            require(window.evaluate(registry).state() == PrivacyCanaries.State.LEAK && checked.found.contains(Signal.API_TOO_OLD) == (field == 0));
            require(!new ObjectMapper().writeValueAsString(checked.discovery()).contains(secret));
        }
        signals.throwable(new IllegalStateException("Could not find a valid Docker environment " + secret), null);
        require(signals.cause() == Signal.API_TOO_OLD && signals.found.contains(Signal.DOCKER_ENV_NOT_FOUND) && !signals.incomplete);
        var hostile = new Signals(); hostile.accept("x".repeat(1024 * 1024 + 1)); require(hostile.incomplete);
        require(!endpointOnlyLoader(PrivacyDockerReadProbe.class.getClassLoader()).getResources(SERVICE).hasMoreElements());
        var unknown = new Signals(); unknown.throwable(new IllegalStateException(secret), null); require(unknown.cause() == Signal.UNCLASSIFIED);
        var closes = new AtomicInteger();
        var global = new Lease(Ownership.GLOBAL_FACTORY_NONOWNED, () -> { closes.incrementAndGet(); throw new IllegalStateException(secret); });
        global.finish(); global.finish(); require(closes.get() == 0 && !global.closed() && global.state == CloseState.NOT_OWNED_NOT_CLOSED);
        var privateClient = new Lease(Ownership.PRIVATE_OWNED, () -> closes.incrementAndGet()); privateClient.finish(); privateClient.finish(); require(privateClient.closed() && closes.get() == 1);
        var failure = new IOException(secret); var failures = new AtomicInteger();
        var broken = new Lease(Ownership.PRIVATE_OWNED, () -> { failures.incrementAndGet(); throw failure; });
        require(PrivacyCase.expect(IOException.class, broken::finish) == failure && !broken.closed() && broken.state == CloseState.FAILED);
        PrivacyCase.expect(AssertionError.class, broken::finish); require(failures.get() == 1);
        var primary = new Signals(); var original = new IllegalStateException(secret); original.addSuppressed(new IOException(secret));
        primary.throwable(original, null); primary.throwable(new SocketException("Status 401 " + secret), null);
        require(primary.rootClass == RootClass.ILLEGAL_STATE && primary.cause() == Signal.UNCLASSIFIED);
        var auth = new Signals(); auth.accept("Status 401 " + secret); require(auth.cause() == Signal.AUTH_REJECTED);
        var socket = new Signals(); socket.throwable(new SocketException(secret), null); require(socket.cause() == Signal.SOCKET_FAILURE && socket.rootClass == RootClass.SOCKET);
        unknown.configured(false, URI.create("tcp://user:private@foreign:1234/private"), URI.create("npipe:////./pipe/dockerDesktopLinuxEngine"));
        String projection = new ObjectMapper().writeValueAsString(unknown.discovery()); require(!projection.contains("private") && !projection.contains("foreign") && unknown.configuredEndpoint.equals("MISMATCH"));
        var expected = URI.create("npipe:////./pipe/dockerDesktopLinuxEngine"); unknown.configured(true, expected, expected);
        require(unknown.applicable.equals("YES") && unknown.configuredEndpoint.equals("MATCH") && unknown.endpointKind.equals("NPIPE"));
        require(!connected(false, true, true, true, true, true, false) && connected(false, true, true, true, true, true, true));
    }
    static boolean connected(boolean failed, boolean safe, boolean guards, boolean obtained, boolean identity, boolean info, boolean version) {
        return !failed && safe && guards && obtained && identity && info && version;
    }
    public static void main(String[] args) {
        PrintStream output = System.out; var signals = new Signals(); var streams = new PrivacyCanaries.Capture(Set.of());
        PrivacyLogCapture logs = null; ProviderLogging logging = null; DockerClient client = null; var loader = Thread.currentThread().getContextClassLoader();
        Lease lease = new Lease(Ownership.NOT_OBTAINED, null);
        Phase phase = Phase.CAPTURE, failedAt = null; boolean capturesSafe = false, daemonVerified = false, guards = false;
        boolean factoryCalled = false, infoCalled = false, versionCalled = false; var providers = new ArrayList<String>();
        String serverApi = "UNKNOWN"; boolean failed = false;
        try {
            streams.installSystemStreams(); logging = new ProviderLogging(); logs = new PrivacyLogCapture(signals::log); require(logs.installed());
            phase = Phase.ADMISSION; QaBoundary.require21(); require(args.length == 1 && args[0].equals("read-only"));
            require("CRM052_DOCKER_READONLY".equals(System.getenv("CRM_QA_PRIVACY_SCOPE")) && System.getProperty("api.version") == null);
            require(System.getenv("DOCKER_API_VERSION") == null && System.getenv("TESTCONTAINERS_RYUK_DISABLED") == null);
            String endpoint = System.getenv("DOCKER_HOST");
            if (!"npipe:////./pipe/dockerDesktopLinuxEngine".equals(endpoint)) { signals.found.add(Signal.HOST_ROUTE_REJECTED); throw new IllegalStateException("PROBE_ADMISSION_REJECTED"); }
            require(Files.isDirectory(Path.of(System.getProperty("user.home"))) && !Files.exists(Path.of(System.getProperty("user.home"), ".testcontainers.properties")));
            phase = Phase.METADATA;
            Path preparedJar = Path.of(URI.create(System.getenv("CRM_QA_TESTCONTAINERS_URL"))).toRealPath();
            require(Path.of(DockerClientFactory.class.getProtectionDomain().getCodeSource().getLocation().toURI()).toRealPath().equals(preparedJar));
            var resources = loader.getResources(SERVICE); int resourceCount = 0;
            while (resources.hasMoreElements()) {
                var resource = resources.nextElement(); require(++resourceCount <= 4 && resource.getProtocol().equals("jar"));
                var connection = (JarURLConnection) resource.openConnection();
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
            var environmentStrategy = new EnvironmentAndSystemPropertyClientProviderStrategy();
            signals.configured(environmentStrategy.isApplicable(), environmentStrategy.getTransportConfig().getDockerHost(), URI.create(endpoint));
            require(signals.configuredEndpoint.equals("MATCH"));
            phase = Phase.GUARDS; noResourceReaper(); Thread.currentThread().setContextClassLoader(endpointOnlyLoader(loader)); guards = true;
            phase = Phase.CLIENT_FACTORY; factoryCalled = true; client = DockerClientFactory.instance().client();
            lease = new Lease(Ownership.GLOBAL_FACTORY_NONOWNED, client);
            phase = Phase.SELECTED_ENDPOINT;
            signals.selectedStrategy = DockerClientFactory.instance().isUsing(EnvironmentAndSystemPropertyClientProviderStrategy.class) ? "ENVIRONMENT" : "OTHER";
            signals.selectedEndpoint = DockerClientFactory.instance().getTransportConfig().getDockerHost().equals(URI.create(endpoint)) ? "MATCH" : "MISMATCH";
            require(signals.selectedStrategy.equals("ENVIRONMENT") && signals.selectedEndpoint.equals("MATCH"));
            phase = Phase.DAEMON_INFO; infoCalled = true; signals.ownInfo = "CALLED";
            try {
                daemonVerified = digest(client.infoCmd().exec().getId()).equals(System.getenv("CRM_QA_DAEMON_SHA256")); require(daemonVerified); signals.ownInfo = "SUCCEEDED";
            } catch (Throwable failure) { signals.ownInfo = "FAILED"; throw failure; }
            phase = Phase.DAEMON_VERSION; versionCalled = true; var api = client.versionCmd().exec().getApiVersion();
            require(api != null && api.matches("1\\.[0-9]{1,3}")); serverApi = api;
        } catch (Throwable failure) {
            failed = true; failedAt = phase; signals.throwable(failure, streams);
        } finally {
            try { lease.finish(); } // Borrowed factory client is never closed, unwrapped or treated as private ownership.
            catch (Throwable failure) { failed = true; if (failedAt == null) failedAt = Phase.CLIENT_CLOSE; signals.throwable(failure, streams); }
            try { if (logs != null) logs.close(); if (logging != null) logging.close(); streams.close(); capturesSafe = logs != null && logs.safeForPublication() && streams.safeForPublication() && !signals.incomplete; }
            catch (Throwable failure) { failed = true; capturesSafe = false; }
            Thread.currentThread().setContextClassLoader(loader);
        }
        var report = new LinkedHashMap<String, Object>(); report.put("schema", 2); report.put("scope", "REAL_DOCKER_CLIENT_READONLY_NOT_HISTORICAL_CAUSE");
        report.put("phase", (failedAt == null ? phase : failedAt).name()); report.put("cause", signals.cause().name());
        report.put("signals", signals.found.stream().map(Enum::name).sorted().toList()); report.put("clientApi", signals.clientApi); report.put("minimumApi", signals.minimumApi); report.put("serverApi", serverApi);
        report.put("factoryCalled", factoryCalled); report.put("infoCalled", infoCalled); report.put("versionCalled", versionCalled); report.put("daemonVerified", daemonVerified);
        report.put("clientClosed", lease.closed()); report.put("ownership", lease.ownership.name()); report.put("clientClose", lease.state.name());
        report.put("discovery", signals.discovery()); report.put("captureSafe", capturesSafe); report.put("readOnlyGuards", guards); report.put("providers", providers);
        boolean success = connected(failed || !signals.found.isEmpty(), capturesSafe, guards, lease.ownership == Ownership.GLOBAL_FACTORY_NONOWNED, daemonVerified, infoCalled, versionCalled);
        report.put("result", success ? "CONNECTED" : "REJECTED");
        try { output.println(new ObjectMapper().writeValueAsString(report)); } catch (Throwable failure) { output.println("{\"schema\":1,\"result\":\"REJECTED\"}"); failed = true; }
        System.exit(success && !failed ? 0 : 1);
    }
}
