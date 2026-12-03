package com.Guimero.GestionTotal;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

class QaReportGateTest {
    @TempDir Path temporary;
    private void inventory(boolean skip, boolean duplicate) throws Exception {
        Files.writeString(temporary.resolve("start"), "current-run");
        for (var entry : QaReportGate.MYSQL.entrySet()) {
            var cases = new StringBuilder();
            for (String name : entry.getValue()) cases.append("<testcase classname=\"").append(entry.getKey())
                    .append("\" name=\"").append(name).append("\">").append(skip ? "<skipped/>" : "").append("</testcase>");
            if (duplicate) cases.append("<testcase classname=\"").append(entry.getKey()).append("\" name=\"")
                    .append(entry.getValue().iterator().next()).append("\"/>");
            int count = entry.getValue().size() + (duplicate ? 1 : 0);
            Files.writeString(temporary.resolve("TEST-" + entry.getKey() + ".xml"), "<testsuite tests=\"" + count
                    + "\" failures=\"0\" errors=\"0\" skipped=\"" + (skip ? entry.getValue().size() : 0) + "\">" + cases + "</testsuite>");
        }
    }
    private void check() throws Exception { QaReportGate.check(temporary, temporary.resolve("start"), temporary.resolve("safe.json"), true); }
    @Test void exactInheritedInventoryAdmitted() throws Exception { inventory(false, false); assertDoesNotThrow(this::check); }
    @Test void skipsRejected() throws Exception { inventory(true, false); assertThrows(IllegalStateException.class, this::check); }
    @Test void duplicatedIdentitiesRejected() throws Exception { inventory(false, true); assertThrows(IllegalStateException.class, this::check); }
    @Test void missingAndZeroReportsRejected() throws Exception {
        Files.writeString(temporary.resolve("start"), "current-run");
        assertThrows(IllegalStateException.class, this::check);
        Files.writeString(temporary.resolve("TEST-zero.xml"), "<testsuite tests=\"0\" failures=\"0\" errors=\"0\" skipped=\"0\"/>");
        assertThrows(IllegalStateException.class, this::check);
    }
    @Test void staleReportsRejected() throws Exception {
        inventory(false, false);
        try (var reports = Files.list(temporary)) {
            for (var report : reports.filter(file -> file.toString().endsWith(".xml")).toList()) Files.setLastModifiedTime(report, FileTime.fromMillis(1));
        }
        assertThrows(IllegalStateException.class, this::check);
    }
}
