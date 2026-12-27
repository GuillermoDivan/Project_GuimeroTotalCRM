package com.Guimero.GestionTotal;

import com.github.dockerjava.api.command.InspectContainerResponse;
import com.github.dockerjava.api.model.ExposedPort;
import com.github.dockerjava.api.model.PortBinding;
import com.github.dockerjava.api.model.Ports;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.persistence.EntityManagerFactory;
import jakarta.servlet.Filter;
import jakarta.servlet.MultipartConfigElement;
import jakarta.servlet.http.HttpServletRequest;
import java.io.PrintStream;
import java.net.URI;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Duration;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;
import javax.sql.DataSource;
import org.apache.catalina.connector.Connector;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcBuilderCustomizer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.Ordered;
import org.springframework.core.env.Environment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.test.context.ContextConfigurationAttributes;
import org.springframework.test.context.ContextCustomizer;
import org.springframework.test.context.ContextCustomizerFactory;
import org.springframework.test.context.MergedContextConfiguration;
import org.springframework.test.web.servlet.setup.ConfigurableMockMvcBuilder;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.shaded.com.github.dockerjava.core.DefaultDockerClientConfig;

/** Test-only boundary: runs before bean instantiation (and therefore before DataSource/JPA). */
public final class QaBoundary implements ContextCustomizerFactory {
    public static final String FIXTURE_PHASE = "browser-validation";
    public static final boolean PROCESS_SAFETY_REVIEW_REQUIRED = false;
    private static final Set<String> OWNED_MYSQL = ConcurrentHashMap.newKeySet();
    private static final Map<ConfigurableApplicationContext, String> OWNED_CONTEXTS = new ConcurrentHashMap<>();
    private static final Set<String> OWNED_CONTAINERS = ConcurrentHashMap.newKeySet();
    private static final AtomicBoolean WATCHING_STOP = new AtomicBoolean();
    private static final AtomicBoolean STOP_REQUESTED = new AtomicBoolean();
    private static final AtomicBoolean RUNTIME_REPORTED = new AtomicBoolean();
    private static QaDirectShutdown.Receiver CONTROL;
    private static final BusinessFixtureOutput.BoundarySink BUSINESS_OUTPUT = BusinessFixtureOutput.bindBoundarySink();
    private static final PrintStream PROTOCOL = BUSINESS_OUTPUT == null ? System.out : null;
    private static void protocol(BusinessFixtureOutput.Notice notice, Supplier<String> legacy) {
        if (BUSINESS_OUTPUT != null) BUSINESS_OUTPUT.notice(notice);
        else PROTOCOL.println(legacy.get());
    }
    private static PrivacyRuntime PRIVACY;
    interface PrivacyClose { void close() throws Exception; }
    private static PrivacyClose PRIVACY_CLOSE;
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
        if (RUNTIME_REPORTED.compareAndSet(false, true)) protocol(BusinessFixtureOutput.Notice.RUNTIME_OBSERVED,
                () -> "CRM_QA_RUNTIME run=" + runId() + " java=21 pid=" + ProcessHandle.current().pid());
    }
    public static void requireFixtureEffectsActive() {
        if (PROCESS_SAFETY_REVIEW_REQUIRED) throw new IllegalStateException("P0 safety review required before fixture/app/DB effects");
    }
    public static void require21() { requireRuntime21(); requireFixtureEffectsActive(); }
    public static void requireFixtureLayer(String layer) {
        requireFixtureEffectsActive();
        if (BUSINESS_OUTPUT != null) throw new IllegalStateException("BUSINESS_RUNTIME_NOT_READY");
        if ("browser-h2".equals(layer)) {
            // The dedicated launcher calls this gate before binding and again in its Spring initializer.
            boolean launcher = StackWalker.getInstance(StackWalker.Option.RETAIN_CLASS_REFERENCE).walk(frames ->
                    frames.anyMatch(frame -> frame.getDeclaringClass() == RateLimitE2EServer.class && frame.getMethodName().equals("main")));
            if (!launcher || System.getenv("CRM_QA_STOP_FILE") == null || "direct-local".equals(runId()))
                throw new IllegalStateException("Browser H2 requires the controlled launcher");
            return;
        }
        if (!Set.of("default", "negative", "process").contains(layer)) throw new IllegalStateException("Fixture layer held");
    }
    static void validateBrowserH2(Environment env) {
        if (!Set.of(env.getActiveProfiles()).equals(Set.of("ddos-e2e"))
                || !"jdbc:h2:mem:gestiontotal-ddos-e2e;MODE=MySQL;DB_CLOSE_DELAY=-1".equals(env.getProperty("spring.datasource.url"))
                || !"127.0.0.1".equals(env.getProperty("server.address"))
                || !"8080".equals(env.getProperty("server.port"))
                || env.containsProperty("management.server.port")
                || !"http://127.0.0.1:4200".equals(env.getProperty("security.cors.allowed-origin"))) {
            throw new IllegalStateException("Unexpected browser H2 launch settings");
        }
    }
    public static synchronized boolean bindControl() throws Exception {
        require21();
        // Output binding is not a control/session/resource capability. No direct-local fallback054.
        if (BUSINESS_OUTPUT != null) throw new IllegalStateException("BUSINESS_RUNTIME_NOT_READY");
        if (CONTROL != null) return !STOP_REQUESTED.get();
        String file = System.getenv("CRM_QA_STOP_FILE");
        if (file == null) return true; // Direct local Maven without a controller has no cancellation channel.
        CONTROL = QaDirectShutdown.Receiver.open(Path.of(file), runId(), System.getenv("CRM_QA_CONTROL_RESOURCE"), System.getenv("CRM_QA_CONTROL_HASH"));
        protocol(BusinessFixtureOutput.Notice.CONTROL_BOUND, () -> CONTROL.ack("BOUND"));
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
        if (PRIVACY != null && !PRIVACY.resourcesClosed) throw new IllegalStateException("Privacy resources not closed before control acknowledgement");
        protocol(BusinessFixtureOutput.Notice.CONTROL_CLOSED, () -> CONTROL.ack("CLOSED"));
        CONTROL.close(); CONTROL = null;
    }
    public static String runId() {
        String run = System.getenv("CRM_QA_RUN_ID");
        return run != null && run.matches("[a-zA-Z0-9-]{1,100}") ? run : "direct-local";
    }
    public static MySQLContainer<?> mysql(String schema) {
        requireFixtureLayer("mysql-it"); // Before daemon/container effects.
        require21();
        validateDockerEndpoint(DefaultDockerClientConfig.createDefaultConfigBuilder().build().getDockerHost().toString());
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
        @Override protected void containerIsStopped(InspectContainerResponse info) {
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
            var uri = URI.create(url.substring("jdbc:".length()));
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
        var mapped = info.getNetworkSettings().getPorts().getBindings().get(ExposedPort.tcp(3306));
        if (mapped == null || Arrays.stream(mapped).noneMatch(binding -> binding.getHostPortSpec().equals(Integer.toString(mysql.getMappedPort(3306))))) {
            throw new IllegalStateException("QA rejected container port ownership BEFORE JDBC");
        }
        if (!OWNED_MYSQL.contains(url)) {
            try (var connection = DriverManager.getConnection(url, mysql.getUsername(), mysql.getPassword())) {
                if (!connection.getMetaData().getDatabaseProductVersion().startsWith("8.0.36")) {
                    throw new IllegalStateException("Owned MySQL version is not 8.0.36");
                }
            } catch (SQLException error) { throw new IllegalStateException("Owned MySQL metadata check failed", error); }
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
        if ("browser-h2".equals(layer)) {
            synchronized (QaBoundary.class) {
                if (CONTROL == null || PRIVACY != null) throw new IllegalStateException("Missing dedicated browser control");
            }
            validateBrowserH2(context.getEnvironment());
        }
        if (STOP_REQUESTED.get()) throw new IllegalStateException("QA cancelled before new context startup");
        watchStop(context); // Register BEFORE refresh/bean creation, not at ContextRefreshedEvent.
        if (!context.getBeanFactory().containsSingleton("qaMockMvcParserBinding"))
            context.getBeanFactory().registerSingleton("qaMockMvcParserBinding", new MockMvcParserBinding());
        // Test mail beans are mocks/no-op. Port zero prevents accidentally using an unrelated loopback SMTP service.
        context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("qa-mail-boundary", Map.of(
                "spring.mail.host", "127.0.0.1", "spring.mail.port", "0", "management.health.mail.enabled", "false")));
        context.addBeanFactoryPostProcessor(factory -> {
            if (STOP_REQUESTED.get()) throw new IllegalStateException("QA cancelled before bean creation");
            var env = context.getEnvironment();
            if ("browser-h2".equals(layer)) validateBrowserH2(env);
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
    /** MockMvc has no Catalina pipeline. Bind the same test connector defaults explicitly,
     * before the product filters, without inventing a fallback for real Servlet requests. */
    private static final class MockMvcParserBinding implements MockMvcBuilderCustomizer,
            Ordered {
        @Override public int getOrder() { return HIGHEST_PRECEDENCE; }
        @Override public void customize(ConfigurableMockMvcBuilder<?> builder) {
            var settings = com.Guimero.GestionTotal.Security.HttpPerimeter.ReplayParserSettings.from(
                    new Connector(), new MultipartConfigElement("", 1048576, 10485760, 0));
            builder.addFilters((Filter) (request, response, chain) -> {
                settings.attach((HttpServletRequest) request);
                chain.doFilter(request, response);
            });
        }
    }
    public static void watchStop(ConfigurableApplicationContext context) {
        if (PROCESS_SAFETY_REVIEW_REQUIRED) throw new IllegalStateException("P0 context watcher held before initialization");
        String identity = OWNED_CONTEXTS.computeIfAbsent(context, ignored -> UUID.randomUUID().toString());
        protocol(BusinessFixtureOutput.Notice.CONTEXT_REGISTERED,
                () -> "CRM_QA_CONTEXT run=" + runId() + " pid=" + ProcessHandle.current().pid() + " context=" + identity + " phase=registered");
    }
    public static void contextClosed(ConfigurableApplicationContext context) {
        if (context.isActive()) throw new IllegalStateException("Pool close marker requires completed context.close");
        String identity = OWNED_CONTEXTS.remove(context);
        if (identity != null) protocol(BusinessFixtureOutput.Notice.CONTEXT_CLOSED,
                () -> "CRM_QA_CLOSED run=" + runId() + " pid=" + ProcessHandle.current().pid() + " context=" + identity + " pools=closed");
    }
    public static void containerPoolsClosed(String id) {
        protocol(BusinessFixtureOutput.Notice.CONTAINER_POOLS_CLOSED,
                () -> "CRM_QA_CONTAINER_CLOSED run=" + runId() + " pid=" + ProcessHandle.current().pid() + " container=" + id + " pools=closed");
    }
    public static void closeOwnedContexts() throws Exception {
        if (BusinessFixtureSession.present()) { BusinessFixtureSession.current().closeResources(); return; }
        if (PRIVACY_CLOSE != null) { PRIVACY_CLOSE.close(); return; }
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

    /** Private-constructor capability: not minted by a free profile/flag or the legacy mysql-it admission. */
    static final class PrivacyRuntime {
        final String run = runId(), schema = "crm052_" + UUID.randomUUID().toString().replace("-", "").substring(0, 24);
        final String daemon, image, endpoint, session;
        final String dbUser = "privacy_user", dbPassword = UUID.randomUUID().toString();
        private PrivacyRuntimePolicy.Identity identity;
        private String jdbcUrl, sqlUuid;
        private HikariDataSource pool;
        private EntityManagerFactory jpa;
        private MySQLContainer<?> resource;
        private boolean resourcesClosed;
        private PrivacyRuntime(String daemon, String image, String endpoint, String session) {
            this.daemon = daemon; this.image = image; this.endpoint = endpoint; this.session = session;
        }
        void active() throws Exception {
            PrivacyRuntimePolicy.require(this == PRIVACY && !resourcesClosed);
            PrivacyRuntimePolicy.control(CONTROL != null, STOP_REQUESTED.get(), CONTROL != null && CONTROL.bootstrapAllowed());
        }
        MySQLContainer<?> mysql() throws Exception {
            active(); PrivacyRuntimePolicy.require(resource == null);
            protocol(BusinessFixtureOutput.Notice.SESSION_INTENT,
                    () -> "CRM_QA_SESSION run=" + run + " pid=" + ProcessHandle.current().pid() + " session=" + session + " phase=INTENT");
            protocol(BusinessFixtureOutput.Notice.RESOURCE_INTENT,
                    () -> "CRM_QA_RESOURCE_INTENT run=" + run + " pid=" + ProcessHandle.current().pid() + " kind=MySQL");
            resource = new PrivacyMysql(this).withDatabaseName(schema).withUsername(dbUser).withPassword(dbPassword)
                    .withLabel("crm.qa.run", run).withLabel("crm.qa.privacy", "CRM-052").withReuse(false).withStartupAttempts(1)
                    .withImagePullPolicy(ignored -> false)
                    .withCreateContainerCmdModifier(command -> command.getHostConfig().withPortBindings(
                            new PortBinding(Ports.Binding.bindIp("127.0.0.1"),
                                    ExposedPort.tcp(3306))));
            return resource;
        }
        String bind(MySQLContainer<?> mysql, PrivacyRuntimeDiagnostics diagnostics) throws Exception {
            active(); PrivacyRuntimePolicy.require(mysql == resource && resource != null);
            var info = mysql.getDockerClient().inspectContainerCmd(mysql.getContainerId()).exec();
            PrivacyRuntimePolicy.require(OWNED_CONTAINERS.contains(info.getId()) && image.equals(info.getImageId())
                    && daemon.equals(mysql.getDockerClient().infoCmd().exec().getId()) && "mysql:8.0.36".equals(mysql.getDockerImageName()));
            var ports = info.getNetworkSettings().getPorts().getBindings().get(ExposedPort.tcp(3306));
            PrivacyRuntimePolicy.require(ports != null && ports.length == 1 && "127.0.0.1".equals(ports[0].getHostIp()));
            int port = Integer.parseInt(ports[0].getHostPortSpec());
            var mounts = info.getMounts().stream().map(mount -> {
                PrivacyRuntimePolicy.require(mount.getName() != null && mount.getName().matches("[a-f0-9]{64}")
                        && "local".equals(mount.getDriver()) && Boolean.TRUE.equals(mount.getRW())
                        && mount.getDestination() != null && "/var/lib/mysql".equals(mount.getDestination().getPath()));
                return "volume:" + mount.getName() + ":" + mount.getDestination().getPath();
            }).sorted().toList();
            var expected = new PrivacyRuntimePolicy.Identity(run, daemon, image, mysql.getContainerId(), session, "127.0.0.1", port, schema,
                    Map.of("crm.qa.run", run, "crm.qa.privacy", "CRM-052", "org.testcontainers.sessionId", session), mounts);
            var observed = new PrivacyRuntimePolicy.Identity(run, mysql.getDockerClient().infoCmd().exec().getId(), info.getImageId(), info.getId(),
                    info.getConfig().getLabels().get("org.testcontainers.sessionId"), mysql.getHost(), mysql.getMappedPort(3306), mysql.getDatabaseName(),
                    Map.of("crm.qa.run", Objects.toString(info.getConfig().getLabels().get("crm.qa.run"), ""),
                            "crm.qa.privacy", Objects.toString(info.getConfig().getLabels().get("crm.qa.privacy"), ""),
                            "org.testcontainers.sessionId", Objects.toString(info.getConfig().getLabels().get("org.testcontainers.sessionId"), "")), mounts);
            PrivacyRuntimePolicy.identity(expected, observed);
            protocol(BusinessFixtureOutput.Notice.RESOURCE_OBSERVED,
                    () -> "CRM_QA_RESOURCE run=" + run + " pid=" + ProcessHandle.current().pid() + " kind=MySQL container=" + info.getId());
            String url = PrivacyRuntimePolicy.url(expected);
            validateMysqlDescriptor(url, "127.0.0.1", port, schema, info.getId(), "127.0.0.1");
            var properties = new Properties(); properties.setProperty("user", dbUser); properties.setProperty("password", dbPassword);
            properties.setProperty("connectTimeout", "5000"); properties.setProperty("socketTimeout", "5000");
            // First application JDBC connection. Default Testcontainers JDBC readiness/init was disabled below.
            sqlUuid = diagnostics.step(PrivacyRuntimeDiagnostics.Stage.SQL_IDENTITY,
                    () -> PrivacyRuntimePolicy.firstConnection(expected, observed, () -> DriverManager.getConnection(url, properties)));
            identity = expected; jdbcUrl = url; OWNED_MYSQL.add(url);
            protocol(BusinessFixtureOutput.Notice.SQL_IDENTITY_OBSERVED,
                    () -> "CRM_QA_SQL_IDENTITY run=" + run + " container=" + info.getId() + " schema=" + schema + " uuid=" + sqlUuid + " version=8.0.36");
            protocol(BusinessFixtureOutput.Notice.DATABASE_OBSERVED,
                    () -> "CRM_QA_DB run=" + run + " type=MySQL version=8.0.36 port=" + port + " container=" + info.getId());
            return url;
        }
        String url() { PrivacyRuntimePolicy.require(identity != null && sqlUuid != null); return jdbcUrl; }
        void install(ConfigurableApplicationContext context, Map<String, Object> properties, LoopbackSmtpFixture smtp,
                     JavaMailSenderImpl sender) throws Exception {
            active(); PrivacyRuntimePolicy.require(identity != null && sqlUuid != null && OWNED_MYSQL.contains(jdbcUrl));
            watchStop(context); PrivacyRuntimePolicy.overlay(context.getEnvironment(), properties);
            context.addBeanFactoryPostProcessor(factory -> {
                try {
                    active(); smtp.requirePrivacySender(sender);
                    PrivacyRuntimePolicy.properties(context.getEnvironment(), jdbcUrl, dbUser, dbPassword, sender.getPort(), sender.getUsername(), sender.getPassword());
                    protocol(BusinessFixtureOutput.Notice.BOUNDARY_OBSERVED,
                            () -> "CRM_QA_BOUNDARY run=" + run + " pid=" + ProcessHandle.current().pid() + " java=21 layer=privacy-runtime db=MySQL-owned mail=smtp-loopback-owned");
                } catch (Exception failure) { throw new IllegalStateException("PRIVACY_BEAN_ADMISSION_REJECTED"); }
            });
            context.getBeanFactory().addBeanPostProcessor(new BeanPostProcessor() {
                @Override public Object postProcessBeforeInitialization(Object bean, String name) {
                    if (bean instanceof JavaMailSender) {
                        PrivacyRuntimePolicy.require(bean == sender); smtp.requirePrivacySender(sender);
                    }
                    return bean;
                }
                @Override public Object postProcessAfterInitialization(Object bean, String name) {
                    if (bean instanceof DataSource) {
                        PrivacyRuntimePolicy.require(bean instanceof HikariDataSource);
                        var owned = (HikariDataSource) bean;
                        PrivacyRuntimePolicy.require(jdbcUrl.equals(owned.getJdbcUrl()) && dbUser.equals(owned.getUsername()) && dbPassword.equals(owned.getPassword()));
                        pool = owned;
                    }
                    if (bean instanceof EntityManagerFactory factory) jpa = factory;
                    return bean;
                }
            });
        }
        boolean poolsClosed() { return (pool == null || pool.isClosed()) && (jpa == null || !jpa.isOpen()); }
        void beansReady(ConfigurableApplicationContext context) {
            PrivacyRuntimePolicy.require(pool != null && jpa != null && context.getBean(DataSource.class) == pool
                    && context.getBean(EntityManagerFactory.class) == jpa);
        }
        void resourcesClosed() {
            PrivacyRuntimePolicy.require(poolsClosed() && OWNED_CONTEXTS.isEmpty() && OWNED_CONTAINERS.isEmpty());
            resourcesClosed = true; if (jdbcUrl != null) OWNED_MYSQL.remove(jdbcUrl);
        }
    }
    static synchronized PrivacyRuntime admitPrivacyRuntime(PrivacyClose closer) throws Exception {
        require21();
        PrivacyRuntimePolicy.control(CONTROL != null, STOP_REQUESTED.get(), CONTROL != null && CONTROL.bootstrapAllowed());
        PrivacyRuntimePolicy.require(PRIVACY == null && PrivacyRuntimePolicy.SCOPE.equals(System.getenv("CRM_QA_PRIVACY_SCOPE")));
        String endpoint = System.getenv("DOCKER_HOST"), daemon = System.getenv("CRM_QA_DOCKER_ID"), image = System.getenv("CRM_QA_MYSQL_IMAGE_ID");
        PrivacyRuntimePolicy.require(endpoint != null && daemon != null && daemon.matches("[A-Za-z0-9:-]+") && image != null && image.matches("sha256:[a-f0-9]{64}")
                && "127.0.0.1".equals(System.getenv("CRM_QA_DOCKER_ROUTE_HOST")));
        validateDockerEndpoint(endpoint);
        PRIVACY = new PrivacyRuntime(daemon, image, endpoint, DockerClientFactory.SESSION_ID);
        PRIVACY_CLOSE = Objects.requireNonNull(closer); return PRIVACY;
    }
    static void closePrivacyContexts() throws Exception {
        Exception primary = null;
        for (var context : List.copyOf(OWNED_CONTEXTS.keySet())) {
            try {
                context.close();
                PrivacyRuntimePolicy.require(PRIVACY == null || PRIVACY.poolsClosed());
                contextClosed(context);
            } catch (Exception failure) { primary = failure; }
        }
        if (primary != null) throw new IllegalStateException("PRIVACY_POOL_CLOSE_UNVERIFIED");
    }
    private static final class PrivacyMysql extends MySQLContainer<PrivacyMysql> {
        private final PrivacyRuntime capability;
        PrivacyMysql(PrivacyRuntime capability) { super("mysql:8.0.36"); this.capability = capability; }
        @Override protected void waitUntilContainerStarted() {
            // No JDBC readiness: mapped-port/image/daemon binding must precede the first connection.
            Wait.forLogMessage("[\\s\\S]*\\bmysqld(?:\\.exe)?: ready for connections\\.[^\\r\\n]*\\bport: 3306(?:[\\s,;]|$)[\\s\\S]*", 1)
                    .withStartupTimeout(Duration.ofSeconds(120)).waitUntilReady(this);
        }
        @Override protected void containerIsStarted(InspectContainerResponse info) { /* No automatic SQL init scripts. */ }
        @Override protected void containerIsCreated(String id) {
            OWNED_CONTAINERS.add(id);
            protocol(BusinessFixtureOutput.Notice.RESOURCE_OBSERVED,
                    () -> "CRM_QA_RESOURCE run=" + capability.run + " pid=" + ProcessHandle.current().pid() + " kind=MySQL container=" + id);
        }
        @Override protected void containerIsStopped(InspectContainerResponse info) {
            OWNED_CONTAINERS.remove(info.getId());
            protocol(BusinessFixtureOutput.Notice.CONTAINER_STOPPED,
                    () -> "CRM_QA_CONTAINER_STOPPED run=" + capability.run + " pid=" + ProcessHandle.current().pid() + " container=" + info.getId() + " phase=stopped");
        }
    }
}
