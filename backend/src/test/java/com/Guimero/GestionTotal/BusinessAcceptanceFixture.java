package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zaxxer.hikari.HikariDataSource;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.time.Duration;
import java.util.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.jdbc.datasource.AbstractDataSource;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.security.crypto.password.PasswordEncoder;

/** Serial, programmatic real API fixture. Only the ADMIN bootstrap is seeded directly. */
final class BusinessAcceptanceFixture implements AutoCloseable {
    record Account(String username, String email, String password) { }
    record Tokens(String access, String refresh) { }
    private static final ObjectMapper JSON = new ObjectMapper();
    final BusinessFixtureSession owner;
    private BusinessMysql mysql;
    private LoopbackSmtpFixture smtp;
    private JavaMailSenderImpl sender;
    private ServletWebServerApplicationContext context;
    private BoundSource source;
    private HttpClient http;
    private PrivacyLogCapture logs;
    private PerimeterJulCapture jul;
    private Thread captureWorker;
    private volatile boolean workerLogged;
    private jakarta.persistence.EntityManagerFactory jpa;
    private final List<java.util.concurrent.ExecutorService> executors = new ArrayList<>();
    final BusinessClock clock = new BusinessClock();
    private String jwtSecret;
    private int applicationStarts, applicationCloses, physicalCloses, httpPort;
    private boolean applicationClosed;
    private boolean closed;
    private int requests;
    private final PrivacyCanaries.Capture mailDebug = new PrivacyCanaries.Capture(Set.of());
    private final PrintStream debug = new PrintStream(mailDebug.stream(PrivacyCanaries.Sink.MAIL_DEBUG), true, StandardCharsets.UTF_8);
    private String stage = "ADMISSION";
    private int expectedStatus, observedStatus;
    enum FailurePoint { NONE, AFTER_SQL, AFTER_SMTP, AWAIT_BOUND_STOP, SECOND_BOOT, AWAIT_RESTART_STOP }
    private final FailurePoint failurePoint;

