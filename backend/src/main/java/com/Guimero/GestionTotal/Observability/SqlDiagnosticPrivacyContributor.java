package com.Guimero.GestionTotal.Observability;

import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLWarning;
import java.sql.Statement;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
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
        private static final WarningHandler DEFAULT_DIAGNOSTICS = new WarningHandler() {
            @Override public boolean doProcess() { return STANDARD_WARNING_HANDLER.doProcess(); }
            @Override public void prepare(SQLWarning warning) { STANDARD_WARNING_HANDLER.prepare(projectWarning(warning)); }
            @Override public void handleWarning(SQLWarning warning) { STANDARD_WARNING_HANDLER.handleWarning(projectWarning(warning)); }
        };
        private final SqlExceptionHelper delegate;
        PrivacySqlExceptionHelper(SqlExceptionHelper delegate) {
            // The inherited convert methods still receive the original exception/message/SQL in RAM.
            // Resolve the dialect converter dynamically, including subsequent converter updates.
            super((exception, message, sql) -> delegate.getSqlExceptionConverter().convert(exception, message, sql), false);
            this.delegate = delegate;
        }
        @Override public SQLExceptionConverter getSqlExceptionConverter() { return delegate.getSqlExceptionConverter(); }
        @Override public void setSqlExceptionConverter(SQLExceptionConverter converter) { delegate.setSqlExceptionConverter(converter); }

        private static String diagnosticState(String state) {
            return state != null && state.length() == 5 && state.matches("[A-Z0-9]{5}") ? state : null;
        }
        private static int diagnosticCode(int code) { return code >= 0 && code <= 65535 ? code : 0; }
        private static SQLWarning projectWarning(SQLWarning warning) {
            var safe = new SQLWarning("Aviso SQL (sin diagnóstico individual)", diagnosticState(warning.getSQLState()), diagnosticCode(warning.getErrorCode()));
            safe.setStackTrace(new StackTraceElement[0]); return safe;
        }
        private static WarningHandler diagnosticHandler(WarningHandler handler) {
            return handler == STANDARD_WARNING_HANDLER ? DEFAULT_DIAGNOSTICS : handler;
        }
        private static SQLException warningAccessFailure(SQLException original, String operation) {
            String state = diagnosticState(original.getSQLState()); int code = diagnosticCode(original.getErrorCode());
            String action = operation.equals("getWarnings") ? "leer" : "limpiar";
            var safe = new SQLException("Fallo JDBC al " + action + " avisos; SQLState: " + (state == null ? "UNKNOWN" : state) + "; code: " + code, state, code);
            safe.setStackTrace(new StackTraceElement[0]); return safe;
        }
        /** Private view used only by Hibernate's warning housekeeping; never exposed as an application connection. */
        private static <T> T warningAccess(Class<T> role, T target) {
            return role.cast(Proxy.newProxyInstance(role.getClassLoader(), new Class<?>[]{role}, (proxy, method, arguments) -> {
                if (method.getDeclaringClass() == Object.class) return switch (method.getName()) {
                    case "toString" -> "JDBC warning access";
                    case "hashCode" -> System.identityHashCode(proxy);
                    case "equals" -> proxy == arguments[0];
                    default -> throw new UnsupportedOperationException("JDBC_WARNING_ACCESS_ONLY");
                };
                String operation = method.getName();
                if (method.getParameterCount() != 0 || !(operation.equals("getWarnings") || operation.equals("clearWarnings")))
                    throw new UnsupportedOperationException("JDBC_WARNING_ACCESS_ONLY");
                try { return method.invoke(target, arguments); }
                catch (InvocationTargetException failure) {
                    if (failure.getCause() instanceof SQLException original) throw warningAccessFailure(original, operation);
                    throw failure.getCause(); // Preserve unchecked failures rather than relabeling them as JDBC warnings.
                }
            }));
        }

        @Override public void logExceptions(SQLException exception, String message) {
            SQLException first = null, last = null, current = exception;
            var seen = Collections.newSetFromMap(new IdentityHashMap<SQLException, Boolean>());
            while (current != null && seen.size() < 16 && seen.add(current)) {
                String state = current.getSQLState(); int code = current.getErrorCode();
                var safe = new SQLException("Error SQL (sin diagnóstico individual)", diagnosticState(state), diagnosticCode(code));
                safe.setStackTrace(new StackTraceElement[0]);
                if (first == null) first = safe; else last.setNextException(safe);
                last = safe; current = current.getNextException();
            }
            // Preserve the original logger, severity and numeric metadata; never pass its private payload.
            delegate.logExceptions(first, "Error JDBC (sin diagnóstico individual)");
            if (current != null) LoggerFactory.getLogger(SqlExceptionHelper.class)
                    .warn("Cadena SQL incompleta (sin diagnóstico individual)");
        }

        // The delegate retains the logWarnings flag and JDBC cleanup. Custom handlers retain original warning objects.
        @Override public void walkWarnings(SQLWarning warning, WarningHandler handler) { delegate.walkWarnings(warning, diagnosticHandler(handler)); }
        @Override public void logAndClearWarnings(Connection connection) { delegate.handleAndClearWarnings(warningAccess(Connection.class, connection), DEFAULT_DIAGNOSTICS); }
        @Override public void logAndClearWarnings(Statement statement) { delegate.handleAndClearWarnings(warningAccess(Statement.class, statement), DEFAULT_DIAGNOSTICS); }
        @Override public void handleAndClearWarnings(Connection connection, WarningHandler handler) { delegate.handleAndClearWarnings(warningAccess(Connection.class, connection), diagnosticHandler(handler)); }
        @Override public void handleAndClearWarnings(Statement statement, WarningHandler handler) { delegate.handleAndClearWarnings(warningAccess(Statement.class, statement), diagnosticHandler(handler)); }
    }
}
