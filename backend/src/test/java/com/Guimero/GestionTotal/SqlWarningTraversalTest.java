package com.Guimero.GestionTotal;

import org.hibernate.dialect.MySQLDialect;
import org.slf4j.LoggerFactory;

import java.sql.SQLException;
import java.sql.SQLWarning;
import java.sql.Statement;
import java.util.concurrent.atomic.AtomicInteger;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.hibernate.engine.jdbc.env.spi.JdbcEnvironment;
import org.hibernate.engine.jdbc.spi.JdbcServices;
import org.hibernate.engine.jdbc.spi.SqlExceptionHelper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import static com.Guimero.GestionTotal.PrivacyCase.require;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/** Finite component controls. A failed finite prerequisite prevents feeding cycles to an unbounded implementation. */
public class SqlWarningTraversalTest {
    private PrivacyCase c;
    private interface Action { void run(SqlExceptionHelper helper) throws Exception; }
    private interface Probe { void run() throws Exception; }
    private record Emission(int warnings, int incomplete) { }
    @BeforeEach void setup() { c = new PrivacyCase(); }
    @AfterEach void cleanup() { if (c != null) c.close(); }
    private void withHelper(Action action) throws Exception {
        var environment = mock(JdbcEnvironment.class);
        when(environment.getSqlExceptionHelper()).thenReturn(new SqlExceptionHelper(true));
        when(environment.getDialect()).thenReturn(new MySQLDialect());
        var registry = new StandardServiceRegistryBuilder().addService(JdbcEnvironment.class, environment).build();
        try {
            var services = registry.getService(JdbcServices.class);
            require(services != null && services.getJdbcEnvironment() == environment && services.getDialect() instanceof MySQLDialect
                    && LoggerFactory.getLogger(SqlExceptionHelper.class).isWarnEnabled());
            action.run(services.getSqlExceptionHelper());
        } finally { StandardServiceRegistryBuilder.destroy(registry); }
    }
    private SQLWarning chain(int count) {
        SQLWarning first = null, last = null;
        for (int i = 0; i < count; i++) {
            var warning = new SQLWarning(c.email, "01000", 1292);
            if (first == null) first = warning; else last.setNextWarning(warning);
            last = warning;
        }
        return first;
    }
    private Emission emission(Probe action) throws Exception {
        var warnings = new AtomicInteger(); var incomplete = new AtomicInteger();
        var capture = new PrivacyLogCapture((source, event) -> {
            if (!source.equals("org.hibernate.engine.jdbc.spi.SqlExceptionHelper") || event.getLevel() != ch.qos.logback.classic.Level.WARN) return;
            if (event.getFormattedMessage().equals("SQL Warning Code: 1292, SQLState: 01000")) warnings.incrementAndGet();
            if (event.getFormattedMessage().equals("Cadena de avisos JDBC incompleta (sin diagnóstico individual)")) incomplete.incrementAndGet();
        });
        try { require(capture.installed()); action.run(); }
        finally { capture.close(); }
        require(capture.evaluateOperation(c.registry).state() == PrivacyCanaries.State.CLEAN);
        return new Emission(warnings.get(), incomplete.get());
    }
    private Emission walk(SqlExceptionHelper helper, SQLWarning warning) throws Exception {
        return emission(() -> helper.walkWarnings(warning, SqlExceptionHelper.STANDARD_WARNING_HANDLER));
    }
    @Test void s08FiniteWarningBoundary() throws Exception {
        withHelper(helper -> {
            require(walk(helper, null).equals(new Emission(0, 0)));
            require(walk(helper, chain(1)).equals(new Emission(1, 0)));
            require(walk(helper, chain(16)).equals(new Emission(16, 0)));
            var original = chain(17);
            require(walk(helper, original).equals(new Emission(16, 1)));
            int count = 0;
            for (SQLException node = original; node != null && count < 18; node = node.getNextException()) { require(node.getMessage().equals(c.email)); count++; }
            require(count == 17); // Original chain was not trimmed or rewritten to manufacture a pass.
        });
    }
    @Test void s09CyclicAndMalformedWarnings() throws Exception {
        withHelper(helper -> {
            // Mandatory finite prerequisite: baseline fails here, before a cycle could hang the old walker.
            require(walk(helper, chain(17)).equals(new Emission(16, 1)));
            var cycle = new SQLWarning(c.password, "01000", 1292) {
                @Override public SQLException getNextException() { return this; }
            };
            require(walk(helper, cycle).equals(new Emission(1, 1)) && cycle.getNextException() == cycle);
            var malformed = new SQLWarning(c.email, "01000", 1292); var nonWarning = new SQLException(c.password);
            malformed.setNextException(nonWarning);
            var statement = mock(Statement.class); when(statement.getWarnings()).thenReturn(malformed);
            require(emission(() -> helper.logAndClearWarnings(statement)).equals(new Emission(1, 1)));
            verify(statement).getWarnings(); verify(statement).clearWarnings();
            require(malformed.getNextException() == nonWarning && malformed.getMessage().equals(c.email));
            var custom = mock(SqlExceptionHelper.WarningHandler.class); when(custom.doProcess()).thenReturn(false);
            helper.walkWarnings(cycle, custom); verify(custom).doProcess(); verifyNoMoreInteractions(custom);
        });
    }
}
