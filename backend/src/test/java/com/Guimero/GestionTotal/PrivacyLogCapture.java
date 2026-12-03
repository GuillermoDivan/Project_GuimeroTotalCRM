package com.Guimero.GestionTotal;

import static com.Guimero.GestionTotal.PrivacyCanaries.Capture;
import static com.Guimero.GestionTotal.PrivacyCanaries.Result;
import static com.Guimero.GestionTotal.PrivacyCanaries.Sink;
import static com.Guimero.GestionTotal.PrivacyCanaries.State;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.IThrowableProxy;
import ch.qos.logback.core.Appender;
import ch.qos.logback.core.AppenderBase;
import ch.qos.logback.core.ConsoleAppender;
import ch.qos.logback.core.filter.Filter;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Set;
import java.util.function.BiConsumer;
import java.util.function.Consumer;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;

import static org.slf4j.Logger.ROOT_LOGGER_NAME;

/** Serial test-only destination isolation. Original events are frozen, never persisted. */
public final class PrivacyLogCapture implements AutoCloseable {
    private static final List<String> SOURCES = List.of(ROOT_LOGGER_NAME,
            "com.Guimero.GestionTotal.Services.EmailVerificationService",
            "com.Guimero.GestionTotal.Services.ContactService",
            "com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler",
            "com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService");
    private record Saved(Logger logger, Level level, boolean additive,
                         List<Appender<ILoggingEvent>> originals, List<Appender<ILoggingEvent>> hooks,
                         List<List<Filter<ILoggingEvent>>> filters) { }
    private final LoggerContext context;
    private final List<Saved> saved = new ArrayList<>();
    private final Capture capture;
    private final Consumer<String> observer;
    private BiConsumer<String, ILoggingEvent> eventObserver;
    private final Set<String> observed = new HashSet<>();
    private boolean invalid, closed;
    public PrivacyLogCapture() { this(1024 * 1024, true, null); }
    PrivacyLogCapture(Consumer<String> observer) { this(1024 * 1024, true, observer); }
    PrivacyLogCapture(BiConsumer<String, ILoggingEvent> observer) { this(); this.eventObserver = observer; }
    private PrivacyLogCapture(int limit, boolean controls) {
        this(limit, controls, null);
    }
    private PrivacyLogCapture(int limit, boolean controls, Consumer<String> observer) {
        this.observer = observer;
        context = (LoggerContext) LoggerFactory.getILoggerFactory();
        SOURCES.forEach(context::getLogger);
        capture = new Capture(Set.of(Sink.LOGBACK), limit);
        try {
            // Inspect everything before detaching anything. Unknown physical/async destinations fail closed.
            for (Logger logger : context.getLoggerList()) {
                var originals = appenders(logger);
                for (var appender : originals) {
                    if (!(appender instanceof ConsoleAppender<?> || appender instanceof RamAppender))
                        throw new IllegalStateException("LOGBACK_DESTINATION_UNSUPPORTED");
                    if (!appender.isStarted()) throw new IllegalStateException("LOGBACK_DESTINATION_NOT_STARTED");
                }
                saved.add(new Saved(logger, logger.getLevel(), logger.isAdditive(), originals, new ArrayList<>(),
                        originals.stream().map(Appender::getCopyOfAttachedFiltersList).toList()));
            }
            for (var state : saved) {
                for (var original : state.originals()) {
                    state.logger().detachAppender(original);
                    var hook = new RamAppender(); hook.setContext(context);
                    original.getCopyOfAttachedFiltersList().forEach(hook::addFilter);
                    hook.start(); state.hooks().add(hook); state.logger().addAppender(hook);
                }
            }
            if (controls) SOURCES.forEach(name -> context.getLogger(name).error("PRIVACY_CAPTURE_CONTROL"));
        } catch (Throwable failure) {
            invalid = true; close(); throw new IllegalStateException("LOGBACK_INSTALL_INCOMPLETE");
        }
    }
    private static List<Appender<ILoggingEvent>> appenders(Logger logger) {
        var list = new ArrayList<Appender<ILoggingEvent>>(); logger.iteratorForAppenders().forEachRemaining(list::add); return list;
    }
    private void text(String value) throws Exception {
        if (value == null) return;
        if (value.length() > 1024 * 1024) { invalid = true; return; }
        capture.stream(Sink.LOGBACK).write(value.getBytes(StandardCharsets.UTF_8));
        capture.stream(Sink.LOGBACK).write('\n');
        if (observer != null) observer.accept(value); // RAM-only observer, after bounded original capture; never a publication allowance.
    }
    private void throwable(IThrowableProxy value, Set<IThrowableProxy> visited, int depth) throws Exception {
        if (value == null) return;
        if (depth > 16 || !visited.add(value)) { invalid = true; return; }
        text(value.getClassName()); text(value.getMessage());
        var stack = value.getStackTraceElementProxyArray();
        if (stack != null) { if (stack.length > 256) { invalid = true; return; } for (var entry : stack) text(entry.toString()); }
        throwable(value.getCause(), visited, depth + 1);
        var suppressed = value.getSuppressed();
        if (suppressed != null) { if (suppressed.length > 16) { invalid = true; return; } for (var item : suppressed) throwable(item, visited, depth + 1); }
    }
    private final class RamAppender extends AppenderBase<ILoggingEvent> {
        @Override protected void append(ILoggingEvent event) { synchronized (PrivacyLogCapture.this) {
            try {
                observed.add(event.getLoggerName());
                text(event.getMessage()); text(event.getFormattedMessage());
                if (event.getArgumentArray() != null) for (Object argument : event.getArgumentArray()) text(String.valueOf(argument));
                for (var entry : event.getMDCPropertyMap().entrySet()) { text(entry.getKey()); text(entry.getValue()); }
                if (event.getKeyValuePairs() != null) for (var pair : event.getKeyValuePairs()) { text(pair.key); text(String.valueOf(pair.value)); }
                if (event.getMarkerList() != null) for (var marker : event.getMarkerList()) text(marker.getName());
                throwable(event.getThrowableProxy(), Collections.newSetFromMap(new IdentityHashMap<>()), 0);
                if (eventObserver != null && capture.accepting()) eventObserver.accept(event.getLoggerName(), event);
            } catch (Throwable failure) { invalid = true; }
        } }
    }
    @Override public synchronized void close() {
        if (closed) return;
        try {
            for (var state : saved) {
                if (!appenders(state.logger()).equals(state.hooks()) || state.logger().getLevel() != state.level()
                        || state.logger().isAdditive() != state.additive()) invalid = true;
                for (int i = 0; i < state.originals().size(); i++)
                    if (!state.originals().get(i).getCopyOfAttachedFiltersList().equals(state.filters().get(i))) invalid = true;
                for (var hook : state.hooks()) { state.logger().detachAppender(hook); hook.stop(); }
                for (var appender : state.originals()) state.logger().addAppender(appender);
                state.logger().setLevel(state.level()); state.logger().setAdditive(state.additive());
                if (!appenders(state.logger()).equals(state.originals())) invalid = true;
            }
            for (Logger logger : context.getLoggerList())
                if (saved.stream().noneMatch(state -> state.logger() == logger) && !appenders(logger).isEmpty()) invalid = true;
        } catch (Throwable failure) { invalid = true; }
        finally { capture.close(); closed = true; }
    }
    public Result evaluate(PrivacyCanaries registry) {
        return checked(capture.evaluate(registry));
    }
    public Result evaluateOperation(PrivacyCanaries registry) {
        return checked(capture.evaluateOperation(registry));
    }
    private Result checked(Result result) {
        return invalid || !closed || !observed.containsAll(SOURCES)
                ? new Result(State.INCOMPLETE, result.kinds(), result.observedSinks()) : result;
    }
    boolean safeForPublication() { return !invalid && closed && observed.containsAll(SOURCES) && capture.safeForPublication(); }
    synchronized boolean installed() {
        return !invalid && !closed && observed.containsAll(SOURCES)
                && saved.stream().allMatch(state -> appenders(state.logger()).equals(state.hooks())
                    && state.logger().getLevel() == state.level() && state.logger().isAdditive() == state.additive())
                && context.getLoggerList().stream().allMatch(logger -> saved.stream().anyMatch(state -> state.logger() == logger) || appenders(logger).isEmpty());
    }

