package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import jakarta.persistence.EntityManagerFactory;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.net.ConnectException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileSystemNotFoundException;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import java.util.HexFormat;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.logging.Logger;
import java.util.regex.Pattern;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.context.TypeExcludeFilter;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.web.embedded.tomcat.TomcatWebServer;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.context.ApplicationListener;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.type.classreading.MetadataReader;
import org.springframework.core.type.classreading.MetadataReaderFactory;
import org.springframework.jdbc.datasource.AbstractDataSource;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.JwtDecoder;

/** Serial, programmatic real API fixture. Only the ADMIN bootstrap is seeded directly. */
final class BusinessAcceptanceFixture implements AutoCloseable {
    record Account(String username, String email, String password) { }
    record Tokens(String access, String refresh) { }
    private static final ObjectMapper JSON = new ObjectMapper();
    final BusinessFixtureSession owner;
    private BusinessMysql mysql;
    private LoopbackSmtpFixture smtp;
    private LoopbackSmtpFixture.Attempt privacyConfirmationAttempt;
    private final PrivacySmtpSlot<LoopbackSmtpFixture> privacySmtp = new PrivacySmtpSlot<>();
    private JavaMailSenderImpl sender;
    private ServletWebServerApplicationContext context;
    private BoundSource source;
    private volatile PrivacyContactErrorOracle contactErrorOracle;
    private HttpClient http;
    private final List<HttpClient> clients = new ArrayList<>();
    private final List<ExecutorService> clientWorkers = new ArrayList<>();
    private final AtomicInteger inFlight = new AtomicInteger();
    private PrivacyLogCapture logs;
    private PerimeterJulCapture jul;
    private Thread captureWorker;
    private volatile boolean workerLogged;
    private final AtomicInteger sqlErrors = new AtomicInteger();
    private EntityManagerFactory jpa;
    private final List<ExecutorService> executors = new ArrayList<>();
    final BusinessClock clock = new BusinessClock();
    private String jwtSecret;
    private int applicationStarts, applicationCloses, physicalCloses, httpPort;
    private boolean applicationClosed;
    private boolean closed;
    private boolean privacyFailed;
    private AutoCloseable browserBroker;
    private String frontendOrigin;
    private boolean privacyBrowser, originAttempted;
    private ServerSocket privacyOrigin;
    private boolean privacyMysqlAttempt,privacyLogAttempt,privacyJulAttempt;
    private int privacyClientAttempts,privacyClientReturns;
    private final AtomicInteger requests = new AtomicInteger();
    private final PrivacyCanaries.Capture mailDebug = new PrivacyCanaries.Capture(Set.of());
    private final PrintStream debug = new PrintStream(mailDebug.stream(PrivacyCanaries.Sink.MAIL_DEBUG), true, StandardCharsets.UTF_8);
    private String stage = "ADMISSION";
    private int expectedStatus, observedStatus;
    enum FailurePoint { NONE, AFTER_SQL, AFTER_SMTP, AWAIT_BOUND_STOP, SECOND_BOOT, AWAIT_RESTART_STOP }
    private static final class InjectedSecondBootstrapFailure extends IllegalStateException {
        private InjectedSecondBootstrapFailure() { super("BUSINESS_SECOND_BOOT_INJECTED"); }
    }
    static boolean isInjectedSecondBootstrapFailure(Throwable failure) {
        return failure instanceof IllegalStateException && "BUSINESS_BOOT_READY_REJECTED".equals(failure.getMessage())
                && failure.getCause() instanceof InjectedSecondBootstrapFailure;
    }
    private final FailurePoint failurePoint;

