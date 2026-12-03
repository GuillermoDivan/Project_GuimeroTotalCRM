package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Entities.Client;
import com.Guimero.GestionTotal.Entities.Task;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.CompanyRepository;
import com.Guimero.GestionTotal.Repositories.ContactRepository;
import com.Guimero.GestionTotal.Repositories.EmailVerificationTokenRepository;
import com.Guimero.GestionTotal.Repositories.TaskRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitProperties;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.mail.Message;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.validation.Validator;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.SocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLWarning;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.HexFormat;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.Flow;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Pattern;
import javax.sql.DataSource;
import org.hibernate.Hibernate;
import org.hibernate.engine.jdbc.spi.SqlExceptionHelper;
import org.hibernate.engine.spi.SessionFactoryImplementor;
import org.slf4j.LoggerFactory;
import org.springframework.aop.support.AopUtils;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.ConnectionHolder;
import org.springframework.jdbc.datasource.DataSourceUtils;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.orm.jpa.EntityManagerFactoryUtils;
import org.springframework.orm.jpa.EntityManagerHolder;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.MySQLContainer;

import static com.Guimero.GestionTotal.PrivacyCanaries.Capture;
import static com.Guimero.GestionTotal.PrivacyCanaries.Kind;
import static com.Guimero.GestionTotal.PrivacyCanaries.Sink;
import static com.Guimero.GestionTotal.PrivacyCanaries.State;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.BEANS_READY;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.CAPTURE_FINAL;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.CAPTURE_LOGGING;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.CAPTURE_STREAMS;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.CASES;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.CLEANUP_DOCKER;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.CLEANUP_HTTP;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.CLEANUP_POOLS;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.CLEANUP_SMTP;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.CONTROL_ADMISSION;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.MYSQL_BIND;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.MYSQL_FACTORY;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.MYSQL_POST_START;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.MYSQL_START;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.SMTP_BIND;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.SMTP_OPEN;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.SPRING_PROPERTIES;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage.SPRING_START;
import static com.Guimero.GestionTotal.PrivacyRuntimePolicy.require;

/** Closed ten-case HTTP/MySQL/SMTP fixture. NOT run by default Surefire or by the pure preview tests. */
public final class DiagnosticPrivacyRuntimeIT {
    private static Scope CURRENT;
    @TestConfiguration(proxyBeanMethods = false)
    public static class MailConfiguration {
        @Bean JavaMailSenderImpl privacyMailSender() { require(CURRENT != null); CURRENT.smtp.requirePrivacySender(CURRENT.sender); return CURRENT.sender; }
    }
    private record Person(String username, String email, String password) { }
    private record Tokens(String access, String refresh) { }
    private interface Action { void run() throws Exception; }
    private static final ObjectMapper JSON = new ObjectMapper();

