package com.Guimero.GestionTotal;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.ListResourceBundle;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.logging.ConsoleHandler;
import java.util.logging.Filter;
import java.util.logging.Formatter;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogManager;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import java.util.logging.SimpleFormatter;

/** Test-only JUL destination isolation; original records/formatters/arguments/throwables stay in bounded RAM. */
public final class PerimeterJulCapture implements AutoCloseable {
    private record Saved(Logger logger, Level level, boolean parent, List<Handler> originals, List<Handler> hooks,
                         List<Level> levels, List<Filter> filters, List<Formatter> formatters) { }
    private final List<Saved> saved = new ArrayList<>();
    private final PrivacyCanaries.Capture capture;
    private final boolean requireWorker;
    private final String workerSource;
    private boolean invalid, closed, control, workerControl, restored;
    private final long installingThread = Thread.currentThread().threadId();
    private int records, warnings, errors;
    private static final String CONTROL = "PERIMETER_JUL_CAPTURE_CONTROL";

    public PerimeterJulCapture() { this(1024 * 1024, true, true); }
    private PerimeterJulCapture(int limit, boolean controls, boolean requireWorker) {
        this(limit, controls, requireWorker, HttpPerimeterWireFixture.class.getName());
    }
    static PerimeterJulCapture businessBootstrap() { return new PerimeterJulCapture(1024 * 1024, true, false, BusinessAcceptanceFixture.class.getName()); }
    static PerimeterJulCapture businessRuntime() { return new PerimeterJulCapture(1024 * 1024, true, true, BusinessAcceptanceFixture.class.getName()); }
    private PerimeterJulCapture(int limit, boolean controls, boolean requireWorker, String workerSource) {
        this.capture = new PrivacyCanaries.Capture(Set.of(PrivacyCanaries.Sink.DIAGNOSTIC), limit); this.requireWorker = requireWorker;
        this.workerSource = workerSource;
        try {
            for (var logger : loggers()) {
                var handlers = List.of(logger.getHandlers());
                for (var handler : handlers) if (!(handler instanceof ConsoleHandler || handler instanceof PerimeterJulCapture.Hook)
                        && !handler.getClass().getName().equals("org.slf4j.bridge.SLF4JBridgeHandler")) throw new IllegalStateException("JUL_DESTINATION_UNSUPPORTED");
                saved.add(new Saved(logger, logger.getLevel(), logger.getUseParentHandlers(), handlers, new ArrayList<>(),
                        handlers.stream().map(Handler::getLevel).toList(), handlers.stream().map(Handler::getFilter).toList(), handlers.stream().map(Handler::getFormatter).toList()));
            }
            for (var state : saved) for (var original : state.originals()) {
                state.logger().removeHandler(original);
                var hook = new Hook(original.getFormatter()); hook.setLevel(original.getLevel()); hook.setFilter(original.getFilter());
                state.hooks().add(hook); state.logger().addHandler(hook);
            }
            if (controls) Logger.getLogger(PerimeterJulCapture.class.getName()).warning(CONTROL);
            if (controls && !control) throw new IllegalStateException("JUL_CONTROL_MISSING");
        } catch (Throwable failure) { invalid = true; close(); throw new IllegalStateException("JUL_CAPTURE_INCOMPLETE"); }
    }
    private static List<Logger> loggers() {
        var result = new ArrayList<Logger>(); var manager = LogManager.getLogManager(); var names = manager.getLoggerNames();
        while (names.hasMoreElements()) { var logger = manager.getLogger(names.nextElement()); if (logger != null) result.add(logger); }
        return result;
    }
    private void text(String value) throws Exception {
        if (value == null) return;
        if (value.length() > 1024 * 1024) { invalid = true; return; }
        capture.stream(PrivacyCanaries.Sink.DIAGNOSTIC).write(value.getBytes(StandardCharsets.UTF_8));
        capture.stream(PrivacyCanaries.Sink.DIAGNOSTIC).write('\n');
    }
    private void throwable(Throwable value, Set<Throwable> seen, int depth) throws Exception {
        if (value == null) return;
        if (depth > 16 || !seen.add(value)) { invalid = true; return; }
        text(value.getClass().getName()); text(value.getMessage());
        var stack = value.getStackTrace();
        if (stack.length > 256) { invalid = true; return; }
        for (var frame : stack) text(frame.toString());
        throwable(value.getCause(), seen, depth + 1);
        if (value.getSuppressed().length > 16) { invalid = true; return; }
        for (var suppressed : value.getSuppressed()) throwable(suppressed, seen, depth + 1);
    }
    private final class Hook extends Handler {
        private final Formatter formatter;
        Hook(Formatter formatter) { this.formatter = formatter; }
        @Override public void publish(LogRecord record) { synchronized (PerimeterJulCapture.this) {
            if (!isLoggable(record)) return;
            try {
                records++; boolean bootstrapControl = CONTROL.equals(record.getMessage());
                boolean threadControl = "PERIMETER_JUL_THREAD_CONTROL".equals(record.getMessage())
                        && workerSource.equals(record.getLoggerName()) && record.getLongThreadID() != installingThread;
                boolean isControl = bootstrapControl || threadControl; control |= bootstrapControl; workerControl |= threadControl;
                if (!isControl && record.getLevel().intValue() >= Level.SEVERE.intValue()) errors++;
                else if (!isControl && record.getLevel().intValue() >= Level.WARNING.intValue()) warnings++;
                text(record.getMessage()); text(record.getLoggerName()); text(record.getResourceBundleName());
                text(record.getLevel().getName()); text(record.getLevel().getLocalizedName());
                text(new SimpleFormatter().formatMessage(record));
                text(record.getSourceClassName()); text(record.getSourceMethodName());
                if (record.getParameters() != null) for (var parameter : record.getParameters()) text(String.valueOf(parameter));
                throwable(record.getThrown(), Collections.newSetFromMap(new IdentityHashMap<>()), 0);
                // Preserve the original physical formatter too; no sanitized/truncated event admitted as CLEAN.
                if (formatter != null) text(formatter.format(record));
            } catch (Throwable failure) { invalid = true; }
        } }
        @Override public void flush() { }
        @Override public void close() { }
    }
    @Override public synchronized void close() {
        if (closed) return;
        try {
            for (var state : saved) {
                if (!List.of(state.logger().getHandlers()).equals(state.hooks()) || state.logger().getLevel() != state.level()
                        || state.logger().getUseParentHandlers() != state.parent()) invalid = true;
                for (int i = 0; i < state.originals().size(); i++) {
                    var original = state.originals().get(i);
                    if (original.getLevel() != state.levels().get(i) || original.getFilter() != state.filters().get(i) || original.getFormatter() != state.formatters().get(i)) invalid = true;
                }
            }
            for (var logger : loggers()) if (saved.stream().noneMatch(state -> state.logger() == logger) && logger.getHandlers().length != 0) invalid = true;
            for (var state : saved) {
                for (var hook : state.hooks()) state.logger().removeHandler(hook);
                if (!state.hooks().isEmpty()) for (var original : state.originals()) state.logger().removeHandler(original);
                for (var original : state.originals()) if (!List.of(state.logger().getHandlers()).contains(original)) state.logger().addHandler(original);
                state.logger().setLevel(state.level()); state.logger().setUseParentHandlers(state.parent());
            }
            restored = saved.stream().allMatch(state -> List.of(state.logger().getHandlers()).equals(state.originals())
                    && state.logger().getLevel() == state.level() && state.logger().getUseParentHandlers() == state.parent());
            for (var state : saved) for (int i = 0; i < state.originals().size(); i++) {
                var original = state.originals().get(i);
                restored &= original.getLevel() == state.levels().get(i) && original.getFilter() == state.filters().get(i) && original.getFormatter() == state.formatters().get(i);
            }
            if (!restored) invalid = true;
        } catch (Throwable failure) { invalid = true; }
        finally { capture.close(); closed = true; }
    }
    public Map<String, Object> summary() {
        var result = capture.evaluateOperation(new PrivacyCanaries());
        boolean complete = closed && restored && !invalid && control && (!requireWorker || workerControl);
        return Map.of("state", complete ? result.state().name() : "INCOMPLETE", "closed", closed, "restored", restored,
                "control", control, "workerControl", workerControl, "records", records, "warnings", warnings, "errors", errors);
    }
    public boolean safe() { return "CLEAN".equals(summary().get("state")) && capture.safeForPublication(); }
    /** Isolated negative windows only; none of these private flags can weaken the runtime constructor. */
    public static int verifyControls(PrivacyCase privacy) {
        var benign = new PerimeterJulCapture(1024 * 1024, true, false); benign.close(); PrivacyCase.require(benign.safe());
        String secret = "jul-control-" + UUID.randomUUID(); privacy.registry.register(PrivacyCanaries.Kind.BODY, secret);
        for (int field = 0; field < 5; field++) {
            var leak = new PerimeterJulCapture(1024 * 1024, true, false);
            try {
                var logger = Logger.getLogger(PerimeterJulCapture.class.getName());
                switch (field) {
                    case 0 -> logger.severe(secret);
                    case 1 -> logger.log(Level.SEVERE, "fixture-benign", new Object[]{secret});
                    case 2 -> {
                        var error = new IllegalStateException("fixture-benign", new IllegalArgumentException(secret));
                        error.addSuppressed(new IllegalArgumentException(secret)); logger.log(Level.SEVERE, "fixture-benign", error);
                    }
                    case 3 -> {
                        var record = new LogRecord(Level.SEVERE, "fixture-resource");
                        record.setResourceBundle(new ListResourceBundle() { @Override protected Object[][] getContents() { return new Object[][]{{"fixture-resource", secret}}; } });
                        logger.log(record);
                    }
                    case 4 -> {
                        String[] value = {secret}; Object argument = new Object() { @Override public String toString() { return value[0]; } };
                        logger.log(Level.SEVERE, "fixture-benign", new Object[]{argument}); value[0] = "fixture-changed";
                    }
                    default -> throw new IllegalStateException("JUL_CONTROL_FIELD");
                }
            } finally { leak.close(); }
            PrivacyCase.require("LEAK".equals(leak.summary().get("state")) && !leak.safe());
        }
        var missing = new PerimeterJulCapture(1024 * 1024, false, false); missing.close();
        PrivacyCase.require("INCOMPLETE".equals(missing.summary().get("state")) && !missing.safe());
        var overflow = new PerimeterJulCapture(32, true, false); overflow.close();
        PrivacyCase.require("INCOMPLETE".equals(overflow.summary().get("state")) && !overflow.safe());
        var changed = new PerimeterJulCapture(1024 * 1024, true, false);
        var root = changed.saved.stream().filter(state -> state.logger().getName().isEmpty()).findFirst().orElseThrow();
        PrivacyCase.require(!root.hooks().isEmpty()); root.logger().removeHandler(root.hooks().getFirst()); changed.close();
        PrivacyCase.require("INCOMPLETE".equals(changed.summary().get("state")) && !changed.safe() && Boolean.TRUE.equals(changed.summary().get("restored")));
        return 9;
    }
}