    /** Positive and invalid-capture controls stay inside their own destination window. No product allowance. */
    public static void verifyControls(PrivacyCanaries registry, String secret) {
        var benign = new PrivacyLogCapture(); benign.close();
        PrivacyCase.require(benign.evaluate(registry).state() == State.CLEAN);
        var previous = MDC.getCopyOfContextMap();
        try {
            // CONTROL_EXPECTED_LEAK: each field has its own private window and benign other fields.
            // An argument without a placeholder cannot be rescued by formatted-message capture.
            for (int field = 0; field < 8; field++) {
                MDC.clear();
                var positive = new PrivacyLogCapture();
                try {
                    switch (field) {
                        case 0 -> contextLogger().error(secret);
                        case 1 -> contextLogger().error("fixture-benign", (Object) secret);
                        case 2 -> { MDC.put("fixture", secret); contextLogger().error("fixture-benign"); }
                        case 3 -> contextLogger().atError().addKeyValue("fixture", secret).log("fixture-benign");
                        case 4 -> contextLogger().error("fixture-benign", new IllegalStateException(secret));
                        case 5 -> contextLogger().error("fixture-benign", new IllegalStateException("benign", new IllegalArgumentException(secret)));
                        case 6 -> {
                            var failure = new IllegalStateException("benign"); failure.addSuppressed(new IllegalArgumentException(secret));
                            contextLogger().error("fixture-benign", failure);
                        }
                        case 7 -> {
                            String[] mutable = {secret};
                            Object argument = new Object() { @Override public String toString() { return mutable[0]; } };
                            contextLogger().error("fixture-benign", argument); mutable[0] = "changed-benign";
                        }
                        default -> throw new IllegalStateException("CONTROL_FIELD_INVALID");
                    }
                } finally { MDC.clear(); positive.close(); }
                PrivacyCase.require(positive.evaluate(registry).state() == State.LEAK);
            }
        } finally { if (previous == null) MDC.clear(); else MDC.setContextMap(previous); }
        var missing = new PrivacyLogCapture(1024, false); missing.close();
        PrivacyCase.require(missing.evaluate(registry).state() == State.INCOMPLETE);
        var overflow = new PrivacyLogCapture(32, true); overflow.close();
        PrivacyCase.require(overflow.evaluate(registry).state() == State.INCOMPLETE);
        var cleanup = new PrivacyLogCapture();
        contextLogger().setLevel(Level.OFF); cleanup.close();
        PrivacyCase.require(cleanup.evaluate(registry).state() == State.INCOMPLETE);
    }
    private static Logger contextLogger() { return (Logger) LoggerFactory.getLogger(ROOT_LOGGER_NAME); }
}
