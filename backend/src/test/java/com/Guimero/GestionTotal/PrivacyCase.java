package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.ObjectMapper;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.Appender;
import ch.qos.logback.core.filter.Filter;
import java.lang.reflect.Modifier;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.function.Executable;
import org.mockito.Mockito;
import org.mockito.MockitoSession;
import org.mockito.quality.Strictness;
import org.slf4j.MDC;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;

import static com.Guimero.GestionTotal.PrivacyCanaries.Capture;
import static com.Guimero.GestionTotal.PrivacyCanaries.Kind;
import static com.Guimero.GestionTotal.PrivacyCanaries.Sink;
import static com.Guimero.GestionTotal.PrivacyCanaries.State;

/** Per-case original diagnostics, strict mocks and restoration, all within the outer JUnit boundary. */
public final class PrivacyCase implements AutoCloseable {
    public final PrivacyCanaries registry = new PrivacyCanaries();
    public final String email, password, body, username;
    private final Capture streams = new Capture(Set.of());
    private final Capture diagnostics = new Capture(Set.of());
    private final SecurityContext security = SecurityContextHolder.getContext();
    private final RequestState requestState = requestState();
    private final Map<String, String> mdc = MDC.getCopyOfContextMap();
    private final MockitoSession mocks;
    private final PrivacyLogCapture logs;
    private boolean closed;
    private record RequestState(RequestAttributes attributes, boolean inheritable) { }
    private static boolean sameRequestState(RequestState expected) {
        var actual = requestState();
        return actual.attributes() == expected.attributes() && actual.inheritable() == expected.inheritable();
    }
    private static RequestState requestState() {
        try {
            var ordinaryField = RequestContextHolder.class.getDeclaredField("requestAttributesHolder");
            var inheritedField = RequestContextHolder.class.getDeclaredField("inheritableRequestAttributesHolder");
            for (var field : List.of(ordinaryField, inheritedField)) {
                int modifiers = field.getModifiers();
                if (!Modifier.isPrivate(modifiers) || !Modifier.isStatic(modifiers) || !Modifier.isFinal(modifiers)
                        || field.getType() != ThreadLocal.class || !field.trySetAccessible())
                    throw new IllegalStateException();
            }
            Object ordinaryObject = ordinaryField.get(null), inheritedObject = inheritedField.get(null);
            if (!(ordinaryObject instanceof ThreadLocal<?> ordinary) || ordinaryObject instanceof InheritableThreadLocal<?>
                    || !(inheritedObject instanceof InheritableThreadLocal<?> inherited) || ordinaryObject == inheritedObject)
                throw new IllegalStateException();
            Object ordinaryValue = ordinary.get(), inheritedValue = inherited.get();
            var current = RequestContextHolder.getRequestAttributes();
            if (ordinaryValue != null && inheritedValue != null) throw new IllegalStateException();
            if (current != (ordinaryValue != null ? ordinaryValue : inheritedValue)) throw new IllegalStateException();
            return new RequestState(current, inheritedValue != null);
        } catch (ReflectiveOperationException | RuntimeException failure) {
            throw new IllegalStateException("PRIVACY_CASE_REQUEST_MODE_UNAVAILABLE");
        }
    }
    private record LoggerState(Logger logger, Level level, boolean additive, List<Appender<ILoggingEvent>> appenders,
                               List<List<Filter<ILoggingEvent>>> filters, List<Boolean> started) { }
    private static List<Appender<ILoggingEvent>> appenders(Logger logger) {
        var result = new ArrayList<Appender<ILoggingEvent>>();
        logger.iteratorForAppenders().forEachRemaining(result::add);
        return result;
    }
    private static List<LoggerState> loggerSnapshot(LoggerContext context) {
        return context.getLoggerList().stream().map(logger -> {
            var current = appenders(logger);
            return new LoggerState(logger, logger.getLevel(), logger.isAdditive(), current,
                    current.stream().map(Appender::getCopyOfAttachedFiltersList).toList(),
                    current.stream().map(Appender::isStarted).toList());
        }).toList();
    }
    private static boolean loggersRestored(LoggerContext context, List<LoggerState> saved) {
        for (var state : saved) {
            if (!appenders(state.logger()).equals(state.appenders()) || state.logger().getLevel() != state.level()
                    || state.logger().isAdditive() != state.additive()) return false;
            for (int i = 0; i < state.appenders().size(); i++)
                if (!state.appenders().get(i).getCopyOfAttachedFiltersList().equals(state.filters().get(i))
                        || state.appenders().get(i).isStarted() != state.started().get(i)) return false;
        }
        return context.getLoggerList().stream().allMatch(logger ->
                saved.stream().anyMatch(state -> state.logger() == logger) || appenders(logger).isEmpty());
    }
    public PrivacyCase() {
        var loggerContext = (LoggerContext) LoggerFactory.getILoggerFactory();
        var originalLoggers = loggerSnapshot(loggerContext);
        PrivacyLogCapture acquiredLogs = null;
        MockitoSession acquiredMocks = null;
        boolean securityAttempted = false;
        boolean requestResetAttempted = false;
        try {
            streams.installSystemStreams();
            acquiredLogs = new PrivacyLogCapture();
            acquiredMocks = Mockito.mockitoSession().strictness(Strictness.STRICT_STUBS).startMocking();
            String id = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            email = "p" + id + "@example.invalid"; password = "Pw-" + id + "!"; body = "body-" + id; username = "u" + id;
            registry.register(Kind.EMAIL, email); registry.register(Kind.PASSWORD, password);
            registry.register(Kind.BODY, body); registry.register(Kind.BODY, username);
            logs = acquiredLogs;
            mocks = acquiredMocks;
            securityAttempted = true;
            SecurityContextHolder.setContext(SecurityContextHolder.createEmptyContext());
            requestResetAttempted = true;
            RequestContextHolder.resetRequestAttributes();
        } catch (RuntimeException | Error failure) {
            boolean restored = true;
            if (acquiredMocks != null) try { acquiredMocks.finishMocking(); } catch (Throwable cleanup) { restored = false; }
            if (securityAttempted) try { SecurityContextHolder.setContext(security); } catch (Throwable cleanup) { restored = false; }
            if (requestResetAttempted) {
                try {
                    RequestContextHolder.setRequestAttributes(requestState.attributes(), requestState.inheritable());
                    if (!sameRequestState(requestState)) restored = false;
                } catch (Throwable cleanup) { restored = false; }
            }
            try { if (mdc == null) MDC.clear(); else MDC.setContextMap(mdc); } catch (Throwable cleanup) { restored = false; }
            if (acquiredLogs != null) try { acquiredLogs.close(); } catch (Throwable cleanup) { restored = false; }
            try { if (!loggersRestored(loggerContext, originalLoggers)) restored = false; } catch (Throwable cleanup) { restored = false; }
            try { streams.close(); } catch (Throwable cleanup) { restored = false; }
            try { diagnostics.close(); } catch (Throwable cleanup) { restored = false; }
            if (!restored) {
                String code = failure instanceof IllegalStateException && "CANARY_REGISTRATION_FAILED".equals(failure.getMessage())
                        ? "CANARY_REGISTRATION_FAILED" : "PRIVACY_CASE_SETUP_FAILED";
                throw new IllegalStateException("PRIVACY_CASE_SETUP_CLEANUP_FAILED", new IllegalStateException(code));
            }
            throw failure;
        }
    }
    public void diagnostic(Object value) throws Exception {
        diagnostics.stream(Sink.DIAGNOSTIC).write(new ObjectMapper().writeValueAsBytes(value));
        diagnostics.stream(Sink.DIAGNOSTIC).write('\n');
    }
    public void diagnosticText(String value) throws Exception { diagnostics.stream(Sink.DIAGNOSTIC).write(value.getBytes(StandardCharsets.UTF_8)); }
    public enum Code { CONTRACT, MOCK_CLEANUP, CLEANUP, LOGBACK_LEAK, LOGBACK_INCOMPLETE, STREAM_REJECTED, DIAGNOSTIC_LEAK, DIAGNOSTIC_INCOMPLETE }
    public static final class Rejection extends AssertionError {
        public final Code code;
        Rejection(Code code) { super(code.name()); this.code = code; }
    }
    public static void require(boolean condition) { if (!condition) throw new Rejection(Code.CONTRACT); }
    public static com.Guimero.GestionTotal.Services.BusinessTransactions transactions() {
        return new com.Guimero.GestionTotal.Services.BusinessTransactions(new AbstractPlatformTransactionManager() {
            @Override protected Object doGetTransaction() { return new Object(); }
            @Override protected void doBegin(Object transaction, TransactionDefinition definition) { }
            @Override protected void doCommit(DefaultTransactionStatus status) { }
            @Override protected void doRollback(DefaultTransactionStatus status) { }
        });
    }
    public static <E extends Throwable> E expect(Class<E> type, Executable action) {
        try { action.execute(); } catch (Throwable failure) { require(type.isInstance(failure)); return type.cast(failure); }
        throw new AssertionError("EXPECTED_CONTRACT_REJECTION_MISSING");
    }
    @Override public void close() {
        if (closed) return;
        boolean complete = true, mocking = true;
        try { mocks.finishMocking(); } catch (Throwable failure) { mocking = false; }
        try { SecurityContextHolder.setContext(security); } catch (Throwable failure) { complete = false; }
        try {
            RequestContextHolder.setRequestAttributes(requestState.attributes(), requestState.inheritable());
            if (!sameRequestState(requestState)) complete = false;
        } catch (Throwable failure) { complete = false; }
        try { if (mdc == null) MDC.clear(); else MDC.setContextMap(mdc); } catch (Throwable failure) { complete = false; }
        try { logs.close(); } catch (Throwable failure) { complete = false; }
        try { streams.close(); } catch (Throwable failure) { complete = false; }
        try { diagnostics.close(); } catch (Throwable failure) { complete = false; }
        closed = true;
        if (!complete) throw new Rejection(Code.CLEANUP);
        if (!mocking) throw new Rejection(Code.MOCK_CLEANUP);
        var logState = logs.evaluateOperation(registry).state(); var diagnosticState = diagnostics.evaluateOperation(registry).state();
        if (logState != State.CLEAN) throw new Rejection(logState == State.LEAK ? Code.LOGBACK_LEAK : Code.LOGBACK_INCOMPLETE);
        if (streams.evaluateOperation(registry).state() != State.CLEAN) throw new Rejection(Code.STREAM_REJECTED);
        if (diagnosticState != State.CLEAN) throw new Rejection(diagnosticState == State.LEAK ? Code.DIAGNOSTIC_LEAK : Code.DIAGNOSTIC_INCOMPLETE);
    }
}
