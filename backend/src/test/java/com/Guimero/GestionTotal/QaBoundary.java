package com.Guimero.GestionTotal;

import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.MapPropertySource;
import org.springframework.test.context.ContextCustomizer;
import org.springframework.test.context.ContextCustomizerFactory;
import org.springframework.test.context.ContextConfigurationAttributes;
import org.springframework.test.context.MergedContextConfiguration;
import org.testcontainers.containers.MySQLContainer;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/** Test-only boundary: runs before bean instantiation (and therefore before DataSource/JPA). */
public final class QaBoundary implements ContextCustomizerFactory {
    public static final String FIXTURE_PHASE = "backend-default"; // Coordinated Parte2 state; no env/CLI bypass.
    public static final boolean PROCESS_SAFETY_REVIEW_REQUIRED = false; // Only own default H2/process contexts enabled, not acceptance.
    private static final Set<String> OWNED_MYSQL = ConcurrentHashMap.newKeySet();
    private static final Map<ConfigurableApplicationContext, String> OWNED_CONTEXTS = new ConcurrentHashMap<>();
    private static final Set<String> OWNED_CONTAINERS = ConcurrentHashMap.newKeySet();
    private static final java.util.concurrent.atomic.AtomicBoolean WATCHING_STOP = new java.util.concurrent.atomic.AtomicBoolean();
    private static final java.util.concurrent.atomic.AtomicBoolean STOP_REQUESTED = new java.util.concurrent.atomic.AtomicBoolean();
    private static final java.util.concurrent.atomic.AtomicBoolean RUNTIME_REPORTED = new java.util.concurrent.atomic.AtomicBoolean();
    private static QaDirectShutdown.Receiver CONTROL;
    static {
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            STOP_REQUESTED.set(true);
            try { closeOwnedContexts(); } catch (Exception ignored) { System.err.println("WARNING: owned pool close incomplete"); }
        }, "qa-owned-context-close"));
    }
    public static void requireRuntime21() {
        if (Runtime.version().feature() != 21) throw new IllegalStateException("QA requires runtime JDK 21 before tests/DB");
        System.setProperty("spring.dotenv.enabled", "false");
        try {
            Class.forName("me.paulschwarz.springdotenv.DotenvPropertySource", false, QaBoundary.class.getClassLoader());
            throw new IllegalStateException("QA requires spring-dotenv absent from TEST classpath before environment bootstrap");
        } catch (ClassNotFoundException expected) { /* Deliberately excluded only from test/fixture classpaths. */ }
        if (RUNTIME_REPORTED.compareAndSet(false, true)) System.out.println("CRM_QA_RUNTIME run=" + runId() + " java=21 pid=" + ProcessHandle.current().pid());
    }
    public static void requireFixtureEffectsActive() {
        if (PROCESS_SAFETY_REVIEW_REQUIRED) throw new IllegalStateException("P0 safety review required before fixture/app/DB effects");
    }
    public static void require21() { requireRuntime21(); requireFixtureEffectsActive(); }
    public static void requireFixtureLayer(String layer) {
        requireFixtureEffectsActive();
        if (!Set.of("default", "negative", "process").contains(layer)) throw new IllegalStateException("Fixture layer held in backend-default phase");
    }
    public static synchronized boolean bindControl() throws Exception {
        require21();
        if (CONTROL != null) return !STOP_REQUESTED.get();
        String file = System.getenv("CRM_QA_STOP_FILE");
        if (file == null) return true; // Direct local Maven without a controller has no cancellation channel.
        CONTROL = QaDirectShutdown.Receiver.open(java.nio.file.Path.of(file), runId(), System.getenv("CRM_QA_CONTROL_RESOURCE"), System.getenv("CRM_QA_CONTROL_HASH"));
        System.out.println(CONTROL.ack("BOUND"));
        if (CONTROL.stopped()) { STOP_REQUESTED.set(true); finishControl(); return false; }
        if (!CONTROL.bootstrapAllowed()) throw new IllegalStateException("Partial control frame before bootstrap");
        if (WATCHING_STOP.compareAndSet(false, true)) {
            Thread watcher = new Thread(() -> {
                while (!STOP_REQUESTED.get()) {
                    try {
                        QaDirectShutdown.Receiver receiver;
                        synchronized (QaBoundary.class) { receiver = CONTROL; }
                        if (receiver == null) return;
                        if (receiver.stopped()) {
                            STOP_REQUESTED.set(true);
                            closeOwnedContexts(); finishControl();
                            System.exit(130); // This bound receiver closes its own contexts, never another PID.
                        }
                        Thread.sleep(200);
                    } catch (Exception failure) { System.err.println("WARNING: bound control/close incomplete; no CLOSED acknowledgement"); return; }
                }
            }, "qa-bound-control");
            watcher.setDaemon(true); watcher.start();
        }
        return true;
    }
    public static synchronized void finishControl() throws Exception {
        if (CONTROL == null) return;
        if (!OWNED_CONTEXTS.isEmpty()) throw new IllegalStateException("Cannot acknowledge control closure with contexts remaining");
        System.out.println(CONTROL.ack("CLOSED"));
        CONTROL.close(); CONTROL = null;
    }
    public static String runId() {
        String run = System.getenv("CRM_QA_RUN_ID");
        return run != null && run.matches("[a-zA-Z0-9-]{1,100}") ? run : "direct-local";
    }
    public static MySQLContainer<?> mysql(String schema) {
        requireFixtureLayer("mysql-it"); // Before daemon/container effects.
        require21();
        validateDockerEndpoint(org.testcontainers.shaded.com.github.dockerjava.core.DefaultDockerClientConfig.createDefaultConfigBuilder().build().getDockerHost().toString());
        System.out.println("CRM_QA_RESOURCE_INTENT run=" + runId() + " pid=" + ProcessHandle.current().pid() + " kind=MySQL");
        return new OwnedMysql().withDatabaseName(schema)
                .withUsername("ddos_qa").withPassword("synthetic-ddos-qa-password")
                .withLabel("crm.qa.run", runId()).withReuse(false);
    }
    private static final class OwnedMysql extends MySQLContainer<OwnedMysql> {
        OwnedMysql() { super("mysql:8.0.36"); }
        @Override protected void containerIsCreated(String id) {
            super.containerIsCreated(id);
            OWNED_CONTAINERS.add(id);
            System.out.println("CRM_QA_RESOURCE run=" + runId() + " pid=" + ProcessHandle.current().pid() + " kind=MySQL container=" + id);
        }
        @Override protected void containerIsStopped(com.github.dockerjava.api.command.InspectContainerResponse info) {
            super.containerIsStopped(info);
            System.out.println("CRM_QA_CONTAINER_STOPPED run=" + runId() + " pid=" + ProcessHandle.current().pid() + " container=" + info.getId() + " phase=stopped");
        }
    }
    static void validateDockerEndpoint(String endpoint) {
        if (endpoint == null) return; // Direct local Maven defaults; runner always supplies a validated endpoint.
        if (!endpoint.matches("npipe:/{2,4}\\./pipe/[A-Za-z0-9_.-]+")
                && !endpoint.matches("unix:///[^\\r\\n?#%]+")
                && !endpoint.matches("tcp://(127\\.0\\.0\\.1|localhost|\\[::1\\]):[1-9][0-9]{0,4}")) {
            throw new IllegalStateException("QA rejected non-local Docker endpoint before container/JDBC");
        }
    }
    static void validateMysqlDescriptor(String url, String host, int port, String schema, String containerId, String expectedHost) {
        try {
            if (containerId == null || !containerId.matches("[a-f0-9]{64}") || expectedHost == null || !host.equals(expectedHost)) {
                throw new IllegalStateException("QA rejected MySQL host/ID binding BEFORE JDBC");
            }
            var uri = java.net.URI.create(url.substring("jdbc:".length()));
            if (!"mysql".equals(uri.getScheme()) || !host.equals(uri.getHost()) || uri.getPort() != port || !uri.getPath().equals("/" + schema)
                    || uri.getUserInfo() != null || uri.getFragment() != null) {
                throw new IllegalStateException("QA rejected MySQL mapped-port/schema binding BEFORE JDBC");
            }
            if (uri.getQuery() != null) {
                var parameters = List.of(uri.getQuery().split("&"));
                if (new HashSet<>(parameters).size() != parameters.size() || parameters.stream()
                        .anyMatch(parameter -> !Set.of("useSSL=false", "allowPublicKeyRetrieval=true").contains(parameter))) {
                    throw new IllegalStateException("QA rejected external MySQL URL parameters BEFORE JDBC");
                }
            }
        } catch (IllegalArgumentException error) { throw new IllegalStateException("QA rejected malformed MySQL descriptor BEFORE JDBC"); }
    }
    public static String mysqlUrl(MySQLContainer<?> mysql) {
        require21();
        String url = mysql.getJdbcUrl();
        String host = mysql.getHost();
        String expectedHost = System.getenv("CRM_QA_DOCKER_ROUTE_HOST");
        if (expectedHost == null && Set.of("localhost", "127.0.0.1", "::1").contains(host)) expectedHost = host;
        validateMysqlDescriptor(url, host, mysql.getMappedPort(3306), mysql.getDatabaseName(), mysql.getContainerId(), expectedHost);
        var info = mysql.getDockerClient().inspectContainerCmd(mysql.getContainerId()).exec();
        String expectedDaemon = System.getenv("CRM_QA_DOCKER_ID");
        if (!OWNED_CONTAINERS.contains(mysql.getContainerId()) || !runId().equals(info.getConfig().getLabels().get("crm.qa.run"))
                || (expectedDaemon != null && !expectedDaemon.equals(mysql.getDockerClient().infoCmd().exec().getId()))) {
            throw new IllegalStateException("QA rejected daemon/container ownership BEFORE JDBC");
        }
        var mapped = info.getNetworkSettings().getPorts().getBindings().get(com.github.dockerjava.api.model.ExposedPort.tcp(3306));
        if (mapped == null || Arrays.stream(mapped).noneMatch(binding -> binding.getHostPortSpec().equals(Integer.toString(mysql.getMappedPort(3306))))) {
            throw new IllegalStateException("QA rejected container port ownership BEFORE JDBC");
        }
        if (!OWNED_MYSQL.contains(url)) {
            try (var connection = java.sql.DriverManager.getConnection(url, mysql.getUsername(), mysql.getPassword())) {
                if (!connection.getMetaData().getDatabaseProductVersion().startsWith("8.0.36")) {
                    throw new IllegalStateException("Owned MySQL version is not 8.0.36");
                }
            } catch (java.sql.SQLException error) { throw new IllegalStateException("Owned MySQL metadata check failed", error); }
            OWNED_MYSQL.add(url);
            System.out.println("CRM_QA_DB run=" + runId() + " type=MySQL version=8.0.36 port=" + mysql.getMappedPort(3306)
                    + " container=" + mysql.getContainerId());
        }
        return url;
    }
    @Override public ContextCustomizer createContextCustomizer(Class<?> testClass, List<ContextConfigurationAttributes> attributes) {
        require21();
        return new BoundaryCustomizer();
    }
    private record BoundaryCustomizer() implements ContextCustomizer {
        @Override public void customizeContext(ConfigurableApplicationContext context, MergedContextConfiguration configuration) {
            install(context, "default");
        }
    }
    public static void install(ConfigurableApplicationContext context, String layer) {
        requireFixtureLayer(layer); // Before context registration/refresh or any datasource.
        require21();
        if (STOP_REQUESTED.get()) throw new IllegalStateException("QA cancelled before new context startup");
        watchStop(context); // Register BEFORE refresh/bean creation, not at ContextRefreshedEvent.
        // Test mail beans are mocks/no-op. Port zero prevents accidentally using an unrelated loopback SMTP service.
        context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("qa-mail-boundary", Map.of(
                "spring.mail.host", "127.0.0.1", "spring.mail.port", "0", "management.health.mail.enabled", "false")));
        context.addBeanFactoryPostProcessor(factory -> {
            if (STOP_REQUESTED.get()) throw new IllegalStateException("QA cancelled before bean creation");
            var env = context.getEnvironment();
            String url = env.getProperty("spring.datasource.url", "");
            boolean h2 = url.matches("jdbc:h2:mem:gestiontotal-(test|ddos-qa|http-acceptance|process-qa|ddos-e2e);MODE=MySQL;DB_CLOSE_DELAY=-1");
            if (!(h2 || OWNED_MYSQL.contains(url))) throw new IllegalStateException("QA rejected unowned datasource BEFORE DataSource/JPA");
            if (!"create-drop".equals(env.getProperty("spring.jpa.hibernate.ddl-auto"))) throw new IllegalStateException("QA requires disposable create-drop schema");
            if (!"false".equals(System.getProperty("spring.dotenv.enabled"))) throw new IllegalStateException("dotenv must be disabled early");
            var profiles = Set.of(env.getActiveProfiles());
            if (!profiles.isEmpty() && !profiles.equals(Set.of("ddos-e2e")) && !profiles.equals(Set.of("ddos-process-qa"))) {
                throw new IllegalStateException("QA rejected external profiles");
            }
            System.out.println("CRM_QA_BOUNDARY run=" + runId() + " pid=" + ProcessHandle.current().pid()
                    + " java=21 layer=" + (h2 ? layer : "mysql-it") + " db=" + (h2 ? "H2-memory" : "MySQL-owned") + " mail=mock-noop-loopback-owned");
        });
    }
    public static void watchStop(ConfigurableApplicationContext context) {
        if (PROCESS_SAFETY_REVIEW_REQUIRED) throw new IllegalStateException("P0 context watcher held before initialization");
        String identity = OWNED_CONTEXTS.computeIfAbsent(context, ignored -> UUID.randomUUID().toString());
        System.out.println("CRM_QA_CONTEXT run=" + runId() + " pid=" + ProcessHandle.current().pid() + " context=" + identity + " phase=registered");
    }
    public static void contextClosed(ConfigurableApplicationContext context) {
        if (context.isActive()) throw new IllegalStateException("Pool close marker requires completed context.close");
        String identity = OWNED_CONTEXTS.remove(context);
        if (identity != null) System.out.println("CRM_QA_CLOSED run=" + runId() + " pid=" + ProcessHandle.current().pid() + " context=" + identity + " pools=closed");
    }
    public static void containerPoolsClosed(String id) {
        System.out.println("CRM_QA_CONTAINER_CLOSED run=" + runId() + " pid=" + ProcessHandle.current().pid() + " container=" + id + " pools=closed");
    }
    public static void closeOwnedContexts() throws Exception {
        if (OWNED_CONTEXTS.isEmpty() && OWNED_CONTAINERS.isEmpty()) return; // Pure JUnit session: no app effects, even during fixture hold.
        if (PROCESS_SAFETY_REVIEW_REQUIRED) throw new IllegalStateException("P0 context close held; no close/exit effects");
        Exception failure = null;
        for (var context : List.copyOf(OWNED_CONTEXTS.keySet())) {
            try { context.close(); contextClosed(context); }
            catch (Exception error) { if (failure == null) failure = error; else failure.addSuppressed(error); }
        }
        if (failure != null) throw failure;
        for (String id : OWNED_CONTAINERS) containerPoolsClosed(id);
    }
    static boolean registeredContext(ConfigurableApplicationContext context) { return OWNED_CONTEXTS.containsKey(context); }
}
