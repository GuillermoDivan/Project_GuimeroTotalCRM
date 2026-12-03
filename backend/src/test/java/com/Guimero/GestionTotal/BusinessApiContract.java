package com.Guimero.GestionTotal;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Pure closed inventory/gate for CRM-054. Neither a fixture capability nor an executable suite.
 * Business methods must still be implemented and discovered by a controlled launcher.
 * This class never opens a LauncherSession, app, socket, container or JDBC connection. */
final class BusinessApiContract {
    record Selection(String id, String className, String method) { }
    static final List<Selection> SELECTIONS = List.of(
            new Selection("BA01", "com.Guimero.GestionTotal.BusinessApiMySqlIT", "publicRegistrationRequiresCapturedConfirmation"),
            new Selection("BA02", "com.Guimero.GestionTotal.BusinessApiMySqlIT", "adminCreationRemainsPendingUserUntilConfirmation"),
            new Selection("BA03", "com.Guimero.GestionTotal.BusinessApiMySqlIT", "relatedCrudPreservesGlobalVisibilityRolesAndRows"),
            new Selection("BA04", "com.Guimero.GestionTotal.BusinessApiMySqlIT", "refreshRotationReplayAndLogoutPreserveAccessAndRows"),
            new Selection("BA05", "com.Guimero.GestionTotal.BusinessApiMySqlIT", "passwordMutationVersionsAndRejectsOldTokens"),
            new Selection("BA06", "com.Guimero.GestionTotal.BusinessApiMySqlIT", "roleMutationVersionsAndRejectsOldTokens"),
            new Selection("BA07", "com.Guimero.GestionTotal.BusinessApiMySqlIT", "enabledMutationVersionsAndRejectsOldTokens"),
            new Selection("BA08", "com.Guimero.GestionTotal.BusinessApiMySqlIT", "confirmationCooldownReplacementAndExpiryUseOriginalClock"),
            new Selection("BA09", "com.Guimero.GestionTotal.BusinessApiMySqlIT", "publicContactPersistsAndOnlyAdminCanReadListAndSearch"),
            new Selection("BA10", "com.Guimero.GestionTotal.BusinessApiMySqlIT", "userQueriesUniquenessAndProtectedFieldsMatchPersistedRows"),
            new Selection("BA11", "com.Guimero.GestionTotal.BusinessConstraintsMySqlIT", "companyUniquenessValidationAndDisabledWritesPreserveRows"),
            new Selection("BA12", "com.Guimero.GestionTotal.BusinessConstraintsMySqlIT", "clientUniquenessOptionalAndMissingDisabledRelationsAreReal"),
            new Selection("BA13", "com.Guimero.GestionTotal.BusinessConstraintsMySqlIT", "taskValidationMissingDisabledRelationsAndDeleteRemainConsistent"),
            new Selection("BA14", "com.Guimero.GestionTotal.BusinessConstraintsMySqlIT", "userDeletesPreserveActiveAndHiddenRelationsAndRemoveConfirmation"),
            new Selection("BA15", "com.Guimero.GestionTotal.BusinessConstraintsMySqlIT", "pageCapsSearchAndResponsibleFilterUseFreshRows"),
            new Selection("CA01", "com.Guimero.GestionTotal.BusinessConstraintsMySqlIT", "concurrentEmailUniquenessPreservesSingleAccountAndToken"),
            new Selection("CA02", "com.Guimero.GestionTotal.BusinessConstraintsMySqlIT", "concurrentCuitUniquenessPreservesSingleCompany"),
            new Selection("CA03", "com.Guimero.GestionTotal.BusinessConstraintsMySqlIT", "concurrentDniUniquenessPreservesSingleClient"),
            new Selection("CA04", "com.Guimero.GestionTotal.BusinessConstraintsMySqlIT", "concurrentAuthorizedUpdateAndDeniedHardDeletePreserveWitnessGraph"),
            new Selection("CA05", "com.Guimero.GestionTotal.BusinessConstraintsMySqlIT", "concurrentUpdatesRecordFinalRowWithoutInventingWinnerPolicy"));
    enum Status { SUCCESSFUL, FAILED, ABORTED, SKIPPED }
    static List<Selection> selection(String selector) {
        return switch (selector) {
            case "business-api" -> SELECTIONS.subList(0, 3);
            case "business-session-api" -> SELECTIONS.subList(3, 7);
            case "business-confirmation-api" -> SELECTIONS.subList(7, 8);
            case "business-contact-users-api" -> SELECTIONS.subList(8, 10);
            case "business-constraints-api" -> SELECTIONS.subList(10, 13);
            case "business-users-queries-api" -> SELECTIONS.subList(13, 15);
            case "business-uniqueness-api" -> SELECTIONS.subList(15, 18);
            case "business-concurrency-api" -> SELECTIONS.subList(18, 20);
            default -> throw new IllegalArgumentException("BUSINESS_SELECTION_CHANGED");
        };
    }
    record Execution(Selection selection, Status status) { }
    // Technical outcome only. No claim of runtime/capture/disposal readiness or business PASS.
    record Outcome(int tests, int failed, int skipped, boolean complete) {
        boolean accepted() { return complete && failed == 0 && skipped == 0; }
    }

    static List<Selection> manifest(InputStream stream) throws IOException {
        require(stream != null, "BUSINESS_MANIFEST_MISSING");
        var mapper = new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
        JsonNode root = mapper.readTree(stream);
        require(fields(root, Set.of("schema", "business-api")) && root.get("schema").isInt()
                && root.get("schema").intValue() == 1, "BUSINESS_MANIFEST_INVALID");
        JsonNode entries = root.get("business-api");
        require(entries.isArray() && entries.size() == SELECTIONS.size(), "BUSINESS_SELECTION_CHANGED");
        for (int i = 0; i < entries.size(); i++) {
            JsonNode row = entries.get(i);
            Selection expected = SELECTIONS.get(i);
            require(fields(row, Set.of("id", "className", "method")) && text(row, "id", expected.id())
                    && text(row, "className", expected.className()) && text(row, "method", expected.method()),
                    "BUSINESS_SELECTION_CHANGED");
        }
        return SELECTIONS;
    }
    private static boolean text(JsonNode row, String key, String expected) {
        return row.get(key).isTextual() && expected.equals(row.get(key).textValue());
    }
    private static boolean fields(JsonNode node, Set<String> expected) {
        if (node == null || !node.isObject()) return false;
        Set<String> actual = new HashSet<>(); node.fieldNames().forEachRemaining(actual::add);
        return actual.equals(expected);
    }
    static Outcome assess(List<Execution> executions, boolean planCompleted, boolean containerFailure) {
        if (executions == null) return new Outcome(0, 0, 0, false);
        Set<Selection> seen = new HashSet<>();
        int failed = 0, skipped = 0;
        boolean complete = planCompleted && !containerFailure && executions.size() == SELECTIONS.size();
        for (Execution execution : executions) {
            if (execution == null || execution.selection() == null || execution.status() == null) {
                complete = false; continue;
            }
            if (!SELECTIONS.contains(execution.selection()) || !seen.add(execution.selection())) complete = false;
            switch (execution.status()) {
                case FAILED -> failed++;
                case ABORTED, SKIPPED -> skipped++;
                case SUCCESSFUL -> { }
            }
        }
        return new Outcome(executions.size(), failed, skipped, complete && seen.equals(Set.copyOf(SELECTIONS)));
    }
    private static void require(boolean value, String code) {
        if (!value) throw new IllegalStateException(code);
    }
    private BusinessApiContract() { }
}
