package com.Guimero.GestionTotal;

import java.io.PrintStream;
import java.util.*;

/** Closed business bootstrap: capture first, bound control next, actual JUnit session last. */
public final class BusinessFixtureMain {
    private static BusinessFixtureOutput output;
    private static PrivacyLogCapture beforeBoot;
    private static PerimeterJulCapture beforeBootJul;
    private static PrivacyCanaries registry;
    private static volatile boolean originalCaptureFailed;
    private static final Set<String> STAGES = Set.of("ADMISSION", "MYSQL_FACTORY", "MYSQL_START", "SQL_IDENTITY", "SMTP", "SPRING_INITIALIZER", "SPRING_START", "READY", "HTTP", "ASSERTION");
    private static String diagnosticStage = "ADMISSION";
    private static int expected, observed;
    private static String failureCode = "NONE";
    private static int failureLine, failureCategory;
    private static String failureType = "NONE", failureBean = "NONE";
    static void diagnostic(String stage, int wanted, int actual) {
        diagnosticStage = STAGES.contains(stage) ? stage : "ADMISSION";
        expected = wanted >= 100 && wanted <= 599 ? wanted : 0;
        observed = actual >= 100 && actual <= 599 ? actual : 0;
    }
    static void failure(String stage, int wanted, int actual, Throwable original) {
        if (!failureCode.equals("NONE")) return;
        diagnostic(stage, wanted, actual); failureCode = "UNCLASSIFIED";
        var seen = Collections.newSetFromMap(new IdentityHashMap<Throwable, Boolean>());
        for (var item = original; item != null && seen.size() < 16 && seen.add(item); item = item.getCause()) {
            String type = item.getClass().getSimpleName();
            if (Set.of("BeanCreationException", "NoSuchBeanDefinitionException", "UnsatisfiedDependencyException", "BeanDefinitionOverrideException",
                    "ConfigurationPropertiesBindException", "BindException", "IllegalStateException", "IllegalArgumentException", "PersistenceException",
                    "AnnotationException", "MappingException", "SchemaManagementException", "FlywayException", "SQLException", "ClassNotFoundException").contains(type)) failureType = type;
            if (item instanceof org.springframework.beans.factory.BeanCreationException bean) {
                String name = bean.getBeanName();
                if (name != null && Set.of("entityManagerFactory", "flyway", "flywayInitializer", "dataSource", "mailSender", "jwtService", "securityConfig",
                        "jwtDecoder", "authService", "emailVerificationService", "migrationEnvironmentGate", "checkedMysqlMigration").contains(name)) failureBean = name;
            }
            if (item instanceof org.springframework.beans.factory.NoSuchBeanDefinitionException missing && missing.getBeanType() != null
                    && Set.of("DataSourceProperties", "JpaProperties", "EntityManagerFactory", "JavaMailSender", "Clock").contains(missing.getBeanType().getSimpleName())) failureCode = "MISSING_" + missing.getBeanType().getSimpleName();
            if (item.getMessage() != null && item.getMessage().contains("Could not resolve placeholder")) failureCode = "UNRESOLVED_PLACEHOLDER";
            if (item instanceof java.sql.SQLException) failureCategory = 2;
            else if (failureCategory == 0 && item instanceof org.springframework.beans.BeansException) failureCategory = 3;
            for (var frame : item.getStackTrace()) {
                if (frame.getClassName().startsWith("com.Guimero.GestionTotal.") && !frame.getMethodName().equals("check") && failureLine == 0)
                    failureLine = Math.max(0, Math.min(frame.getLineNumber(), 10000));
                if (frame.getClassName().startsWith("com.Guimero.GestionTotal.Migrations.") && item.getMessage() != null
                        && item.getMessage().matches("CRM_SCHEMA_[A-Za-z0-9_.-]{1,120}")) failureCode = item.getMessage();
            }
            if (item.getMessage() != null && Set.of("BUSINESS_ASSERTION_FAILED", "LOGBACK_INSTALL_INCOMPLETE", "BUSINESS_BOOTSTRAP_CAPTURE_INCOMPLETE", "BUSINESS_SPRING_ADMISSION_REJECTED", "BUSINESS_BEAN_ADMISSION_REJECTED").contains(item.getMessage())) failureCode = item.getMessage();
        }
    }
    static void resource(BusinessFixtureOutput.Ids ids, String container, String session, List<String> volumes, String stage) {
        if (output == null) throw new IllegalStateException("BUSINESS_OUTPUT_REQUIRED");
        output.resource(ids, container, session, volumes, stage);
    }
    static void session(BusinessFixtureOutput.Ids ids, String session) { output.session(ids, session); }
    static void auxiliary(BusinessFixtureOutput.Ids ids, String container, String session) { output.auxiliary(ids, container, session); }
    static void stopProbeReady() { output.notice(BusinessFixtureOutput.Notice.STOP_PROBE_READY); }
    static void race(String id, List<BusinessAcceptanceFixture.ConcurrentResult> results, int rows, int orphans, int state) {
        output.race(id, results.getFirst().status(), results.get(1).status(), rows, orphans, state);
    }
    static void brokerReady(int port,String session){output.broker(port,session);}
    static void negativeDatabase(boolean preserved){output.notice(preserved?BusinessFixtureOutput.Notice.NEGATIVE_DB_PRESERVED:BusinessFixtureOutput.Notice.NEGATIVE_DB_CHANGED);}
    static void captureFailure(String sink,PrivacyCanaries.Result result,int sqlErrors){originalCaptureFailed=true;output.captureFailure(sink,result,sqlErrors);}
    static boolean captureHealthy(){return !originalCaptureFailed;}
    static void route(String container,String host,int mapped,int jdbc){output.route(container,host,mapped,jdbc);}
    static void beforeBoot() {
        if (beforeBootJul != null) {
            beforeBootJul.close();
            if (!beforeBootJul.safe()) throw new IllegalStateException("BUSINESS_BOOTSTRAP_CAPTURE_INCOMPLETE");
            beforeBootJul = null;
        }
        if (beforeBoot == null) return;
        beforeBoot.close();
        if (beforeBoot.evaluateOperation(registry).state() != PrivacyCanaries.State.CLEAN)
            throw new IllegalStateException("BUSINESS_BOOTSTRAP_CAPTURE_INCOMPLETE");
        beforeBoot = null;
    }
    public static void main(String[] args) {
        PrintStream report = System.out;
        boolean controls = args.length == 1 && Set.of("fixture-controls", "fixture-ready-control", "fixture-stop-control", "fixture-restart-stop-control").contains(args[0]);
        boolean readyOnly = controls && args[0].equals("fixture-ready-control");
        boolean stopControl = controls && args[0].equals("fixture-stop-control");
        boolean restartStop = controls && args[0].equals("fixture-restart-stop-control");
        String selector = args.length == 0 ? "business-api" : args.length == 1 ? args[0] : "invalid";
        boolean api = Set.of("business-api", "business-session-api", "business-confirmation-api", "business-contact-users-api", "business-constraints-api", "business-users-queries-api", "business-uniqueness-api", "business-concurrency-api").contains(selector);
        boolean browser=Set.of("business-browser-fixture","business-browser-failure-control","business-browser-cancel-control").contains(selector);
        List<String> caseIds = controls ? restartStop ? List.of("BC06") : stopControl ? List.of("BC04") : readyOnly ? List.of("BC01") : List.of("BC01", "BC02", "BC03", "BC05","BC07","BC08") : browser?List.of("BF01"):api ? BusinessApiContract.selection(selector).stream().map(BusinessApiContract.Selection::id).toList() : List.of();
        var results = new LinkedHashMap<String, String>();
        caseIds.forEach(id -> results.put(id, "MISSING"));
        registry = new PrivacyCanaries();
        BusinessFixtureSession session = null;
        PrivacyTestLauncher.Outcome outcome = null;
        boolean resourcesClosed = false, captureSafe = false, cancelled = false;
        try {
            // No boundary/listener/logger class is initialized before original stream installation.
            var ids = new BusinessFixtureOutput.Ids(System.getenv("CRM_QA_RUN_ID"),
                    UUID.fromString(System.getenv("CRM_QA_BUSINESS_OPERATION")), UUID.fromString(System.getenv("CRM_QA_CONTROL_RESOURCE")));
            output = BusinessFixtureOutput.install(ids, registry);
            System.out.println("BUSINESS_STDOUT_CONTROL"); System.err.println("BUSINESS_STDERR_CONTROL");
            if (!controls && !api && !browser) throw new IllegalArgumentException("CLOSED_SELECTOR_ONLY");
            try (var manifest = BusinessFixtureMain.class.getResourceAsStream("/business-selectors.json")) { BusinessApiContract.manifest(manifest); }
            session = BusinessFixtureSession.open(ids, registry, output);
            beforeBoot = new PrivacyLogCapture();
            beforeBootJul = PerimeterJulCapture.businessBootstrap();
            if(browser)BusinessBrowserFixtureIT.prepare(System.in);
            outcome = browser?PrivacyTestLauncher.executeBusinessBrowser(results):controls ? restartStop ? PrivacyTestLauncher.executeBusinessRestartStop(results) : stopControl ? PrivacyTestLauncher.executeBusinessStop(results) : PrivacyTestLauncher.executeBusinessControls(results, readyOnly) : PrivacyTestLauncher.executeBusiness(results, selector);
        } catch (Throwable failure) {
            if (output != null) try { output.notice(BusinessFixtureOutput.Notice.BOOTSTRAP_REJECTED); } catch (Throwable ignored) { }
        } finally {
            if (session != null) try { session.close(); resourcesClosed = true; } catch (Throwable failure) { resourcesClosed = false; }
            if (session != null) cancelled = session.cancelledByControl();
            try { beforeBoot(); } catch (Throwable failure) { resourcesClosed = false; }
            if (output != null) {
                try {
                    output.close(); var snapshot = output.snapshot();
                    captureSafe = !originalCaptureFailed && snapshot.streams() == PrivacyCanaries.State.CLEAN && snapshot.restored() && snapshot.metadataHealthy();
                } catch (Throwable failure) { captureSafe = false; }
            }
        }
        int tests = outcome == null ? 0 : outcome.tests(), failed = outcome == null ? 1 : outcome.failed(), skipped = outcome == null ? 0 : outcome.skipped();
        boolean complete = outcome != null && outcome.complete() && !outcome.secondaryFailure() && tests == caseIds.size();
        boolean passed = !cancelled && complete && failed == 0 && skipped == 0 && resourcesClosed && captureSafe && results.values().stream().allMatch("PASS"::equals);
        // Values are closed statuses, bounded numbers and fixed stage strings; never original failure data.
        String cases = String.join(",", caseIds.stream().map(id -> "\"" + id + "\":\""
                + ("PASS".equals(results.get(id)) ? "PASS" : "MISSING".equals(results.get(id)) ? "MISSING" : "FAIL") + "\"").toList());
        report.println("CRM_QA_BUSINESS_END {\"schema\":1,\"selector\":\"" + (controls || api || browser ? selector : "invalid") + "\",\"tests\":" + tests + ",\"failed\":" + failed + ",\"skipped\":" + skipped
                + ",\"complete\":" + complete + ",\"resourcesClosed\":" + resourcesClosed + ",\"captureSafe\":" + captureSafe
                + ",\"cancelled\":" + cancelled
                + ",\"stage\":\"" + diagnosticStage + "\",\"expectedStatus\":" + expected + ",\"observedStatus\":" + observed
                + ",\"failureCode\":\"" + failureCode + "\",\"failureLine\":" + failureLine + ",\"failureCategory\":" + failureCategory
                + ",\"failureType\":\"" + failureType + "\",\"failureBean\":\"" + failureBean + "\""
                + ",\"cases\":{" + cases + "},\"passed\":" + passed + "}");
        System.exit(passed ? 0 : cancelled ? 130 : 1);
    }
}