    /** One privacy SMTP creation slot, not a registry or resource authority reconstructed from nullable fields/JSON. */
    static final class PrivacySmtpSlot<T> {
        enum Phase { NOT_ATTEMPTED, CREATING, OBSERVED, UNKNOWN }
        @FunctionalInterface interface Factory<T> { T create() throws Throwable; }
        @FunctionalInterface interface Closer<T> { boolean close(T observed) throws Throwable; }
        private Phase phase = Phase.NOT_ATTEMPTED;
        private T observed;
        Phase phase() { return phase; }
        T reference() { return observed; }
        T create(boolean admitted, Factory<T> factory) {
            if (!admitted || factory == null || phase != Phase.NOT_ATTEMPTED) throw new IllegalStateException("PRIVACY_SMTP_ADMISSION_REJECTED");
            phase = Phase.CREATING; // Effective attempt BEFORE the constructor callback can bind/listen/start a worker.
            try {
                observed = factory.create(); // FIRST return instruction retains the exact reference, independently of outer smtp.
                if (observed == null) throw new IllegalStateException("PRIVACY_SMTP_NO_REFERENCE");
                phase = Phase.OBSERVED; return observed;
            } catch (Throwable failure) { phase = Phase.UNKNOWN; throw new IllegalStateException("PRIVACY_SMTP_FACTORY_UNKNOWN"); }
        }
        boolean closeObserved(Closer<T> closer) {
            if (phase == Phase.NOT_ATTEMPTED) return true; // Proven pre-call rejection is distinct from attempted/no return.
            if (observed == null) return false;
            try { return closer.close(observed); } catch (Throwable failure) { return false; } // Never discard a retained prefix.
        }
    }

