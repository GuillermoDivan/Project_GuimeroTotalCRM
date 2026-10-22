package com.Guimero.GestionTotal.Observability;

import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLWarning;
import java.sql.Statement;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.Map;
import org.hibernate.boot.registry.StandardServiceInitiator;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.hibernate.engine.jdbc.internal.JdbcServicesImpl;
import org.hibernate.engine.jdbc.spi.JdbcServices;
import org.hibernate.engine.jdbc.spi.SqlExceptionHelper;
import org.hibernate.exception.spi.SQLExceptionConverter;
import org.hibernate.service.spi.ServiceContributor;
import org.hibernate.service.spi.ServiceRegistryImplementor;
import org.slf4j.LoggerFactory;

/** Keeps exception conversion intact while projecting diagnostic events before Hibernate emits them. */
public final class SqlDiagnosticPrivacyContributor implements ServiceContributor {
    @Override public void contribute(StandardServiceRegistryBuilder builder) {
        builder.addInitiator(new StandardServiceInitiator<JdbcServices>() {
            @Override public Class<JdbcServices> getServiceInitiated() { return JdbcServices.class; }
            @Override public JdbcServices initiateService(Map<String, Object> settings, ServiceRegistryImplementor registry) {
                return new PrivacyJdbcServices();
            }
        });
    }

    /** All JDBC service behavior remains inherited except access to the exception diagnostic helper. */
    private static final class PrivacyJdbcServices extends JdbcServicesImpl {
        private SqlExceptionHelper original, projected;
        @Override public synchronized SqlExceptionHelper getSqlExceptionHelper() {
            var current = super.getSqlExceptionHelper();
            if (current != original) { original = current; projected = new PrivacySqlExceptionHelper(current); }
            return projected;
        }
    }

    private static final class PrivacySqlExceptionHelper extends SqlExceptionHelper {
        private final SqlExceptionHelper delegate;
        PrivacySqlExceptionHelper(SqlExceptionHelper delegate) {
            // The inherited convert methods still receive the original exception/message/SQL in RAM.
            // Resolve the dialect converter dynamically, including subsequent converter updates.
            super((exception, message, sql) -> delegate.getSqlExceptionConverter().convert(exception, message, sql), false);
            this.delegate = delegate;
        }
        @Override public SQLExceptionConverter getSqlExceptionConverter() { return delegate.getSqlExceptionConverter(); }
        @Override public void setSqlExceptionConverter(SQLExceptionConverter converter) { delegate.setSqlExceptionConverter(converter); }

        @Override public void logExceptions(SQLException exception, String message) {
            SQLException first = null, last = null, current = exception;
            var seen = Collections.newSetFromMap(new IdentityHashMap<SQLException, Boolean>());
            while (current != null && seen.size() < 16 && seen.add(current)) {
                String state = current.getSQLState(); int code = current.getErrorCode();
                var safe = new SQLException("Error SQL (sin diagnóstico individual)",
                        state != null && state.length() == 5 && state.matches("[A-Z0-9]{5}") ? state : null,
                        code >= 0 && code <= 65535 ? code : 0);
                safe.setStackTrace(new StackTraceElement[0]);
                if (first == null) first = safe; else last.setNextException(safe);
                last = safe; current = current.getNextException();
            }
            // Preserve the original logger, severity and numeric metadata; never pass its private payload.
            delegate.logExceptions(first, "Error JDBC (sin diagnóstico individual)");
            if (current != null) LoggerFactory.getLogger(SqlExceptionHelper.class)
                    .warn("Cadena SQL incompleta (sin diagnóstico individual)");
        }

        // Warning handling and its original enabled/disabled policy are not changed by this exception fix.
        @Override public void walkWarnings(SQLWarning warning, WarningHandler handler) { delegate.walkWarnings(warning, handler); }
        @Override public void logAndClearWarnings(Connection connection) { delegate.logAndClearWarnings(connection); }
        @Override public void logAndClearWarnings(Statement statement) { delegate.logAndClearWarnings(statement); }
        @Override public void handleAndClearWarnings(Connection connection, WarningHandler handler) { delegate.handleAndClearWarnings(connection, handler); }
        @Override public void handleAndClearWarnings(Statement statement, WarningHandler handler) { delegate.handleAndClearWarnings(statement, handler); }
    }
}
