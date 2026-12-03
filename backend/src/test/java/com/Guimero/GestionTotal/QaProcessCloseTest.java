package com.Guimero.GestionTotal;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Comparator;
import java.util.HashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

/** Pure factory/protocol units: own filesystem and fake roots only, no ProcessBuilder/DB/app. */
class QaProcessCloseTest {
    private static Path directory() throws Exception { Path base = Path.of("target", "qa-control-unit"); Files.createDirectories(base); return Files.createTempDirectory(base, "own-"); }
    private static QaProcessClose.Root root(Object identity) { return new QaProcessClose.Root() { public Object identity() { return identity; } public boolean alive() { return true; } }; }
    private static void remove(Path directory) throws Exception { try (var files = Files.walk(directory)) { for (Path file : files.sorted(Comparator.reverseOrder()).toList()) Files.delete(file); } }
    @Test void descriptorBWithSelfConsistentIdentityCannotUseResourceA() throws Exception {
        Path directory = directory();
        try (var resource = QaProcessClose.prepare(directory.resolve("control"))) {
            Object a = new Object(), b = new Object(); var supplied = new AtomicReference<>(a);
            QaProcessClose.start(resource, () -> new QaProcessClose.Root() { public Object identity() { return supplied.get(); } public boolean alive() { return true; } }, ignored -> {});
            supplied.set(b); // Even a coherently changed adapter identity cannot replace the creation record.
            String before = Files.readString(resource.path());
            assertFalse(resource.request(b, false)); assertEquals(before, Files.readString(resource.path()));
            assertTrue(resource.request(a, false));
        } finally { remove(directory); }
    }
    @Test void holdAndExitDenyBeforeAnyChannelWrite() throws Exception {
        Path directory = directory();
        try (var resource = QaProcessClose.prepare(directory.resolve("control"))) {
            Object a = new Object(); QaProcessClose.start(resource, () -> root(a), ignored -> {});
            String before = Files.readString(resource.path());
            assertFalse(resource.request(a, true)); resource.exited(); assertFalse(resource.request(a, false));
            assertEquals(before, Files.readString(resource.path())); assertFalse(resource.verified());
        } finally { remove(directory); }
    }
    @Test void pathnameReplacementBetweenCreateAndRegisterNeverAdoptedOrDeleted() throws Exception {
        Path directory = directory();
        try (var resource = QaProcessClose.prepare(directory.resolve("control"))) {
            Path original = directory.resolve("original"); Files.move(resource.path(), original);
            Files.writeString(resource.path(), "foreign sentinel", StandardOpenOption.CREATE_NEW);
            Object a = new Object(); QaProcessClose.start(resource, () -> root(a), ignored -> {});
            assertTrue(resource.request(a, false)); resource.close();
            assertEquals("foreign sentinel", Files.readString(resource.path()));
            assertTrue(Files.readString(original).contains("STOP_RESOURCE"));
        } finally { remove(directory); }
    }
    @Test void receiverRetainsOriginalFdAfterReplacementAndInitDoesNotStop() throws Exception {
        Path directory = directory();
        try (var control = QaDirectShutdown.Control.create(directory.resolve("control"), "pure-run");
             var receiver = QaDirectShutdown.Receiver.open(control.path, control.run, control.resource, control.controlHash)) {
            assertFalse(receiver.stopped());
            Files.move(control.path, directory.resolve("original")); Files.writeString(control.path, "foreign sentinel", StandardOpenOption.CREATE_NEW);
            assertTrue(control.stop()); assertTrue(receiver.stopped()); assertEquals("foreign sentinel", Files.readString(control.path));
        } finally { remove(directory); }
    }
    @Test void cancelBeforeBoundPreventsBootstrapDecision() throws Exception {
        Path directory = directory();
        try (var control = QaDirectShutdown.Control.create(directory.resolve("control"), "pure-run")) {
            control.stop();
            try (var receiver = QaDirectShutdown.Receiver.open(control.path, control.run, control.resource, control.controlHash)) {
                var bootstrap = new AtomicInteger();
                if (!receiver.stopped()) bootstrap.incrementAndGet();
                assertEquals(0, bootstrap.get()); assertTrue(receiver.ack("BOUND").contains(control.controlHash));
            }
        } finally { remove(directory); }
    }
    @Test void partialAndWrongFrameCannotStop() {
        String header = QaDirectShutdown.header("run", "resource", "nonce");
        assertFalse(QaDirectShutdown.stopped(header, header));
        assertFalse(QaDirectShutdown.stopped(header + "CRMCTRL1 STOP_RESOURCE run resource nonce", header));
        assertTrue(QaDirectShutdown.stopped(header + "CRMCTRL1 STOP_RESOURCE run resource nonce\n", header));
        assertThrows(IllegalStateException.class, () -> QaDirectShutdown.stopped(header + "CRMCTRL1 STOP_RESOURCE run resource other\n", header));
    }
    @Test void registerOrReaderFailureRollsBackThroughOwnChannelAndRetainsPrimary() throws Exception {
        Path directory = directory();
        var resource = QaProcessClose.prepare(directory.resolve("control"));
        try {
            var primary = new IOException("Reader installation failed");
            assertSame(primary, assertThrows(Exception.class, () -> QaProcessClose.start(resource, () -> root(new Object()), ignored -> { throw primary; })));
            assertTrue(Files.readString(resource.path()).contains("STOP_RESOURCE")); assertFalse(resource.verified());
            resource.close(); // idempotent even after rollback
            QaProcessClose.preserve(primary, () -> { throw new IOException("Secondary failure"); });
            assertEquals(1, primary.getSuppressed().length);
        } finally { resource.close(); remove(directory); }
    }
    @Test void spawnFailureDisposesPreparedChannelWithoutProcessActions() throws Exception {
        Path directory = directory(); var resource = QaProcessClose.prepare(directory.resolve("control"));
        try {
            assertThrows(Exception.class, () -> QaProcessClose.start(resource, () -> { throw new IOException("Creation failed"); }, ignored -> fail("installer must not run")));
            assertFalse(Files.readString(resource.path()).contains("STOP_RESOURCE")); resource.close();
        } finally { resource.close(); remove(directory); }
    }
    @Test void closedChannelCannotReportAcceptedWrite() throws Exception {
        Path directory = directory();
        try (var resource = QaProcessClose.prepare(directory.resolve("control"))) {
            Object a = new Object(); QaProcessClose.start(resource, () -> root(a), ignored -> {}); resource.close();
            assertFalse(resource.request(a, false));
        } finally { remove(directory); }
    }
    @Test void registeredScopeRequiresBoundClosedAndExitNotEmptyGlobalInventory() throws Exception {
        Path directory = directory();
        try (var resource = QaProcessClose.prepare(directory.resolve("control"))) {
            Object a = new Object(); QaProcessClose.start(resource, () -> root(a), ignored -> {});
            var env = new HashMap<String,String>(); resource.environment(env);
            String prefix = "CRM_QA_CONTROL run=" + QaBoundary.runId() + " resource=" + env.get("CRM_QA_CONTROL_RESOURCE") + " controlHash=" + env.get("CRM_QA_CONTROL_HASH") + " receiver=123 phase=";
            resource.observe(prefix + "BOUND"); assertFalse(resource.verified()); resource.observe(prefix + "CLOSED");
            assertFalse(resource.verified()); resource.exited(); assertFalse(resource.verified()); resource.readerFinished(); assertTrue(resource.verified());
            try (var mismatch = QaProcessClose.prepare(directory.resolve("mismatch"))) {
                QaProcessClose.start(mismatch, () -> root(new Object()), ignored -> {});
                var otherEnv = new HashMap<String,String>(); mismatch.environment(otherEnv);
                String otherPrefix = "CRM_QA_CONTROL run=" + QaBoundary.runId() + " resource=" + otherEnv.get("CRM_QA_CONTROL_RESOURCE") + " controlHash=" + otherEnv.get("CRM_QA_CONTROL_HASH") + " receiver=";
                mismatch.observe(otherPrefix + "123 phase=BOUND"); mismatch.observe(otherPrefix + "124 phase=CLOSED");
                mismatch.exited(); mismatch.readerFinished(); assertFalse(mismatch.verified());
            }
        } finally { remove(directory); }
    }
}
