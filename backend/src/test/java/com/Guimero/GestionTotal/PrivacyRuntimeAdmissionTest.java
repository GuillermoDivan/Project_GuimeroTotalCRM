package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitProperties;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.mock.env.MockEnvironment;

import static com.Guimero.GestionTotal.PrivacyCase.expect;
import static com.Guimero.GestionTotal.PrivacyCase.require;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Preview-only admission tests: no Docker client, JDBC driver, socket, Spring refresh or HTTP. */
public class PrivacyRuntimeAdmissionTest {
    private PrivacyCase c;
    @BeforeEach void setup() { c = new PrivacyCase(); }
    @AfterEach void cleanup() { if (c != null) c.close(); }
    private PrivacyRuntimePolicy.Identity identity() {
        String run = "pure-preview", session = "11111111-1111-1111-1111-111111111111";
        return new PrivacyRuntimePolicy.Identity(run, "daemon", "sha256:" + "a".repeat(64), "b".repeat(64), session,
                "127.0.0.1", 3307, "crm052_" + "c".repeat(24), Map.of("crm.qa.run", run, "crm.qa.privacy", "CRM-052", "org.testcontainers.sessionId", session),
                List.of("volume:" + "d".repeat(64) + ":/var/lib/mysql"));
    }
    private PrivacyRuntimePolicy.Identity change(PrivacyRuntimePolicy.Identity source, String daemon, String host, int port, String schema, List<String> mounts) {
        return new PrivacyRuntimePolicy.Identity(source.run(), daemon, source.image(), source.container(), source.session(), host, port, schema, source.labels(), mounts);
    }
    @Test void n01UnboundAndStoppedRejectBeforeEffects() {
        var effects = new AtomicInteger();
        for (boolean[] state : List.of(new boolean[]{false, false, true}, new boolean[]{true, true, false}, new boolean[]{true, false, false}))
            expect(IllegalStateException.class, () -> { PrivacyRuntimePolicy.control(state[0], state[1], state[2]); effects.incrementAndGet(); });
        expect(IllegalStateException.class, () -> QaBoundary.admitPrivacyRuntime(() -> effects.incrementAndGet()));
        require(effects.get() == 0);
    }
    @Test void n02IdentityMismatchRejectsBeforeConnectionSupplier() {
        var expected = identity(); var effects = new AtomicInteger();
        var wrong = change(expected, "other-daemon", expected.host(), expected.port(), expected.schema(), expected.mounts());
        expect(IllegalStateException.class, () -> PrivacyRuntimePolicy.firstConnection(expected, wrong, () -> { effects.incrementAndGet(); return null; }));
        var otherImage = new PrivacyRuntimePolicy.Identity(expected.run(), expected.daemon(), "sha256:" + "e".repeat(64), expected.container(), expected.session(), expected.host(), expected.port(), expected.schema(), expected.labels(), expected.mounts());
        expect(IllegalStateException.class, () -> PrivacyRuntimePolicy.firstConnection(expected, otherImage, () -> { effects.incrementAndGet(); return null; }));
        var wrongLabels = new PrivacyRuntimePolicy.Identity(expected.run(), expected.daemon(), expected.image(), expected.container(), expected.session(), expected.host(), expected.port(), expected.schema(), Map.of(), expected.mounts());
        expect(IllegalStateException.class, () -> PrivacyRuntimePolicy.firstConnection(expected, wrongLabels, () -> { effects.incrementAndGet(); return null; }));
        var wrongContainer = new PrivacyRuntimePolicy.Identity(expected.run(), expected.daemon(), expected.image(), "f".repeat(64), expected.session(), expected.host(), expected.port(), expected.schema(), expected.labels(), expected.mounts());
        expect(IllegalStateException.class, () -> PrivacyRuntimePolicy.firstConnection(expected, wrongContainer, () -> { effects.incrementAndGet(); return null; }));
        var wrongSession = new PrivacyRuntimePolicy.Identity(expected.run(), expected.daemon(), expected.image(), expected.container(), "22222222-2222-2222-2222-222222222222", expected.host(), expected.port(), expected.schema(), expected.labels(), expected.mounts());
        expect(IllegalStateException.class, () -> PrivacyRuntimePolicy.firstConnection(expected, wrongSession, () -> { effects.incrementAndGet(); return null; }));
        require(effects.get() == 0);
    }
    @Test void n03ForeignPortSchemaAndMountsRejectBeforeJdbc() {
        var source = identity(); var effects = new AtomicInteger();
        for (var wrong : List.of(change(source, source.daemon(), "localhost", 3307, source.schema(), source.mounts()),
                change(source, source.daemon(), source.host(), 3306, source.schema(), source.mounts()),
                change(source, source.daemon(), source.host(), source.port(), "foreign", source.mounts()),
                change(source, source.daemon(), source.host(), source.port(), source.schema(), List.of("bind:foreign:/var/lib/mysql"))))
            expect(IllegalStateException.class, () -> PrivacyRuntimePolicy.firstConnection(wrong, wrong, () -> { effects.incrementAndGet(); return null; }));
        require(effects.get() == 0);
    }
    @Test void n04SqlIdentityAndConnectionClosureBeforeDdl() throws Exception {
        var identity = identity(); var connection = mock(Connection.class); var statement = mock(Statement.class); var row = mock(ResultSet.class); var metadata = mock(DatabaseMetaData.class);
        when(connection.createStatement()).thenReturn(statement); when(statement.executeQuery("SELECT VERSION(), DATABASE(), @@server_uuid")).thenReturn(row);
        when(connection.getMetaData()).thenReturn(metadata); when(metadata.getDatabaseProductName()).thenReturn("MySQL");
        when(row.next()).thenReturn(true, false); when(row.getString(1)).thenReturn("8.0.36"); when(row.getString(2)).thenReturn(identity.schema());
        when(row.getString(3)).thenReturn("11111111-1111-1111-1111-111111111111");
        require(PrivacyRuntimePolicy.firstConnection(identity, identity, () -> connection).startsWith("11111111"));
        verify(connection).close(); verify(statement).close(); verify(row).close();
        when(row.next()).thenReturn(true); when(row.getString(1)).thenReturn("8.4.2");
        expect(IllegalStateException.class, () -> PrivacyRuntimePolicy.firstConnection(identity, identity, () -> connection));
        verify(connection, times(2)).close(); verify(statement, times(2)).close(); verify(row, times(2)).close();
        when(statement.executeQuery("SELECT VERSION(), DATABASE(), @@server_uuid")).thenThrow(new SQLException(c.password));
        var failure = expect(IllegalStateException.class, () -> PrivacyRuntimePolicy.firstConnection(identity, identity, () -> connection));
        require(failure.getCause() == null && failure.getMessage().equals("PRIVACY_SQL_IDENTITY_REJECTED"));
        verify(connection, times(3)).close(); verify(statement, times(3)).close();
        for (String version : List.of("8.4.2", "8.0.360")) expect(IllegalStateException.class,
                () -> PrivacyRuntimePolicy.sqlIdentity(version, identity.schema(), "11111111-1111-1111-1111-111111111111", identity.schema()));
        expect(IllegalStateException.class, () -> PrivacyRuntimePolicy.sqlIdentity("8.0.36", "foreign", "11111111-1111-1111-1111-111111111111", identity.schema()));
        expect(IllegalStateException.class, () -> PrivacyRuntimePolicy.sqlIdentity("8.0.36", identity.schema(), "unobserved", identity.schema()));
    }
    private Map<String, Object> properties() {
        var map = new LinkedHashMap<String, Object>();
        map.put("spring.datasource.url", PrivacyRuntimePolicy.url(identity())); map.put("spring.datasource.username", "privacy_user"); map.put("spring.datasource.password", c.password);
        map.put("spring.datasource.driver-class-name", "com.mysql.cj.jdbc.Driver"); map.put("spring.jpa.hibernate.ddl-auto", "create-drop"); map.put("spring.flyway.enabled", "false");
        map.put("spring.jpa.show-sql", "true"); map.put("server.address", "127.0.0.1"); map.put("server.port", "0");
        map.put("spring.mail.host", "127.0.0.1"); map.put("spring.mail.port", "2501"); map.put("spring.mail.username", c.email); map.put("spring.mail.password", c.password);
        map.put("spring.mail.test-connection", "false"); map.put("management.health.mail.enabled", "false"); map.put("spring.autoconfigure.exclude", "org.springframework.boot.autoconfigure.mail.MailSenderAutoConfiguration");
        map.put("security.rate-limit.policies.auth-logout-token.capacity", "1");
        map.put("security.rate-limit.policies.auth-logout-token.window", "5m");
        map.put("spring.jpa.properties.hibernate.jdbc.log.warnings", "true");
        for (String key : List.of("mail.debug", "mail.debug.auth", "mail.smtp.auth", "mail.smtp.starttls.enable", "mail.smtp.starttls.required", "mail.smtp.ssl.enable")) map.put("spring.mail.properties." + key, "false");
        return map;
    }
    private void validate(MockEnvironment environment) {
        PrivacyRuntimePolicy.properties(environment, PrivacyRuntimePolicy.url(identity()), "privacy_user", c.password, 2501, c.email, c.password);
    }
    private MockEnvironment environment(Map<String, Object> values) {
        var env = new MockEnvironment(); env.setActiveProfiles(PrivacyRuntimePolicy.PROFILE); PrivacyRuntimePolicy.overlay(env, values); return env;
    }
    @Test void n05HighestPrecedenceBeatsStoredDefaults() {
        var env = new MockEnvironment().withProperty("spring.datasource.url", "jdbc:h2:mem:foreign").withProperty("spring.mail.host", "smtp.gmail.com")
                .withProperty("spring.jpa.properties.hibernate.jdbc.log.warnings", "false");
        env.setActiveProfiles(PrivacyRuntimePolicy.PROFILE); PrivacyRuntimePolicy.overlay(env, properties()); validate(env);
        require(PrivacyRuntimePolicy.SCOPE.equals(env.getPropertySources().iterator().next().getName()));
    }
    @Test void n06MailDefaultsJndiAndEarlyConnectionRejected() {
        for (var entry : Map.of("spring.mail.host", "smtp.gmail.com", "spring.mail.port", "0", "spring.mail.test-connection", "true",
                "management.health.mail.enabled", "true", "spring.mail.properties.mail.smtp.auth", "true", "spring.mail.properties.mail.smtp.starttls.required", "true",
                "spring.mail.jndi-name", "foreign", "spring.mail.properties.mail.smtp.proxy.host", "foreign").entrySet()) {
            var map = properties(); map.put(entry.getKey(), entry.getValue()); var effects = new AtomicInteger();
            expect(IllegalStateException.class, () -> { validate(environment(map)); effects.incrementAndGet(); }); require(effects.get() == 0);
        }
    }
    @Test void n07WrongDdlH2AndSqlSuppressionRejected() {
        for (var entry : Map.of("spring.datasource.url", "jdbc:h2:mem:foreign", "spring.jpa.hibernate.ddl-auto", "update", "spring.jpa.show-sql", "false",
                "spring.flyway.enabled", "true", "spring.jpa.properties.hibernate.jdbc.log.warnings", "false").entrySet()) {
            var map = properties(); map.put(entry.getKey(), entry.getValue()); expect(IllegalStateException.class, () -> validate(environment(map)));
        }
        var profile = environment(properties()); profile.setActiveProfiles("default"); expect(IllegalStateException.class, () -> validate(profile));
        for (String capacity : List.of("0", "2", "30")) {
            var map = properties(); map.put("security.rate-limit.policies.auth-logout-token.capacity", capacity);
            expect(IllegalStateException.class, () -> validate(environment(map)));
        }
        var missing = properties(); missing.remove("security.rate-limit.policies.auth-logout-token.capacity");
        expect(IllegalStateException.class, () -> validate(environment(missing)));
        for (String window : List.of("0s", "1m", "10m")) {
            var map = properties(); map.put("security.rate-limit.policies.auth-logout-token.window", window);
            expect(IllegalStateException.class, () -> validate(environment(map)));
        }
        var missingWindow = properties(); missingWindow.remove("security.rate-limit.policies.auth-logout-token.window");
        expect(IllegalStateException.class, () -> validate(environment(missingWindow)));
        var missingWarnings = properties(); missingWarnings.remove("spring.jpa.properties.hibernate.jdbc.log.warnings");
        expect(IllegalStateException.class, () -> validate(environment(missingWarnings)));
        rateLimitBindingRegression();
    }
    private RateLimitProperties bindRateLimits(Map<String, Object> values) {
        return Binder.get(environment(values)).bind("security.rate-limit", Bindable.ofInstance(new RateLimitProperties()))
                .orElseGet(RateLimitProperties::new);
    }
    private void rateLimitBindingRegression() {
        // Production type and real Spring Binder, without application refresh, DB, network or mocked policy.
        var original = bindRateLimits(Map.of()); original.validate();
        var incomplete = bindRateLimits(Map.of("security.rate-limit.policies.auth-logout-token.capacity", "1"));
        require(incomplete.getPolicies().get("auth-logout-token").getCapacity() == 1
                && incomplete.getPolicies().get("auth-logout-token").getWindow() == null);
        expect(IllegalArgumentException.class, incomplete::validate);
        var complete = bindRateLimits(Map.of("security.rate-limit.policies.auth-logout-token.capacity", "1",
                "security.rate-limit.policies.auth-logout-token.window", "5m"));
        complete.validate();
        var fixture = bindRateLimits(properties()); fixture.validate();
        require(complete.getPolicies().keySet().equals(original.getPolicies().keySet()));
        require(fixture.getPolicies().keySet().equals(original.getPolicies().keySet()));
        original.getPolicies().forEach((name, expected) -> {
            var actual = complete.getPolicies().get(name);
            require(actual.isEnabled() == expected.isEnabled() && actual.getWindow().equals(expected.getWindow())
                    && actual.getCapacity() == (name.equals("auth-logout-token") ? 1 : expected.getCapacity()));
            var configured = fixture.getPolicies().get(name);
            require(configured.isEnabled() == actual.isEnabled() && configured.getWindow().equals(actual.getWindow())
                    && configured.getCapacity() == actual.getCapacity());
        });
    }
    @Test void n08ManifestBudgetAndLegacyHolds() {
        require(PrivacyRuntimePolicy.CASES.size() == 10 && new HashSet<>(PrivacyRuntimePolicy.CASES).size() == 10);
        var budget = new PrivacyRuntimePolicy.Requests(); for (int i = 0; i < 64; i++) budget.admit();
        expect(IllegalStateException.class, budget::admit); require(budget.count() == 64);
        expect(IllegalStateException.class, () -> QaBoundary.mysql("unadmitted"));
        expect(IllegalStateException.class, () -> QaBoundary.requireFixtureLayer("privacy-runtime")); // Generic route remains held; capability install is separate.
        expect(IllegalStateException.class, () -> QaBoundary.requireFixtureLayer("browser-h2"));
        sqlPathAndObserverRegression();
    }
    private void sqlPathAndObserverRegression() {
        String path = "/api/users/11111111-1111-1111-1111-111111111111?hardDelete=true";
        require(PrivacyRuntimePolicy.httpPath("DELETE", path));
        require(PrivacyRuntimePolicy.httpPath("POST", "/api/auth/register"));
        for (String method : List.of("GET", "POST", "PUT", "PATCH")) require(!PrivacyRuntimePolicy.httpPath(method, path));
        for (String invalid : List.of(path + "&extra=true", path + "#fragment", path.replace("true", "false"),
                path.replace("/users/", "/clients/"), path.replace("11111111-1111-1111-1111-111111111111", "not-a-uuid"),
                path.replace("?hardDelete", "?other"), "http://localhost" + path, "/api/users/../users/fixture?hardDelete=true"))
            require(!PrivacyRuntimePolicy.httpPath("DELETE", invalid));
        require(!PrivacyRuntimePolicy.httpPath("DELETE", null));
        var counter = new DiagnosticPrivacyRuntimeIT.SqlDiagnostics();
        String source = "org.hibernate.engine.jdbc.spi.SqlExceptionHelper", metadata = "SQL Error: 1451, SQLState: 23000";
        counter.observe("unrelated", metadata); counter.observe(source, "SQL Error: 1062, SQLState: 23000");
        counter.observe(source, "SQL Error: 1451, SQLState: 99999"); counter.observe(source, metadata + " extra");
        counter.observe(null, null); require(counter.foreignKeyFailures() == 0 && counter.uniqueFailures() == 1);
        String insertMetadata = "SQL Error: 1452, SQLState: 23000";
        for (String wrongSource : List.of("unrelated", source + ".other")) counter.observe(wrongSource, insertMetadata);
        counter.observe(null, insertMetadata);
        for (String invalid : List.of("SQL Error: 1452, SQLState: 99999", "SQL Error: 1452, SQLState: 2300",
                insertMetadata + " extra", " " + insertMetadata, "sql Error: 1452, SQLState: 23000")) counter.observe(source, invalid);
        require(counter.foreignKeyInsertFailures() == 0 && counter.foreignKeyFailures() == 0 && counter.uniqueFailures() == 1);
        String notNullMetadata = "SQL Error: 1048, SQLState: 23000";
        for (String wrongSource : List.of("unrelated", source + ".other")) counter.observe(wrongSource, notNullMetadata);
        counter.observe(null, notNullMetadata); counter.observe(source, null);
        for (String invalid : List.of("SQL Error: 1048, SQLState: 99999", "SQL Error: 1048, SQLState: 2300",
                "SQL Error: 10480, SQLState: 23000", notNullMetadata + " extra", " " + notNullMetadata,
                "sql Error: 1048, SQLState: 23000")) counter.observe(source, invalid);
        require(counter.notNullFailures() == 0 && counter.foreignKeyFailures() == 0 && counter.foreignKeyInsertFailures() == 0 && counter.uniqueFailures() == 1);
        expect(IllegalStateException.class, () -> counter.expectWarningState("private-state"));
        counter.expectWarningState("01000"); expect(IllegalStateException.class, () -> counter.expectWarningState("01000"));
        counter.observe("unrelated", "SQL Warning Code: 1292, SQLState: 01000");
        counter.observe(source, "SQL Warning Code: 1292, SQLState: 22007"); require(counter.warningEvents() == 0);
        counter.observe("unrelated", "Cadena de avisos JDBC incompleta (sin diagnóstico individual)"); require(counter.warningTruncations() == 0);
        // Pure control through the original Logback capture, not evidence of a real SQL failure.
        var capture = new PrivacyLogCapture((name, event) -> counter.observe(name, event.getFormattedMessage()));
        try {
            require(capture.installed()); LoggerFactory.getLogger(source).warn(metadata);
            require(counter.foreignKeyFailures() == 1 && counter.foreignKeyInsertFailures() == 0 && counter.uniqueFailures() == 1);
            LoggerFactory.getLogger(source).warn(insertMetadata);
            LoggerFactory.getLogger(source).warn("SQL Warning Code: 1292, SQLState: 01000");
            LoggerFactory.getLogger(source).warn("Cadena de avisos JDBC incompleta (sin diagnóstico individual)");
            require(counter.foreignKeyFailures() == 1 && counter.foreignKeyInsertFailures() == 1 && counter.uniqueFailures() == 1
                    && counter.warningEvents() == 1 && counter.warningTruncations() == 1);
            LoggerFactory.getLogger(source).warn(insertMetadata); // Second 1452 event; pure control, not SQL execution.
            require(counter.foreignKeyInsertFailures() == 2 && counter.foreignKeyFailures() == 1 && counter.uniqueFailures() == 1
                    && counter.warningEvents() == 1 && counter.warningTruncations() == 1);
            require(counter.notNullFailures() == 0); // The previous 1451/1452/1062 events are not 1048 events.
            LoggerFactory.getLogger(source).warn(notNullMetadata); // Pure metadata control, not a real NOT NULL failure.
            require(counter.notNullFailures() == 1 && counter.foreignKeyFailures() == 1 && counter.foreignKeyInsertFailures() == 2
                    && counter.uniqueFailures() == 1 && counter.warningEvents() == 1 && counter.warningTruncations() == 1);
        } finally { capture.close(); }
        require(capture.evaluate(c.registry).state() == PrivacyCanaries.State.CLEAN);
        warningAccessCounterRegression();
    }
    private void warningAccessCounterRegression() {
        var counter = new DiagnosticPrivacyRuntimeIT.SqlDiagnostics();
        var read = new SQLException("fixture read", "HY000", 1); var clear = new SQLException("fixture clear", null, Integer.MAX_VALUE);
        counter.expectWarningAccessFailures(read, clear);
        expect(IllegalStateException.class, () -> counter.expectWarningAccessFailures(read, clear));
        var safeRead = new SQLException("Fallo JDBC al leer avisos; SQLState: HY000; code: 1", "HY000", 1);
        var safeClear = new SQLException("Fallo JDBC al limpiar avisos; SQLState: UNKNOWN; code: 0", null, 0);
        safeRead.setStackTrace(new StackTraceElement[0]); safeClear.setStackTrace(new StackTraceElement[0]);
        String source = "org.hibernate.engine.jdbc.spi.SqlExceptionHelper";
        var logger = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(source);
        var readEvent = new ch.qos.logback.classic.spi.LoggingEvent("fixture", logger, ch.qos.logback.classic.Level.DEBUG, "could not log warnings", safeRead, null);
        counter.observeWarningAccess("unrelated", readEvent); require(counter.warningReadFailures() == 0);
        var infoEvent = new ch.qos.logback.classic.spi.LoggingEvent("fixture", logger, ch.qos.logback.classic.Level.INFO, "could not log warnings", safeRead, null);
        counter.observeWarningAccess(source, infoEvent); require(counter.warningReadFailures() == 0);
        var rawEvent = new ch.qos.logback.classic.spi.LoggingEvent("fixture", logger, ch.qos.logback.classic.Level.DEBUG, "could not log warnings", read, null);
        counter.observeWarningAccess(source, rawEvent); require(counter.warningReadFailures() == 0);
        counter.observeWarningAccess(source, readEvent); require(counter.warningReadFailures() == 1);
        var clearEvent = new ch.qos.logback.classic.spi.LoggingEvent("fixture", logger, ch.qos.logback.classic.Level.DEBUG, "could not clear warnings", safeClear, null);
        counter.observeWarningAccess(source, clearEvent); require(counter.warningClearFailures() == 1);
    }
}
