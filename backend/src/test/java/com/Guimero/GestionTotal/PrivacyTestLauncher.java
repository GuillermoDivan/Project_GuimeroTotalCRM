package com.Guimero.GestionTotal;

import java.io.PrintStream;
import java.util.*;
import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.engine.support.descriptor.MethodSource;
import org.junit.platform.launcher.*;
import org.junit.platform.launcher.core.*;
import static org.junit.platform.engine.discovery.DiscoverySelectors.selectClass;
import static org.junit.platform.engine.discovery.DiscoverySelectors.selectMethod;
import static com.Guimero.GestionTotal.PrivacyCanaries.Sink.*;

/** Closed, test-only JUnit boundary. No native XML/TXT reporters and no Throwable crosses this boundary. */
public final class PrivacyTestLauncher {
    static final List<String> METHODS = List.of("rawVariants", "jsonVariants", "urlVariants", "base64Variants",
            "observedBenignStreams", "missingCaptureRejected", "overflowRejected", "lifecycleFailuresStayPrivate");
    record Outcome(int tests, int failed, int skipped, boolean complete, boolean secondaryFailure) {
        boolean rejected() { return !complete || failed != 0 || skipped != 0; }
    }
    public record Selection(String id, String className, String method) { }
    private static String key(Selection selection) { return selection.className() + "#" + selection.method(); }
    static List<Selection> perimeterSelections(String mode) {
        String base = "com.Guimero.GestionTotal.";
        if (mode.equals("perimeter-config")) return List.of(
                new Selection("P01", base + "SecurityConfigTest", "corsConfigurationAllowsLocalOriginsAndExpectedMethods"),
                new Selection("P02", base + "HttpPerimeterConfigTest", "p02LocalPatternsAndAdversaries"),
                new Selection("P03", base + "EnvironmentContractTest", "mainFrontendUrlResolvesBothConsumersWithExistingLocalFallbackAndLocalOverride"),
                new Selection("P04", base + "HttpPerimeterConfigTest", "p04ExactCorsContract"));
        var methods = List.of("p05PreflightAllowed", "p06PreflightForeignOrigin", "p07PreflightDeniedMethod", "p08OrdinaryOptions", "p09PublicCreation", "p10ValidationError",
                "p11AnonymousDenied", "p12MethodDenied", "p13DomainNotFound", "p14EarlyRateLimit", "p15AuthenticatedRateLimit", "p16AdviceRateLimit", "p17SimpleForeignOrigin",
                "p18PublicDocsSeams", "p19MetricsSeams", "p20HealthSeam", "p21UsersRoles", "p22InvalidBearerVsAuthResolver", "p23MetricsOptionsPrecedence", "p24SecureHeaderFlag");
        if (!mode.equals("perimeter-mvc")) throw new IllegalArgumentException("CLOSED_SELECTOR_ONLY");
        var entries = new ArrayList<Selection>();
        for (int i = 0; i < methods.size(); i++) entries.add(new Selection("P%02d".formatted(i + 5), base + "Controllers.HttpPerimeterMockMvcTest", methods.get(i)));
        return List.copyOf(entries);
    }
    private static String failureCode(Throwable failure, int depth) {
        if (failure == null || depth > 16) return "FAIL";
        if (failure.getMessage() != null && Set.of("PERIMETER_SETUP", "PERIMETER_CHAIN", "PERIMETER_STATUS", "PERIMETER_HEADERS", "PERIMETER_CORS", "PERIMETER_HANDLER", "PERIMETER_ERROR_BODY").contains(failure.getMessage())) return "FAIL_" + failure.getMessage();
        if (failure instanceof PrivacyCase.Rejection rejection) return "FAIL_" + rejection.code.name();
        for (var item : failure.getSuppressed()) { String code = failureCode(item, depth + 1); if (!code.equals("FAIL")) return code; }
        return failureCode(failure.getCause(), depth + 1);
    }
    static List<Selection> manifest(String mode) throws Exception {
        if (mode.equals("detector")) {
            var list = new ArrayList<Selection>();
            for (int i = 0; i < METHODS.size(); i++) list.add(new Selection("D%02d".formatted(i + 1), PrivacyCanaryTest.class.getName(), METHODS.get(i)));
            return List.copyOf(list);
        }
        boolean perimeter = mode.equals("perimeter-config") || mode.equals("perimeter-mvc");
        if (!perimeter && !Set.of("auth-mail", "regression", "conflicts", "capture-controls", "wire-components", "wire-framing", "runtime-admission", "runtime-diagnostics").contains(mode)) throw new IllegalArgumentException("CLOSED_SELECTOR_ONLY");
        try (var stream = PrivacyTestLauncher.class.getResourceAsStream("/privacy-selectors.json")) {
            var node = new com.fasterxml.jackson.databind.ObjectMapper().readTree(stream).get(mode.equals("conflicts") ? "auth-mail" : mode.equals("wire-framing") ? "wire-components" : mode);
            var list = new ArrayList<Selection>();
            for (var entry : node) {
                if (perimeter && (entry.size() != 3 || !entry.has("id") || !entry.has("className") || !entry.has("method"))) throw new IllegalArgumentException("CLOSED_MANIFEST_FIELDS_CHANGED");
                var selection = new Selection(entry.get("id").asText(), entry.get("className").asText(), entry.get("method").asText());
                if (!(perimeter ? perimeterSelections(mode).contains(selection) : selection.id().matches("[AMRCWNT][0-9]{2}") && selection.className().matches("com\\.Guimero\\.GestionTotal\\.(PrivacyRuntimeDiagnosticsTest|PrivacyRuntimeAdmissionTest|PrivacySmtpWireTest|PrivacyWindowTest|Services\\.(DiagnosticPrivacyTest|AuthServiceTest|UserServiceTest|EmailVerificationServiceTest|ContactNotificationServiceTest)|Security\\.RateLimiting\\.RateLimitPrivacyTest)"))
                        || !selection.method().matches("[a-z][a-zA-Z0-9]{1,100}")) throw new IllegalArgumentException("MANIFEST_INVALID");
                if ((!mode.equals("conflicts") || Set.of("A11", "A12").contains(selection.id()))
                        && (!mode.equals("wire-framing") || selection.id().equals("W07"))) list.add(selection);
            }
            if (list.size() != (perimeter ? perimeterSelections(mode).size() : mode.equals("runtime-diagnostics") ? 4 : mode.equals("runtime-admission") ? 8 : mode.equals("regression") ? 17 : mode.equals("conflicts") ? 2 : mode.equals("capture-controls") ? 3 : mode.equals("wire-components") ? 7 : mode.equals("wire-framing") ? 1 : 24)
                    || list.stream().map(PrivacyTestLauncher::key).distinct().count() != list.size()
                    || list.stream().map(Selection::id).distinct().count() != list.size()) throw new IllegalArgumentException("MANIFEST_INVENTORY_INVALID");
            if (perimeter && !list.equals(perimeterSelections(mode))) throw new IllegalArgumentException("CLOSED_MANIFEST_BINDING_CHANGED");
            return List.copyOf(list);
        }
    }
    static Outcome execute(Class<?> selection, List<String> methods, LauncherSessionListener extra) {
        return execute(selection, methods, extra, false);
    }
    static Outcome discoveryFailureControl() {
        return execute(PrivacyCanaryTest.BenignControl.class, List.of("exercise"), null, true);
    }
    private static Outcome execute(Class<?> selection, List<String> methods, LauncherSessionListener extra, boolean brokenDiscovery) {
        return executeSelections(methods.stream().map(method -> new Selection(method, selection.getName(), method)).toList(), extra, brokenDiscovery, null);
    }
    private static Outcome executeSelections(List<Selection> selections, LauncherSessionListener extra, boolean brokenDiscovery, Map<String, String> results) {
        int[] counts = new int[3];
        Set<String> seen = new HashSet<>();
        boolean[] complete = {true, false, false};
        var listener = new TestExecutionListener() {
            @Override public void executionSkipped(TestIdentifier id, String reason) { counts[2]++; }
            @Override public void executionFinished(TestIdentifier id, TestExecutionResult result) {
                if (result.getStatus() == TestExecutionResult.Status.FAILED) counts[1]++;
                if (result.getThrowable().map(failure -> failure.getSuppressed().length > 0).orElse(false)) complete[2] = true;
                if (result.getStatus() == TestExecutionResult.Status.ABORTED) counts[2]++;
                if (!id.isTest()) return;
                counts[0]++;
                if (!(id.getSource().orElse(null) instanceof MethodSource method)) { complete[0] = false; return; }
                String key = method.getClassName() + "#" + method.getMethodName();
                var match = selections.stream().filter(selection -> key(selection).equals(key)).findFirst();
                if (match.isEmpty() || !seen.add(key)) complete[0] = false;
                else if (results != null) results.put(match.get().id(), result.getStatus() == TestExecutionResult.Status.SUCCESSFUL ? "PASS" : failureCode(result.getThrowable().orElse(null), 0));
            }
            @Override public void testPlanExecutionFinished(TestPlan plan) { complete[1] = true; }
        };
        try {
            // Check actual service registration; do not silently run without the existing safety listener.
            var sessions = ServiceLoader.load(LauncherSessionListener.class).stream().map(ServiceLoader.Provider::type).toList();
            if (!sessions.equals(List.of(QaRuntimeListener.class))) return new Outcome(0, 1, 0, false, false);
            var config = LauncherConfig.builder().enableTestExecutionListenerAutoRegistration(false);
            if (extra != null) config.addLauncherSessionListeners(new LauncherSessionListener() {
                @Override public void launcherSessionOpened(LauncherSession session) {
                    try { extra.launcherSessionOpened(session); }
                    catch (Throwable failure) { complete[0] = false; counts[1]++; }
                }
                @Override public void launcherSessionClosed(LauncherSession session) {
                    try { extra.launcherSessionClosed(session); }
                    catch (Throwable failure) { complete[0] = false; counts[1]++; }
                }
            });
            try (var session = LauncherFactory.openSession(config.build())) {
                var selectors = brokenDiscovery ? List.<org.junit.platform.engine.DiscoverySelector>of(selectClass("com.Guimero.GestionTotal.MissingPrivacyDiscoveryControl"))
                        : selections.stream().<org.junit.platform.engine.DiscoverySelector>map(selection -> selectMethod(selection.className(), selection.method())).toList();
                var request = LauncherDiscoveryRequestBuilder.request().selectors(selectors)
                        .filters(EngineFilter.includeEngines("junit-jupiter"))
                        .configurationParameter("junit.jupiter.execution.parallel.enabled", "false")
                        .configurationParameter("junit.platform.reporting.open.xml.enabled", "false").build();
                session.getLauncher().execute(request, listener);
            }
        } catch (Throwable failure) { complete[0] = false; counts[1]++; }
        return new Outcome(counts[0], counts[1], counts[2], complete[0] && complete[1] && seen.equals(new HashSet<>(selections.stream().map(PrivacyTestLauncher::key).toList())), complete[2]);
    }
    public static void main(String[] args) {
        PrintStream output = System.out;
        var capture = new PrivacyCanaries.Capture(Set.of(STDOUT));
        Outcome outcome = new Outcome(0, 1, 0, false, false);
        boolean safe = false;
        PrivacyLogCapture logs = null;
        String mode = "detector";
        List<Selection> selections = List.of();
        Map<String, String> results = new LinkedHashMap<>();
        try {
            capture.installSystemStreams();
            if (args.length > 1) throw new IllegalArgumentException("CLOSED_SELECTOR_ONLY");
            String requested = args.length == 0 ? "detector" : args[0];
            if (!Set.of("detector", "auth-mail", "regression", "conflicts", "capture-controls", "wire-components", "wire-framing", "runtime-admission", "runtime-diagnostics", "perimeter-config", "perimeter-mvc").contains(requested)) throw new IllegalArgumentException("CLOSED_SELECTOR_ONLY");
            if (requested.startsWith("perimeter-")) PrivacyCase.require("classpath:/application.properties".equals(System.getProperty("spring.config.location")));
            mode = requested; selections = manifest(mode);
            QaBoundary.requireFixtureLayer("default");
            if (!mode.equals("detector")) logs = new PrivacyLogCapture();
            outcome = executeSelections(selections, null, false, results);
        } catch (Throwable failure) { outcome = new Outcome(0, 1, 0, false, false); }
        finally {
            try { if (logs != null) logs.close(); capture.close(); safe = capture.safeForPublication() && (logs == null || logs.safeForPublication()); }
            catch (Throwable failure) { safe = false; }
        }
        boolean passed = !outcome.rejected() && safe;
        // Only numbers/booleans/fixed strings; never exception, source metadata, expected/actual or raw output.
        var summary = new LinkedHashMap<String, Object>(); summary.put("schema", 1);
        summary.put("selector", mode.equals("detector") ? "D01-D08" : mode);
        summary.put("tests", outcome.tests()); summary.put("failed", outcome.failed()); summary.put("skipped", outcome.skipped());
        summary.put("closed", outcome.complete()); summary.put("captureSafe", safe); summary.put("passed", passed);
        if (!mode.equals("detector")) summary.put("cases", selections.stream().map(selection -> Map.of("id", selection.id(), "className", selection.className(), "method", selection.method(), "status", results.getOrDefault(selection.id(), "MISSING"))).toList());
        if (mode.equals("runtime-diagnostics")) summary.put("component", PrivacyRuntimeDiagnosticsTest.component());
        if (mode.equals("perimeter-mvc")) {
            var registry = new PrivacyCanaries();
            summary.put("captureStates", Map.of("streams", capture.evaluateOperation(registry).state().name(), "logging", logs == null ? "INCOMPLETE" : logs.evaluateOperation(registry).state().name()));
            var stats = com.Guimero.GestionTotal.Controllers.HttpPerimeterMockMvcTest.stats(); summary.put("perimeter", stats);
            passed &= Boolean.TRUE.equals(stats.get("contextsClosed")) && Boolean.TRUE.equals(stats.get("schedulersStopped")) && Boolean.TRUE.equals(stats.get("ioBeansAbsent")) && Integer.valueOf(35).equals(stats.get("performed"));
            summary.put("passed", passed);
        }
        try { output.println(new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(summary)); }
        catch (Throwable failure) { output.println("{\"schema\":1,\"passed\":false}"); passed = false; }
        System.exit(passed ? 0 : 1);
    }
}
