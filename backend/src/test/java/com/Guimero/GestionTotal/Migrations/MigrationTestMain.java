package com.Guimero.GestionTotal.Migrations;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.zaxxer.hikari.HikariDataSource;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import javax.xml.stream.XMLOutputFactory;
import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.engine.discovery.DiscoverySelectors;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestIdentifier;
import org.junit.platform.launcher.core.LauncherDiscoveryRequestBuilder;
import org.junit.platform.launcher.core.LauncherFactory;

/** Direct JVM entry: no Maven fork during DB effects, fixed selector and own cooperative cancellation. */
public final class MigrationTestMain {
    static final List<String> RESIDUAL_METHODS = List.of("emptyBootProfileMigratesAndValidatesBeforeServingThenNoOp",
            "bracketJpaOverridesAreRejectedBeforeJdbcAndFinalMapIsValidate", "nestedSqlResourcesAreRejectedBeforeInfoCallbacks",
            "boundJpaCatalogAndSchemaAreRejectedBeforeEntityManagerInitialization");
    public static void main(String[] args) throws Exception {
        Path report = Path.of(System.getProperty("crm051.reportDir")).toRealPath();
        String mode = System.getProperty("crm051.controlMode", "suite"), run = System.getenv("CRM051_RUN"), nonce = System.getenv("CRM051_CONTROL_NONCE");
        if (!Set.of("suite", "readiness", "migrate", "context", "pool", "early-fail", "inventory-fail").contains(mode) || nonce == null)
            throw new IllegalStateException("CRM051_FIXED_CONTROL_REQUIRED");
        var parentHandle = ProcessHandle.current().parent().orElseThrow();
        long pid = ProcessHandle.current().pid(), parent = parentHandle.pid();
        if (parent != Long.parseLong(System.getenv("CRM051_OWNER_PID")) || Runtime.version().feature() != 21)
            throw new IllegalStateException("CRM051_PROCESS_BINDING");
        var mapper = new ObjectMapper();
        String selection = System.getProperty("crm051.selection", "all");
        if (!Set.of("all", "residual").contains(selection)) throw new IllegalStateException("CRM051_FIXED_SELECTION");
        mapper.writeValue(report.resolve("process-bound.json").toFile(), Map.of("pid", pid, "parent", parent, "run", run, "nonce", nonce, "java", Runtime.version().toString()));
        MigrationFixtureControl.stage("BOOTSTRAP");
        System.out.println("CRM051_DIRECT_PROCESS pid=" + pid + " parent=" + parent + " run=" + run);
        AtomicReference<Throwable> failure = new AtomicReference<>();
        var results = Collections.synchronizedList(new ArrayList<TestCase>());
        Thread worker = new Thread(() -> {
            try {
                if (mode.equals("suite")) runSuite(results, selection);
                else try (var db = new OwnedMigrationMysql("migration")) {
                    SchemaMigrationIT.database = db; SchemaMigrationIT.report = report; db.start();
                    if (mode.equals("migrate")) CheckedMysqlMigration.migrate(SchemaMigrationIT.flyway());
                    if (mode.equals("context")) try (var context = SchemaMigrationIT.context(Map.of())) { /* controlled BEFORE EMF init */ }
                    if (mode.equals("pool")) try (var context = SchemaMigrationIT.hikariContext(Map.of());
                            var connection = context.getBean(HikariDataSource.class).getConnection()) {
                        MigrationFixtureControl.checkpoint("POOL"); // Real Hikari lease + EMF + MySQL, not just validation metadata.
                    }
                }
            } catch (Throwable error) { failure.set(error); error.printStackTrace(); }
        }, "crm051-direct-test-worker");
        boolean requested = false;
        if (Files.exists(report.resolve("stop.json"))) {
            var frame = mapper.readTree(report.resolve("stop.json").toFile());
            if (!run.equals(frame.path("run").asText()) || !nonce.equals(frame.path("nonce").asText()))
                throw new IllegalStateException("CRM051_CONTROL_FRAME_BINDING");
            requested = true;
        } else worker.start();
        long began = System.nanoTime();
        try { while (worker.isAlive()) {
            if (!parentHandle.isAlive()) { requested = true; break; } // Parent loss is not permission to orphan DB effects.
            Path request = report.resolve("stop.json");
            if (Files.exists(request)) {
                var frame = mapper.readTree(request.toFile());
                if (!run.equals(frame.path("run").asText()) || !nonce.equals(frame.path("nonce").asText()))
                    throw new IllegalStateException("CRM051_CONTROL_FRAME_BINDING");
                requested = true; break;
            }
            if (Duration.ofNanos(System.nanoTime() - began).toSeconds() >= (mode.equals("suite") ? 600 : 180)) { requested = true; break; }
            Thread.sleep(50);
        } } catch (Throwable error) { failure.set(error); requested = true; }
        if (requested) MigrationFixtureControl.cancel(worker);
        AtomicReference<Boolean> closed = new AtomicReference<>(false);
        Thread closer = new Thread(() -> { try { closed.set(MigrationFixtureControl.closeOwned()); } catch (Throwable error) { failure.set(error); } }, "crm051-owned-close");
        closer.start(); closer.join(30000); worker.join(5000);
        boolean quiescent = !closer.isAlive() && !worker.isAlive() && closed.get();
        var state = MigrationFixtureControl.state();
        boolean inventoryComplete = ((List<?>) state.get("inventoryErrors")).isEmpty();
        if (mode.equals("suite")) writeXml(report, results);
        boolean suitePass = results.size() == (selection.equals("residual") ? RESIDUAL_METHODS.size() : 15)
                && results.stream().allMatch(c -> c.error == null && !c.skipped);
        String status = quiescent && inventoryComplete
                ? requested ? "CANCELLED_CLOSED" : mode.equals("early-fail") && inducedEarly(failure.get()) ? "EARLY_FAILURE_CLOSED"
                : mode.equals("suite") && suitePass && failure.get() == null ? "SUITE_PASSED" : "FAIL"
                : "INCOMPLETE";
        var receipt = new LinkedHashMap<String, Object>();
        receipt.put("run", run); receipt.put("pid", pid); receipt.put("parent", parent); receipt.put("mode", mode);
        receipt.put("selection", selection); receipt.put("nonce", nonce);
        receipt.put("status", status); receipt.put("requested", requested); receipt.put("quiescent", quiescent);
        receipt.put("workerAlive", worker.isAlive()); receipt.put("closeAlive", closer.isAlive()); receipt.put("state", state);
        receipt.put("failure", failure.get() == null ? null : failure.get().getClass().getName());
        var children = childInventory();
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
        while (!children.isEmpty() && System.nanoTime() < until) { Thread.sleep(100); children = childInventory(); }
        receipt.put("descendantInventory", children); receipt.put("descendants", children.size());
        mapper.writerWithDefaultPrettyPrinter().writeValue(report.resolve("closure.json").toFile(), receipt);
        System.out.println("CRM051_CLOSURE status=" + status + " quiescent=" + quiescent);
        System.exit(status.equals("SUITE_PASSED") || (!mode.equals("suite") && Set.of("CANCELLED_CLOSED", "EARLY_FAILURE_CLOSED").contains(status)) ? 0 : 2);
    }
    private static List<Map<String, Object>> childInventory() {
        return ProcessHandle.current().descendants().map(child -> Map.<String, Object>of(
                "pid", child.pid(), "parent", child.parent().map(ProcessHandle::pid).orElse(-1L), "alive", child.isAlive(),
                "started", child.info().startInstant().map(Object::toString).orElse("unknown"),
                "executable", child.info().command().orElse("unknown"))).toList();
    }
    private static boolean inducedEarly(Throwable error) {
        for (Throwable t = error; t != null; t = t.getCause()) if (String.valueOf(t.getMessage()).contains("CRM051_INDUCED_EARLY_FAILURE")) return true;
        return false;
    }
    private static final class TestCase {
        String name, error; boolean skipped; long began, elapsed;
        TestCase(String name) { this.name = name; began = System.nanoTime(); }
    }
    private static void runSuite(List<TestCase> cases, String selection) {
        Map<String, TestCase> active = new HashMap<>();
        try (var session = LauncherFactory.openSession()) {
            session.getLauncher().registerTestExecutionListeners(new TestExecutionListener() {
                @Override public void executionStarted(TestIdentifier id) { if (id.isTest()) active.put(id.getUniqueId(), new TestCase(id.getDisplayName().replace("()", ""))); }
                @Override public void executionSkipped(TestIdentifier id, String reason) {
                    if (id.isTest()) { var c = new TestCase(id.getDisplayName().replace("()", "")); c.skipped = true; cases.add(c); }
                }
                @Override public void executionFinished(TestIdentifier id, TestExecutionResult result) {
                    if (id.isTest() || result.getStatus() == TestExecutionResult.Status.FAILED) {
                        var c = active.remove(id.getUniqueId()); if (c == null) c = new TestCase("container:" + id.getDisplayName());
                        c.elapsed = System.nanoTime() - c.began;
                        if (result.getStatus() != TestExecutionResult.Status.SUCCESSFUL) {
                            c.error = result.getThrowable().map(Throwable::toString).orElse("ABORTED");
                            result.getThrowable().ifPresent(Throwable::printStackTrace);
                        }
                        cases.add(c);
                    }
                }
            });
            var request = LauncherDiscoveryRequestBuilder.request();
            if (selection.equals("residual")) request.selectors(RESIDUAL_METHODS.stream()
                    .map(name -> DiscoverySelectors.selectMethod(SchemaMigrationIT.class, name)).toList());
            else request.selectors(DiscoverySelectors.selectClass(SchemaMigrationIT.class));
            session.getLauncher().execute(request.build());
        }
    }
    private static void writeXml(Path report, List<TestCase> cases) throws Exception {
        Files.createDirectories(report.resolve("xml"));
        try (var out = Files.newBufferedWriter(report.resolve("xml/TEST-com.Guimero.GestionTotal.Migrations.SchemaMigrationIT.xml"))) {
            var xml = XMLOutputFactory.newFactory().createXMLStreamWriter(out);
            xml.writeStartDocument(); xml.writeStartElement("testsuite");
            xml.writeAttribute("name", SchemaMigrationIT.class.getName()); xml.writeAttribute("tests", "" + cases.size());
            xml.writeAttribute("errors", "" + cases.stream().filter(c -> c.error != null).count()); xml.writeAttribute("failures", "0");
            xml.writeAttribute("skipped", "" + cases.stream().filter(c -> c.skipped).count());
            for (var c : cases) {
                xml.writeStartElement("testcase"); xml.writeAttribute("name", c.name); xml.writeAttribute("classname", SchemaMigrationIT.class.getName());
                xml.writeAttribute("time", "" + c.elapsed / 1_000_000_000.0);
                if (c.error != null) { xml.writeStartElement("error"); xml.writeCharacters(c.error); xml.writeEndElement(); }
                if (c.skipped) xml.writeEmptyElement("skipped");
                xml.writeEndElement();
            }
            xml.writeEndElement(); xml.writeEndDocument(); xml.close();
        }
    }
}