    private BusinessAcceptanceFixture(BusinessFixtureSession owner, FailurePoint failurePoint, String frontendOrigin) { this.owner = owner; this.failurePoint = failurePoint; this.frontendOrigin=frontendOrigin; }
    static BusinessAcceptanceFixture open() throws Exception {
        return open(FailurePoint.NONE);
    }
    static BusinessAcceptanceFixture open(FailurePoint failurePoint) throws Exception {
        return open(failurePoint,"http://localhost:4200");
    }
    static BusinessAcceptanceFixture openBrowser(String origin) throws Exception {
        var uri=URI.create(origin);check("http".equals(uri.getScheme()) && "127.0.0.1".equals(uri.getHost()) && uri.getPort()>0 && uri.getPort()<65536
                && uri.getPort()!=8080 && uri.getPort()!=4200 && uri.toString().equals("http://127.0.0.1:"+uri.getPort()));
        return open(FailurePoint.NONE,origin);
    }
    static BusinessAcceptanceFixture openPrivacyBrowser() throws Exception {
        check(BusinessFixtureMain.privacyBrowserReady());
        return open(FailurePoint.NONE,null,true);
    }
    static BusinessAcceptanceFixture openPrivacyBrowser(String origin) throws Exception {
        check(BusinessFixtureMain.privacyBrowserSetup()||BusinessFixtureMain.privacyBrowserBuild()||BusinessFixtureMain.privacyBrowserPublic()||BusinessFixtureMain.privacyBrowserAdmin()||BusinessFixtureMain.privacyBrowserSession()||BusinessFixtureMain.privacyBrowserContact());
        if(BusinessFixtureMain.privacyBrowserContact())PrivacyContactBrowserFixtureIT.admitPreparedOrigin(origin);
        else if(BusinessFixtureMain.privacyBrowserAdmin())PrivacyAdminBrowserFixtureIT.admitPreparedOrigin(origin);
        else if(BusinessFixtureMain.privacyBrowserSession())PrivacySessionBrowserFixtureIT.admitPreparedOrigin(origin);
        else PrivacyBrowserFixtureIT.admitPreparedOrigin(origin); // Bound stdin + live JVM receiver, never an origin regex as authority.
        return open(FailurePoint.NONE,origin,true);
    }
    private static BusinessAcceptanceFixture open(FailurePoint failurePoint,String frontendOrigin) throws Exception {
        return open(failurePoint,frontendOrigin,false);
    }
    private static BusinessAcceptanceFixture open(FailurePoint failurePoint,String frontendOrigin,boolean privacy) throws Exception {
        var fixture = new BusinessAcceptanceFixture(BusinessFixtureSession.current(), Objects.requireNonNull(failurePoint),frontendOrigin);
        fixture.privacyBrowser=privacy;
        fixture.owner.register(fixture); // BEFORE any resource factory, start, socket or context.
        try {
            if(privacy) {
                fixture.owner.registry.register(PrivacyCanaries.Kind.EMAIL,"fixture@example.invalid");
                fixture.owner.registry.register(PrivacyCanaries.Kind.EMAIL,"recipient@example.invalid");
                if(frontendOrigin==null) { // PF00 alone owns the Java standby origin; PF01 receives the already-owned Node origin.
                    fixture.originAttempted=true; fixture.privacyOrigin=new ServerSocket();
                    fixture.privacyOrigin.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),0));
                    fixture.frontendOrigin="http://127.0.0.1:"+fixture.privacyOrigin.getLocalPort();
                    check(fixture.privacyOrigin.getLocalPort()!=8080 && fixture.privacyOrigin.getLocalPort()!=4200);
                }
            }
            fixture.start(); return fixture;
        }
        catch (Throwable failure) {
            if (failurePoint == FailurePoint.NONE) fixture.diagnostic(failure);
            try { fixture.close(); } catch (Throwable secondary) { throw new IllegalStateException("BUSINESS_BOOTSTRAP_AND_CLOSE_FAILED"); }
            throw new IllegalStateException("BUSINESS_BOOTSTRAP_FAILED");
        }
    }
    private synchronized void start() throws Exception {
        active(); stage = "MYSQL_FACTORY";if(privacyBrowser)privacyMysqlAttempt=true; mysql = new BusinessMysql(owner);
        stage = "MYSQL_START"; mysql.start();
        stage = "SQL_IDENTITY"; try (var connection = mysql.firstConnection()) { check(connection.isValid(2)); }
        if (failurePoint == FailurePoint.AFTER_SQL) throw new IllegalStateException("BUSINESS_CONTROL_FAILURE");
        if (failurePoint == FailurePoint.AWAIT_BOUND_STOP) {
            BusinessFixtureMain.stopProbeReady();
            check(owner.awaitBoundStop());
            active(); // A received STOP must reject here, before the next resource factory.
            throw new IllegalStateException("BUSINESS_STOP_NOT_REJECTED");
        }
        active(); stage = "SMTP";
        if(privacyBrowser) smtp = privacySmtp.create(true, () -> new LoopbackSmtpFixture(LoopbackSmtpFixture.Mode.ACCEPT));
        else smtp = new LoopbackSmtpFixture(LoopbackSmtpFixture.Mode.ACCEPT);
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
        properties.put("app.frontend-url", frontendOrigin);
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
                application.getBeanFactory().registerSingleton("businessComponentOrigins", new TypeExcludeFilter() {
                    @Override public boolean match(MetadataReader reader,
                                                   MetadataReaderFactory factory) throws IOException {
                        try {
                            var uri = reader.getResource().getURI(); check("file".equals(uri.getScheme()));
                            var location = Path.of(uri).toRealPath();
                            if (location.startsWith(testClasses)) return true;
                            check(location.startsWith(mainClasses)); return false;
                        } catch (FileSystemNotFoundException failure) { throw new IOException("BUSINESS_COMPONENT_ORIGIN_REJECTED"); }
                    }
                    @Override public boolean equals(Object other) { return this == other; }
                    @Override public int hashCode() { return System.identityHashCode(this); }
                });
                context.registerBean("dataSource", BoundSource.class, () -> source);
                context.registerBean("mailSender", JavaMailSenderImpl.class, () -> sender);
                context.registerBean("businessClock", Clock.class, () -> clock);
                smtp.requirePrivacySender(sender);
                if(privacyBrowser)privacyLogAttempt=true;
                logs = new PrivacyLogCapture((String name, ch.qos.logback.classic.spi.ILoggingEvent event) -> {
                    if (Thread.currentThread() == captureWorker && name.equals(BusinessAcceptanceFixture.class.getName())) workerLogged = true;
                    if(name.equals("org.hibernate.engine.jdbc.spi.SqlExceptionHelper") && event.getLevel().isGreaterOrEqual(ch.qos.logback.classic.Level.ERROR))sqlErrors.incrementAndGet();
                });
                check(logs.installed());if(privacyBrowser)privacyJulAttempt=true; jul = PerimeterJulCapture.businessRuntime();
                application.addBeanFactoryPostProcessor(factory -> {
                    try {
                        active(); smtp.requirePrivacySender(sender);
                        com.Guimero.GestionTotal.Migrations.LocalMigratedConfiguration.validateEnvironment(application.getEnvironment());
                    } catch (Exception failure) { diagnostic(failure); throw new IllegalStateException("BUSINESS_BEAN_ADMISSION_REJECTED"); }
                });
                application.getBeanFactory().addBeanPostProcessor(new BeanPostProcessor() {
                    @Override public Object postProcessAfterInitialization(Object bean, String name) {
                        if (bean instanceof DataSource) check(bean == source);
                        if (bean instanceof JavaMailSender) check(bean == sender);
                        return bean;
                    }
                });
            } catch (Exception failure) { diagnostic(failure); throw new IllegalStateException("BUSINESS_SPRING_ADMISSION_REJECTED"); }
        });
        app.addListeners((ApplicationListener<ApplicationReadyEvent>) event -> {
            try {
                initializeRuntime();
                if (applicationStarts == 2 && failurePoint == FailurePoint.AWAIT_RESTART_STOP) {
                    BusinessFixtureMain.stopProbeReady();
                    check(owner.awaitBoundStop());
                    active(); // Bound STOP rejects before this second bootstrap can return to its caller.
                    throw new IllegalStateException("BUSINESS_STOP_NOT_REJECTED");
                }
                if (applicationStarts == 2 && failurePoint == FailurePoint.SECOND_BOOT)
                    throw new InjectedSecondBootstrapFailure();
            } catch (Exception failure) { throw new IllegalStateException("BUSINESS_BOOT_READY_REJECTED", failure); }
        });
        BusinessFixtureMain.beforeBoot(); stage = "SPRING_START";
        context = (ServletWebServerApplicationContext) app.run();
    }
    private void initializeRuntime() throws Exception {
        stage = "READY"; active();
        check(logs != null && logs.installed() && context.isActive() && context.getWebServer().getPort() > 0
                && context.getBean(DataSource.class) == source && context.getBean(JavaMailSenderImpl.class) == sender);
        check(context.getBean(Flyway.class).info().current().getVersion().getVersion().equals("2"));
        check(context.getBean(Clock.class) == clock && context.getBean(com.Guimero.GestionTotal.Security.JwtService.class).getClock() == clock);
        jpa = context.getBean(EntityManagerFactory.class);
        if (context.getWebServer() instanceof TomcatWebServer tomcat) {
            for (var connector : tomcat.getTomcat().getService().findConnectors())
                if (connector.getProtocolHandler().getExecutor() instanceof ExecutorService executor) executors.add(executor);
        }
        check(!executors.isEmpty());
        captureWorker = new Thread(() -> {
            LoggerFactory.getLogger(BusinessAcceptanceFixture.class).error("BUSINESS_WORKER_CONTROL");
            Logger.getLogger(BusinessAcceptanceFixture.class.getName()).warning("PERIMETER_JUL_THREAD_CONTROL");
        }, "crm054-capture-worker");
        captureWorker.start(); captureWorker.join(5000); check(!captureWorker.isAlive() && workerLogged);
        http = directClient();
        httpPort = context.getWebServer().getPort();
        clients.add(http);
    }
    private HttpClient directClient() {
        if(privacyBrowser)privacyClientAttempts++;
        var client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER)
                .proxy(new ProxySelector() {
                    @Override public List<Proxy> select(URI uri) { return List.of(Proxy.NO_PROXY); }
                    @Override public void connectFailed(URI uri, SocketAddress address, IOException failure) { }
                }).build();
        if(privacyBrowser)privacyClientReturns++;return client;
    }
    void active() throws Exception { check(!closed); owner.active(true);if(BusinessFixtureMain.privacyBrowserContact())PrivacyContactBrowserFixtureIT.contactActive(owner);else if(BusinessFixtureMain.privacyBrowserSession())PrivacySessionBrowserFixtureIT.sessionActive(owner);else if(BusinessFixtureMain.privacyBrowserAdmin())PrivacyAdminBrowserFixtureIT.adminActive(owner);
        else if(BusinessFixtureMain.privacyBrowserPublic())PrivacyBrowserFixtureIT.publicActive(owner); }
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
        active(); check(requests.incrementAndGet() <= 100 && path.startsWith("/") && !path.contains(":") && !path.contains("#"));
        expectedStatus = expected; observedStatus = 0; stage = "HTTP";
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + context.getWebServer().getPort() + "/api" + path)).timeout(Duration.ofSeconds(10));
        if (token != null) request.header("Authorization", "Bearer " + token);
        request.header("Content-Type", "application/json");
        request.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(JSON.writeValueAsBytes(body)));
        var future = http.sendAsync(request.build(), ignored -> new DiagnosticPrivacyRuntimeIT.BoundedBody());
        HttpResponse<String> response;
        try { response = future.get(10, TimeUnit.SECONDS); }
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
        var mime = new MimeMessage(Session.getInstance(new Properties()), new ByteArrayInputStream(attempt.payload().getBytes(StandardCharsets.UTF_8)));
        check(mime.getAllRecipients().length == 1 && account.email().equals(mime.getAllRecipients()[0].toString()));
        var match = Pattern.compile(Pattern.quote(frontendOrigin)+"/verificar-email\\?token=([A-Za-z0-9_-]{32,256})").matcher(mime.getContent().toString());
        check(match.find()); String token = match.group(1); owner.registry.register(PrivacyCanaries.Kind.VERIFICATION, token);
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        check(scalar("SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=? AND t.tokenHash=?", account.email(), hash).equals("1"));
        if(privacyBrowser)privacyConfirmationAttempt=attempt; // Same accepted/To/hash-validated original, not another take or MIME copy.
        return token;
    }
    String scalar(String sql, String... args) throws Exception {
        try (var connection = source.getConnection(); var query = connection.prepareStatement(sql)) {
            query.setQueryTimeout(5); for (int i = 0; i < args.length; i++) query.setString(i + 1, args[i]);
            try (var rows = query.executeQuery()) { check(rows.next()); return rows.getString(1); }
        }
    }
    void noPendingMail() { check(smtp.noPendingAttempts()); }
    LoopbackSmtpFixture.Observation privacyMailObservation() throws Exception {
        active();check(privacyBrowser&&smtp!=null&&privacyConfirmationAttempt!=null);
        var observed=smtp.observation();active();check(observed.consumed()==privacyConfirmationAttempt);return observed;
    }
    String apiOrigin() throws Exception { active();return "http://127.0.0.1:"+httpPort; }
    /** Fixed test-only JWT/decoder/effective-TTL access; no arbitrary bean, configuration or secret selector. */
    PrivacySessionOracle.Security privacySessionSecurity() throws Exception {
        active();check(privacyBrowser&&context!=null&&context.isActive());
        var jwt=context.getBean(com.Guimero.GestionTotal.Security.JwtService.class);
        var decoder=context.getBean(JwtDecoder.class);
        check(context.getBean(Clock.class)==clock&&jwt.getClock()==clock);
        long access=context.getEnvironment().getRequiredProperty("security.jwt.access-token-expiration",Long.class);
        long refresh=context.getEnvironment().getRequiredProperty("security.jwt.refresh-token-expiration",Long.class);
        var result=new PrivacySessionOracle.Security(jwt,decoder,access,refresh);active();return result;
    }
    synchronized void registerBrowserBroker(AutoCloseable broker) throws Exception { active();check(browserBroker==null);browserBroker=Objects.requireNonNull(broker); }
    record ConcurrentCall(String method, String path, Object body, String access) { }
    record ConcurrentResult(int status, String code) { }
    List<ConcurrentResult> concurrently(ConcurrentCall left, ConcurrentCall right) throws Exception {
        active(); var barrier = new CyclicBarrier(3);
        ExecutorService workers;
        var pair = new ArrayList<HttpClient>();
        synchronized (this) {
            active();workers=Executors.newFixedThreadPool(2);clientWorkers.add(workers);
            for(int i=0;i<2;i++){var client=directClient();clients.add(client);pair.add(client);}
        }
        var calls = List.of(left, right);
        var futures = new ArrayList<Future<ConcurrentResult>>();
        try {
            for (int i = 0; i < 2; i++) {
                int index = i;
                futures.add(workers.submit(() -> {
                    barrier.await(5, TimeUnit.SECONDS);
                    var call = calls.get(index); active(); check(requests.incrementAndGet() <= 100);
                    check(call.path().startsWith("/") && !call.path().contains(":") && !call.path().contains("#"));
                    var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + httpPort + "/api" + call.path()))
                            .timeout(Duration.ofSeconds(10)).header("Content-Type", "application/json");
                    if (call.access() != null) request.header("Authorization", "Bearer " + call.access());
                    request.method(call.method(), call.body() == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(JSON.writeValueAsBytes(call.body())));
                    inFlight.incrementAndGet();
                    try {
                        var pending = pair.get(index).sendAsync(request.build(), ignored -> new DiagnosticPrivacyRuntimeIT.BoundedBody());
                        HttpResponse<String> response;
                        try { response = pending.get(10, TimeUnit.SECONDS); }
                        catch (Exception failure) { pending.cancel(true); throw new IllegalStateException("BUSINESS_HTTP_INCOMPLETE"); }
                        check(response.headers().firstValue("Referrer-Policy").orElse("").equals("no-referrer"));
                        JsonNode body = response.body().isBlank() ? JSON.createObjectNode() : JSON.readTree(response.body());
                        if (response.statusCode() >= 400) {
                            var fields = new HashSet<String>(); body.fieldNames().forEachRemaining(fields::add);
                            check(fields.equals(Set.of("status", "code", "message", "errors")) && body.path("status").asInt() == response.statusCode()
                                    && body.path("message").isTextual() && body.path("errors").isObject());
                        }
                        return new ConcurrentResult(response.statusCode(), body.path("code").asText());
                    } finally { inFlight.decrementAndGet(); }
                }));
            }
            barrier.await(5, TimeUnit.SECONDS);
            var results = List.of(futures.get(0).get(20, TimeUnit.SECONDS), futures.get(1).get(20, TimeUnit.SECONDS));
            return results;
        } finally {
            futures.forEach(future -> { if (!future.isDone()) future.cancel(false); });
            workers.shutdown(); check(workers.awaitTermination(5, TimeUnit.SECONDS));
            for (var client : pair) { client.shutdown(); check(client.awaitTermination(Duration.ofSeconds(5)) && client.isTerminated()); }
        }
    }
    void contactMail() throws Exception {
        var attempt = smtp.takeAttempt(); check(attempt != null && attempt.status() == LoopbackSmtpFixture.Status.ACCEPTED);
        var mime = new MimeMessage(Session.getInstance(new Properties()), new ByteArrayInputStream(attempt.payload().getBytes(StandardCharsets.UTF_8)));
        check(mime.getAllRecipients().length == 1 && "recipient@example.invalid".equals(mime.getAllRecipients()[0].toString()));
    }
    int mailAttempts() { return smtp.attemptCount(); }
    synchronized HttpClient privacyClient() throws Exception { active();check(privacyBrowser);var client=directClient();clients.add(client);return client; }
    int requestCount() { return requests.get(); }
    boolean privacyOriginClosed() { return originAttempted && privacyOrigin!=null && privacyOrigin.isClosed(); }
    boolean privacyFrontendMatches(String origin) throws Exception {
        active();return privacyBrowser&&!originAttempted&&origin.equals(frontendOrigin)&&origin.equals(context.getEnvironment().getProperty("app.frontend-url"));
    }
    synchronized void restartApplication() throws Exception {
        active(); check(applicationStarts == 1); check(closeApplication()); check(closeLogging());check(!privacyFailed);
        check(applicationStarts == applicationCloses);
        context = null; source = null; http = null; jpa = null; logs = null; jul = null; captureWorker = null;
        workerLogged = false; httpPort = 0; executors.clear(); clients.clear(); clientWorkers.clear();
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
    /** Future CONTACT caller only; no selector, profile or existing fixture invokes this preparation. */
    PrivacyContactErrorOracle prepareContactErrorOracle() throws Exception {
        final PrivacyContactErrorOracle original;
        synchronized (this) {
        active(); check(privacyBrowser && contactErrorOracle == null && mysql != null && source != null && source.mysql == mysql
                && smtp != null && owner == BusinessFixtureSession.current());
        var originalMysql = mysql; var originalSource = source; var originalSmtp = smtp; var originalOwner = owner;
        var originalContext = context;
        var data = new PrivacyContactErrorOracle.Data() {
            private BusinessMysql.ContactCleanup lease;
            private void references() {
                check(mysql == originalMysql && source == originalSource && source.mysql == originalMysql
                        && smtp == originalSmtp && owner == originalOwner && context == originalContext);
            }
            public void active() throws Exception { references(); BusinessAcceptanceFixture.this.active(); }
            public Connection reserve() throws Exception {
                active(); lease = originalMysql.reserveContactCleanup(originalOwner); // Retain BEFORE open/validation.
                return lease.openOriginal();
            }
            public void identity(Connection exact) throws Exception { references(); check(lease != null); lease.identity(exact); }
            public LoopbackSmtpFixture.Observation mail() { references(); return originalSmtp.observation(); }
            public void close(Connection exact) throws Exception { references(); check(lease != null); lease.closeOriginal(exact); }
        };
        contactErrorOracle = original = new PrivacyContactErrorOracle(data); // Publish the SAME original BEFORE reserving JDBC or DDL.
        }
        original.baseline(); return original; // No fixture monitor across reserve/JDBC/baseline IO.
    }
    /** CONTACT nominal reads only; source SMTP is still owned by this original fixture. */
    LoopbackSmtpFixture.Observation privacyContactMailObservation() throws Exception {
        active();check(privacyBrowser&&smtp!=null);var original=smtp.observation();active();return original;
    }
    PrivacyContactOracle.Row privacyContactRow(String assignedEmail,String assignedSubject) throws Exception {
        active();try(var connection=source.getConnection();var query=connection.prepareStatement("SELECT id,name,email,company,subject,message,createdAt FROM mensajes_contacto WHERE email=? AND subject=?")){
            query.setQueryTimeout(5);query.setString(1,assignedEmail);query.setString(2,assignedSubject);
            try(var rows=query.executeQuery()){check(rows.next());var bytes=rows.getBytes(1);check(bytes!=null&&bytes.length==16);var b=ByteBuffer.wrap(bytes);String id=new UUID(b.getLong(),b.getLong()).toString();
                var original=new PrivacyContactOracle.Row(id,rows.getString(2),rows.getString(3),rows.getString(4),rows.getString(5),rows.getString(6),rows.getTimestamp(7).toLocalDateTime());check(!rows.next());active();return original;}
        }
    }
    /** No fixture monitor/active gate: STOP's closer may already hold it while joining this same original. */
    CompletionStage<Void> restoreContactErrorUnchanged() {
        var original=contactErrorOracle;check(original!=null);return original.restoreAndAssertUnchanged();
    }
    void diagnostic() { BusinessFixtureMain.diagnostic(stage, expectedStatus, observedStatus); }
    void diagnostic(Throwable failure) { BusinessFixtureMain.failure(stage, expectedStatus, observedStatus, failure); }
    @Override public synchronized void close() throws Exception {
        if (closed) return;
        boolean complete=!privacyBrowser||(!privacyMysqlAttempt||mysql!=null)&&privacyClientAttempts==privacyClientReturns;
        if(contactErrorOracle!=null) contactErrorOracle.closeOwned(); // Admit restore BEFORE any potentially pending sibling.
        if(browserBroker!=null) { try { browserBroker.close(); } catch(Throwable failure){complete=false;} }
        if(privacyBrowser) { try { check(!originAttempted || privacyOrigin!=null);if(privacyOrigin!=null){privacyOrigin.close();check(privacyOrigin.isClosed());} } catch(Throwable failure){complete=false;} }
        if(contactErrorOracle!=null) contactErrorOracle.awaitClosed(); // Same work as the oracle's finally; BEFORE app/pool/MySQL.
        complete &= closeApplication();
        if(privacyBrowser) complete &= privacySmtp.closeObserved(observed -> { observed.close(); return observed.closureVerified(); });
        else if (smtp != null) { try { smtp.close(); check(smtp.closureVerified()); } catch (Throwable failure) { complete = false; } }
        if (complete && mysql != null) { try { mysql.disposeOwned(); } catch (Throwable failure) { complete = false; } }
        complete &= closeLogging();
        debug.close(); mailDebug.close();var mail=mailDebug.evaluateOperation(owner.registry);complete &= mail.state() != PrivacyCanaries.State.INCOMPLETE;
        privacyFailed |= mail.state()!=PrivacyCanaries.State.CLEAN;
        if(mail.state()!=PrivacyCanaries.State.CLEAN)BusinessFixtureMain.captureFailure("MAIL_DEBUG",mail,sqlErrors.get());
        if(privacyBrowser) complete &= BusinessFixtureMain.finishPrivacyBootstrap();
        check(complete && applicationStarts == applicationCloses); closed = true; owner.released(this);
        // A content leak is still a failed case and blocks further admission, but must not
        // misrepresent already-verified physical closure as a live pool or missing closer.
        if(privacyBrowser) { if(privacyFailed)BusinessFixtureMain.markPrivacyCaptureFailure(); }
        else check(!privacyFailed);
    }
    private boolean closeApplication() {
        boolean complete = true;
        for (var worker : clientWorkers) {
            try { worker.shutdown(); complete &= worker.awaitTermination(5, TimeUnit.SECONDS); }
            catch (Throwable failure) { complete = false; }
        }
        for (var client : clients) {
            try {
                client.shutdown();
                if (!client.awaitTermination(Duration.ofSeconds(5))) { client.shutdownNow(); complete = false; }
                complete &= client.isTerminated();
            } catch (Throwable failure) { complete = false; }
        }
        complete &= inFlight.get() == 0;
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
        complete &= executors.stream().allMatch(ExecutorService::isTerminated);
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
        boolean complete = !privacyBrowser||(!privacyLogAttempt||logs!=null)&&(!privacyJulAttempt||jul!=null);
        if (logs != null) { logs.close();var evaluated=logs.evaluateOperation(owner.registry);complete &= evaluated.state() != PrivacyCanaries.State.INCOMPLETE;
            privacyFailed |= evaluated.state()!=PrivacyCanaries.State.CLEAN;
            if(evaluated.state()!=PrivacyCanaries.State.CLEAN)BusinessFixtureMain.captureFailure("LOGBACK",evaluated,sqlErrors.get()); }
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