    private BusinessAcceptanceFixture(BusinessFixtureSession owner, FailurePoint failurePoint) { this.owner = owner; this.failurePoint = failurePoint; }
    static BusinessAcceptanceFixture open() throws Exception {
        return open(FailurePoint.NONE);
    }
    static BusinessAcceptanceFixture open(FailurePoint failurePoint) throws Exception {
        var fixture = new BusinessAcceptanceFixture(BusinessFixtureSession.current(), Objects.requireNonNull(failurePoint));
        fixture.owner.register(fixture); // BEFORE any resource factory, start, socket or context.
        try { fixture.start(); return fixture; }
        catch (Throwable failure) {
            if (failurePoint == FailurePoint.NONE) fixture.diagnostic(failure);
            try { fixture.close(); } catch (Throwable secondary) { throw new IllegalStateException("BUSINESS_BOOTSTRAP_AND_CLOSE_FAILED"); }
            throw new IllegalStateException("BUSINESS_BOOTSTRAP_FAILED");
        }
    }
    private synchronized void start() throws Exception {
        active(); stage = "MYSQL_FACTORY"; mysql = new BusinessMysql(owner);
        stage = "MYSQL_START"; mysql.start();
        stage = "SQL_IDENTITY"; try (var connection = mysql.firstConnection()) { check(connection.isValid(2)); }
        if (failurePoint == FailurePoint.AFTER_SQL) throw new IllegalStateException("BUSINESS_CONTROL_FAILURE");
        if (failurePoint == FailurePoint.AWAIT_BOUND_STOP) {
            BusinessFixtureMain.stopProbeReady();
            check(owner.awaitBoundStop());
            active(); // A received STOP must reject here, before the next resource factory.
            throw new IllegalStateException("BUSINESS_STOP_NOT_REJECTED");
        }
        active(); stage = "SMTP"; smtp = new LoopbackSmtpFixture(LoopbackSmtpFixture.Mode.ACCEPT);
        sender = smtp.privacySender(debug); owner.registry.register(PrivacyCanaries.Kind.PASSWORD, sender.getPassword());
        if (failurePoint == FailurePoint.AFTER_SMTP) throw new IllegalStateException("BUSINESS_CONTROL_FAILURE");
        jwtSecret = UUID.randomUUID().toString().repeat(2); owner.registry.register(PrivacyCanaries.Kind.PASSWORD, jwtSecret);
        startApplication();
    }
    private void startApplication() throws Exception {
        active(); applicationClosed = false;
        source = new BoundSource(mysql);
        var properties = new LinkedHashMap<String, Object>();
        properties.put("spring.config.location", QaDirectShutdown.checkoutRoot().resolve("backend/src/main/resources/application.properties").toUri().toString());
        properties.put("spring.profiles.active", "local-migrated"); properties.put("spring.dotenv.enabled", "false");
        properties.put("spring.datasource.url", mysql.url()); properties.put("spring.datasource.username", mysql.getUsername()); properties.put("spring.datasource.password", mysql.getPassword());
        properties.put("spring.jpa.hibernate.ddl-auto", "validate"); properties.put("spring.flyway.enabled", "true");
        properties.put("spring.sql.init.mode", "never");
        properties.put("spring.autoconfigure.exclude", "org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration,org.springframework.boot.autoconfigure.mail.MailSenderAutoConfiguration");
        properties.put("server.address", "127.0.0.1"); properties.put("server.port", "0"); properties.put("server.shutdown", "graceful");
        properties.put("spring.lifecycle.timeout-per-shutdown-phase", "5s");
        properties.put("spring.mail.host", sender.getHost()); properties.put("spring.mail.port", sender.getPort());
        properties.put("spring.mail.username", sender.getUsername()); properties.put("spring.mail.password", sender.getPassword());
        properties.put("management.health.mail.enabled", "false");
        sender.getJavaMailProperties().forEach((key, value) -> properties.put("spring.mail.properties." + key, value));
        properties.put("contact.notification.to", "recipient@example.invalid");
        properties.put("security.jwt.secret", jwtSecret);
        properties.put("app.frontend-url", "http://localhost:4200");
        properties.put("spring.main.banner-mode", "off");
        var environment = new StandardEnvironment();
        environment.getPropertySources().remove(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME);
        environment.getPropertySources().remove(StandardEnvironment.SYSTEM_PROPERTIES_PROPERTY_SOURCE_NAME);
        environment.getPropertySources().addFirst(new MapPropertySource("business-owned", properties));
        var app = new SpringApplication(GestionTotalApplication.class);
        app.setEnvironment(environment); app.setAdditionalProfiles("local-migrated");
        app.addInitializers(application -> {
            try {
                active(); stage = "SPRING_INITIALIZER";
                context = (ServletWebServerApplicationContext) application;
                applicationStarts++;
                QaBoundary.watchStop(application);
                // Programmatic Boot has no SpringBootTest bootstrapper to supply its test filter.
                // Other suites contain nested @Configuration slices in this same package. Never
                // scan those as product configuration or satisfy their mock/fixture dependencies.
                var mainClasses = QaDirectShutdown.checkoutRoot().resolve("backend/target/classes").toRealPath();
                var testClasses = QaDirectShutdown.checkoutRoot().resolve("backend/target/test-classes").toRealPath();
                application.getBeanFactory().registerSingleton("businessComponentOrigins", new org.springframework.boot.context.TypeExcludeFilter() {
                    @Override public boolean match(org.springframework.core.type.classreading.MetadataReader reader,
                                                   org.springframework.core.type.classreading.MetadataReaderFactory factory) throws IOException {
                        try {
                            var uri = reader.getResource().getURI(); check("file".equals(uri.getScheme()));
                            var location = java.nio.file.Path.of(uri).toRealPath();
                            if (location.startsWith(testClasses)) return true;
                            check(location.startsWith(mainClasses)); return false;
                        } catch (java.nio.file.FileSystemNotFoundException failure) { throw new IOException("BUSINESS_COMPONENT_ORIGIN_REJECTED"); }
                    }
                    @Override public boolean equals(Object other) { return this == other; }
                    @Override public int hashCode() { return System.identityHashCode(this); }
                });
                context.registerBean("dataSource", BoundSource.class, () -> source);
                context.registerBean("mailSender", JavaMailSenderImpl.class, () -> sender);
                context.registerBean("businessClock", java.time.Clock.class, () -> clock);
                smtp.requirePrivacySender(sender);
                logs = new PrivacyLogCapture((String name, ch.qos.logback.classic.spi.ILoggingEvent event) -> {
                    if (Thread.currentThread() == captureWorker && name.equals(BusinessAcceptanceFixture.class.getName())) workerLogged = true;
                });
                check(logs.installed()); jul = PerimeterJulCapture.businessRuntime();
                application.addBeanFactoryPostProcessor(factory -> {
                    try {
                        active(); smtp.requirePrivacySender(sender);
                        com.Guimero.GestionTotal.Migrations.LocalMigratedConfiguration.validateEnvironment(application.getEnvironment());
                    } catch (Exception failure) { diagnostic(failure); throw new IllegalStateException("BUSINESS_BEAN_ADMISSION_REJECTED"); }
                });
                application.getBeanFactory().addBeanPostProcessor(new org.springframework.beans.factory.config.BeanPostProcessor() {
                    @Override public Object postProcessAfterInitialization(Object bean, String name) {
                        if (bean instanceof javax.sql.DataSource) check(bean == source);
                        if (bean instanceof org.springframework.mail.javamail.JavaMailSender) check(bean == sender);
                        return bean;
                    }
                });
            } catch (Exception failure) { diagnostic(failure); throw new IllegalStateException("BUSINESS_SPRING_ADMISSION_REJECTED"); }
        });
        app.addListeners((org.springframework.context.ApplicationListener<org.springframework.boot.context.event.ApplicationReadyEvent>) event -> {
            try {
                initializeRuntime();
                if (applicationStarts == 2 && failurePoint == FailurePoint.AWAIT_RESTART_STOP) {
                    BusinessFixtureMain.stopProbeReady();
                    check(owner.awaitBoundStop());
                    active(); // Bound STOP rejects before this second bootstrap can return to its caller.
                    throw new IllegalStateException("BUSINESS_STOP_NOT_REJECTED");
                }
                if (applicationStarts == 2 && failurePoint == FailurePoint.SECOND_BOOT)
                    throw new IllegalStateException("BUSINESS_CONTROL_FAILURE");
            } catch (Exception failure) { throw new IllegalStateException("BUSINESS_BOOT_READY_REJECTED", failure); }
        });
        BusinessFixtureMain.beforeBoot(); stage = "SPRING_START";
        context = (ServletWebServerApplicationContext) app.run();
    }
    private void initializeRuntime() throws Exception {
        stage = "READY"; active();
        check(logs != null && logs.installed() && context.isActive() && context.getWebServer().getPort() > 0
                && context.getBean(javax.sql.DataSource.class) == source && context.getBean(JavaMailSenderImpl.class) == sender);
        check(context.getBean(org.flywaydb.core.Flyway.class).info().current().getVersion().getVersion().equals("2"));
        check(context.getBean(java.time.Clock.class) == clock && context.getBean(com.Guimero.GestionTotal.Security.JwtService.class).getClock() == clock);
        jpa = context.getBean(jakarta.persistence.EntityManagerFactory.class);
        if (context.getWebServer() instanceof org.springframework.boot.web.embedded.tomcat.TomcatWebServer tomcat) {
            for (var connector : tomcat.getTomcat().getService().findConnectors())
                if (connector.getProtocolHandler().getExecutor() instanceof java.util.concurrent.ExecutorService executor) executors.add(executor);
        }
        check(!executors.isEmpty());
        captureWorker = new Thread(() -> {
            org.slf4j.LoggerFactory.getLogger(BusinessAcceptanceFixture.class).error("BUSINESS_WORKER_CONTROL");
            java.util.logging.Logger.getLogger(BusinessAcceptanceFixture.class.getName()).warning("PERIMETER_JUL_THREAD_CONTROL");
        }, "crm054-capture-worker");
        captureWorker.start(); captureWorker.join(5000); check(!captureWorker.isAlive() && workerLogged);
        http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER)
                .proxy(new ProxySelector() {
                    @Override public List<Proxy> select(URI uri) { return List.of(Proxy.NO_PROXY); }
                    @Override public void connectFailed(URI uri, SocketAddress address, IOException failure) { }
                }).build();
        httpPort = context.getWebServer().getPort();
    }
    void active() throws Exception { check(!closed); owner.active(true); }
    Account account() {
        String id = UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        var account = new Account("u" + id, id + "@example.invalid", "Pwd-" + id + "!");
        owner.registry.register(PrivacyCanaries.Kind.EMAIL, account.email()); owner.registry.register(PrivacyCanaries.Kind.PASSWORD, account.password());
        return account;
    }
    Map<String, Object> registration(Account account) {
        return Map.of("name", "Prueba", "lastname", "Usuario", "username", account.username(), "email", account.email(), "password", account.password());
    }
    Account admin() {
        var account = account();
        var user = new User(); user.setName("Admin"); user.setLastname("Fixture"); user.setUsername(account.username()); user.setEmail(account.email());
        user.setPassword(context.getBean(PasswordEncoder.class).encode(account.password())); user.setRole(RoleEnum.ADMIN); user.setEnabled(true); user.setEmailVerified(true);
        context.getBean(UserRepository.class).saveAndFlush(user);
        return account;
    }
    Tokens login(Account account) throws Exception {
        JsonNode node = request("POST", "/auth/login", Map.of("email", account.email(), "password", account.password()), null, 200);
        var tokens = new Tokens(node.path("access").asText(), node.path("refresh").asText());
        check(!tokens.access().isBlank() && !tokens.refresh().isBlank());
        owner.registry.register(PrivacyCanaries.Kind.ACCESS, tokens.access()); owner.registry.register(PrivacyCanaries.Kind.REFRESH, tokens.refresh());
        return tokens;
    }
    JsonNode request(String method, String path, Object body, String token, int expected) throws Exception {
        active(); check(++requests <= 100 && path.startsWith("/") && !path.contains(":") && !path.contains("#"));
        expectedStatus = expected; observedStatus = 0; stage = "HTTP";
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + context.getWebServer().getPort() + "/api" + path)).timeout(Duration.ofSeconds(10));
        if (token != null) request.header("Authorization", "Bearer " + token);
        request.header("Content-Type", "application/json");
        request.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(JSON.writeValueAsBytes(body)));
        var future = http.sendAsync(request.build(), ignored -> new DiagnosticPrivacyRuntimeIT.BoundedBody());
        HttpResponse<String> response;
        try { response = future.get(10, java.util.concurrent.TimeUnit.SECONDS); }
        catch (Exception failure) { future.cancel(true); throw new IllegalStateException("BUSINESS_HTTP_INCOMPLETE"); }
        observedStatus = response.statusCode();
        check(observedStatus == expected);
        check(response.headers().firstValue("Referrer-Policy").orElse("").equals("no-referrer"));
        JsonNode node = response.body().isBlank() ? JSON.createObjectNode() : JSON.readTree(response.body());
        if (node.path("access").isTextual()) owner.registry.register(PrivacyCanaries.Kind.ACCESS, node.path("access").asText());
        if (node.path("refresh").isTextual()) owner.registry.register(PrivacyCanaries.Kind.REFRESH, node.path("refresh").asText());
        if (expected != 204) check(response.headers().firstValue("Content-Type").orElse("").startsWith("application/json"));
        if (expected >= 400) {
            var fields = new HashSet<String>(); node.fieldNames().forEachRemaining(fields::add);
            check(fields.equals(Set.of("status", "code", "message", "errors")) && node.path("status").asInt() == expected
                    && node.path("code").isTextual() && !node.path("code").asText().isBlank() && node.path("message").isTextual());
            if (expected != 400) check(node.path("errors").isObject() && node.path("errors").isEmpty());
        }
        stage = "ASSERTION"; return node;
    }
    String confirmation(Account account) throws Exception {
        var attempt = smtp.takeAttempt(); check(attempt != null && attempt.status() == LoopbackSmtpFixture.Status.ACCEPTED);
        var mime = new jakarta.mail.internet.MimeMessage(jakarta.mail.Session.getInstance(new Properties()), new ByteArrayInputStream(attempt.payload().getBytes(StandardCharsets.UTF_8)));
        check(mime.getAllRecipients().length == 1 && account.email().equals(mime.getAllRecipients()[0].toString()));
        var match = java.util.regex.Pattern.compile("http://localhost:4200/verificar-email\\?token=([A-Za-z0-9_-]{32,256})").matcher(mime.getContent().toString());
        check(match.find()); String token = match.group(1); owner.registry.register(PrivacyCanaries.Kind.VERIFICATION, token);
        String hash = java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        check(scalar("SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=? AND t.tokenHash=?", account.email(), hash).equals("1"));
        return token;
    }
    String scalar(String sql, String... args) throws Exception {
        try (var connection = source.getConnection(); var query = connection.prepareStatement(sql)) {
            query.setQueryTimeout(5); for (int i = 0; i < args.length; i++) query.setString(i + 1, args[i]);
            try (var rows = query.executeQuery()) { check(rows.next()); return rows.getString(1); }
        }
    }
    void noPendingMail() { check(smtp.noPendingAttempts()); }
    void contactMail() throws Exception {
        var attempt = smtp.takeAttempt(); check(attempt != null && attempt.status() == LoopbackSmtpFixture.Status.ACCEPTED);
        var mime = new jakarta.mail.internet.MimeMessage(jakarta.mail.Session.getInstance(new Properties()), new ByteArrayInputStream(attempt.payload().getBytes(StandardCharsets.UTF_8)));
        check(mime.getAllRecipients().length == 1 && "recipient@example.invalid".equals(mime.getAllRecipients()[0].toString()));
    }
    int mailAttempts() { return smtp.attemptCount(); }
    synchronized void restartApplication() throws Exception {
        active(); check(applicationStarts == 1); check(closeApplication()); check(closeLogging());
        check(applicationStarts == applicationCloses);
        context = null; source = null; http = null; jpa = null; logs = null; jul = null; captureWorker = null;
        workerLogged = false; httpPort = 0; executors.clear();
        startApplication();
        check(applicationStarts == 2 && applicationCloses == 1);
    }
    boolean physicallyClosedApplications(int expected) {
        return closed && physicalCloses == expected && applicationStarts == expected && applicationCloses == expected;
    }
    Map<String, Map<String, List<String>>> graph() throws Exception {
        var graph = new LinkedHashMap<String, Map<String, List<String>>>();
        // Fixed tables only. Every snapshot uses a fresh JDBC transaction, not JPA identity/equality.
        for (String table : List.of("usuarios", "email_verification_tokens", "empresas", "clientes", "tareas", "mensajes_contacto")) {
            var rows = new LinkedHashMap<String, List<String>>();
            try (var connection = source.getConnection(); var statement = connection.createStatement()) {
                statement.setQueryTimeout(5);
                try (var result = statement.executeQuery("SELECT * FROM " + table + " ORDER BY id")) {
                    var metadata = result.getMetaData();
                    while (result.next()) {
                        check(rows.size() < 20); var values = new ArrayList<String>();
                        for (int i = 1; i <= metadata.getColumnCount(); i++) {
                            if (Set.of(Types.BINARY, Types.VARBINARY, Types.LONGVARBINARY).contains(metadata.getColumnType(i))) {
                                byte[] value = result.getBytes(i); values.add(value == null ? null : HexFormat.of().formatHex(value));
                            } else values.add(result.getString(i));
                        }
                        rows.put(HexFormat.of().formatHex(result.getBytes("id")), Collections.unmodifiableList(values));
                    }
                }
            }
            graph.put(table, Map.copyOf(rows));
        }
        return Map.copyOf(graph);
    }
    void diagnostic() { BusinessFixtureMain.diagnostic(stage, expectedStatus, observedStatus); }
    void diagnostic(Throwable failure) { BusinessFixtureMain.failure(stage, expectedStatus, observedStatus, failure); }
    @Override public synchronized void close() throws Exception {
        if (closed) return;
        boolean complete = closeApplication();
        if (smtp != null) { try { smtp.close(); check(smtp.closureVerified()); } catch (Throwable failure) { complete = false; } }
        if (complete && mysql != null) { try { mysql.disposeOwned(); } catch (Throwable failure) { complete = false; } }
        complete &= closeLogging();
        debug.close(); mailDebug.close(); complete &= mailDebug.evaluateOperation(owner.registry).state() == PrivacyCanaries.State.CLEAN;
        check(complete && applicationStarts == applicationCloses); closed = true; owner.released(this);
    }
    private boolean closeApplication() {
        boolean complete = true;
        if (http != null) {
            try {
                http.shutdown();
                if (!http.awaitTermination(Duration.ofSeconds(5))) { http.shutdownNow(); complete = false; }
                complete &= http.isTerminated();
            } catch (Throwable failure) { complete = false; }
        }
        if (context != null) {
            try {
                context.close(); check(!context.isActive()); QaBoundary.contextClosed(context);
                if (!applicationClosed) { applicationClosed = true; applicationCloses++; }
            }
            catch (Throwable failure) { complete = false; }
        }
        if (source != null) { try { source.close(); check(source.pool.isClosed()); } catch (Throwable failure) { complete = false; } }
        if (jpa != null) complete &= !jpa.isOpen();
        if (captureWorker != null) complete &= !captureWorker.isAlive() && workerLogged;
        complete &= executors.stream().allMatch(java.util.concurrent.ExecutorService::isTerminated);
        if (httpPort > 0) {
            try (var socket = new Socket()) {
                socket.connect(new InetSocketAddress("127.0.0.1", httpPort), 1000);
                complete = false;
            } catch (ConnectException refused) { /* Actual listener is gone, not merely context inactive. */ }
            catch (IOException uncertain) { complete = false; }
        }
        if (complete && context != null && physicalCloses < applicationCloses) physicalCloses++;
        return complete;
    }
    private boolean closeLogging() {
        boolean complete = true;
        if (logs != null) { logs.close(); complete &= logs.evaluateOperation(owner.registry).state() == PrivacyCanaries.State.CLEAN; }
        if (jul != null) { jul.close(); complete &= jul.safe(); }
        return complete;
    }
    static void check(boolean condition) { if (!condition) throw new IllegalStateException("BUSINESS_ASSERTION_FAILED"); }
    private static final class BoundSource extends AbstractDataSource implements AutoCloseable {
        private final BusinessMysql mysql;
        private final HikariDataSource pool = new HikariDataSource();
        BoundSource(BusinessMysql mysql) {
            this.mysql = mysql; pool.setJdbcUrl(mysql.url()); pool.setUsername(mysql.getUsername()); pool.setPassword(mysql.getPassword());
            pool.setMaximumPoolSize(4); pool.setMinimumIdle(0); pool.setConnectionTimeout(5000); pool.setInitializationFailTimeout(5000);
        }
        @Override public Connection getConnection() throws SQLException {
            mysql.bound(); var connection = pool.getConnection();
            try { mysql.verifySql(connection); return connection; }
            catch (Throwable failure) { connection.close(); throw failure; }
        }
        @Override public Connection getConnection(String username, String password) throws SQLException { throw new SQLException("BUSINESS_CONNECTION_OVERRIDE_REJECTED"); }
        @Override public void close() { pool.close(); }
    }
}
