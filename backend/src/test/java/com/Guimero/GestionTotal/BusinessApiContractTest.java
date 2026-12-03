package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;

import org.junit.jupiter.api.Test;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static com.Guimero.GestionTotal.BusinessApiContract.Execution;
import static com.Guimero.GestionTotal.BusinessApiContract.SELECTIONS;
import static com.Guimero.GestionTotal.BusinessApiContract.Selection;
import static com.Guimero.GestionTotal.BusinessApiContract.Status;
import static com.Guimero.GestionTotal.BusinessApiContract.assess;
import static com.Guimero.GestionTotal.BusinessApiContract.manifest;
import static com.Guimero.GestionTotal.BusinessApiContract.selection;

/** Synthetic controls only: no business methods, fixture, DB, SMTP or application. */
class BusinessApiContractTest {
    private static String json() throws Exception {
        try (var stream = BusinessApiContractTest.class.getResourceAsStream("/business-selectors.json")) {
            assertNotNull(stream); return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
    private static List<Selection> read(String input) throws Exception {
        return manifest(new ByteArrayInputStream(input.getBytes(StandardCharsets.UTF_8)));
    }
    private static List<Execution> successful() {
        return SELECTIONS.stream().map(selection -> new Execution(selection, Status.SUCCESSFUL)).toList();
    }
    @Test void exactManifestBindsClosedMethodsNotRequests() throws Exception {
        assertEquals(SELECTIONS, read(json()));
        assertEquals(20, SELECTIONS.size());
        assertThrows(UnsupportedOperationException.class, () -> SELECTIONS.clear());
        assertEquals(List.of("BA01", "BA02", "BA03"), selection("business-api").stream().map(Selection::id).toList());
        assertEquals(List.of("BA04", "BA05", "BA06", "BA07"), selection("business-session-api").stream().map(Selection::id).toList());
        assertEquals(List.of("BA08"), selection("business-confirmation-api").stream().map(Selection::id).toList());
        assertEquals(List.of("BA09", "BA10"), selection("business-contact-users-api").stream().map(Selection::id).toList());
        assertEquals(List.of("BA11", "BA12", "BA13"), selection("business-constraints-api").stream().map(Selection::id).toList());
        assertEquals(List.of("BA14", "BA15"), selection("business-users-queries-api").stream().map(Selection::id).toList());
        assertEquals(List.of("CA01", "CA02", "CA03"), selection("business-uniqueness-api").stream().map(Selection::id).toList());
        assertEquals(List.of("CA04", "CA05"), selection("business-concurrency-api").stream().map(Selection::id).toList());
        assertThrows(IllegalArgumentException.class, () -> selection("all"));
    }
    @Test void alteredIdentityFieldsOrderAndTypesRejected() throws Exception {
        String original = json();
        for (String changed : List.of(original.replace("BA01", "BA99"), original.replace("BusinessApiMySqlIT", "RateLimitMySqlIT"),
                original.replace("publicRegistrationRequiresCapturedConfirmation", "arbitrary"),
                original.replace("\"schema\": 1", "\"schema\": \"1\""), original.replace("\"schema\": 1", "\"extra\": true, \"schema\": 1"),
                original.replace("\"id\": \"BA01\"", "\"extra\": true, \"id\": \"BA01\""))) {
            assertThrows(Exception.class, () -> read(changed));
        }
        var mapper = new ObjectMapper();
        var tree = mapper.readTree(original); var rows = (ArrayNode) tree.get("business-api");
        var first = rows.remove(0); rows.add(first);
        assertThrows(IllegalStateException.class, () -> read(tree.toString()));
    }
    @Test void missingExtraDuplicateAndTrailingJsonRejected() throws Exception {
        String original = json();
        assertThrows(IllegalStateException.class, () -> manifest(null));
        assertThrows(Exception.class, () -> read(original + " {}"));
        assertThrows(Exception.class, () -> read(original.replace("\"schema\": 1", "\"schema\": 1, \"schema\": 1")));
        var mapper = new ObjectMapper();
        for (int variant = 0; variant < 3; variant++) {
            var tree = mapper.readTree(original); var rows = (ArrayNode) tree.get("business-api");
            if (variant == 0) rows.remove(0);
            if (variant == 1) rows.add(rows.get(0).deepCopy());
            if (variant == 2) rows.set(1, rows.get(0).deepCopy());
            assertThrows(IllegalStateException.class, () -> read(tree.toString()));
        }
    }
    @Test void exactSuccessfulTerminalsAcceptedOnlyAsTechnicalOutcome() {
        var outcome = assess(successful(), true, false);
        assertTrue(outcome.accepted()); assertEquals(20, outcome.tests());
        assertEquals(0, outcome.failed()); assertEquals(0, outcome.skipped());
    }
    @Test void zeroMissingExtraDuplicateAndForeignTerminalsRejected() {
        List<List<Execution>> variants = new ArrayList<>();
        variants.add(List.of()); variants.add(successful().subList(1, SELECTIONS.size()));
        var extra = new ArrayList<>(successful()); extra.add(extra.getFirst()); variants.add(extra);
        var duplicate = new ArrayList<>(successful()); duplicate.set(1, duplicate.getFirst()); variants.add(duplicate);
        var foreign = new ArrayList<>(successful());
        foreign.set(1, new Execution(new Selection("BA02", "OtherClass", SELECTIONS.get(1).method()), Status.SUCCESSFUL)); variants.add(foreign);
        for (var rows : variants) assertFalse(assess(rows, true, false).accepted());
    }
    @Test void failSkipAbortNeverBecomeAccepted() {
        for (Status status : List.of(Status.FAILED, Status.SKIPPED, Status.ABORTED)) {
            var rows = new ArrayList<>(successful()); rows.set(1, new Execution(SELECTIONS.get(1), status));
            var outcome = assess(rows, true, false);
            assertFalse(outcome.accepted()); assertEquals(1, outcome.failed() + outcome.skipped());
        }
    }
    @Test void incompletePlanContainerFailureAndRerunStayRejected() {
        assertFalse(assess(successful(), false, false).accepted());
        assertFalse(assess(successful(), true, true).accepted());
        var rerun = new ArrayList<>(successful()); rerun.add(0, new Execution(SELECTIONS.getFirst(), Status.FAILED));
        assertFalse(assess(rerun, true, false).accepted());
    }
    @Test void nullObservationDoesNotManufactureSuccess() {
        assertFalse(assess(null, true, false).accepted());
        var rows = new ArrayList<>(successful()); rows.set(0, null);
        assertFalse(assess(rows, true, false).accepted());
        rows.set(0, new Execution(SELECTIONS.getFirst(), null));
        assertFalse(assess(rows, true, false).accepted());
    }
}
