package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.function.Executable;
import org.mockito.Mockito;
import org.mockito.MockitoSession;
import org.mockito.quality.Strictness;
import org.slf4j.MDC;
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
    private final RequestAttributes request = RequestContextHolder.getRequestAttributes();
    private final Map<String, String> mdc = MDC.getCopyOfContextMap();
    private final MockitoSession mocks;
    private final PrivacyLogCapture logs;
    private boolean closed;
    public PrivacyCase() {
        streams.installSystemStreams();
        logs = new PrivacyLogCapture();
        mocks = Mockito.mockitoSession().strictness(Strictness.STRICT_STUBS).startMocking();
        SecurityContextHolder.setContext(SecurityContextHolder.createEmptyContext()); RequestContextHolder.resetRequestAttributes();
        String id = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        email = "p" + id + "@example.invalid"; password = "Pw-" + id + "!"; body = "body-" + id; username = "u" + id;
        registry.register(Kind.EMAIL, email); registry.register(Kind.PASSWORD, password);
        registry.register(Kind.BODY, body); registry.register(Kind.BODY, username);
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
        try {
            SecurityContextHolder.setContext(security); RequestContextHolder.setRequestAttributes(request);
            if (mdc == null) MDC.clear(); else MDC.setContextMap(mdc);
        } catch (Throwable failure) { complete = false; }
        try { logs.close(); } catch (Throwable failure) { complete = false; }
        try { streams.close(); diagnostics.close(); } catch (Throwable failure) { complete = false; }
        closed = true;
        if (!complete) throw new Rejection(Code.CLEANUP);
        if (!mocking) throw new Rejection(Code.MOCK_CLEANUP);
        var logState = logs.evaluateOperation(registry).state(); var diagnosticState = diagnostics.evaluateOperation(registry).state();
        if (logState != State.CLEAN) throw new Rejection(logState == State.LEAK ? Code.LOGBACK_LEAK : Code.LOGBACK_INCOMPLETE);
        if (streams.evaluateOperation(registry).state() != State.CLEAN) throw new Rejection(Code.STREAM_REJECTED);
        if (diagnosticState != State.CLEAN) throw new Rejection(diagnosticState == State.LEAK ? Code.DIAGNOSTIC_LEAK : Code.DIAGNOSTIC_INCOMPLETE);
    }
}
