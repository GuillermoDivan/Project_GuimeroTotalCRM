package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.platform.engine.DiscoverySelector;

import java.io.PrintStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.ServiceLoader;
import java.util.Set;
import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.engine.support.descriptor.MethodSource;
import org.junit.platform.launcher.EngineFilter;
import org.junit.platform.launcher.LauncherSession;
import org.junit.platform.launcher.LauncherSessionListener;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestIdentifier;
import org.junit.platform.launcher.TestPlan;
import org.junit.platform.launcher.core.LauncherConfig;
import org.junit.platform.launcher.core.LauncherDiscoveryRequestBuilder;
import org.junit.platform.launcher.core.LauncherFactory;
import static org.junit.platform.engine.discovery.DiscoverySelectors.selectClass;
import static org.junit.platform.engine.discovery.DiscoverySelectors.selectMethod;
import static com.Guimero.GestionTotal.PrivacyCanaries.Sink.STDOUT;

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
        if (mode.equals("perimeter-lifecycle")) return List.of(
                new Selection("B24", base + "HttpPerimeterLifecycleTest", "b24NativeCatalinaHomeRecreationIsBoundToOwnBases"),
                new Selection("B25", base + "HttpPerimeterLifecycleTest", "b25ErrorRemovesOnlyOwnCspValuesInEitherOrder"));
        if (mode.equals("perimeter-contract-edge")) return List.of(
                new Selection("B22", base + "HttpPerimeterContractWireTest", "b22ParserFailuresRespectNativeLimitsWithLargerBodyBudget"),
                new Selection("B23", base + "HttpPerimeterContractWireTest", "b23PathsLazyFirewallResetErrorAndAsyncHaveRealScopes"));
        if (mode.equals("perimeter-contract-wire")) return List.of(
                new Selection("B20", base + "HttpPerimeterContractWireTest", "b20MultipartBudgetMatchesNativeBothAccessOrders"),
                new Selection("B21", base + "HttpPerimeterContractWireTest", "b21MultipartFieldsCharsetReadersAndFilenameMatchNative"));
        if (mode.equals("perimeter-body-wire")) return List.of(
                new Selection("B09", base + "HttpPerimeterBodyWireTest", "b09FixedLengthBoundaryOverLoopback"),
                new Selection("B10", base + "HttpPerimeterBodyWireTest", "b10ChunkedBoundaryOverLoopback"));
        if (mode.equals("perimeter-replay-wire")) return List.of(
                new Selection("B11", base + "HttpPerimeterBodyWireTest", "b11MalformedFramingRemainsAConnectorOutcome"),
                new Selection("B12", base + "HttpPerimeterBodyWireTest", "b12OwnedServerAndResourcesCloseWithoutResidue"));
        if (mode.equals("perimeter-policy-mvc")) return List.of(
                new Selection("B04", base + "Controllers.HttpPerimeterMockMvcTest", "b04AllApiBodyTypesAndAliasesShareTheBudget"),
                new Selection("B05", base + "Controllers.HttpPerimeterMockMvcTest", "b05CorsAndAdmissionPrecedenceIsExplicit"),
                new Selection("B06", base + "Controllers.HttpPerimeterMockMvcTest", "b06OversizeStopsBeforeRateAuthenticationAndBusiness"),
                new Selection("B08", base + "Controllers.HttpPerimeterMockMvcTest", "b08RealFormFilterCannotReadBeyondBudgetBeforeSecurity"),
                new Selection("B16", base + "Controllers.HttpPerimeterMockMvcTest", "b16BackendHeadersExcludeDocsHtmlAndOpenApiFromCsp"));
        if (mode.equals("perimeter-body-unit")) return List.of(
                new Selection("B01", base + "HttpPerimeterAdmissionTest", "b01DeclaredOversizeRejectsBeforeReadAndChain"),
                new Selection("B02", base + "HttpPerimeterAdmissionTest", "b02UnknownLengthBudgetIsCumulativeAndBounded"),
                new Selection("B03", base + "HttpPerimeterAdmissionTest", "b03ReplayedBodyPreservesOriginalJson"),
                new Selection("B07", base + "HttpPerimeterAdmissionTest", "b07RejectionHasExactSafeApiErrorAndNoLeak"),
                new Selection("B13", base + "HttpPerimeterAdmissionTest", "b13PropertyBoundsFailBeforeResourceInitialization"),
                new Selection("B14", base + "HttpPerimeterAdmissionTest", "b14LookupPathsRespectContextServletAndSegmentBoundaries"),
                new Selection("B15", base + "HttpPerimeterAdmissionTest", "b15HeadersUseLogicalApiResponseScope"),
                new Selection("B17", base + "HttpPerimeterAdmissionTest", "b17LazyFirewallRejectionIsHandledBeforeAdmission"),
                new Selection("B18", base + "HttpPerimeterAdmissionTest", "b18MultipartFieldsSurviveLaterReadersAndCharset"),
                new Selection("B19", base + "HttpPerimeterAdmissionTest", "b19MultipartRespectsCombinedParameterBudget"),
                new Selection("B26", base + "HttpPerimeterAdmissionTest", "b26ZeroBulkThenEofRetainsPartialReplay"));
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
        if (failure instanceof HttpPerimeterWireFixture.Failure wire) return "FAIL_" + wire.code.name();
        if (failure.getMessage() != null && Set.of("PERIMETER_SETUP", "PERIMETER_CHAIN", "PERIMETER_STATUS", "PERIMETER_HEADERS", "PERIMETER_CORS", "PERIMETER_HANDLER", "PERIMETER_ERROR_BODY").contains(failure.getMessage())) return "FAIL_" + failure.getMessage();
        if (failure instanceof PrivacyCase.Rejection rejection) return "FAIL_" + rejection.code.name();
        for (var item : failure.getSuppressed()) { String code = failureCode(item, depth + 1); if (!code.equals("FAIL")) return code; }
        return failureCode(failure.getCause(), depth + 1);
    }
    static List<Selection> manifest(String mode) throws Exception {
        if (mode.equals("browser-protocol")) return List.of(
                new Selection("PB00", "com.Guimero.GestionTotal.BusinessBrowserProtocolTest", "privateFramesRejectForeignIdentityNonceOperationsLimitsAndPartialData"),
                new Selection("PB01", "com.Guimero.GestionTotal.PrivacyBrowserProtocolTest", "retrospectiveRegistrationDetectsEcmaUriAndBenignCaptureIsClean"),
                new Selection("PB02", "com.Guimero.GestionTotal.PrivacyBrowserProtocolTest", "authenticatedFramesRejectWrongFieldsValuesAndFramingWithoutRegistering"),
                new Selection("PB03", "com.Guimero.GestionTotal.PrivacyBrowserProtocolTest", "sequencePhaseClosureAndCaseArePrivateStickyCapabilities"),
                new Selection("PB04", "com.Guimero.GestionTotal.PrivacyBrowserProtocolTest", "sequenceAndRegistrationBoundsDoNotResetOperationBudgets"),
                new Selection("PB05", "com.Guimero.GestionTotal.PrivacyBrowserProtocolTest", "pureSelectorHasOnlyLiteralProtocolMethods"),
                new Selection("PB06", "com.Guimero.GestionTotal.PrivacyBrowserProtocolTest", "setupBootstrapHasDistinctResourcesStrictTypesAndNoFreeOriginAuthority"),
                new Selection("PB07", "com.Guimero.GestionTotal.PrivacyBrowserProtocolTest", "setupReplyIsSingleAndOnlyAuthenticatedBootstrapEofIsExpectedIncomplete"),
                new Selection("PB08", "com.Guimero.GestionTotal.PrivacyBrowserProtocolTest", "buildInputBridgeAcceptsOnlyThreeOrderedInputsAndOneAuthenticatedMilestone"),
                new Selection("PB09", "com.Guimero.GestionTotal.PrivacyBrowserProtocolTest", "buildInputBridgeRejectsTokensReplayEarlyEofAndMalformedMilestones"));
        if (mode.equals("detector")) {
            var list = new ArrayList<Selection>();
            for (int i = 0; i < METHODS.size(); i++) list.add(new Selection("D%02d".formatted(i + 1), PrivacyCanaryTest.class.getName(), METHODS.get(i)));
            return List.copyOf(list);
        }
        if (mode.equals("not-found")) return List.of(
                new Selection("A19", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "a19MissingCompany"),
                new Selection("A20", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "a20MissingClient"),
                new Selection("A21", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "a21MissingResponsible"),
                new Selection("A22", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "a22MissingCompanyReference"));
        if (mode.equals("other-not-found")) return List.of(
                new Selection("A23", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "a23MissingUser"),
                new Selection("A24", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "a24MissingTask"),
                new Selection("A25", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "a25MissingContact"),
                new Selection("A26", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "a26MissingTaskClient"),
                new Selection("A27", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "a27MissingTaskAssignee"));
        if (mode.equals("sql-errors")) return List.of(
                new Selection("S01", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "s01SqlExceptionOriginals"),
                new Selection("S02", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "s02SqlConversionAndWarnings"),
                new Selection("S03", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "s03SqlMetadataAndWarningBoundaries"));
        if (mode.equals("sql-warnings")) return List.of(
                new Selection("S04", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "s04DefaultSqlWarnings"),
                new Selection("S05", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "s05WarningPoliciesAndCustomHandlers"));
        if (mode.equals("warning-access")) return List.of(
                new Selection("S06", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "s06WarningReadFailures"),
                new Selection("S07", "com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest", "s07WarningClearFailures"));
        if (mode.equals("warning-traversal")) return List.of(
                new Selection("S08", "com.Guimero.GestionTotal.SqlWarningTraversalTest", "s08FiniteWarningBoundary"),
                new Selection("S09", "com.Guimero.GestionTotal.SqlWarningTraversalTest", "s09CyclicAndMalformedWarnings"));
        boolean perimeter = mode.equals("perimeter-config") || mode.equals("perimeter-mvc") || mode.equals("perimeter-body-unit") || mode.equals("perimeter-policy-mvc") || isWire(mode);
        if (!perimeter && !Set.of("auth-mail", "regression", "conflicts", "capture-controls", "wire-components", "wire-framing", "runtime-admission", "runtime-diagnostics").contains(mode)) throw new IllegalArgumentException("CLOSED_SELECTOR_ONLY");
        try (var stream = PrivacyTestLauncher.class.getResourceAsStream("/privacy-selectors.json")) {
            var node = new ObjectMapper().readTree(stream).get(mode.equals("conflicts") ? "auth-mail" : mode.equals("wire-framing") ? "wire-components" : mode);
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
    static Outcome executeBusiness(Map<String, String> results, String selector) {
        BusinessFixtureSession.current();
        return executeSelections(BusinessApiContract.selection(selector).stream().map(entry ->
                new Selection(entry.id(), entry.className(), entry.method())).toList(), null, false, results);
    }
    static Outcome executeBusinessControls(Map<String, String> results, boolean readyOnly) {
        BusinessFixtureSession.current();
        var selections = List.of(
                new Selection("BC01", BusinessFixtureControlIT.class.getName(), "migratedSchemaAndPoolCloseAreReal"),
                new Selection("BC02", BusinessFixtureControlIT.class.getName(), "failureAfterFirstSqlClosesOwnedDatabase"),
                new Selection("BC03", BusinessFixtureControlIT.class.getName(), "failureAfterSmtpClosesSocketAndDatabase"),
                new Selection("BC05", BusinessFixtureControlIT.class.getName(), "failedSecondBootstrapClosesBothApplicationsBeforeDatabase"),
                new Selection("BC07", BusinessBrowserProtocolTest.class.getName(), "privateFramesRejectForeignIdentityNonceOperationsLimitsAndPartialData"),
                new Selection("BC08", BusinessRestartOracleTest.class.getName(), "readinessAndTextualImitationsCannotSatisfySecondBootstrapInjection"));
        return executeSelections(readyOnly ? selections.subList(0, 1) : selections, null, false, results);
    }
    static Outcome executeBusinessStop(Map<String, String> results) {
        BusinessFixtureSession.current();
        return executeSelections(List.of(new Selection("BC04", BusinessFixtureControlIT.class.getName(),
                "boundStopAfterFirstSqlRejectsFurtherResourcesAndClosesDatabase")), null, false, results);
    }
    static Outcome executeBusinessRestartStop(Map<String, String> results) {
        BusinessFixtureSession.current();
        return executeSelections(List.of(new Selection("BC06", BusinessFixtureControlIT.class.getName(),
                "boundStopDuringSecondBootstrapClosesBothApplicationsBeforeDatabase")), null, false, results);
    }
    static Outcome executeBusinessBrowser(Map<String,String> results) {
        BusinessFixtureSession.current();
        return executeSelections(List.of(new Selection("BF01",BusinessBrowserFixtureIT.class.getName(),"serveBoundBrokerUntilBrowserResourcesClose")),null,false,results);
    }
    static Outcome executePrivacyBrowserReady(Map<String,String> results) {
        BusinessFixtureSession.current();
        return executeSelections(privacyBrowserReadySelections(),null,false,results);
    }
    static List<Selection> privacyBrowserReadySelections() {
        return List.of(new Selection("PF00",PrivacyBrowserFixtureIT.class.getName(),"backendReadinessAndBoundRegistrationBridge"));
    }
    static List<Selection> privacyBrowserSetupSelections() {
        return List.of(new Selection("PF01",PrivacyBrowserFixtureIT.class.getName(),"nodeBootstrapOnlyEndsIncompleteWithoutBrowserTerminal"));
    }
    static Outcome executePrivacyBrowserSetup(Map<String,String> results) {
        BusinessFixtureSession.current();return executeSelections(privacyBrowserSetupSelections(),null,false,results);
    }
    static List<Selection> privacyBrowserBuildSelections() {
        return List.of(new Selection("PF02",PrivacyBrowserFixtureIT.class.getName(),"ownedBuildAndInputRegistrationEndIncomplete"));
    }
    static Outcome executePrivacyBrowserBuild(Map<String,String> results) {
        BusinessFixtureSession.current();return executeSelections(privacyBrowserBuildSelections(),null,false,results);
    }
    static List<Selection> privacyBrowserPublicSelections() {
        return List.of(new Selection("PF03",PrivacyBrowserFixtureIT.class.getName(),"publicAuthMailEndsPartialAfterOwnedCleanup"));
    }
    static Outcome executePrivacyBrowserPublic(Map<String,String> results) {
        BusinessFixtureSession.current();return executeSelections(privacyBrowserPublicSelections(),null,false,results);
    }
    static List<Selection> privacyBrowserAdminSelections() {
        return List.of(new Selection("PF04",PrivacyAdminBrowserFixtureIT.class.getName(),"adminAuthMailEndsPartialAfterOwnedCleanup"));
    }
    static Outcome executePrivacyBrowserAdmin(Map<String,String> results) {
        BusinessFixtureSession.current();return executeSelections(privacyBrowserAdminSelections(),null,false,results);
    }
    static List<Selection> privacyBrowserSessionSelections() {
        return List.of(new Selection("PF05",PrivacySessionBrowserFixtureIT.class.getName(),"userSessionEndsPartialAfterOwnedCleanup"));
    }
    static Outcome executePrivacyBrowserSession(Map<String,String> results) {
        BusinessFixtureSession.current();return executeSelections(privacyBrowserSessionSelections(),null,false,results);
    }
    static List<Selection> privacyBrowserContactSelections(){return List.of(new Selection("PF06",PrivacyContactBrowserFixtureIT.class.getName(),"contactEndsPartialAfterOwnedCleanup"));}
    static Outcome executePrivacyBrowserContact(Map<String,String> results){BusinessFixtureSession.current();return executeSelections(privacyBrowserContactSelections(),null,false,results);}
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
                var selectors = brokenDiscovery ? List.<DiscoverySelector>of(selectClass("com.Guimero.GestionTotal.MissingPrivacyDiscoveryControl"))
                        : selections.stream().<DiscoverySelector>map(selection -> selectMethod(selection.className(), selection.method())).toList();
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
        PerimeterJulCapture jul = null;
        String mode = "detector";
        List<Selection> selections = List.of();
        Map<String, String> results = new LinkedHashMap<>();
        try {
            capture.installSystemStreams();
            if (args.length > 1) throw new IllegalArgumentException("CLOSED_SELECTOR_ONLY");
            String requested = args.length == 0 ? "detector" : args[0];
            if (!Set.of("detector", "auth-mail", "regression", "conflicts", "not-found", "other-not-found", "sql-errors", "sql-warnings", "warning-access", "warning-traversal", "capture-controls", "wire-components", "wire-framing", "runtime-admission", "runtime-diagnostics", "browser-protocol", "perimeter-config", "perimeter-mvc", "perimeter-body-unit", "perimeter-policy-mvc", "perimeter-body-wire", "perimeter-replay-wire", "perimeter-contract-wire", "perimeter-contract-edge", "perimeter-lifecycle").contains(requested)) throw new IllegalArgumentException("CLOSED_SELECTOR_ONLY");
            if (requested.startsWith("perimeter-")) PrivacyCase.require("classpath:/application.properties".equals(System.getProperty("spring.config.location")));
            mode = requested; selections = manifest(mode);
            QaBoundary.requireFixtureLayer("default");
            if (mode.equals("browser-protocol")) System.out.println("PRIVACY_BROWSER_PROTOCOL_PURE_CONTROL"); // Fixed runner diagnostic, captured before any export.
            if (!mode.equals("detector")) logs = new PrivacyLogCapture();
            if (isWire(mode)) jul = new PerimeterJulCapture();
            outcome = executeSelections(selections, null, false, results);
        } catch (Throwable failure) { outcome = new Outcome(0, 1, 0, false, false); }
        finally {
            try { if (jul != null) jul.close(); if (logs != null) logs.close(); capture.close(); safe = capture.safeForPublication() && (logs == null || logs.safeForPublication()) && (jul == null || jul.safe()); }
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
        if (mode.equals("perimeter-policy-mvc")) summary.put("policyDiagnostic", com.Guimero.GestionTotal.Controllers.HttpPerimeterMockMvcTest.policyDiagnostic());
        if (isWire(mode)) {
            var registry = new PrivacyCanaries();
            summary.put("captureStates", Map.of("streams", capture.evaluateOperation(registry).state().name(), "logging", logs == null ? "INCOMPLETE" : logs.evaluateOperation(registry).state().name()));
            summary.put("jul", jul == null ? Map.of("state", "INCOMPLETE", "closed", false, "restored", false, "control", false, "workerControl", false, "records", 0, "warnings", 0, "errors", 0) : jul.summary());
            var stats = HttpPerimeterWireFixture.stats(); var coverage = HttpPerimeterBodyWireTest.coverage();
            summary.put("wire", stats); summary.put("wireCoverage", coverage); summary.put("wireDiagnostic", HttpPerimeterWireFixture.diagnostic());
            boolean body = mode.equals("perimeter-body-wire");
            if(mode.equals("perimeter-lifecycle")){
                var lifecycle=HttpPerimeterLifecycleTest.coverage();summary.put("lifecycle",lifecycle);
                passed &= Boolean.TRUE.equals(stats.get("allClosed"))&&Integer.valueOf(2).equals(stats.get("started"))&&Integer.valueOf(3).equals(stats.get("attempts"))&&Integer.valueOf(3).equals(stats.get("closed"))&&Integer.valueOf(4).equals(stats.get("connections"))&&Boolean.TRUE.equals(lifecycle.get("causeRecreated"))&&Boolean.TRUE.equals(lifecycle.get("initializationClosed"))&&Boolean.TRUE.equals(lifecycle.get("identityRejected"))&&Boolean.TRUE.equals(lifecycle.get("causeSubstitutionRejected"))&&Integer.valueOf(3).equals(lifecycle.get("cspCases"));
            } else if (mode.equals("perimeter-contract-wire") || mode.equals("perimeter-contract-edge")) {
                var contract = HttpPerimeterContractWireTest.coverage(); summary.put("contract", contract);
                boolean edge = mode.equals("perimeter-contract-edge");
                passed &= Boolean.TRUE.equals(stats.get("allClosed")) && Integer.valueOf(edge ? 3 : 2).equals(stats.get("started")) && Integer.valueOf(edge ? 3 : 2).equals(stats.get("listenersClosed"))
                        && Integer.valueOf(edge ? 36 : 34).equals(stats.get("connections")) && Integer.valueOf(edge ? 7 : 17).equals(contract.get("comparisons")) && Integer.valueOf(edge ? 22 : 0).equals(contract.get("scopeChecks"))
                        && Integer.valueOf(0).equals(contract.get("scopeFailure")) && Boolean.TRUE.equals(stats.get("settingsObserved")) && Boolean.TRUE.equals(stats.get("orderObserved")) && Boolean.TRUE.equals(stats.get("ioAbsent"))
                        && List.of("attempts", "closed", "contextsClosed", "executorPairsTerminated", "tempRemoved").stream().allMatch(key -> Integer.valueOf(edge ? 3 : 2).equals(stats.get(key))) && ((Integer) stats.get("joinedThreads")) > 0;
            } else {
            passed &= Boolean.TRUE.equals(stats.get("allClosed")) && Boolean.TRUE.equals(stats.get("settingsObserved")) && Boolean.TRUE.equals(stats.get("orderObserved")) && Boolean.TRUE.equals(stats.get("ioAbsent"))
                    && Integer.valueOf(3).equals(stats.get("started")) && Integer.valueOf(body ? 3 : 4).equals(stats.get("attempts")) && Integer.valueOf(body ? 23 : 41).equals(stats.get("connections"))
                    && Integer.valueOf(3).equals(stats.get("listenersClosed")) && Integer.valueOf(body ? 3 : 4).equals(stats.get("contextsClosed"))
                    && Integer.valueOf(body ? 3 : 4).equals(stats.get("executorPairsTerminated")) && Integer.valueOf(body ? 3 : 4).equals(stats.get("tempRemoved")) && ((Integer) stats.get("joinedThreads")) > 0
                    && Integer.valueOf(body ? 12 : 11).equals(coverage.get("boundaries")) && Integer.valueOf(body ? 0 : 20).equals(coverage.get("replays"))
                    && Integer.valueOf(body ? 0 : 7).equals(coverage.get("framing")) && Integer.valueOf(body ? 0 : 2).equals(coverage.get("expects")) && Integer.valueOf(body ? 0 : 1).equals(coverage.get("bootstrapFailures"))
                    && Integer.valueOf(body ? 0 : 9).equals(coverage.get("julControls"));
            }
            summary.put("passed", passed);
        }
        if (mode.equals("perimeter-mvc") || mode.equals("perimeter-policy-mvc")) {
            var registry = new PrivacyCanaries();
            summary.put("captureStates", Map.of("streams", capture.evaluateOperation(registry).state().name(), "logging", logs == null ? "INCOMPLETE" : logs.evaluateOperation(registry).state().name()));
            var stats = mode.equals("perimeter-mvc") ? com.Guimero.GestionTotal.Controllers.HttpPerimeterMockMvcTest.stats() : com.Guimero.GestionTotal.Controllers.HttpPerimeterMockMvcTest.policyStats(); summary.put("perimeter", stats);
            passed &= Boolean.TRUE.equals(stats.get("contextsClosed")) && Boolean.TRUE.equals(stats.get("schedulersStopped")) && Boolean.TRUE.equals(stats.get("ioBeansAbsent"))
                    && (mode.equals("perimeter-mvc") ? Integer.valueOf(35).equals(stats.get("performed")) : Integer.valueOf(52).equals(stats.get("performed")));
            summary.put("passed", passed);
        }
        try { output.println(new ObjectMapper().writeValueAsString(summary)); }
        catch (Throwable failure) { output.println("{\"schema\":1,\"passed\":false}"); passed = false; }
        System.exit(passed ? 0 : 1);
    }
    private static boolean isWire(String mode) { return Set.of("perimeter-body-wire", "perimeter-replay-wire", "perimeter-contract-wire", "perimeter-contract-edge", "perimeter-lifecycle").contains(mode); }
}