    public static void main(String[] args) {
        PrintStream protocol = System.out;
        var results = new LinkedHashMap<String, String>(); PrivacyRuntimePolicy.CASES.forEach(id -> results.put(id, "NOT_EXECUTED"));
        Scope scope = new Scope(protocol); CURRENT = scope;
        boolean safe = false, closed = false; String phase = "ADMISSION";
        try {
            scope.diagnostics.at(CONTROL_ADMISSION);
            require(args.length == 0); QaBoundary.require21();
            if (!QaBoundary.bindControl()) { System.exit(130); return; }
            scope.openCaptures(); // Before DockerClientFactory class initialization/loggers and dummy credentials.
            scope.capability = scope.diagnostics.step(CONTROL_ADMISSION, () -> QaBoundary.admitPrivacyRuntime(scope::close));
            scope.registry.register(Kind.PASSWORD, scope.capability.dbPassword);
            phase = "BOOTSTRAP"; scope.start(); phase = "CASES";
            scope.execute(results);
        } catch (Throwable failure) {
            scope.diagnostics.primary(protocol, QaBoundary.runId(), failure);
            protocol.println("CRM_QA_PRIVACY_FAILURE run=" + QaBoundary.runId() + " phase=" + phase);
        } finally {
            try { scope.close(); closed = scope.closed; safe = scope.safe; }
            catch (Throwable failure) { scope.diagnostics.secondary(protocol, QaBoundary.runId(), failure); protocol.println("CRM_QA_PRIVACY_FAILURE run=" + QaBoundary.runId() + " phase=CLEANUP"); }
            if (closed) try { QaBoundary.finishControl(); }
            catch (Throwable failure) { scope.diagnostics.secondary(protocol, QaBoundary.runId(), failure); closed = false; }
        }
        boolean passed = closed && safe && results.values().stream().allMatch("PASS"::equals);
        protocol.println("CRM_QA_PRIVACY_END run=" + QaBoundary.runId() + " tests=10 passed=" + results.values().stream().filter("PASS"::equals).count()
                + " requests=" + scope.requests.count() + " capture=" + (safe ? "SAFE" : "UNSAFE") + " closed=" + closed + " result=" + (passed ? "PASS" : "FAIL"));
        CURRENT = null; System.exit(passed ? 0 : 1);
    }
    private static final class Scope implements AutoCloseable {
        final PrintStream protocol;
        final PrivacyCanaries registry = new PrivacyCanaries();
        final PrivacyRuntimeDiagnostics diagnostics = new PrivacyRuntimeDiagnostics();
        final PrivacyRuntimePolicy.Requests requests = new PrivacyRuntimePolicy.Requests();
        final SqlDiagnostics sql = new SqlDiagnostics();
        final long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(285);
        QaBoundary.PrivacyRuntime capability;
        Capture bootstrap, debug;
        PrivacyLogCapture preSpringLogs, bootstrapLogs;
        PrintStream debugOutput;
        MySQLContainer<?> mysql;
        LoopbackSmtpFixture smtp;
        JavaMailSenderImpl sender;
        ServletWebServerApplicationContext context;
        HttpClient client;
        Window window;
        volatile boolean starting, closed, safe;
        Person publicUser, admin, created;
        Tokens publicTokens, adminTokens;
        String publicVerification;
        Scope(PrintStream protocol) { this.protocol = protocol; }
        void openCaptures() throws Exception {
            diagnostics.at(CAPTURE_STREAMS);
            bootstrap = new Capture(Set.of()); bootstrap.installSystemStreams();
            debug = new Capture(Set.of()); debugOutput = new PrintStream(debug.stream(Sink.MAIL_DEBUG), true, StandardCharsets.UTF_8);
            debugOutput.print("PRIVACY_MAIL_CAPTURE_CONTROL");
            diagnostics.step(CAPTURE_LOGGING, () -> { preSpringLogs = new PrivacyLogCapture(); require(preSpringLogs.installed()); return null; });
        }
        void active() throws Exception {
            require(!closed && System.nanoTime() < deadline && bootstrap != null && bootstrap.accepting()); capability.active();
            if (window != null) require(window.logs.installed() && window.streams.accepting());
        }
        synchronized void startMysqlAndSmtp() throws Exception {
            diagnostics.step(MYSQL_FACTORY, () -> { active(); mysql = capability.mysql(); return null; });
            diagnostics.step(MYSQL_START, () -> { mysql.start(); return null; });
            diagnostics.step(MYSQL_POST_START, () -> { active(); return null; });
            diagnostics.step(MYSQL_BIND, () -> capability.bind(mysql, diagnostics));
            diagnostics.step(SMTP_OPEN, () -> { active(); smtp = new LoopbackSmtpFixture(LoopbackSmtpFixture.Mode.ACCEPT); return null; });
            diagnostics.step(SMTP_BIND, () -> {
                sender = smtp.privacySender(debugOutput); registry.register(Kind.EMAIL, sender.getUsername());
                registry.register(Kind.PASSWORD, sender.getPassword()); smtp.requirePrivacySender(sender); return null;
            });
        }
        void start() throws Exception {
            startMysqlAndSmtp(); active();
            diagnostics.at(SPRING_PROPERTIES);
            String jdbc = capability.url();
            var properties = new LinkedHashMap<String, Object>();
            properties.put("spring.datasource.url", jdbc); properties.put("spring.datasource.username", capability.dbUser); properties.put("spring.datasource.password", capability.dbPassword);
            properties.put("spring.datasource.driver-class-name", "com.mysql.cj.jdbc.Driver"); properties.put("spring.jpa.hibernate.ddl-auto", "create-drop");
            properties.put("spring.flyway.enabled", "false"); properties.put("spring.jpa.show-sql", "true");
            properties.put("spring.jpa.properties.hibernate.jdbc.log.warnings", "true"); // Fixture-only: exercise the default warning producer.
            properties.put("spring.sql.init.mode", "never");
            properties.put("spring.datasource.hikari.connection-timeout", "5000"); properties.put("spring.datasource.hikari.initialization-fail-timeout", "5000");
            properties.put("spring.datasource.hikari.data-source-properties.connectTimeout", "5000"); properties.put("spring.datasource.hikari.data-source-properties.socketTimeout", "5000");
            properties.put("server.address", "127.0.0.1"); properties.put("server.port", "0"); properties.put("server.shutdown", "graceful");
            properties.put("spring.lifecycle.timeout-per-shutdown-phase", "5s");
            properties.put("spring.autoconfigure.exclude", "org.springframework.boot.autoconfigure.mail.MailSenderAutoConfiguration");
            properties.put("spring.mail.host", sender.getHost()); properties.put("spring.mail.port", Integer.toString(sender.getPort()));
            properties.put("spring.mail.username", sender.getUsername()); properties.put("spring.mail.password", sender.getPassword());
            properties.put("spring.mail.test-connection", "false"); properties.put("management.health.mail.enabled", "false");
            sender.getJavaMailProperties().forEach((key, value) -> properties.put("spring.mail.properties." + key, value.toString()));
            properties.put("contact.notification.to", "recipient@example.invalid"); registry.register(Kind.EMAIL, "recipient@example.invalid");
            properties.put("app.frontend-url", "http://localhost:4200"); properties.put("security.cors.allowed-origin", "http://localhost:4200");
            String jwtSecret = UUID.randomUUID().toString().repeat(2); registry.register(Kind.PASSWORD, jwtSecret);
            properties.put("security.jwt.secret", jwtSecret); properties.put("security.jwt.access-token-expiration", "600000"); properties.put("security.jwt.refresh-token-expiration", "600000");
            properties.put("security.email-verification.expiration", "86400000"); properties.put("security.email-verification.resend-cooldown", "60000");
            // Fixture-only: first real logout is still admitted; its immediate repeat exhausts this token's bucket.
            properties.put("security.rate-limit.policies.auth-logout-token.capacity", "1");
            properties.put("security.rate-limit.policies.auth-logout-token.window", "5m");
            // Existing cooldown semantics, not a global clock/rate-policy change. No disabling of SQL/security/mail diagnostics.
            properties.put("logging.level.org.springframework.security", "INFO"); properties.put("spring.main.banner-mode", "off");
            preSpringLogs.close(); require(preSpringLogs.evaluateOperation(registry).state() == State.CLEAN);
            var app = new SpringApplication(GestionTotalApplication.class, MailConfiguration.class); app.setAdditionalProfiles(PrivacyRuntimePolicy.PROFILE);
            app.addInitializers(application -> {
                try {
                    diagnostics.step(SPRING_PROPERTIES, () -> { capability.install(application, properties, smtp, sender); return null; });
                    // EnvironmentPrepared/logging configuration already happened, refresh/JPA/data has not.
                    diagnostics.step(CAPTURE_LOGGING, () -> { bootstrapLogs = new PrivacyLogCapture(); require(bootstrapLogs.installed()); return null; });
                } catch (Exception failure) { throw new IllegalStateException("PRIVACY_SPRING_ADMISSION_REJECTED"); }
            });
            starting = true;
            try { context = diagnostics.step(SPRING_START, () -> (ServletWebServerApplicationContext) app.run(new String[0])); }
            finally { starting = false; }
            diagnostics.at(BEANS_READY);
            active(); require(bootstrapLogs != null && bootstrapLogs.installed()); smtp.requirePrivacySender(context.getBean(JavaMailSenderImpl.class));
            capability.beansReady(context);
            rateLimitFixtureProperties();
            try (var connection = context.getBean(DataSource.class).getConnection()) { require(connection.isValid(2)); }
            client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).followRedirects(HttpClient.Redirect.NEVER)
                    .proxy(new ProxySelector() {
                        @Override public List<Proxy> select(URI uri) { return List.of(Proxy.NO_PROXY); }
                        @Override public void connectFailed(URI uri, SocketAddress address, IOException failure) { }
                    }).build();
            protocol.println("CRM_QA_READY run=" + capability.run + " pid=" + ProcessHandle.current().pid() + " java=21 profile=" + PrivacyRuntimePolicy.PROFILE + " db=MySQL");
        }
        Person person() {
            String id = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            var person = new Person("u" + id, "p" + id + "@example.invalid", "Pw-" + id + "!");
            registry.register(Kind.EMAIL, person.email()); registry.register(Kind.PASSWORD, person.password()); registry.register(Kind.BODY, person.username()); return person;
        }
        User seed(Person person, RoleEnum role, boolean enabled, boolean confirmed) {
            var user = new User(); user.setName("Real"); user.setLastname("Fixture"); user.setUsername(person.username()); user.setEmail(person.email());
            user.setPassword(context.getBean(PasswordEncoder.class).encode(person.password())); user.setRole(role); user.setEnabled(enabled); user.setEmailVerified(confirmed);
            return context.getBean(UserRepository.class).saveAndFlush(user);
        }
        Map<String, Object> registration(Person person) { return Map.of("name", "Real", "lastname", "Fixture", "username", person.username(), "email", person.email(), "password", person.password()); }
        User find(Person person) { return context.getBean(UserRepository.class).findByEmail(person.email()).orElseThrow(); }
        void rateLimitFixtureProperties() {
            var actual = context.getBean(RateLimitProperties.class); var defaults = new RateLimitProperties();
            require(actual.isEnabled() && actual.isMetricsEnabled() && actual.getMode() == RateLimitProperties.Mode.ENFORCE
                    && actual.getOperations().isEmpty() && actual.getGlobalConcurrency() == defaults.getGlobalConcurrency()
                    && actual.getPolicies().keySet().equals(defaults.getPolicies().keySet()));
            defaults.getPolicies().forEach((name, expected) -> {
                var observed = actual.getPolicies().get(name);
                require(observed.isEnabled() && observed.getWindow().equals(expected.getWindow())
                        && observed.getCapacity() == (name.equals("auth-logout-token") ? 1 : expected.getCapacity()));
            });
        }
        JsonNode http(String method, String path, Object body, String token, int status) throws Exception {
            return httpBytes(method, path, body == null ? null : JSON.writeValueAsBytes(body), token, status);
        }
        // Original bytes, not a JSON string value: malformed syntax must reach Spring's converter.
        JsonNode httpBytes(String method, String path, byte[] body, String token, int status) throws Exception {
            require(body == null || body.length <= 4096);
            active(); requests.admit(); smtp.requirePrivacySender(sender);
            require(PrivacyRuntimePolicy.httpPath(method, path));
            var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + context.getWebServer().getPort() + path)).timeout(Duration.ofSeconds(5));
            if (token != null) request.header("Authorization", "Bearer " + token);
            request.header("Content-Type", "application/json"); request.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(body));
            var future = client.sendAsync(request.build(), ignored -> new BoundedBody());
            HttpResponse<String> response;
            try { response = future.get(5, TimeUnit.SECONDS); } catch (Exception failure) { future.cancel(true); throw new IllegalStateException("PRIVACY_HTTP_FAILED"); }
            // Capture original diagnostic bytes even when the status assertion is about to fail.
            if (response.statusCode() >= 400) window.diagnostic.stream(Sink.DIAGNOSTIC).write(response.body().getBytes(StandardCharsets.UTF_8));
            require(response.statusCode() == status);
            require(response.headers().allValues("Authorization").isEmpty());
            if (status == 429) {
                var retry = response.headers().allValues("Retry-After");
                require(retry.size() == 1 && retry.getFirst().matches("[0-9]{1,18}") && Long.parseLong(retry.getFirst()) > 0);
            }
            return response.body().isBlank() ? JSON.createObjectNode() : JSON.readTree(response.body());
        }
        void rateLimited(JsonNode response) {
            var fields = new HashSet<String>(); response.fieldNames().forEachRemaining(fields::add);
            require(response.isObject() && fields.equals(Set.of("status", "code", "message", "errors"))
                    && response.path("status").isIntegralNumber() && response.path("status").intValue() == 429
                    && response.path("code").isTextual() && response.path("code").asText().equals("RATE_LIMIT_EXCEEDED")
                    && response.path("message").isTextual() && response.path("message").asText().equals("Demasiadas solicitudes. Reintenta mas tarde.")
                    && response.path("errors").isObject() && response.path("errors").isEmpty());
        }
        double decisions(String operation, String policy, String result) {
            return context.getBean(MeterRegistry.class).find("crm.rate.limit.decisions")
                    .tags("operation", operation, "policy", policy, "result", result, "mode", "enforce")
                    .counters().stream().mapToDouble(counter -> counter.count()).sum();
        }
        void badRequest(JsonNode response, String code, String message, Map<String, List<String>> errors) {
            var fields = new HashSet<String>(); response.fieldNames().forEachRemaining(fields::add);
            require(response.isObject() && fields.equals(Set.of("status", "code", "message", "errors"))
                    && response.path("status").isIntegralNumber() && response.path("status").intValue() == 400
                    && response.path("code").isTextual() && response.path("code").asText().equals(code)
                    && response.path("message").isTextual() && response.path("message").asText().equals(message)
                    && response.path("errors").equals(JSON.valueToTree(errors)));
        }
        // Fresh scalar queries: no entity/first-level-cache equality and no count-only update blind spot.
        // Only these six small fixture tables, all persisted scalar fields; not a full-DB audit.
        List<List<List<Object>>> rejectionSnapshot() throws Exception {
            active();
            try (var manager = context.getBean(EntityManagerFactory.class).createEntityManager()) {
                var snapshot = new ArrayList<List<List<Object>>>();
                for (String query : List.of(
                        "select u.id,u.name,u.lastname,u.username,u.email,u.password,u.role,u.enabled,u.emailVerified,u.createdAt,u.updatedAt from User u order by u.id",
                        "select t.id,t.user.id,t.tokenHash,t.createdAt,t.expiresAt,t.consumedAt from EmailVerificationToken t order by t.id",
                        "select c.id,c.name,c.email,c.company,c.subject,c.message,c.createdAt from Contact c order by c.id",
                        "select c.id,c.name,c.cuit,c.email,c.phone,c.enabled,c.createdAt,c.updatedAt from Company c order by c.id",
                        "select c.id,c.name,c.lastname,c.email,c.dni,c.dateOfBirth,c.phone,c.status,c.enabled,c.company.id,c.responsibleUser.id,c.createdAt,c.updatedAt from Client c order by c.id",
                        "select t.id,t.title,t.description,t.dueDate,t.status,t.enabled,t.client.id,t.assignedUser.id,t.createdAt,t.updatedAt from Task t order by t.id")) {
                    var rows = manager.createQuery(query, Object[].class).setMaxResults(65).getResultList();
                    require(rows.size() <= 64); // Reject an incomplete projection, never accept a truncated snapshot.
                    snapshot.add(rows.stream().map(Arrays::asList).toList());
                }
                return snapshot;
            }
        }
        void rejectedWithoutWrites(Action request) throws Exception {
            var before = rejectionSnapshot(); int attempts = smtp.attemptCount(); require(smtp.noPendingAttempts());
            request.run();
            require(before.equals(rejectionSnapshot()));
            require(smtp.attemptCount() == attempts && smtp.noPendingAttempts());
        }
        Tokens tokens(JsonNode body, String role) {
            require(body.size() == 3 && body.hasNonNull("access") && body.hasNonNull("refresh") && role.equals(body.path("role").asText()));
            var tokens = new Tokens(body.get("access").asText(), body.get("refresh").asText());
            registry.register(Kind.ACCESS, tokens.access()); registry.register(Kind.REFRESH, tokens.refresh()); return tokens;
        }
        void userResponse(JsonNode body, Person person) {
            var fields = new HashSet<String>(); body.fieldNames().forEachRemaining(fields::add);
            require(fields.equals(Set.of("id", "name", "lastname", "username", "email", "role", "enabled", "createdAt", "updatedAt"))
                    && body.path("email").asText().equals(person.email()) && body.path("role").asText().equals("USER"));
        }
        String mail(Person person, LoopbackSmtpFixture.Status status, boolean verification) throws Exception {
            var attempt = smtp.takeAttempt(); require(attempt != null && attempt.status() == status && attempt.payload() != null);
            var mime = new MimeMessage(Session.getInstance(new Properties()), new ByteArrayInputStream(attempt.payload().getBytes(StandardCharsets.UTF_8)));
            require(mime.getAllRecipients().length == 1 && mime.getAllRecipients()[0].toString().equals(person.email())
                    && mime.getFrom().length == 1 && mime.getFrom()[0].toString().equals(sender.getUsername())
                    && mime.getRecipients(Message.RecipientType.CC) == null && mime.getRecipients(Message.RecipientType.BCC) == null);
            String text = mime.getContent().toString();
            if (!verification) return text;
            var matcher = Pattern.compile("http://localhost:4200/verificar-email\\?token=([A-Za-z0-9_-]{32,256})").matcher(text);
            require(matcher.find()); String token = matcher.group(1); registry.register(Kind.VERIFICATION, token); return token;
        }
        void execute(Map<String, String> results) throws Exception {
            List<Action> actions = List.of(this::r01, this::r02, this::r03, this::r04, this::r05, this::r06, this::r07, this::r08, this::r09);
            boolean failed = false;
            for (int i = 0; i < actions.size(); i++) {
                String id = PrivacyRuntimePolicy.CASES.get(i);
                if (!failed) {
                    diagnostics.at(CASES);
                    try (var current = new Window(this)) { window = current; actions.get(i).run(); results.put(id, "PASS"); }
                    catch (Throwable failure) { diagnostics.primary(protocol, capability.run, failure); results.put(id, "FAIL"); failed = true; }
                    finally { window = null; }
                }
                protocol.println("CRM_QA_PRIVACY_CASE run=" + capability.run + " id=" + id + " result=" + results.get(id));
            }
            try { close(); results.put("REAL-R10", closed && safe ? "PASS" : "FAIL"); }
            catch (Throwable failure) { diagnostics.secondary(protocol, capability.run, failure); results.put("REAL-R10", "FAIL"); }
            protocol.println("CRM_QA_PRIVACY_CASE run=" + capability.run + " id=REAL-R10 result=" + results.get("REAL-R10"));
        }
        void r01() throws Exception {
            publicUser = person(); var response = http("POST", "/api/auth/register", registration(publicUser), null, 201);
            require(response.size() == 1 && response.path("message").asText().equals("Cuenta creada. Revisá tu correo para confirmar la dirección."));
            var user = find(publicUser); require(user.getRole() == RoleEnum.USER && user.getEnabled() && !user.getEmailVerified());
            publicVerification = mail(publicUser, LoopbackSmtpFixture.Status.ACCEPTED, true);
            var stored = context.getBean(EmailVerificationTokenRepository.class).findByUser(user).orElseThrow();
            require(stored.getTokenHash().length() == 64 && stored.getTokenHash().equals(HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(publicVerification.getBytes(StandardCharsets.UTF_8)))));
        }
        void r02() throws Exception {
            admin = person(); seed(admin, RoleEnum.ADMIN, true, true);
            adminTokens = tokens(http("POST", "/api/auth/login", Map.of("email", admin.email(), "password", admin.password()), null, 200), "ADMIN");
            created = person(); var response = http("POST", "/api/users", registration(created), adminTokens.access(), 201);
            userResponse(response, created);
            require(!find(created).getEmailVerified()); mail(created, LoopbackSmtpFixture.Status.ACCEPTED, true);
        }
        void r03() throws Exception {
            http("POST", "/api/auth/verify-email", Map.of("token", publicVerification), null, 200);
            http("POST", "/api/auth/verify-email", Map.of("token", publicVerification), null, 200); require(find(publicUser).getEmailVerified());
            http("POST", "/api/auth/resend-verification", Map.of("email", created.email()), null, 200); // cooldown: no new mail
            require(smtp.noPendingAttempts());
            var unknown = person(); http("POST", "/api/auth/resend-verification", Map.of("email", unknown.email()), null, 200);
            require(smtp.noPendingAttempts());
            var pending = find(created); var repository = context.getBean(EmailVerificationTokenRepository.class);
            var old = repository.findByUser(pending).orElseThrow(); old.setCreatedAt(Instant.now().minusSeconds(120)); old.setExpiresAt(Instant.now().minusSeconds(1)); repository.saveAndFlush(old);
            // Real expiry path: keep the actual emitted token by replacing the token row with a fixture-known raw token hash.
            String expired = UUID.randomUUID().toString(); registry.register(Kind.VERIFICATION, expired);
            old.setTokenHash(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(expired.getBytes(StandardCharsets.UTF_8)))); repository.saveAndFlush(old);
            require(http("POST", "/api/auth/verify-email", Map.of("token", expired), null, 400).path("code").asText().equals("EMAIL_VERIFICATION_FAILED"));
            http("POST", "/api/auth/resend-verification", Map.of("email", created.email()), null, 200);
            String replacement = mail(created, LoopbackSmtpFixture.Status.ACCEPTED, true);
            http("POST", "/api/auth/verify-email", Map.of("token", replacement), null, 200); require(find(created).getEmailVerified());
        }
        void r04() throws Exception {
            publicTokens = tokens(http("POST", "/api/auth/login", Map.of("email", publicUser.email(), "password", publicUser.password()), null, 200), "USER");
            var disabled = person(); seed(disabled, RoleEnum.USER, false, true);
            http("POST", "/api/auth/login", Map.of("email", disabled.email(), "password", disabled.password()), null, 401);
            var pending = person(); seed(pending, RoleEnum.USER, true, false);
            http("POST", "/api/auth/login", Map.of("email", pending.email(), "password", pending.password()), null, 403);
            http("POST", "/api/auth/login", Map.of("email", publicUser.email(), "password", disabled.password()), null, 401);
            r04BadRequests();
            r04PrefilterRateLimit();
        }
        void r04BadRequests() throws Exception {
            // R04-MALFORMED: all three registered canaries occur before the deliberately unfinished value.
            var malformed = person();
            String json = JSON.writeValueAsString(registration(malformed));
            byte[] original = (json.substring(0, json.length() - 1) + ",\"unfinished\":").getBytes(StandardCharsets.UTF_8);
            rejectedWithoutWrites(() -> badRequest(httpBytes("POST", "/api/auth/register", original, null, 400),
                    "MALFORMED_REQUEST", "El cuerpo de la solicitud no es válido", Map.of()));

            // R04-VALIDATION: nonblank rejected values >=8 chars; email syntax and both size constraints.
            var invalid = new com.Guimero.GestionTotal.Dtos.User.CreateUserDTO("Real", "Fixture",
                    "body-" + UUID.randomUUID(), "invalid-" + UUID.randomUUID().toString().substring(0, 12),
                    "password-" + UUID.randomUUID().toString().repeat(2));
            registry.register(Kind.BODY, invalid.username()); registry.register(Kind.EMAIL, invalid.email()); registry.register(Kind.PASSWORD, invalid.password());
            var expected = new TreeMap<String, List<String>>();
            // Resolve the existing Bean Validation messages in the active locale, not rejectedValue/toString.
            var violations = context.getBean(Validator.class).validate(invalid);
            for (var violation : violations) {
                String field = violation.getPropertyPath().toString();
                require(!expected.containsKey(field)); expected.put(field, List.of(violation.getMessage()));
            }
            require(expected.keySet().equals(Set.of("username", "email", "password")) && violations.size() == 3);
            rejectedWithoutWrites(() -> badRequest(http("POST", "/api/auth/register", invalid, null, 400),
                    "VALIDATION_ERROR", "Los datos enviados no son válidos", expected));
        }
        void r04PrefilterRateLimit() throws Exception {
            // R04-429-PREFILTER: real concurrency permits, no HTTP flood, mock or injected exception.
            var limiter = context.getBean(RateLimitService.class);
            int capacity = context.getBean(RateLimitProperties.class).getGlobalConcurrency(), acquired = 0;
            require(limiter.activeRequests() == 0);
            var rejected = person();
            double concurrency = decisions("application", "concurrency", "reject");
            double ip = decisions("auth-register", "auth-register-ip", "allow");
            double email = decisions("auth-register", "auth-register-email", "allow");
            try {
                for (; acquired < capacity; acquired++) require(limiter.enter(RateLimitProperties.Mode.ENFORCE));
                require(limiter.activeRequests() == capacity);
                rejectedWithoutWrites(() -> rateLimited(http("POST", "/api/auth/register", registration(rejected), null, 429)));
                require(decisions("application", "concurrency", "reject") == concurrency + 1
                        && decisions("auth-register", "auth-register-ip", "allow") == ip
                        && decisions("auth-register", "auth-register-email", "allow") == email);
            } finally {
                for (int i = 0; i < acquired; i++) limiter.leave();
            }
            require(limiter.activeRequests() == 0);
        }
        void r05() throws Exception {
            var rotated = tokens(http("POST", "/api/auth/refresh", Map.of("refresh", publicTokens.refresh()), null, 200), "USER");
            http("POST", "/api/auth/refresh", Map.of("refresh", publicTokens.refresh()), null, 401);
            http("POST", "/api/auth/refresh", Map.of("refresh", rotated.access()), null, 401);
            http("POST", "/api/auth/logout", Map.of("refresh", rotated.refresh()), null, 204);
            r05ServiceRateLimit(rotated.refresh());
            http("POST", "/api/auth/refresh", Map.of("refresh", rotated.refresh()), null, 401); publicTokens = rotated;
        }
        void r05ServiceRateLimit(String refresh) throws Exception {
            // R05-429-SERVICE: repeat the same registered real token after the admitted logout above.
            // AuthService.logout -> RateLimitService.checkToken -> real bucket rejection -> GlobalExceptionHandler.
            double rejected = decisions("auth-logout", "auth-logout-token", "reject");
            double ip = decisions("auth-logout", "auth-logout-ip", "allow");
            double global = decisions("auth-logout", "auth-logout-global", "allow");
            double concurrency = decisions("application", "concurrency", "reject");
            rejectedWithoutWrites(() -> rateLimited(http("POST", "/api/auth/logout", Map.of("refresh", refresh), null, 429)));
            require(decisions("auth-logout", "auth-logout-token", "reject") == rejected + 1
                    && decisions("auth-logout", "auth-logout-ip", "allow") == ip + 1
                    && decisions("auth-logout", "auth-logout-global", "allow") == global + 1
                    && decisions("application", "concurrency", "reject") == concurrency);
        }
        void r06() throws Exception {
            try {
                smtp.nextMode(LoopbackSmtpFixture.Mode.REJECT_DATA); var person = person();
                http("POST", "/api/auth/register", registration(person), null, 201);
                require(!find(person).getEmailVerified()); mail(person, LoopbackSmtpFixture.Status.REJECTED, true); smtp.nextMode(LoopbackSmtpFixture.Mode.ACCEPT);
                r06VerificationFailure(LoopbackSmtpFixture.Mode.TIMEOUT_DATA, LoopbackSmtpFixture.Status.TIMED_OUT);
                r06VerificationFailure(LoopbackSmtpFixture.Mode.CLOSE_DATA, LoopbackSmtpFixture.Status.CONNECTION_CLOSED);
            } finally { smtp.nextMode(LoopbackSmtpFixture.Mode.ACCEPT); }
        }
        void r06VerificationFailure(LoopbackSmtpFixture.Mode mode, LoopbackSmtpFixture.Status expected) throws Exception {
            // Direct PUBLIC service creation; no extra HTTP, authentication or delivery/acceptance claim.
            var person = person(); var before = rejectionSnapshot();
            require(before.getFirst().stream().noneMatch(row -> person.username().equals(row.get(3)) || person.email().equals(row.get(4))));
            int attempts = smtp.attemptCount(); require(smtp.noPendingAttempts());
            smtp.requirePrivacySender(sender); smtp.nextMode(mode);
            var factory = context.getBean(EntityManagerFactory.class);
            require(!TransactionSynchronizationManager.isActualTransactionActive() && !TransactionSynchronizationManager.hasResource(factory));
            var service = context.getBean(com.Guimero.GestionTotal.Services.Interfaces.IUserService.class);
            require(AopUtils.isAopProxy(service)
                    && AopUtils.getTargetClass(service) == com.Guimero.GestionTotal.Services.UserService.class);
            int[] degraded = {0}, completion = {-1}; var manager = new EntityManager[1];
            com.Guimero.GestionTotal.Dtos.User.UserResponseDTO response;
            String token; Instant started, committed; LocalDateTime userStarted;
            // The child temporarily replaces the parent's hooks; only the child captures these service events.
            // Observe only after original bounded event capture, then restore the parent before snapshots.
            var logs = new PrivacyLogCapture((source, event) -> {
                if (!"com.Guimero.GestionTotal.Services.EmailVerificationService".equals(source)) return;
                String message = "No se pudo enviar la confirmación de email; envío degradado (sin diagnóstico individual)";
                require(event.getLevel() == ch.qos.logback.classic.Level.ERROR && message.equals(event.getMessage())
                        && message.equals(event.getFormattedMessage()) && event.getThrowableProxy() == null
                        && (event.getArgumentArray() == null || event.getArgumentArray().length == 0));
                require(++degraded[0] == 1 && TransactionSynchronizationManager.isActualTransactionActive());
                var resource = TransactionSynchronizationManager.getResource(factory); require(resource instanceof EntityManagerHolder);
                manager[0] = ((EntityManagerHolder) resource).getEntityManager();
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void afterCompletion(int outcome) { completion[0] = outcome; }
                });
            });
            try {
                require(logs.installed()); started = Instant.now(); userStarted = LocalDateTime.now();
                response = service.create(new com.Guimero.GestionTotal.Dtos.User.CreateUserDTO("Real", "Fixture", person.username(), person.email(), person.password()),
                        com.Guimero.GestionTotal.Services.Interfaces.IUserService.CreationOrigin.PUBLIC);
                committed = Instant.now();
                require(degraded[0] == 1 && completion[0] == TransactionSynchronization.STATUS_COMMITTED
                        && manager[0] != null && !manager[0].isOpen() && !TransactionSynchronizationManager.hasResource(factory)
                        && !TransactionSynchronizationManager.isActualTransactionActive());
                require(response.id() != null && response.role() == RoleEnum.USER && Boolean.TRUE.equals(response.enabled())
                        && response.name().equals("Real") && response.lastname().equals("Fixture")
                        && response.username().equals(person.username()) && response.email().equals(person.email())
                        && response.createdAt() != null && response.updatedAt() != null && !response.updatedAt().isBefore(response.createdAt()));
                token = mail(person, expected, true); // Complete failed DATA attempt; registers raw MIME token before retrospective evaluation.
                require(smtp.attemptCount() == attempts + 1 && smtp.noPendingAttempts()); smtp.requirePrivacySender(sender);
            } finally {
                logs.close(); require(logs.evaluateOperation(registry).state() == State.CLEAN);
            }
            active(); // Parent hooks must be installed again before any fresh query/delta oracle.
            var after = rejectionSnapshot(); var added = new ArrayList<List<Object>>();
            for (int table = 0; table < 2; table++) {
                int ownerColumn = table == 0 ? 0 : 1;
                var newRows = after.get(table).stream().filter(row -> response.id().equals(row.get(ownerColumn))).toList();
                require(newRows.size() == 1 && after.get(table).size() == before.get(table).size() + 1);
                require(before.get(table).equals(after.get(table).stream().filter(row -> !response.id().equals(row.get(ownerColumn))).toList()));
                added.add(newRows.getFirst());
            }
            for (int table = 2; table < 6; table++) require(before.get(table).equals(after.get(table)));
            var user = added.getFirst(); var stored = added.get(1);
            require(user.get(1).equals("Real") && user.get(2).equals("Fixture") && user.get(3).equals(person.username())
                    && user.get(4).equals(person.email()) && user.get(6) == RoleEnum.USER
                    && Boolean.TRUE.equals(user.get(7)) && Boolean.FALSE.equals(user.get(8))
                    && !person.password().equals(user.get(5)) && context.getBean(PasswordEncoder.class).matches(person.password(), (String) user.get(5)));
            var createdAt = (LocalDateTime) user.get(9); var updatedAt = (LocalDateTime) user.get(10);
            require(createdAt != null && updatedAt != null && !createdAt.isBefore(userStarted.minusNanos(1_000_000))
                    && !updatedAt.isBefore(createdAt) && !updatedAt.isAfter(LocalDateTime.now().plusSeconds(1)));
            String expectedHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
            var tokenCreated = (Instant) stored.get(3); var tokenExpires = (Instant) stored.get(4);
            long expiration = context.getEnvironment().getRequiredProperty("security.email-verification.expiration", Long.class);
            require(stored.get(0) != null && expectedHash.equals(stored.get(2)) && !token.equals(stored.get(2)) && stored.get(5) == null
                    && tokenCreated != null && tokenExpires != null && !tokenCreated.isBefore(started.minusMillis(1))
                    && !tokenCreated.isAfter(committed.plusMillis(1)) && tokenExpires.equals(tokenCreated.plusMillis(expiration)) && tokenExpires.isAfter(committed));
            r06VerificationResendFailure(person, token, mode, expected); // Only after all accepted creation oracles above.
            require(logs.evaluateOperation(registry).state() == State.CLEAN); // Include any subsequently registered token IDs/hashes retrospectively.
        }
        void r06VerificationResendFailure(Person person, String previousToken, LoopbackSmtpFixture.Mode mode, LoopbackSmtpFixture.Status expected) throws Exception {
            var factory = context.getBean(EntityManagerFactory.class);
            require(!TransactionSynchronizationManager.isActualTransactionActive() && !TransactionSynchronizationManager.hasResource(factory));
            var user = find(person); UUID userId = user.getId();
            String previousHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(previousToken.getBytes(StandardCharsets.UTF_8)));
            registry.register(Kind.BODY, userId.toString()); registry.register(Kind.BODY, previousHash);
            var repository = context.getBean(EmailVerificationTokenRepository.class);
            var previous = repository.findByUser(user).orElseThrow(); UUID previousId = previous.getId();
            registry.register(Kind.BODY, previousId.toString());
            require(user.getRole() == RoleEnum.USER && user.getEnabled() && !user.getEmailVerified()
                    && previousHash.equals(previous.getTokenHash()) && previous.getConsumedAt() == null && previous.getExpiresAt().isAfter(Instant.now()));
            // Explicit fixture-only preparation, not a resend effect: age only this token's createdAt, retain valid expiry.
            long cooldown = context.getEnvironment().getRequiredProperty("security.email-verification.resend-cooldown", Long.class);
            require(cooldown >= 0); previous.setCreatedAt(Instant.now().minusMillis(cooldown).minusSeconds(1)); repository.saveAndFlush(previous);
            require(!TransactionSynchronizationManager.isActualTransactionActive() && !TransactionSynchronizationManager.hasResource(factory));
            var before = rejectionSnapshot(); // Baseline AFTER the committed fixture preparation, never against the original creation snapshot.
            var ownBefore = before.get(1).stream().filter(row -> userId.equals(row.get(1))).toList(); require(ownBefore.size() == 1);
            require(previousId.equals(ownBefore.getFirst().getFirst()) && previousHash.equals(ownBefore.getFirst().get(2))
                    && ((Instant) ownBefore.getFirst().get(3)).plusMillis(cooldown).isBefore(Instant.now())
                    && ((Instant) ownBefore.getFirst().get(4)).isAfter(Instant.now()) && ownBefore.getFirst().get(5) == null);
            int attempts = smtp.attemptCount(); require(smtp.noPendingAttempts()); smtp.requirePrivacySender(sender); smtp.nextMode(mode);
            var service = context.getBean(com.Guimero.GestionTotal.Services.EmailVerificationService.class);
            require(AopUtils.isAopProxy(service)
                    && AopUtils.getTargetClass(service) == com.Guimero.GestionTotal.Services.EmailVerificationService.class);
            int[] degraded = {0}, completion = {-1}; var manager = new EntityManager[1];
            String replacementToken, replacementHash; Instant started, committed;
            var logs = new PrivacyLogCapture((source, event) -> {
                if (!"com.Guimero.GestionTotal.Services.EmailVerificationService".equals(source)) return;
                String message = "No se pudo enviar la confirmación de email; envío degradado (sin diagnóstico individual)";
                require(event.getLevel() == ch.qos.logback.classic.Level.ERROR && message.equals(event.getMessage())
                        && message.equals(event.getFormattedMessage()) && event.getThrowableProxy() == null
                        && (event.getArgumentArray() == null || event.getArgumentArray().length == 0));
                require(++degraded[0] == 1 && TransactionSynchronizationManager.isActualTransactionActive());
                var resource = TransactionSynchronizationManager.getResource(factory); require(resource instanceof EntityManagerHolder);
                manager[0] = ((EntityManagerHolder) resource).getEntityManager();
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void afterCompletion(int outcome) { completion[0] = outcome; }
                });
            });
            try {
                require(logs.installed()); started = Instant.now();
                service.resend(person.email()); // Real service, no extra registration, HTTP, authentication or verification endpoint.
                committed = Instant.now();
                require(degraded[0] == 1 && completion[0] == TransactionSynchronization.STATUS_COMMITTED
                        && manager[0] != null && !manager[0].isOpen() && !TransactionSynchronizationManager.hasResource(factory)
                        && !TransactionSynchronizationManager.isActualTransactionActive());
                replacementToken = mail(person, expected, true); require(!previousToken.equals(replacementToken));
                replacementHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(replacementToken.getBytes(StandardCharsets.UTF_8)));
                registry.register(Kind.BODY, replacementHash); // Raw token is already registered by the functional MIME parser.
                require(smtp.attemptCount() == attempts + 1 && smtp.noPendingAttempts()); smtp.requirePrivacySender(sender);
            } finally {
                logs.close(); require(logs.evaluateOperation(registry).state() == State.CLEAN);
            }
            active(); // AR36-F1: restore/verify parent hooks before all fresh scalar queries and replacement oracles.
            var after = rejectionSnapshot();
            for (int table = 0; table < 6; table++) if (table != 1) require(before.get(table).equals(after.get(table)));
            require(before.get(1).size() == after.get(1).size());
            var ownAfter = after.get(1).stream().filter(row -> userId.equals(row.get(1))).toList(); require(ownAfter.size() == 1);
            require(before.get(1).stream().filter(row -> !userId.equals(row.get(1))).toList()
                    .equals(after.get(1).stream().filter(row -> !userId.equals(row.get(1))).toList()));
            require(after.get(1).stream().noneMatch(row -> previousId.equals(row.getFirst()) || previousHash.equals(row.get(2))));
            var stored = ownAfter.getFirst(); var tokenCreated = (Instant) stored.get(3); var tokenExpires = (Instant) stored.get(4);
            long expiration = context.getEnvironment().getRequiredProperty("security.email-verification.expiration", Long.class);
            require(stored.getFirst() != null && !previousId.equals(stored.getFirst()) && replacementHash.equals(stored.get(2))
                    && !previousHash.equals(stored.get(2)) && !replacementToken.equals(stored.get(2)) && stored.get(5) == null
                    && tokenCreated != null && tokenExpires != null && !tokenCreated.isBefore(started.minusMillis(1))
                    && !tokenCreated.isAfter(committed.plusMillis(1)) && tokenExpires.equals(tokenCreated.plusMillis(expiration)) && tokenExpires.isAfter(committed));
            registry.register(Kind.BODY, stored.getFirst().toString());
            // The generated row ID is only known after the parent-side snapshot; the closed child retains its original bytes.
            require(logs.evaluateOperation(registry).state() == State.CLEAN);
            r06RejectOldTokenAndConfirmReplacement(person, previousToken, replacementToken);
        }
        void r06RejectOldTokenAndConfirmReplacement(Person person, String previousToken, String replacementToken) throws Exception {
            var factory = context.getBean(EntityManagerFactory.class);
            require(!TransactionSynchronizationManager.isActualTransactionActive() && !TransactionSynchronizationManager.hasResource(factory));
            var service = context.getBean(com.Guimero.GestionTotal.Services.EmailVerificationService.class);
            require(AopUtils.isAopProxy(service)
                    && AopUtils.getTargetClass(service) == com.Guimero.GestionTotal.Services.EmailVerificationService.class);
            rejectedWithoutWrites(() -> { // This call really rejects the superseded token; no synthetic exception or HTTP status.
                com.Guimero.GestionTotal.Exceptions.EmailVerificationException failure = null;
                try { service.verify(previousToken); }
                catch (com.Guimero.GestionTotal.Exceptions.EmailVerificationException rejected) { failure = rejected; }
                require(failure != null && !TransactionSynchronizationManager.isActualTransactionActive() && !TransactionSynchronizationManager.hasResource(factory));
                var response = context.getBean(com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler.class).handleEmailVerification(failure);
                byte[] original = JSON.writeValueAsBytes(response); window.diagnostic.stream(Sink.DIAGNOSTIC).write(original);
                String message = "El enlace de confirmación no es válido o ya venció";
                require(message.equals(failure.getMessage()));
                badRequest(JSON.readTree(original), "EMAIL_VERIFICATION_FAILED", message, Map.of()); // Direct advice body, not received HTTP400.
            });
            var before = rejectionSnapshot();
            var pending = before.get(0).stream().filter(row -> person.username().equals(row.get(3)) && person.email().equals(row.get(4))).toList();
            require(pending.size() == 1); var userBefore = pending.getFirst(); UUID userId = (UUID) userBefore.getFirst();
            var tokensBefore = before.get(1).stream().filter(row -> userId.equals(row.get(1))).toList(); require(tokensBefore.size() == 1);
            var tokenBefore = tokensBefore.getFirst();
            String replacementHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(replacementToken.getBytes(StandardCharsets.UTF_8)));
            require(userBefore.get(6) == RoleEnum.USER && Boolean.TRUE.equals(userBefore.get(7)) && Boolean.FALSE.equals(userBefore.get(8))
                    && replacementHash.equals(tokenBefore.get(2)) && tokenBefore.get(5) == null);
            int attempts = smtp.attemptCount(); require(smtp.noPendingAttempts());
            Instant started = Instant.now(); LocalDateTime updateStarted = LocalDateTime.now();
            service.verify(replacementToken); // Service owns its real BusinessTransactions commit; no outer fixture transaction.
            Instant finished = Instant.now(); LocalDateTime updateFinished = LocalDateTime.now();
            require(!TransactionSynchronizationManager.isActualTransactionActive() && !TransactionSynchronizationManager.hasResource(factory));
            var after = rejectionSnapshot();
            var userAfter = after.get(0).stream().filter(row -> userId.equals(row.getFirst())).findFirst().orElseThrow();
            var tokenAfter = after.get(1).stream().filter(row -> tokenBefore.getFirst().equals(row.getFirst())).findFirst().orElseThrow();
            var previousUpdated = (LocalDateTime) userBefore.get(10); var updated = (LocalDateTime) userAfter.get(10);
            var consumed = (Instant) tokenAfter.get(5);
            require(updated != null && previousUpdated != null && !updated.isBefore(previousUpdated)
                    && (updated.equals(previousUpdated) || !updated.isBefore(updateStarted.minusNanos(1_000_000))
                    && !updated.isAfter(updateFinished.plusNanos(1_000_000)))); // Equal persisted precision is allowed, arbitrary dates are not.
            require(consumed != null && !consumed.isBefore(started.minusMillis(1)) && !consumed.isAfter(finished.plusMillis(1)));
            var expected = new ArrayList<>(before);
            var expectedUsers = new ArrayList<>(before.get(0)); var expectedUser = new ArrayList<>(userBefore);
            expectedUser.set(8, true); expectedUser.set(10, updated); // Only emailVerified and the bounded onUpdate timestamp may change.
            expectedUsers.set(before.get(0).indexOf(userBefore), expectedUser); expected.set(0, expectedUsers);
            var expectedTokens = new ArrayList<>(before.get(1)); var expectedToken = new ArrayList<>(tokenBefore);
            expectedToken.set(5, consumed); expectedTokens.set(before.get(1).indexOf(tokenBefore), expectedToken); expected.set(1, expectedTokens);
            require(expected.equals(after)); // Full projections retain all IDs, hashes, roles, enabled, password, other fields/rows/tables and counts.
            require(smtp.attemptCount() == attempts && smtp.noPendingAttempts());
            rejectedWithoutWrites(() -> { // Successful NO-OP, not rejection: the legacy wrapper only checks unchanged scalar projections/SMTP.
                service.verify(replacementToken);
                require(!TransactionSynchronizationManager.isActualTransactionActive() && !TransactionSynchronizationManager.hasResource(factory));
            });
        }
        Map<String, Object> contact(Person person) {
            String body = "contact-" + UUID.randomUUID(); registry.register(Kind.BODY, body);
            return Map.of("name", "Real", "email", person.email(), "company", "Fixture", "subject", "Consulta", "message", body);
        }
        void contactMail(Map<String, Object> body, LoopbackSmtpFixture.Status status) throws Exception {
            var attempt = smtp.takeAttempt(); require(attempt != null && attempt.status() == status);
            var mime = new MimeMessage(Session.getInstance(new Properties()), new ByteArrayInputStream(attempt.payload().getBytes(StandardCharsets.UTF_8)));
            require(mime.getAllRecipients().length == 1 && mime.getAllRecipients()[0].toString().equals("recipient@example.invalid")
                    && mime.getFrom().length == 1 && mime.getFrom()[0].toString().equals(sender.getUsername())
                    && mime.getRecipients(Message.RecipientType.CC) == null && mime.getRecipients(Message.RecipientType.BCC) == null
                    && mime.getReplyTo().length == 1 && mime.getReplyTo()[0].toString().equals(body.get("email")) && mime.getContent().toString().contains(body.get("message").toString()));
        }
        void r07() throws Exception {
            var body = contact(publicUser); var response = http("POST", "/api/contact-message", body, null, 201);
            contactResponse(response, body); contactMail(body, LoopbackSmtpFixture.Status.ACCEPTED);
            require(context.getBean(ContactRepository.class).findById(UUID.fromString(response.get("id").asText())).isPresent());
        }
        void r08() throws Exception {
            var modes = List.of(LoopbackSmtpFixture.Mode.REJECT_DATA, LoopbackSmtpFixture.Mode.TIMEOUT_DATA, LoopbackSmtpFixture.Mode.CLOSE_DATA);
            var statuses = List.of(LoopbackSmtpFixture.Status.REJECTED, LoopbackSmtpFixture.Status.TIMED_OUT, LoopbackSmtpFixture.Status.CONNECTION_CLOSED);
            for (int i = 0; i < modes.size(); i++) {
                smtp.nextMode(modes.get(i)); var body = contact(person()); var response = http("POST", "/api/contact-message", body, null, 201);
                contactResponse(response, body);
                require(context.getBean(ContactRepository.class).findById(UUID.fromString(response.get("id").asText())).isPresent()); contactMail(body, statuses.get(i));
            }
            smtp.nextMode(LoopbackSmtpFixture.Mode.ACCEPT);
        }
        void r09() throws Exception {
            String self = find(publicUser).getId().toString(), other = find(created).getId().toString();
            var own = http("GET", "/api/users/" + self, null, publicTokens.access(), 200); userResponse(own, publicUser);
            http("GET", "/api/users/" + other, null, publicTokens.access(), 403); http("GET", "/api/users/" + self, null, null, 401);
            http("GET", "/api/users/" + other, null, adminTokens.access(), 200);
            http("POST", "/api/users", registration(person()), publicTokens.access(), 403); require(smtp.noPendingAttempts());
            var company = r09BusinessConflicts(true, null);
            var client = r09BusinessConflicts(false, company);
            r09MissingBusinessResources(company, client);
            r09OtherMissingResources(client);
            r09SqlUnique();
            r09SqlForeignKey();
            r09SqlForeignKeyInsert();
            r09SqlForeignKeyUpdate();
            r09TaskDateValidation();
            r09SqlNotNullFallback();
            r09JdbcWarning();
            r09WarningTraversal();
            r09WarningAccessFailure();
        }
        void r09WarningTraversal() throws Exception {
            // R09-WARNING-BOUNDARY: 17 real server warnings -> 16 projected warnings + explicit incomplete marker.
            var helper = context.getBean(EntityManagerFactory.class)
                    .unwrap(SessionFactoryImplementor.class).getJdbcServices().getSqlExceptionHelper();
            require(sql.warningEvents() == 1 && sql.warningTruncations() == 0);
            rejectedWithoutWrites(() -> {
                active(); String query = "SELECT " + String.join(",", Collections.nCopies(17, "CAST(? AS UNSIGNED)"));
                try (var connection = context.getBean(DataSource.class).getConnection(); var statement = connection.prepareStatement(query)) {
                    statement.setQueryTimeout(5); for (int i = 1; i <= 17; i++) statement.setString(i, publicUser.email());
                    try (var result = statement.executeQuery()) {
                        require(result.next()); for (int i = 1; i <= 17; i++) require(result.getLong(i) == 0); require(!result.next());
                    }
                    var original = statement.getWarnings(); requireOriginalWarnings(original);
                    helper.logAndClearWarnings(statement);
                    require(sql.warningEvents() == 17 && sql.warningTruncations() == 1 && statement.getWarnings() == null);
                    requireOriginalWarnings(original); // Real source chain remains intact in RAM, not rewritten to pass the gate.
                }
            });
        }
        void requireOriginalWarnings(SQLWarning original) {
            int count = 0; SQLException current = original;
            var seen = Collections.newSetFromMap(new IdentityHashMap<SQLException, Boolean>());
            while (current != null && count < 18 && seen.add(current)) {
                require(current instanceof SQLWarning && current.getErrorCode() == 1292 && current.getSQLState() != null
                        && current.getSQLState().matches("[A-Z0-9]{5}") && current.getMessage() != null && current.getMessage().contains(publicUser.email()));
                count++; current = current.getNextException();
            }
            require(count == 17 && current == null);
        }
        void r09WarningAccessFailure() throws Exception {
            // R09-WARNING-ACCESS: failed housekeeping on an already closed real statement, not successful warning cleanup.
            var helper = context.getBean(EntityManagerFactory.class)
                    .unwrap(SessionFactoryImplementor.class).getJdbcServices().getSqlExceptionHelper();
            require(sql.warningReadFailures() == 0 && sql.warningClearFailures() == 0);
            rejectedWithoutWrites(() -> {
                active();
                try (var connection = context.getBean(DataSource.class).getConnection();
                     var statement = connection.prepareStatement("SELECT 1")) {
                    statement.close(); require(statement.isClosed());
                    SQLException readFailure = null, clearFailure = null;
                    try { statement.getWarnings(); } catch (SQLException failure) { readFailure = failure; }
                    try { statement.clearWarnings(); } catch (SQLException failure) { clearFailure = failure; }
                    require(readFailure != null && clearFailure != null);
                    String readMessage = readFailure.getMessage(), clearMessage = clearFailure.getMessage();
                    registry.register(Kind.BODY, readMessage); registry.register(Kind.BODY, clearMessage);
                    sql.expectWarningAccessFailures(readFailure, clearFailure);
                    var logger = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(SqlExceptionHelper.class);
                    var level = logger.getLevel();
                    try {
                        logger.setLevel(ch.qos.logback.classic.Level.DEBUG);
                        helper.logAndClearWarnings(statement);
                    } finally { logger.setLevel(level); }
                    require(sql.warningReadFailures() == 1 && sql.warningClearFailures() == 1 && statement.isClosed()
                            && readMessage.equals(readFailure.getMessage()) && clearMessage.equals(clearFailure.getMessage()));
                }
            });
        }
        void r09JdbcWarning() throws Exception {
            // R09-SQL-WARNING: real JDBC/MySQL warning + direct default helper, not an HTTP/automatic-ORM warning claim.
            var factory = context.getBean(EntityManagerFactory.class);
            var helper = factory.unwrap(SessionFactoryImplementor.class).getJdbcServices().getSqlExceptionHelper();
            require("true".equals(String.valueOf(factory.getProperties().get("hibernate.jdbc.log.warnings"))) && sql.warningEvents() == 0);
            rejectedWithoutWrites(() -> {
                active();
                try (var connection = context.getBean(DataSource.class).getConnection();
                     var statement = connection.prepareStatement("SELECT CAST(? AS UNSIGNED)")) {
                    statement.setQueryTimeout(5); statement.setString(1, publicUser.email());
                    try (var result = statement.executeQuery()) { require(result.next() && result.getLong(1) == 0 && !result.next()); }
                    var original = statement.getWarnings();
                    require(original != null && original.getErrorCode() == 1292 && original.getNextWarning() == null
                            && original.getMessage() != null && original.getMessage().contains(publicUser.email()));
                    sql.expectWarningState(original.getSQLState());
                    helper.logAndClearWarnings(statement);
                    require(statement.getWarnings() == null && sql.warningEvents() == 1
                            && original.getMessage().contains(publicUser.email())); // Original remains in RAM, not mutated to pass capture.
                }
            });
            require(sql.warningEvents() == 1);
        }
        void r09SqlUnique() throws Exception {
            // R09-SQL-1062: real repository/JPA/MySQL, deliberately below the service precheck; no HTTP race claim.
            var helper = context.getBean(EntityManagerFactory.class)
                    .unwrap(SessionFactoryImplementor.class).getJdbcServices().getSqlExceptionHelper();
            require(helper.getClass().getName().equals("com.Guimero.GestionTotal.Observability.SqlDiagnosticPrivacyContributor$PrivacySqlExceptionHelper")
                    && sql.uniqueFailures() == 0);
            var candidate = person();
            rejectedWithoutWrites(() -> {
                DataIntegrityViolationException failure = null;
                try { seed(new Person(candidate.username(), publicUser.email(), candidate.password()), RoleEnum.USER, true, true); }
                catch (DataIntegrityViolationException rejected) { failure = rejected; }
                require(failure != null);
                SQLException databaseFailure = null;
                var seen = Collections.newSetFromMap(new IdentityHashMap<Throwable, Boolean>());
                for (Throwable cause = failure; cause != null && seen.size() < 16 && seen.add(cause); cause = cause.getCause()) {
                    if (cause instanceof SQLException error && error.getErrorCode() == 1062 && "23000".equals(error.getSQLState())) {
                        databaseFailure = error; break;
                    }
                }
                require(databaseFailure != null && databaseFailure.getMessage() != null && databaseFailure.getMessage().contains(publicUser.email()));
                // Real exception -> direct advice -> original JSON capture. This is not an HTTP 409 assertion.
                var response = context.getBean(com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler.class).handleIntegrityConflict(failure);
                require(response.getStatusCode().value() == 409 && response.getBody() != null);
                byte[] original = JSON.writeValueAsBytes(response.getBody()); window.diagnostic.stream(Sink.DIAGNOSTIC).write(original);
                businessConflict(JSON.readTree(original), "La operación entra en conflicto con datos relacionados o duplicados");
            });
            require(sql.uniqueFailures() == 1);
        }
        void r09SqlForeignKeyInsert() throws Exception {
            // R09-SQL-1452: real repository/JPA/MySQL insert, not HTTP or TaskService precheck.
            UUID missing = UUID.randomUUID();
            String title = "FK-Task-" + missing, description = "FK-Description-" + missing;
            registry.register(Kind.BODY, missing.toString()); registry.register(Kind.BODY, title); registry.register(Kind.BODY, description);
            var assigned = find(admin);
            require(!context.getBean(ClientRepository.class).existsById(missing)
                    && assigned.getRole() == RoleEnum.ADMIN && assigned.getEnabled() && sql.foreignKeyInsertFailures() == 0);
            int previousForeignKeys = sql.foreignKeyFailures(), previousUnique = sql.uniqueFailures();
            rejectedWithoutWrites(() -> {
                try (var manager = context.getBean(EntityManagerFactory.class).createEntityManager()) {
                    // Identifier-only proxy, no transient Client and no forced load; repository owns the write transaction.
                    var reference = manager.getReference(Client.class, missing);
                    require(!Hibernate.isInitialized(reference));
                    var task = Task.builder().title(title).description(description).dueDate(LocalDate.now().plusDays(2))
                            .status(com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum.PENDING).enabled(true)
                            .client(reference).assignedUser(assigned).build();
                    DataIntegrityViolationException failure = null;
                    try { context.getBean(TaskRepository.class).saveAndFlush(task); }
                    catch (DataIntegrityViolationException rejected) { failure = rejected; }
                    require(failure != null);
                    SQLException databaseFailure = null;
                    var seen = Collections.newSetFromMap(new IdentityHashMap<Throwable, Boolean>());
                    for (Throwable cause = failure; cause != null && seen.size() < 16 && seen.add(cause); cause = cause.getCause()) {
                        if (cause instanceof SQLException error && error.getErrorCode() == 1452 && "23000".equals(error.getSQLState())) {
                            databaseFailure = error; break;
                        }
                    }
                    require(databaseFailure != null); // FK messages need not contain title/UUID; original driver data stays in RAM.
                    var response = context.getBean(com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler.class).handleIntegrityConflict(failure);
                    byte[] original = JSON.writeValueAsBytes(response.getBody()); window.diagnostic.stream(Sink.DIAGNOSTIC).write(original);
                    require(response.getStatusCode().value() == 409 && response.getBody() != null);
                    businessConflict(JSON.readTree(original), "La operación entra en conflicto con datos relacionados o duplicados");
                }
            });
            require(sql.foreignKeyInsertFailures() == 1 && sql.foreignKeyFailures() == previousForeignKeys && sql.uniqueFailures() == previousUnique);
        }
        void r09SqlForeignKeyUpdate() throws Exception {
            // R09-SQL-1452-UPDATE: existing task, real repository flush and rollback; no HTTP/precheck claim.
            UUID missing = UUID.randomUUID();
            String title = "FK-Update-Task-" + missing, description = "FK-Update-Description-" + missing;
            registry.register(Kind.BODY, missing.toString()); registry.register(Kind.BODY, title); registry.register(Kind.BODY, description);
            var tasks = context.getBean(TaskRepository.class);
            require(!context.getBean(ClientRepository.class).existsById(missing) && sql.foreignKeyInsertFailures() == 1);
            var existing = tasks.findAll(); require(existing.size() == 1);
            UUID taskId = existing.getFirst().getId();
            var factory = context.getBean(EntityManagerFactory.class);
            require(!TransactionSynchronizationManager.isActualTransactionActive() && !TransactionSynchronizationManager.hasResource(factory));
            var transaction = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
            transaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            int previousForeignKeys = sql.foreignKeyFailures(), previousUnique = sql.uniqueFailures();
            rejectedWithoutWrites(() -> {
                var manager = new EntityManager[1]; int[] completion = {-1};
                DataIntegrityViolationException failure = null;
                try {
                    transaction.executeWithoutResult(status -> {
                        manager[0] = EntityManagerFactoryUtils.getTransactionalEntityManager(factory);
                        require(manager[0] != null && TransactionSynchronizationManager.isActualTransactionActive());
                        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                            @Override public void afterCompletion(int outcome) { completion[0] = outcome; }
                        });
                        var task = tasks.findById(taskId).orElseThrow();
                        require(manager[0].contains(task) && task.getEnabled()
                                && task.getStatus() == com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum.PENDING
                                && !task.getTitle().equals(title) && !task.getDescription().equals(description));
                        var dueDate = task.getDueDate().plusDays(1); require(dueDate.isAfter(LocalDate.now()));
                        var reference = manager[0].getReference(Client.class, missing);
                        require(!Hibernate.isInitialized(reference));
                        task.setTitle(title); task.setDescription(description); task.setDueDate(dueDate);
                        task.setStatus(com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum.IN_PROGRESS); task.setEnabled(false);
                        task.setClient(reference);
                        tasks.saveAndFlush(task); // Repository translates the real provider failure to Spring's exception.
                    });
                } catch (DataIntegrityViolationException rejected) { failure = rejected; }
                // Template has completed rollback/cleanup before advice and before the wrapper's fresh snapshots.
                require(failure != null && completion[0] == TransactionSynchronization.STATUS_ROLLED_BACK
                        && manager[0] != null && !manager[0].isOpen() && !TransactionSynchronizationManager.hasResource(factory)
                        && !TransactionSynchronizationManager.isActualTransactionActive());
                SQLException databaseFailure = null;
                var seen = Collections.newSetFromMap(new IdentityHashMap<Throwable, Boolean>());
                for (Throwable cause = failure; cause != null && seen.size() < 16 && seen.add(cause); cause = cause.getCause()) {
                    if (cause instanceof SQLException error && error.getErrorCode() == 1452 && "23000".equals(error.getSQLState())) {
                        databaseFailure = error; break;
                    }
                }
                require(databaseFailure != null); // No non-contractual assertion about the original FK message content.
                var response = context.getBean(com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler.class).handleIntegrityConflict(failure);
                byte[] original = JSON.writeValueAsBytes(response.getBody()); window.diagnostic.stream(Sink.DIAGNOSTIC).write(original);
                require(response.getStatusCode().value() == 409 && response.getBody() != null);
                businessConflict(JSON.readTree(original), "La operación entra en conflicto con datos relacionados o duplicados");
            });
            // Historical accessor names the 1452 metadata counter, including both INSERT and UPDATE.
            require(sql.foreignKeyInsertFailures() == 2 && sql.foreignKeyFailures() == previousForeignKeys && sql.uniqueFailures() == previousUnique);
        }
        void r09TaskDateValidation() throws Exception {
            // R09-TASK-DATE: real proxied service + synthetic fixture identity, not HTTP/JWT authentication.
            var tasks = context.getBean(TaskRepository.class);
            var existing = tasks.findAll(); require(existing.size() == 1);
            var persisted = existing.getFirst(); UUID taskId = persisted.getId();
            String title = "Date-Task-" + taskId, description = "Date-Description-" + taskId;
            var yesterday = LocalDate.now().minusDays(1);
            registry.register(Kind.BODY, taskId.toString()); registry.register(Kind.BODY, title);
            registry.register(Kind.BODY, description); registry.register(Kind.BODY, yesterday.toString());
            // The existing task UUID is legitimate functional data; its registration forbids diagnostic copies, not that channel.
            var actor = find(admin);
            UUID clientId = persisted.getClient().getId(), assignedId = persisted.getAssignedUser().getId();
            require(persisted.getEnabled() && persisted.getStatus() == com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum.PENDING
                    && !persisted.getTitle().equals(title) && !persisted.getDescription().equals(description)
                    && actor.getRole() == RoleEnum.ADMIN && actor.getEnabled() && assignedId.equals(actor.getId())
                    && context.getBean(ClientRepository.class).findById(clientId).filter(value -> Boolean.TRUE.equals(value.getEnabled())).isPresent()
                    && context.getBean(UserRepository.class).findById(assignedId).filter(value -> Boolean.TRUE.equals(value.getEnabled())).isPresent());
            var dto = new com.Guimero.GestionTotal.Dtos.Task.UpdateTaskDTO(title, description, yesterday,
                    com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum.IN_PROGRESS, false, clientId, assignedId);
            var service = context.getBean(com.Guimero.GestionTotal.Services.Interfaces.ITaskService.class);
            require(AopUtils.isAopProxy(service)
                    && AopUtils.getTargetClass(service) == com.Guimero.GestionTotal.Services.TaskService.class);
            var factory = context.getBean(EntityManagerFactory.class);
            require(!TransactionSynchronizationManager.isActualTransactionActive() && !TransactionSynchronizationManager.hasResource(factory));
            var transaction = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
            transaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            int previousForeignKeys = sql.foreignKeyFailures(), previousInserts = sql.foreignKeyInsertFailures(), previousUnique = sql.uniqueFailures();
            rejectedWithoutWrites(() -> {
                var manager = new EntityManager[1]; int[] completion = {-1};
                var originalSecurity = SecurityContextHolder.getContext();
                var fixtureSecurity = SecurityContextHolder.createEmptyContext();
                fixtureSecurity.setAuthentication(new UsernamePasswordAuthenticationToken(actor.getEmail(), null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))));
                com.Guimero.GestionTotal.Exceptions.TaskValidationException failure = null;
                try {
                    SecurityContextHolder.setContext(fixtureSecurity);
                    transaction.executeWithoutResult(status -> {
                        manager[0] = EntityManagerFactoryUtils.getTransactionalEntityManager(factory);
                        require(manager[0] != null && TransactionSynchronizationManager.isActualTransactionActive());
                        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                            @Override public void afterCompletion(int outcome) { completion[0] = outcome; }
                        });
                        var task = tasks.findById(taskId).orElseThrow();
                        require(manager[0].contains(task) && task.getEnabled()
                                && task.getStatus() == com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum.PENDING);
                        service.update(taskId, dto); // Let the real mapper/reference lookups/business rule produce the exception.
                    });
                } catch (com.Guimero.GestionTotal.Exceptions.TaskValidationException rejected) { failure = rejected; }
                finally {
                    SecurityContextHolder.setContext(originalSecurity);
                    require(SecurityContextHolder.getContext() == originalSecurity);
                }
                require(failure != null && completion[0] == TransactionSynchronization.STATUS_ROLLED_BACK
                        && manager[0] != null && !manager[0].isOpen() && !TransactionSynchronizationManager.hasResource(factory)
                        && !TransactionSynchronizationManager.isActualTransactionActive() && SecurityContextHolder.getContext() == originalSecurity);
                var response = context.getBean(com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler.class).handleTaskValidation(failure);
                byte[] original = JSON.writeValueAsBytes(response); window.diagnostic.stream(Sink.DIAGNOSTIC).write(original);
                String message = "La fecha límite no puede ser anterior a hoy para tareas pendientes o en progreso";
                require(message.equals(failure.getMessage()));
                badRequest(JSON.readTree(original), "TASK_VALIDATION_ERROR", message, Map.of()); // Direct advice body, not a received HTTP status.
            });
            require(sql.foreignKeyFailures() == previousForeignKeys && sql.foreignKeyInsertFailures() == previousInserts && sql.uniqueFailures() == previousUnique);
        }
        void r09SqlNotNullFallback() throws Exception {
            // R09-SQL-1048: real Spring JDBC/MySQL rejection + direct helper/advice, not HTTP or automatic ORM logging.
            var existing = context.getBean(TaskRepository.class).findAll(); require(existing.size() == 1);
            var task = existing.getFirst(); UUID taskId = task.getId();
            String diagnosticMessage = "Not-null-diagnostic-" + taskId;
            registry.register(Kind.BODY, taskId.toString()); registry.register(Kind.BODY, diagnosticMessage);
            require(task.getEnabled() && task.getStatus() == com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum.PENDING
                    && task.getTitle() != null && !task.getTitle().isBlank() && sql.notNullFailures() == 0);
            // MySQL schema declares binary(16); bind the UUID's two longs as network-order bytes, never setObject(UUID).
            byte[] idBytes = ByteBuffer.allocate(16).order(ByteOrder.BIG_ENDIAN)
                    .putLong(taskId.getMostSignificantBits()).putLong(taskId.getLeastSignificantBits()).array();
            var factory = context.getBean(EntityManagerFactory.class);
            var dataSource = context.getBean(DataSource.class);
            var jdbc = context.getBean(JdbcTemplate.class); var owner = context.getBean(JpaTransactionManager.class);
            require(jdbc.getDataSource() == dataSource && owner.getDataSource() == dataSource && owner.getEntityManagerFactory() == factory
                    && !TransactionSynchronizationManager.isActualTransactionActive()
                    && !TransactionSynchronizationManager.hasResource(factory) && !TransactionSynchronizationManager.hasResource(dataSource));
            var transaction = new TransactionTemplate(owner);
            transaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            var helper = factory.unwrap(SessionFactoryImplementor.class).getJdbcServices().getSqlExceptionHelper();
            require(helper.getClass().getName().equals("com.Guimero.GestionTotal.Observability.SqlDiagnosticPrivacyContributor$PrivacySqlExceptionHelper"));
            int previousForeignKeys = sql.foreignKeyFailures(), previousInserts = sql.foreignKeyInsertFailures(), previousUnique = sql.uniqueFailures();
            rejectedWithoutWrites(() -> {
                var manager = new EntityManager[1]; var connection = new Connection[1]; int[] completion = {-1};
                DataIntegrityViolationException failure = null;
                try {
                    transaction.executeWithoutResult(status -> {
                        // Inspect the owner's already-bound resources; do not create another EM or close a shared connection.
                        var entityResource = TransactionSynchronizationManager.getResource(factory);
                        var jdbcResource = TransactionSynchronizationManager.getResource(dataSource);
                        require(entityResource instanceof EntityManagerHolder && jdbcResource instanceof ConnectionHolder);
                        manager[0] = ((EntityManagerHolder) entityResource).getEntityManager();
                        connection[0] = ((ConnectionHolder) jdbcResource).getConnection();
                        require(TransactionSynchronizationManager.isActualTransactionActive() && DataSourceUtils.isConnectionTransactional(connection[0], dataSource));
                        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                            @Override public void afterCompletion(int outcome) { completion[0] = outcome; }
                        });
                        require(jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'tareas' AND "
                                + "((column_name = 'id' AND data_type = 'binary' AND character_maximum_length = 16) OR (column_name = 'title' AND is_nullable = 'NO'))", Integer.class) == 2);
                        jdbc.query("SELECT title FROM tareas WHERE id = ?", statement -> statement.setBytes(1, idBytes), result -> {
                            require(result.next() && task.getTitle().equals(result.getString(1))); require(!result.next()); return true;
                        }); // Prove binary binding reaches exactly the existing row before attempting the rejected write.
                        int changed = jdbc.update("UPDATE tareas SET title = NULL WHERE id = ?", statement -> {
                            require(DataSourceUtils.isConnectionTransactional(statement.getConnection(), dataSource)); statement.setBytes(1, idBytes);
                        });
                        require(changed == 1); // Zero rows cannot satisfy this case; any successful return is also a failure.
                        throw new IllegalStateException("PRIVACY_EXPECTED_NOT_NULL_REJECTION");
                    });
                } catch (DataIntegrityViolationException rejected) { failure = rejected; }
                require(failure != null && completion[0] == TransactionSynchronization.STATUS_ROLLED_BACK
                        && manager[0] != null && !manager[0].isOpen() && connection[0] != null && connection[0].isClosed()
                        && !TransactionSynchronizationManager.hasResource(factory) && !TransactionSynchronizationManager.hasResource(dataSource)
                        && !TransactionSynchronizationManager.isActualTransactionActive());
                SQLException databaseFailure = null;
                var seen = Collections.newSetFromMap(new IdentityHashMap<Throwable, Boolean>());
                for (Throwable cause = failure; cause != null && seen.size() < 16 && seen.add(cause); cause = cause.getCause()) {
                    if (cause instanceof SQLException error && error.getErrorCode() == 1048 && "23000".equals(error.getSQLState())) {
                        databaseFailure = error; break;
                    }
                }
                require(databaseFailure != null && sql.notNullFailures() == 0); // No assumption that the NOT NULL message contains UUID data.
                helper.logExceptions(databaseFailure, diagnosticMessage); // Original SQLException + canary, direct producer call after rollback.
                require(sql.notNullFailures() == 1);
                var response = context.getBean(com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler.class).handleIntegrityConflict(failure);
                byte[] original = JSON.writeValueAsBytes(response.getBody()); window.diagnostic.stream(Sink.DIAGNOSTIC).write(original);
                require(response.getStatusCode().value() == 500 && response.getBody() != null);
                var body = JSON.readTree(original); var fields = new HashSet<String>(); body.fieldNames().forEachRemaining(fields::add);
                require(body.isObject() && fields.equals(Set.of("status", "code", "message", "errors"))
                        && body.path("status").isIntegralNumber() && body.path("status").intValue() == 500
                        && body.path("code").isTextual() && body.path("code").asText().equals("INTERNAL_ERROR")
                        && body.path("message").isTextual() && body.path("message").asText().equals("Ocurrió un error inesperado")
                        && body.path("errors").isObject() && body.path("errors").isEmpty());
            });
            require(sql.notNullFailures() == 1 && sql.foreignKeyFailures() == previousForeignKeys
                    && sql.foreignKeyInsertFailures() == previousInserts && sql.uniqueFailures() == previousUnique);
        }
        void r09OtherMissingResources(UUID client) throws Exception {
            // R09-OTHER-404: three missing resources, two rejected creates, one legitimate task, one rejected update.
            UUID missing = UUID.randomUUID(); registry.register(Kind.BODY, missing.toString());
            var tasks = context.getBean(TaskRepository.class);
            require(!context.getBean(UserRepository.class).existsById(missing) && !tasks.existsById(missing)
                    && !context.getBean(ContactRepository.class).existsById(missing)
                    && !context.getBean(ClientRepository.class).existsById(missing) && tasks.count() == 0);
            rejectedWithoutWrites(() -> notFound(http("GET", "/api/users/" + missing, null, adminTokens.access(), 404), "Usuario no encontrado"));
            rejectedWithoutWrites(() -> notFound(http("GET", "/api/tasks/" + missing, null, adminTokens.access(), 404), "Tarea no encontrada"));
            rejectedWithoutWrites(() -> notFound(http("GET", "/api/contact-message/" + missing, null, adminTokens.access(), 404), "Contacto no encontrado"));

            String title = "Task-" + UUID.randomUUID().toString().substring(0, 12), description = "Description-" + UUID.randomUUID();
            registry.register(Kind.BODY, title); registry.register(Kind.BODY, description);
            var body = Map.of("title", title, "description", description, "dueDate", LocalDate.now().plusDays(2).toString(),
                    "clientId", client.toString(), "assignedUserId", find(admin).getId().toString());
            for (String reference : List.of("clientId", "assignedUserId")) {
                var rejected = new LinkedHashMap<>(body); rejected.put(reference, missing.toString());
                String message = reference.equals("clientId") ? "Cliente no encontrado" : "Usuario no encontrado";
                rejectedWithoutWrites(() -> notFound(http("POST", "/api/tasks", rejected, adminTokens.access(), 404), message));
            }
            var response = http("POST", "/api/tasks", body, adminTokens.access(), 201);
            var fields = new HashSet<String>(); response.fieldNames().forEachRemaining(fields::add);
            require(response.isObject() && fields.equals(Set.of("id", "title", "description", "dueDate", "status", "enabled", "createdAt", "updatedAt",
                    "clientId", "clientName", "companyName", "assignedUserId", "assignedUserName")));
            for (String field : body.keySet()) require(response.path(field).isTextual() && response.path(field).asText().equals(body.get(field)));
            require(response.path("status").asText().equals("PENDING") && response.path("enabled").isBoolean() && response.path("enabled").booleanValue()
                    && response.path("clientName").asText().equals("Persona Prueba") && response.path("companyName").asText().equals("Empresa")
                    && response.path("assignedUserName").asText().equals("Real Fixture")
                    && response.path("createdAt").isTextual() && !response.path("createdAt").asText().isBlank()
                    && response.path("updatedAt").isTextual() && !response.path("updatedAt").asText().isBlank());
            var persisted = tasks.findById(UUID.fromString(response.path("id").asText())).orElseThrow();
            require(tasks.count() == 1 && persisted.getTitle().equals(title) && persisted.getDescription().equals(description)
                    && persisted.getDueDate().toString().equals(body.get("dueDate")) && persisted.getEnabled()
                    && persisted.getStatus() == com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum.PENDING
                    && persisted.getClient().getId().equals(client) && persisted.getAssignedUser().getId().toString().equals(body.get("assignedUserId"))
                    && smtp.noPendingAttempts());

            // Mapping changes precede assignee lookup; compare fresh scalar projections for net rollback, not this entity.
            String updatedTitle = "Updated-" + title, updatedDescription = "Updated-" + description;
            registry.register(Kind.BODY, updatedTitle); registry.register(Kind.BODY, updatedDescription);
            var update = Map.of("title", updatedTitle, "description", updatedDescription,
                    "dueDate", LocalDate.parse(body.get("dueDate")).plusDays(1).toString(), "status", "IN_PROGRESS", "enabled", false,
                    "clientId", client.toString(), "assignedUserId", missing.toString());
            rejectedWithoutWrites(() -> notFound(http("PUT", "/api/tasks/" + persisted.getId(), update, adminTokens.access(), 404), "Usuario no encontrado"));
        }
        void notFound(JsonNode response, String message) {
            var fields = new HashSet<String>(); response.fieldNames().forEachRemaining(fields::add);
            require(response.isObject() && fields.equals(Set.of("status", "code", "message", "errors"))
                    && response.path("status").isIntegralNumber() && response.path("status").intValue() == 404
                    && response.path("code").isTextual() && response.path("code").asText().equals("RESOURCE_NOT_FOUND")
                    && response.path("message").isTextual() && response.path("message").asText().equals(message)
                    && response.path("errors").isObject() && response.path("errors").isEmpty());
        }
        void r09MissingBusinessResources(UUID company, UUID client) throws Exception {
            // R09-BUSINESS-404: missing identifiers in URL/body are canaries, not diagnostic message content.
            UUID missing = UUID.randomUUID(); registry.register(Kind.BODY, missing.toString());
            require(!context.getBean(CompanyRepository.class).existsById(missing)
                    && !context.getBean(ClientRepository.class).existsById(missing)
                    && !context.getBean(UserRepository.class).existsById(missing));
            rejectedWithoutWrites(() -> notFound(http("GET", "/api/companies/" + missing, null, adminTokens.access(), 404), "Empresa no encontrada"));
            rejectedWithoutWrites(() -> notFound(http("GET", "/api/clients/" + missing, null, adminTokens.access(), 404), "Cliente no encontrado"));
            for (String reference : List.of("responsibleUserId", "companyId")) {
                var create = businessData(false, company); var update = businessUpdate(businessData(false, company), false);
                create.put(reference, missing.toString()); update.put(reference, missing.toString());
                String message = reference.equals("responsibleUserId") ? "Usuario responsable no encontrado" : "Empresa no encontrada";
                rejectedWithoutWrites(() -> notFound(http("POST", "/api/clients", create, adminTokens.access(), 404), message));
                rejectedWithoutWrites(() -> notFound(http("PUT", "/api/clients/" + client, update, adminTokens.access(), 404), message));
            }
        }
        Map<String, Object> businessData(boolean company, UUID companyId) {
            String digits = Long.toString(10_000_000L + Math.floorMod(UUID.randomUUID().getLeastSignificantBits(), 90_000_000L));
            String document = company ? "20" + digits + "1" : digits;
            String email = "b" + UUID.randomUUID().toString().substring(0, 12) + "@example.invalid";
            registry.register(Kind.EMAIL, email); registry.register(Kind.BODY, document);
            var data = new LinkedHashMap<String, Object>();
            data.put("name", company ? "Empresa" : "Persona"); data.put("email", email); data.put("phone", "1234567890");
            data.put(company ? "cuit" : "dni", document);
            if (!company) {
                data.put("lastname", "Prueba"); data.put("dateOfBirth", "1990-01-01");
                data.put("companyId", companyId.toString()); data.put("responsibleUserId", find(admin).getId().toString());
            }
            return data;
        }
        Map<String, Object> businessUpdate(Map<String, Object> data, boolean company) {
            var update = new LinkedHashMap<>(data); update.put("enabled", true);
            if (!company) update.put("status", "LEAD");
            return update;
        }
        UUID businessResponse(JsonNode response, Map<String, Object> data, boolean company) {
            var fields = new HashSet<String>(); response.fieldNames().forEachRemaining(fields::add);
            require(response.isObject() && fields.equals(company
                    ? Set.of("id", "name", "cuit", "email", "phone", "enabled", "createdAt", "updatedAt")
                    : Set.of("id", "name", "lastname", "email", "dni", "dateOfBirth", "phone", "status", "enabled", "createdAt", "updatedAt",
                            "companyId", "responsibleUserId", "responsibleUsername", "responsibleName", "responsibleLastname")));
            for (String field : List.of("name", "email", "phone", company ? "cuit" : "dni"))
                require(response.path(field).isTextual() && response.path(field).asText().equals(data.get(field)));
            require(response.path("enabled").isBoolean() && response.path("enabled").booleanValue()
                    && response.path("createdAt").isTextual() && !response.path("createdAt").asText().isBlank()
                    && response.path("updatedAt").isTextual() && !response.path("updatedAt").asText().isBlank());
            if (!company) require(response.path("lastname").asText().equals(data.get("lastname"))
                    && response.path("dateOfBirth").asText().startsWith("1990-01-01") && response.path("status").asText().equals("LEAD")
                    && response.path("companyId").asText().equals(data.get("companyId"))
                    && response.path("responsibleUserId").asText().equals(data.get("responsibleUserId"))
                    && response.path("responsibleUsername").asText().equals(admin.username())
                    && response.path("responsibleName").asText().equals("Real") && response.path("responsibleLastname").asText().equals("Fixture"));
            return UUID.fromString(response.path("id").asText());
        }
        void businessConflict(JsonNode response, String message) {
            var fields = new HashSet<String>(); response.fieldNames().forEachRemaining(fields::add);
            require(response.isObject() && fields.equals(Set.of("status", "code", "message", "errors"))
                    && response.path("status").isIntegralNumber() && response.path("status").intValue() == 409
                    && response.path("code").isTextual() && response.path("code").asText().equals("BUSINESS_CONFLICT")
                    && response.path("message").isTextual() && response.path("message").asText().equals(message)
                    && response.path("errors").isObject() && response.path("errors").isEmpty());
        }
        UUID r09BusinessConflicts(boolean company, UUID companyId) throws Exception {
            // R09-BUSINESS-409: real prechecks, not a fabricated SQL 1062 or a concurrency race.
            String path = company ? "/api/companies" : "/api/clients", document = company ? "cuit" : "dni";
            var first = businessData(company, companyId); var second = businessData(company, companyId);
            require(!first.get("email").equals(second.get("email")) && !first.get(document).equals(second.get(document)));
            UUID firstId = businessResponse(http("POST", path, first, adminTokens.access(), 201), first, company);
            UUID secondId = businessResponse(http("POST", path, second, adminTokens.access(), 201), second, company);
            for (String field : List.of("email", document)) {
                var create = businessData(company, companyId); var update = businessUpdate(second, company);
                String duplicate = first.get(field).toString();
                if (field.equals("email")) { duplicate = duplicate.toUpperCase(Locale.ROOT); registry.register(Kind.EMAIL, duplicate); }
                create.put(field, duplicate); update.put(field, duplicate);
                String message = field.equals("email") ? "El email ya está registrado"
                        : company ? "El CUIT ya está registrado" : "El DNI ya está registrado";
                rejectedWithoutWrites(() -> businessConflict(http("POST", path, create, adminTokens.access(), 409), message));
                rejectedWithoutWrites(() -> businessConflict(http("PUT", path + "/" + secondId, update, adminTokens.access(), 409), message));
            }
            require(businessResponse(http("PUT", path + "/" + secondId, businessUpdate(second, company), adminTokens.access(), 200), second, company).equals(secondId));
            require(businessResponse(http("GET", path + "/" + secondId, null, adminTokens.access(), 200), second, company).equals(secondId));
            require(smtp.noPendingAttempts()); return firstId;
        }
        void r09SqlForeignKey() throws Exception {
            // R09-SQL-FK: a fixture-owned FK keeps the consumed confirmation referenced during the real HTTP delete.
            var user = find(publicUser);
            var token = context.getBean(EmailVerificationTokenRepository.class).findByUser(user).orElseThrow();
            require(user.getEmailVerified() && token.getConsumedAt() != null
                    && !context.getBean(ClientRepository.class).existsByResponsibleUserId(user.getId())
                    && !context.getBean(TaskRepository.class).existsByAssignedUser_Id(user.getId())
                    && sql.foreignKeyFailures() == 0);
            String path = "/api/users/" + user.getId() + "?hardDelete=true";
            rejectedWithoutWrites(() -> {
                var denied = http("DELETE", path, null, publicTokens.access(), 403);
                require(denied.path("code").asText().equals("ACCESS_DENIED"));
            });
            require(sql.foreignKeyFailures() == 0);
            var jdbc = context.getBean(JdbcTemplate.class);
            byte[] tokenId = ByteBuffer.allocate(16).order(ByteOrder.BIG_ENDIAN)
                    .putLong(token.getId().getMostSignificantBits()).putLong(token.getId().getLeastSignificantBits()).array();
            boolean fixtureCreated = false;
            try {
                // DDL is limited to this owned, disposable schema. The FK is test-only, not an application constraint.
                jdbc.execute("CREATE TABLE crm_r09_token_reference (token_id BINARY(16) PRIMARY KEY, "
                        + "CONSTRAINT fk_r09_token_reference FOREIGN KEY (token_id) REFERENCES email_verification_tokens(id)) ENGINE=InnoDB");
                fixtureCreated = true;
                require(jdbc.update("INSERT INTO crm_r09_token_reference(token_id) VALUES (?)", tokenId) == 1);
                require(jdbc.queryForObject("SELECT COUNT(*) FROM crm_r09_token_reference WHERE token_id = ?", Integer.class, tokenId) == 1);
                rejectedWithoutWrites(() -> {
                    var response = http("DELETE", path, null, adminTokens.access(), 409);
                    var fields = new HashSet<String>(); response.fieldNames().forEachRemaining(fields::add);
                    require(response.isObject() && fields.equals(Set.of("status", "code", "message", "errors"))
                            && response.path("status").isIntegralNumber() && response.path("status").intValue() == 409
                            && response.path("code").asText().equals("BUSINESS_CONFLICT")
                            && response.path("message").asText().equals("La operación entra en conflicto con datos relacionados o duplicados")
                            && response.path("errors").isObject() && response.path("errors").isEmpty());
                });
                require(jdbc.queryForObject("SELECT COUNT(*) FROM crm_r09_token_reference WHERE token_id = ?", Integer.class, tokenId) == 1);
                require(sql.foreignKeyFailures() == 1);
            } finally {
                if (fixtureCreated) jdbc.execute("DROP TABLE crm_r09_token_reference");
            }
        }
        void contactResponse(JsonNode response, Map<String, Object> body) {
            var fields = new HashSet<String>(); response.fieldNames().forEachRemaining(fields::add);
            require(fields.equals(Set.of("id", "name", "email", "company", "subject", "message", "createdAt"))
                    && response.path("email").asText().equals(body.get("email")) && response.path("message").asText().equals(body.get("message")));
        }
        @Override public synchronized void close() throws Exception {
            if (closed) return; // Physical resource closure and privacy outcome are separate facts.
            boolean complete = true;
            diagnostics.at(CLEANUP_HTTP);
            if (client != null) { client.shutdownNow(); if (!client.awaitTermination(Duration.ofSeconds(5))) complete = false; }
            diagnostics.at(CLEANUP_POOLS);
            try { QaBoundary.closePrivacyContexts(); } catch (Throwable failure) { diagnostics.secondary(protocol, QaBoundary.runId(), failure); complete = false; }
            if (starting) throw new IllegalStateException("PRIVACY_BOOTSTRAP_CLOSE_UNCONFIRMED"); // Never stop container under an in-flight refresh.
            if (!complete || capability != null && !capability.poolsClosed()) throw new IllegalStateException("PRIVACY_POOL_CLOSE_UNCONFIRMED");
            if (mysql != null && mysql.getContainerId() != null) QaBoundary.containerPoolsClosed(mysql.getContainerId());
            diagnostics.at(CLEANUP_SMTP);
            try { if (smtp != null) { smtp.close(); require(smtp.closureVerified()); } } catch (Throwable failure) { diagnostics.secondary(protocol, QaBoundary.runId(), failure); complete = false; }
            if (!complete) throw new IllegalStateException("PRIVACY_SMTP_CLOSE_UNCONFIRMED");
            diagnostics.at(CLEANUP_DOCKER);
            try { if (mysql != null && mysql.getContainerId() != null) mysql.stop(); } catch (Throwable failure) { diagnostics.secondary(protocol, QaBoundary.runId(), failure); complete = false; }
            diagnostics.at(CAPTURE_FINAL);
            try { if (preSpringLogs != null) preSpringLogs.close(); if (bootstrapLogs != null) bootstrapLogs.close(); if (debugOutput != null) debugOutput.close();
                if (debug != null) debug.close(); if (bootstrap != null) bootstrap.close(); } catch (Throwable failure) { diagnostics.secondary(protocol, QaBoundary.runId(), failure); complete = false; }
            safe = complete && bootstrap != null && bootstrap.evaluateOperation(registry).state() == State.CLEAN
                    && debug != null && debug.evaluateOperation(registry).state() == State.CLEAN && preSpringLogs != null && preSpringLogs.evaluateOperation(registry).state() == State.CLEAN
                    && bootstrapLogs != null && bootstrapLogs.evaluateOperation(registry).state() == State.CLEAN;
            if (!safe) {
                var code = PrivacyRuntimeDiagnostics.captureCode(bootstrap == null ? null : bootstrap.evaluateOperation(registry).state(),
                        debug == null ? null : debug.evaluateOperation(registry).state(), preSpringLogs == null ? null : preSpringLogs.evaluateOperation(registry).state(),
                        bootstrapLogs == null ? null : bootstrapLogs.evaluateOperation(registry).state());
                diagnostics.captureFailure(protocol, QaBoundary.runId(), code == PrivacyRuntimeDiagnostics.Code.UNCLASSIFIED ? PrivacyRuntimeDiagnostics.Code.CAPTURE_INCOMPLETE : code);
            }
            require(complete); if (capability != null) capability.resourcesClosed(); closed = true;
        }
    }
    private static final class Window implements AutoCloseable {
        final Scope scope; final Capture streams = new Capture(Set.of()), diagnostic = new Capture(Set.of()); final PrivacyLogCapture logs;
        Window(Scope scope) throws Exception {
            this.scope = scope; scope.active(); streams.installSystemStreams();
            logs = new PrivacyLogCapture((source, event) -> {
                scope.sql.observe(source, event.getFormattedMessage()); scope.sql.observeWarningAccess(source, event);
            });
            require(logs.installed());
        }
        @Override public void close() {
            logs.close(); streams.close(); diagnostic.close();
            require(logs.evaluateOperation(scope.registry).state() == State.CLEAN && streams.evaluateOperation(scope.registry).state() == State.CLEAN
                    && diagnostic.evaluateOperation(scope.registry).state() == State.CLEAN);
        }
    }
    /** Observes metadata after bounded original capture. Never stores a SQL statement, exception or free-text diagnostic. */
    static final class SqlDiagnostics {
        private final AtomicInteger foreignKeys = new AtomicInteger();
        private final AtomicInteger foreignKeyInserts = new AtomicInteger();
        private final AtomicInteger unique = new AtomicInteger();
        private final AtomicInteger notNull = new AtomicInteger();
        private final AtomicInteger warnings = new AtomicInteger();
        private final AtomicInteger warningTruncations = new AtomicInteger();
        private final AtomicInteger warningReads = new AtomicInteger();
        private final AtomicInteger warningClears = new AtomicInteger();
        private volatile String expectedWarning;
        private volatile String expectedReadFailure, expectedClearFailure;
        void expectWarningAccessFailures(SQLException readFailure, SQLException clearFailure) {
            require(expectedReadFailure == null && expectedClearFailure == null && readFailure != null && clearFailure != null
                    && warningReads.get() == 0 && warningClears.get() == 0);
            expectedReadFailure = accessMessage("leer", readFailure); expectedClearFailure = accessMessage("limpiar", clearFailure);
        }
        private static String accessMessage(String operation, SQLException original) {
            String state = original.getSQLState(); int code = original.getErrorCode();
            return "Fallo JDBC al " + operation + " avisos; SQLState: "
                    + (state != null && state.length() == 5 && state.matches("[A-Z0-9]{5}") ? state : "UNKNOWN")
                    + "; code: " + (code >= 0 && code <= 65535 ? code : 0);
        }
        void observeWarningAccess(String source, ch.qos.logback.classic.spi.ILoggingEvent event) {
            if (!"org.hibernate.engine.jdbc.spi.SqlExceptionHelper".equals(source) || event.getLevel() != ch.qos.logback.classic.Level.DEBUG) return;
            var failure = event.getThrowableProxy();
            if (failure == null || !failure.getClassName().equals("java.sql.SQLException") || failure.getCause() != null
                    || failure.getSuppressed() != null && failure.getSuppressed().length != 0
                    || failure.getStackTraceElementProxyArray() == null || failure.getStackTraceElementProxyArray().length != 0) return;
            if (expectedReadFailure != null && expectedReadFailure.equals(failure.getMessage())
                    && "could not log warnings".equals(event.getFormattedMessage())) warningReads.incrementAndGet();
            if (expectedClearFailure != null && expectedClearFailure.equals(failure.getMessage())
                    && "could not clear warnings".equals(event.getFormattedMessage())) warningClears.incrementAndGet();
        }
        void expectWarningState(String state) {
            require(expectedWarning == null && state != null && state.matches("[A-Z0-9]{5}") && warnings.get() == 0);
            expectedWarning = "SQL Warning Code: 1292, SQLState: " + state;
        }
        void observe(String source, String message) {
            if ("org.hibernate.engine.jdbc.spi.SqlExceptionHelper".equals(source)
                    && "SQL Error: 1451, SQLState: 23000".equals(message)) foreignKeys.incrementAndGet();
            if ("org.hibernate.engine.jdbc.spi.SqlExceptionHelper".equals(source)
                    && "SQL Error: 1452, SQLState: 23000".equals(message)) foreignKeyInserts.incrementAndGet();
            if ("org.hibernate.engine.jdbc.spi.SqlExceptionHelper".equals(source)
                    && "SQL Error: 1062, SQLState: 23000".equals(message)) unique.incrementAndGet();
            if ("org.hibernate.engine.jdbc.spi.SqlExceptionHelper".equals(source)
                    && "SQL Error: 1048, SQLState: 23000".equals(message)) notNull.incrementAndGet();
            if ("org.hibernate.engine.jdbc.spi.SqlExceptionHelper".equals(source)
                    && expectedWarning != null && expectedWarning.equals(message)) warnings.incrementAndGet();
            if ("org.hibernate.engine.jdbc.spi.SqlExceptionHelper".equals(source)
                    && "Cadena de avisos JDBC incompleta (sin diagnóstico individual)".equals(message)) warningTruncations.incrementAndGet();
        }
        int foreignKeyFailures() { return foreignKeys.get(); }
        int foreignKeyInsertFailures() { return foreignKeyInserts.get(); }
        int uniqueFailures() { return unique.get(); }
        int notNullFailures() { return notNull.get(); }
        int warningEvents() { return warnings.get(); }
        int warningTruncations() { return warningTruncations.get(); }
        int warningReadFailures() { return warningReads.get(); }
        int warningClearFailures() { return warningClears.get(); }
    }
    static final class BoundedBody implements HttpResponse.BodySubscriber<String> {
        final CompletableFuture<String> result = new CompletableFuture<>(); final ByteArrayOutputStream bytes = new ByteArrayOutputStream(); Flow.Subscription subscription;
        @Override public CompletionStage<String> getBody() { return result; }
        @Override public void onSubscribe(Flow.Subscription subscription) { this.subscription = subscription; subscription.request(1); }
        @Override public void onNext(List<ByteBuffer> buffers) {
            for (var buffer : buffers) {
                if (buffer.remaining() > 65536 - bytes.size()) { subscription.cancel(); result.completeExceptionally(new IOException("HTTP_BODY_LIMIT")); return; }
                byte[] chunk = new byte[buffer.remaining()]; buffer.get(chunk); bytes.writeBytes(chunk);
            }
            subscription.request(1);
        }
        @Override public void onError(Throwable failure) { result.completeExceptionally(new IOException("HTTP_BODY_INCOMPLETE")); }
        @Override public void onComplete() {
            try { result.complete(StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes.toByteArray())).toString()); }
            catch (Exception failure) { result.completeExceptionally(new IOException("HTTP_BODY_UTF8_INVALID")); }
        }
    }
}
