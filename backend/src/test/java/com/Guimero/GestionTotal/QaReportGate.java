package com.Guimero.GestionTotal;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;

/** Pure-JDK gate; validates original reports, emits ONLY allowlisted case identities/counters. */
public final class QaReportGate {
    private static final String PREFIX = "com.Guimero.GestionTotal.";
    public static final Map<String, Set<String>> MYSQL = Map.of(
        PREFIX + "RateLimitMySqlIT", Set.of(
            "bothCreationPathsRemainUserWithEmailConfirmationAndNoEscalation",
            "early429CorsAndMetricsDoNotCountTwiceOrExposeToUser",
            "admittedTransactionRollsBackWhenPersistenceFails"),
        PREFIX + "RateLimitHttpMySqlIT", Set.of(
            "realJwtIdentityRejectsEveryProtectedOperationBeforeBusinessButStillQueriesIdentity",
            "bodyHandler429MatchesFiltersAndNeverDoesPasswordTokenTransactionOrSmtpWork",
            "httpUnicodeAndCaseShareBudgetWhileExactAcceptedEmailPersistsAndValidationIsNotRelaxed",
            "wholeChainStoreFailureAndRecoveryKeepBusinessPermissionsAndRestorePublicAndProtectedRejection",
            "resolverAndIdentityEvaluationFaultsAreFailOpenWithoutBypassingAuthenticationOrAuthorization",
            "wholeChainCardinalityDegradesWithoutGrowthAndStoreLatencyIsMeasuredBeforeRecovery",
            "commonLoggingDoesNotExposeSecuritySmtpBodiesOrExceptionsAndInternalTransportRetryChargesOnce"));

    public static void main(String[] args) throws Exception {
        Path target = Path.of(args[0]);
        boolean mysql = args.length == 1 || args[1].equals("mysql");
        Path reports = target.resolve(mysql ? "failsafe-reports" : "surefire-reports");
        Path marker = target.resolve(mysql ? "mysql-it-run.start" : "qa-run.start");
        Path output = args.length > 2 ? Path.of(args[2]) : target.resolve("mysql-safe-summary.json");
        check(reports, marker, output, mysql);
        System.out.println("CRM_QA_REPORT layer=" + (mysql ? "mysql-it" : "backend-default") + " inventory=verified skipped=0");
    }
    public static void check(Path reports, Path marker, Path output, boolean mysql) throws Exception {
        if (!Files.isRegularFile(marker)) throw new IllegalStateException("Missing current-run report marker");
        long started = Files.getLastModifiedTime(marker).toMillis();
        var factory = DocumentBuilderFactory.newInstance();
        factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
        factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
        factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
        factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
        var seen = new TreeSet<String>();
        var cases = new ArrayList<String>();
        int failures = 0, errors = 0, skipped = 0;
        boolean invalid = false;
        try (var paths = Files.list(reports)) {
            for (var file : paths.filter(p -> p.getFileName().toString().matches("TEST-.*\\.xml")).sorted().toList()) {
                if (Files.getLastModifiedTime(file).toMillis() < started) throw new IllegalStateException("Stale test report");
                var suite = factory.newDocumentBuilder().parse(file.toFile()).getDocumentElement();
                if (!suite.getTagName().equals("testsuite")) throw new IllegalStateException("Malformed test report root");
                var nodes = suite.getElementsByTagName("testcase");
                int sf = 0, se = 0, ss = 0;
                for (int i = 0; i < nodes.getLength(); i++) {
                    var test = (Element) nodes.item(i);
                    String clazz = test.getAttribute("classname"), name = test.getAttribute("name");
                    if (!clazz.matches("com\\.Guimero\\.GestionTotal\\.[A-Za-z0-9_.$]+") || !name.matches("[A-Za-z0-9_]+")) {
                        throw new IllegalStateException("Unexpected case identity format; raw values not exported");
                    }
                    if (!seen.add(clazz + "#" + name)) invalid = true;
                    if (mysql && !MYSQL.getOrDefault(clazz, Set.of()).contains(name)) invalid = true;
                    if (!mysql && clazz.endsWith("IT")) invalid = true;
                    boolean fail = test.getElementsByTagName("failure").getLength() > 0;
                    boolean error = test.getElementsByTagName("error").getLength() > 0;
                    boolean skip = test.getElementsByTagName("skipped").getLength() > 0;
                    sf += fail ? 1 : 0; se += error ? 1 : 0; ss += skip ? 1 : 0;
                    if (test.getElementsByTagName("flakyFailure").getLength() > 0 || test.getElementsByTagName("rerunFailure").getLength() > 0
                            || test.getElementsByTagName("flakyError").getLength() > 0 || test.getElementsByTagName("rerunError").getLength() > 0) invalid = true;
                    cases.add("{\"class\":\"" + clazz + "\",\"name\":\"" + name + "\",\"result\":\""
                            + (error ? "ERROR" : fail ? "FAIL" : skip ? "SKIPPED" : "PASS") + "\"}");
                }
                if (Integer.parseInt(suite.getAttribute("tests")) != nodes.getLength()
                        || Integer.parseInt(suite.getAttribute("failures")) != sf || Integer.parseInt(suite.getAttribute("errors")) != se
                        || Integer.parseInt(suite.getAttribute("skipped")) != ss) invalid = true;
                failures += sf; errors += se; skipped += ss;
            }
        }
        if (mysql) {
            var expected = new TreeSet<String>();
            MYSQL.forEach((clazz, methods) -> methods.forEach(method -> expected.add(clazz + "#" + method)));
            if (!seen.equals(expected)) invalid = true;
        }
        if (seen.isEmpty()) invalid = true;
        boolean passed = !invalid && failures == 0 && errors == 0 && skipped == 0;
        Files.createDirectories(output.toAbsolutePath().getParent());
        Files.writeString(output, "{\"layer\":\"" + (mysql ? "mysql-it" : "backend-default") + "\",\"tests\":" + seen.size()
                + ",\"failures\":" + failures + ",\"errors\":" + errors + ",\"skipped\":" + skipped
                + ",\"valid\":" + passed + ",\"cases\":[" + String.join(",", cases) + "]}");
        if (!passed) throw new IllegalStateException("Test report gate rejected missing/zero/duplicate/skipped/failed/unexpected cases");
    }
}
