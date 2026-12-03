package com.Guimero.GestionTotal;

import java.io.PrintStream;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.locks.LockSupport;
import org.springframework.beans.BeansException;
import org.springframework.beans.factory.BeanCreationException;
import org.springframework.beans.factory.NoSuchBeanDefinitionException;

/** Closed business bootstrap: capture first, bound control next, actual JUnit session last. */
public final class BusinessFixtureMain {
    private static BusinessFixtureOutput output;
    private static PrivacyLogCapture beforeBoot;
    private static PerimeterJulCapture beforeBootJul;
    private static PrivacyCanaries registry;
    private static volatile boolean originalCaptureFailed;
    private static boolean privacyReady, privacySetup, privacyBuild, privacyPublic, privacyAdmin, privacySession, privacyContact, privacyBootstrapSettled;
    private static String expectedContactNodeResource;
    private static String expectedSessionNodeResource;
    private static int privacyBootstrapAttempts, privacyBootstrapReturns;
    private static final List<PrivacyLogCapture> retainedBootstrap = new ArrayList<>();
    private static final List<PerimeterJulCapture> retainedJul = new ArrayList<>();
    static boolean privacyBrowserReady(){return privacyReady&&!privacySetup&&!privacyBuild&&!privacyPublic&&!privacyAdmin&&!privacySession&&!privacyContact;}
    static boolean privacyBrowserSetup(){return privacySetup;}
    static boolean privacyBrowserBuild(){return privacyBuild;}
    static boolean privacyBrowserPublic(){return privacyPublic;}
    static boolean privacyBrowserAdmin(){return privacyAdmin;}
    // Pure source inventory only; neither selection nor an admission capability.
    static boolean isPrivacyAdminSelector(String selector){return "privacy-browser-admin-auth-mail".equals(selector);}
    static List<String> privacyAdminCaseIds(){return List.of("PF04");}
    static boolean isPrivacySessionSelector(String selector){return "privacy-browser-user-session".equals(selector);}
    static boolean isPrivacySessionArguments(String[] args){return args!=null&&args.length==2&&isPrivacySessionSelector(args[0])
            &&args[1]!=null&&args[1].matches("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}");}
    static List<String> privacySessionCaseIds(){return List.of("PF05");}
    static boolean privacyBrowserSession(){return privacySession;}
    static String privacySessionNodeResource(){if(!privacySession||expectedSessionNodeResource==null)throw new IllegalStateException("PRIVACY_SESSION_PROFILE_REJECTED");return expectedSessionNodeResource;}
    static boolean isPrivacyContactSelector(String selector){return "privacy-browser-contact".equals(selector);}
    static boolean isPrivacyContactArguments(String[] args){return args!=null&&args.length==2&&isPrivacyContactSelector(args[0])&&args[1]!=null&&args[1].matches("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}");}
    static boolean privacyBrowserContact(){return privacyContact;}
    static String privacyContactNodeResource(){if(!privacyContact||expectedContactNodeResource==null)throw new IllegalStateException("PRIVACY_CONTACT_PROFILE_REJECTED");return expectedContactNodeResource;}
    static boolean privacyMayExit(boolean resources,boolean bootstrap,boolean streams){return resources&&bootstrap&&streams;}
    static void markPrivacyCaptureFailure(){originalCaptureFailed=true;}
    static boolean finishPrivacyBootstrap() {
        if(!privacyReady)throw new IllegalStateException("PRIVACY_SELECTION_REQUIRED");
        beforeBoot(); boolean settled=privacyBootstrapAttempts==privacyBootstrapReturns;
        for(var window:retainedBootstrap){var result=window.evaluateOperation(registry);settled &= result.state()!=PrivacyCanaries.State.INCOMPLETE;
            if(result.state()!=PrivacyCanaries.State.CLEAN)originalCaptureFailed=true;}
        for(var window:retainedJul){var result=window.summary();settled &= Boolean.TRUE.equals(result.get("closed"))&&Boolean.TRUE.equals(result.get("restored"))&&!"INCOMPLETE".equals(result.get("state"));
            if(!window.safe())originalCaptureFailed=true;}
        privacyBootstrapSettled=settled;return settled;
    }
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
            if (item instanceof BeanCreationException bean) {
                String name = bean.getBeanName();
                if (name != null && Set.of("entityManagerFactory", "flyway", "flywayInitializer", "dataSource", "mailSender", "jwtService", "securityConfig",
                        "jwtDecoder", "authService", "emailVerificationService", "migrationEnvironmentGate", "checkedMysqlMigration").contains(name)) failureBean = name;
            }
            if (item instanceof NoSuchBeanDefinitionException missing && missing.getBeanType() != null
                    && Set.of("DataSourceProperties", "JpaProperties", "EntityManagerFactory", "JavaMailSender", "Clock").contains(missing.getBeanType().getSimpleName())) failureCode = "MISSING_" + missing.getBeanType().getSimpleName();
            if (item.getMessage() != null && item.getMessage().contains("Could not resolve placeholder")) failureCode = "UNRESOLVED_PLACEHOLDER";
            if (item instanceof SQLException) failureCategory = 2;
            else if (failureCategory == 0 && item instanceof BeansException) failureCategory = 3;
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
        if(privacyReady) {
            if(beforeBootJul!=null){if(retainedJul.size()>=2)throw new IllegalStateException("PRIVACY_CAPTURE_WINDOW_LIMIT");beforeBootJul.close();retainedJul.add(beforeBootJul);beforeBootJul=null;}
            if(beforeBoot!=null){if(retainedBootstrap.size()>=2)throw new IllegalStateException("PRIVACY_CAPTURE_WINDOW_LIMIT");beforeBoot.close();retainedBootstrap.add(beforeBoot);beforeBoot=null;}
            return; // Keep originals closed/restored but retained until late values have been registered and R10 closes.
        }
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
        boolean sessionArguments=isPrivacySessionArguments(args);
        boolean contactArguments=isPrivacyContactArguments(args);
        String selector = contactArguments?args[0]:sessionArguments?args[0]:args.length == 0 ? "business-api" : args.length == 1&&!isPrivacySessionSelector(args[0])&&!isPrivacyContactSelector(args[0]) ? args[0] : "invalid";
        privacySetup=selector.equals("privacy-browser-auth-mail");
        privacyBuild=selector.equals("privacy-browser-build-register-control");
        privacyPublic=selector.equals("privacy-browser-public-auth-mail");
        privacyAdmin=isPrivacyAdminSelector(selector);
        privacySession=sessionArguments;expectedSessionNodeResource=sessionArguments?args[1]:null;
        privacyContact=contactArguments;expectedContactNodeResource=contactArguments?args[1]:null;
        privacyReady=selector.equals("privacy-browser-ready-control")||privacySetup||privacyBuild||privacyPublic||privacyAdmin||privacySession||privacyContact;
        boolean api = Set.of("business-api", "business-session-api", "business-confirmation-api", "business-contact-users-api", "business-constraints-api", "business-users-queries-api", "business-uniqueness-api", "business-concurrency-api").contains(selector);
        boolean browser=Set.of("business-browser-fixture","business-browser-failure-control","business-browser-cancel-control").contains(selector);
        List<String> caseIds = privacyContact?List.of("PF06"):privacySession?privacySessionCaseIds():privacyAdmin?privacyAdminCaseIds():privacyReady?List.of(privacyPublic?"PF03":privacyBuild?"PF02":privacySetup?"PF01":"PF00"):controls ? restartStop ? List.of("BC06") : stopControl ? List.of("BC04") : readyOnly ? List.of("BC01") : List.of("BC01", "BC02", "BC03", "BC05","BC07","BC08") : browser?List.of("BF01"):api ? BusinessApiContract.selection(selector).stream().map(BusinessApiContract.Selection::id).toList() : List.of();
        var results = new LinkedHashMap<String, String>();
        caseIds.forEach(id -> results.put(id, "MISSING"));
        registry = new PrivacyCanaries();
        BusinessFixtureSession session = null;
        PrivacyTestLauncher.Outcome outcome = null;
        boolean resourcesClosed = false, captureSafe = false, cancelled = false, privacyOutputSettled=false;
        try {
            // No boundary/listener/logger class is initialized before original stream installation.
            var ids = new BusinessFixtureOutput.Ids(System.getenv("CRM_QA_RUN_ID"),
                    UUID.fromString(System.getenv("CRM_QA_BUSINESS_OPERATION")), UUID.fromString(System.getenv("CRM_QA_CONTROL_RESOURCE")));
            output = BusinessFixtureOutput.install(ids, registry);
            System.out.println("BUSINESS_STDOUT_CONTROL"); System.err.println("BUSINESS_STDERR_CONTROL");
            if (!controls && !api && !browser && !privacyReady) throw new IllegalArgumentException("CLOSED_SELECTOR_ONLY");
            try (var manifest = BusinessFixtureMain.class.getResourceAsStream("/business-selectors.json")) { BusinessApiContract.manifest(manifest); }
            session = BusinessFixtureSession.open(ids, registry, output);
            if(privacyReady)privacyBootstrapAttempts++;beforeBoot = new PrivacyLogCapture();if(privacyReady)privacyBootstrapReturns++;
            if(privacyReady)privacyBootstrapAttempts++;beforeBootJul = PerimeterJulCapture.businessBootstrap();if(privacyReady)privacyBootstrapReturns++;
            if(browser)BusinessBrowserFixtureIT.prepare(System.in);
            if(privacySetup)PrivacyBrowserFixtureIT.prepare(System.in);
            if(privacyBuild)PrivacyBrowserFixtureIT.prepareBuild(System.in);
            if(privacyPublic)PrivacyBrowserFixtureIT.preparePublic(System.in);
            if(privacyAdmin)PrivacyAdminBrowserFixtureIT.prepare(System.in);
            if(privacySession)PrivacySessionBrowserFixtureIT.prepare(System.in);
            if(privacyContact)PrivacyContactBrowserFixtureIT.prepare(System.in);
            outcome = privacyContact?PrivacyTestLauncher.executePrivacyBrowserContact(results):privacySession?PrivacyTestLauncher.executePrivacyBrowserSession(results):privacyAdmin?PrivacyTestLauncher.executePrivacyBrowserAdmin(results):privacyPublic?PrivacyTestLauncher.executePrivacyBrowserPublic(results):privacyBuild?PrivacyTestLauncher.executePrivacyBrowserBuild(results):privacySetup?PrivacyTestLauncher.executePrivacyBrowserSetup(results):privacyReady?PrivacyTestLauncher.executePrivacyBrowserReady(results):browser?PrivacyTestLauncher.executeBusinessBrowser(results):controls ? restartStop ? PrivacyTestLauncher.executeBusinessRestartStop(results) : stopControl ? PrivacyTestLauncher.executeBusinessStop(results) : PrivacyTestLauncher.executeBusinessControls(results, readyOnly) : PrivacyTestLauncher.executeBusiness(results, selector);
        } catch (Throwable failure) {
            if (output != null) try { output.notice(BusinessFixtureOutput.Notice.BOOTSTRAP_REJECTED); } catch (Throwable ignored) { }
        } finally {
            if (session != null) try {
                if(privacyReady){session.closeResources();if(!finishPrivacyBootstrap())throw new IllegalStateException("PRIVACY_BOOTSTRAP_UNSETTLED");}
                session.close(); resourcesClosed = true;
            } catch (Throwable failure) { resourcesClosed = false; }
            if (session != null) cancelled = session.cancelledByControl();
            try { if(privacyReady){if(!finishPrivacyBootstrap())resourcesClosed=false;}else beforeBoot(); } catch (Throwable failure) { resourcesClosed = false; }
            if (output != null && (!privacyReady || resourcesClosed && privacyBootstrapSettled)) {
                try {
                    output.close(); var snapshot = output.snapshot();
                    privacyOutputSettled=snapshot.restored()&&snapshot.streams()!=PrivacyCanaries.State.INCOMPLETE;
                    captureSafe = !originalCaptureFailed && snapshot.streams() == PrivacyCanaries.State.CLEAN && snapshot.restored() && snapshot.metadataHealthy();
                } catch (Throwable failure) { captureSafe = false; }
            }
        }
        int tests = outcome == null ? 0 : outcome.tests(), failed = outcome == null ? 1 : outcome.failed(), skipped = outcome == null ? 0 : outcome.skipped();
        boolean complete = outcome != null && outcome.complete() && !outcome.secondaryFailure() && tests == caseIds.size();
        boolean controlPassed = !cancelled && complete && failed == 0 && skipped == 0 && resourcesClosed && captureSafe && results.values().stream().allMatch("PASS"::equals);
        boolean javaInfrastructureObserved=controlPassed;controlPassed=controlPassed&&!privacyBuild&&!privacyPublic&&!privacyAdmin&&!privacySession&&!privacyContact;
        boolean passed = controlPassed&&!privacySetup&&!privacyBuild&&!privacyPublic&&!privacyAdmin&&!privacySession&&!privacyContact;
        // Values are closed statuses, bounded numbers and fixed stage strings; never original failure data.
        String cases = String.join(",", caseIds.stream().map(id -> "\"" + id + "\":\""
                + ("PASS".equals(results.get(id)) ? "PASS" : "MISSING".equals(results.get(id)) ? "MISSING" : "FAIL") + "\"").toList());
        report.println("CRM_QA_BUSINESS_END {\"schema\":1,\"selector\":\"" + (controls || api || browser || privacyReady ? selector : "invalid") + "\",\"tests\":" + tests + ",\"failed\":" + failed + ",\"skipped\":" + skipped
                + ",\"complete\":" + complete + ",\"resourcesClosed\":" + resourcesClosed + ",\"captureSafe\":" + captureSafe
                + ",\"cancelled\":" + cancelled
                + ",\"stage\":\"" + (privacyContact?"CONTACT":privacySession?"USER_SESSION":privacyAdmin?"ADMIN_AUTH_MAIL":privacyPublic?"PUBLIC_AUTH_MAIL":privacySetup||privacyBuild?"FLOW_NOT_IMPLEMENTED":diagnosticStage) + "\",\"expectedStatus\":" + expected + ",\"observedStatus\":" + observed
                + ",\"failureCode\":\"" + failureCode + "\",\"failureLine\":" + failureLine + ",\"failureCategory\":" + failureCategory
                + ",\"failureType\":\"" + failureType + "\",\"failureBean\":\"" + failureBean + "\""
                + (privacyContact?",\"scope\":\"OWNED_CONTACT_PARTIAL\",\"caseId\":\"CONTACT\",\"controlPassed\":false,\"result\":\"INCOMPLETE_PRIVACY\",\"c3\":\"INCOMPLETE\",\"contactSequenceObserved\":"+PrivacyContactBrowserFixtureIT.sequenceObserved(javaInfrastructureObserved)+",\"privacyContact\":"+PrivacyContactBrowserFixtureIT.summaryJson(javaInfrastructureObserved):privacySession?",\"scope\":\"OWNED_USER_SESSION_PARTIAL\",\"caseId\":\"SESSION\",\"controlPassed\":false,\"result\":\"INCOMPLETE_PRIVACY\",\"c3\":\"INCOMPLETE\",\"sessionSequenceObserved\":"+PrivacySessionBrowserFixtureIT.sessionSequenceObserved(javaInfrastructureObserved)+",\"privacySession\":"+PrivacySessionBrowserFixtureIT.sessionSummaryJson(javaInfrastructureObserved):privacyAdmin?",\"scope\":\"OWNED_ADMIN_AUTH_MAIL_PARTIAL\",\"caseId\":\"AUTH_MAIL\",\"controlPassed\":false,\"result\":\"INCOMPLETE_PRIVACY\",\"c3\":\"INCOMPLETE\",\"adminSequenceObserved\":"+PrivacyAdminBrowserFixtureIT.adminSequenceObserved(javaInfrastructureObserved)+",\"privacyAdmin\":"+PrivacyAdminBrowserFixtureIT.adminSummaryJson(javaInfrastructureObserved):privacyPublic?",\"scope\":\"OWNED_PUBLIC_AUTH_MAIL_PARTIAL\",\"caseId\":\"AUTH_MAIL\",\"controlPassed\":false,\"result\":\"INCOMPLETE_PRIVACY\",\"c3\":\"INCOMPLETE\",\"publicSequenceObserved\":"+PrivacyBrowserFixtureIT.publicSequenceObserved(javaInfrastructureObserved)+",\"privacyPublic\":"+PrivacyBrowserFixtureIT.publicSummaryJson(javaInfrastructureObserved):privacyBuild?",\"scope\":\"BUILD_REGISTER_INFRA_NOT_AUTH_MAIL\",\"controlPassed\":false,\"result\":\"INCOMPLETE_PRIVACY\",\"c3\":\"INCOMPLETE\",\"javaInfrastructureObserved\":"+javaInfrastructureObserved+",\"bootstrapStage\":\""+diagnosticStage+"\",\"privacyBuild\":"+PrivacyBrowserFixtureIT.buildSummaryJson():privacySetup?",\"scope\":\"INFRA_TRANSPORT_NOT_AUTH_MAIL_FULL\",\"controlPassed\":"+controlPassed+",\"expectedIncomplete\":"+controlPassed
                        +",\"bootstrapStage\":\""+diagnosticStage+"\",\"privacySetup\":"+PrivacyBrowserFixtureIT.setupSummaryJson():privacyReady?",\"scope\":\"PRIVACY_BACKEND_BROKER_READY_NOT_E2B\",\"privacyReady\":"+PrivacyBrowserFixtureIT.summaryJson():"")
                + ",\"cases\":{" + cases + "},\"passed\":" + passed + "}");
        if(privacyReady) {
            if(!privacyMayExit(resourcesClosed,privacyBootstrapSettled,privacyOutputSettled)) {
                for(;;)LockSupport.parkNanos(1_000_000_000L); // Keep UNKNOWN refs/captures alive; no fabricated EOF/forced exit.
            }
            return; // Natural JVM lifetime only; passed/captureSafe remain independent of exit0 (including a known content failure).
        }
        System.exit(passed ? 0 : cancelled ? 130 : 1);
    }
}
