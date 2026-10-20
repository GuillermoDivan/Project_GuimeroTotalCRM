package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import static com.Guimero.GestionTotal.BusinessAcceptanceFixture.check;

/** Real HTTP -> migrated MySQL. Independent fixture/buckets per closed method. No SpringExtension. */
class BusinessApiMySqlIT {
    @FunctionalInterface private interface Flow { void run(BusinessAcceptanceFixture fixture) throws Exception; }
    private void flow(Flow action) throws Exception {
        try (var fixture = BusinessAcceptanceFixture.open()) {
            try { action.run(fixture); }
            catch (Throwable failure) { fixture.diagnostic(failure); throw new IllegalStateException("BUSINESS_CASE_FAILED"); }
        }
    }
    @Test void publicRegistrationRequiresCapturedConfirmation() throws Exception { flow(fixture -> {
        var account = fixture.account();
        fixture.request("POST", "/auth/register", fixture.registration(account), null, 201);
        check(fixture.scalar("SELECT COUNT(*) FROM usuarios WHERE email=? AND role='USER' AND enabled=1 AND emailVerified=0", account.email()).equals("1"));
        check(fixture.request("POST", "/auth/login", Map.of("email", account.email(), "password", account.password()), null, 403).path("code").asText().equals("EMAIL_NOT_VERIFIED"));
        String token = fixture.confirmation(account);
        fixture.request("POST", "/auth/verify-email", Map.of("token", token), null, 200);
        check(fixture.scalar("SELECT COUNT(*) FROM usuarios u JOIN email_verification_tokens t ON u.id=t.user_id WHERE u.email=? AND u.emailVerified=1 AND t.consumedAt IS NOT NULL", account.email()).equals("1"));
        var tokens = fixture.login(account);
        String id = fixture.request("GET", "/users", null, tokens.access(), 200).path("content").get(0).path("id").asText();
        check(fixture.request("GET", "/users/" + id, null, tokens.access(), 200).path("email").asText().equals(account.email()));
        String projection = fixture.scalar("SELECT CONCAT(emailVerified,':',CAST(updatedAt AS CHAR)) FROM usuarios WHERE email=?", account.email());
        fixture.request("POST", "/auth/verify-email", Map.of("token", token), null, 200);
        check(fixture.scalar("SELECT CONCAT(emailVerified,':',CAST(updatedAt AS CHAR)) FROM usuarios WHERE email=?", account.email()).equals(projection));
        // Focal regression of the existing Clock/restart delta, through the admitted BA01 path.
        // Access remains valid across context restart; refresh registry is deliberately in-memory.
        var beforeRestart = fixture.graph();
        fixture.restartApplication();
        check(fixture.graph().equals(beforeRestart));
        fixture.request("GET", "/users/" + id, null, tokens.access(), 200);
        fixture.request("POST", "/auth/refresh", Map.of("refresh", tokens.refresh()), null, 401);
        check(fixture.graph().equals(beforeRestart));
        var activeTokens = fixture.login(account); // Fresh active refresh, never consumed before advancing.
        fixture.request("GET", "/users/" + id, null, activeTokens.access(), 200);
        var beforeExpiry = fixture.graph();
        fixture.clock.advance(java.time.Duration.ofHours(48).plusSeconds(61)); // Original TTLs, no override.
        fixture.request("GET", "/users/" + id, null, activeTokens.access(), 401);
        fixture.request("POST", "/auth/refresh", Map.of("refresh", activeTokens.refresh()), null, 401);
        check(fixture.graph().equals(beforeExpiry));
    }); }
    @Test void adminCreationRemainsPendingUserUntilConfirmation() throws Exception { flow(fixture -> {
        var admin = fixture.login(fixture.admin()); var account = fixture.account();
        var created = fixture.request("POST", "/users", fixture.registration(account), admin.access(), 201);
        check(created.path("role").asText().equals("USER"));
        check(fixture.scalar("SELECT COUNT(*) FROM usuarios WHERE email=? AND role='USER' AND enabled=1 AND emailVerified=0", account.email()).equals("1"));
        fixture.request("POST", "/auth/login", Map.of("email", account.email(), "password", account.password()), null, 403);
        fixture.request("POST", "/auth/verify-email", Map.of("token", fixture.confirmation(account)), null, 200);
        var tokens = fixture.login(account); String own = created.path("id").asText();
        check(fixture.request("GET", "/users/" + own, null, tokens.access(), 200).path("email").asText().equals(account.email()));
        var other = fixture.account(); String foreign = register(fixture, other); var otherTokens = fixture.login(other);
        var projection = fixture.graph();
        for (var pair : List.of(Map.entry(tokens.access(), foreign), Map.entry(otherTokens.access(), own))) {
            check(fixture.request("GET", "/users/" + pair.getValue(), null, pair.getKey(), 403).path("code").asText().equals("ACCESS_DENIED"));
            check(fixture.graph().equals(projection));
            check(fixture.request("PUT", "/users/" + pair.getValue(), fixture.registration(other), pair.getKey(), 403).path("code").asText().equals("ACCESS_DENIED"));
            check(fixture.graph().equals(projection));
        }
        var rejected = fixture.account();
        check(fixture.request("POST", "/users", fixture.registration(rejected), tokens.access(), 403).path("code").asText().equals("ACCESS_DENIED"));
        check(fixture.graph().equals(projection));
        check(fixture.scalar("SELECT COUNT(*) FROM usuarios WHERE email=?", rejected.email()).equals("0"));
        fixture.request("GET", "/users/" + UUID.randomUUID(), null, tokens.access(), 404);
    }); }
    private String register(BusinessAcceptanceFixture fixture, BusinessAcceptanceFixture.Account account) throws Exception {
        fixture.request("POST", "/auth/register", fixture.registration(account), null, 201);
        fixture.request("POST", "/auth/verify-email", Map.of("token", fixture.confirmation(account)), null, 200);
        var tokens = fixture.login(account);
        var list = fixture.request("GET", "/users", null, tokens.access(), 200).path("content");
        for (var entry : list) if (entry.path("email").asText().equals(account.email())) return entry.path("id").asText();
        throw new IllegalStateException("BUSINESS_ACCOUNT_MISSING");
    }
    @Test void relatedCrudPreservesGlobalVisibilityRolesAndRows() throws Exception { flow(fixture -> {
        var admin = fixture.login(fixture.admin());
        var accountA = fixture.account(); register(fixture, accountA); var a = fixture.login(accountA);
        var accountB = fixture.account(); String bId = register(fixture, accountB); var b = fixture.login(accountB);
        var companyData = company("Match Empresa", "20123456789", "company@example.invalid");
        var company = fixture.request("POST", "/companies", companyData, a.access(), 201);
        String companyId = company.path("id").asText();
        var clientData = client("Match", "12345678", "client@example.invalid", companyId, bId);
        var client = fixture.request("POST", "/clients", clientData, a.access(), 201);
        String clientId = client.path("id").asText();
        var taskData = task("Match Tarea", clientId, bId);
        var task = fixture.request("POST", "/tasks", taskData, a.access(), 201);
        String taskId = task.path("id").asText(); check(task.path("status").asText().equals("PENDING"));
        for (String path : List.of("/companies/" + companyId, "/clients/" + clientId, "/tasks/" + taskId)) check(!fixture.request("GET", path, null, b.access(), 200).path("id").asText().isBlank());
        var companyUpdate = new HashMap<String, Object>(companyData); companyUpdate.put("name", "Match Editada"); companyUpdate.put("enabled", true);
        fixture.request("PUT", "/companies/" + companyId, companyUpdate, b.access(), 200);
        var clientUpdate = new HashMap<String, Object>(clientData); clientUpdate.put("lastname", "Editado"); clientUpdate.put("status", "ACTIVE"); clientUpdate.put("enabled", true);
        fixture.request("PUT", "/clients/" + clientId, clientUpdate, b.access(), 200);
        var taskUpdate = new HashMap<String, Object>(taskData); taskUpdate.put("description", "Editada real"); taskUpdate.put("status", "IN_PROGRESS"); taskUpdate.put("enabled", true);
        fixture.request("PUT", "/tasks/" + taskId, taskUpdate, b.access(), 200);
        check(fixture.scalar("SELECT name FROM empresas WHERE HEX(id)=REPLACE(UPPER(?),'-','')", companyId).equals("Match Editada"));
        check(fixture.scalar("SELECT lastname FROM clientes WHERE HEX(id)=REPLACE(UPPER(?),'-','')", clientId).equals("Editado"));
        check(fixture.scalar("SELECT CONCAT(description,':',status) FROM tareas WHERE HEX(id)=REPLACE(UPPER(?),'-','')", taskId).equals("Editada real:IN_PROGRESS"));
        check(fixture.request("GET", "/companies/" + companyId, null, b.access(), 200).path("name").asText().equals("Match Editada"));
        check(fixture.request("GET", "/clients/" + clientId, null, b.access(), 200).path("lastname").asText().equals("Editado"));
        check(fixture.request("GET", "/tasks/" + taskId, null, b.access(), 200).path("description").asText().equals("Editada real"));
        var otherCompany = fixture.request("POST", "/companies", company("Other Empresa", "20123456780", "otherco@example.invalid"), a.access(), 201).path("id").asText();
        var otherClient = fixture.request("POST", "/clients", client("Other", "12345679", "othercl@example.invalid", otherCompany, bId), a.access(), 201).path("id").asText();
        var otherTask = fixture.request("POST", "/tasks", task("Other Tarea", otherClient, bId), a.access(), 201).path("id").asText();
        var hiddenCompany = fixture.request("POST", "/companies", company("Hidden Empresa", "20123456781", "hiddenco@example.invalid"), a.access(), 201).path("id").asText();
        var hiddenClient = fixture.request("POST", "/clients", client("Hidden", "12345680", "hiddencl@example.invalid", hiddenCompany, bId), a.access(), 201).path("id").asText();
        var hiddenTask = fixture.request("POST", "/tasks", task("Hidden Tarea", hiddenClient, bId), a.access(), 201).path("id").asText();
        for (String path : List.of("/tasks/" + hiddenTask, "/clients/" + hiddenClient, "/companies/" + hiddenCompany)) fixture.request("DELETE", path, null, a.access(), 204);
        for (var entry : List.of(List.of("companies", companyId, otherCompany, hiddenCompany), List.of("clients", clientId, otherClient, hiddenClient), List.of("tasks", taskId, otherTask, hiddenTask))) {
            String resource = entry.getFirst(), sort = resource.equals("tasks") ? "title" : "name";
            String suffix = "&size=1&sort=" + sort + ",asc&sort=id,asc";
            page(fixture.request("GET", "/" + resource + "?page=0" + suffix, null, a.access(), 200), Set.of(entry.get(1)), 2, 0, 1, 2);
            page(fixture.request("GET", "/" + resource + "?page=1" + suffix, null, a.access(), 200), Set.of(entry.get(2)), 2, 1, 1, 2);
            page(fixture.request("GET", "/" + resource + "/search?query=%20Match%20&page=0" + suffix, null, a.access(), 200), Set.of(entry.get(1)), 1, 0, 1, 1);
            page(fixture.request("GET", "/" + resource + "/search?query=no-match&page=0" + suffix, null, a.access(), 200), Set.of(), 0, 0, 1, 0);
            page(fixture.request("GET", "/" + resource + "/search?query=%20&page=0" + suffix, null, a.access(), 200), Set.of(), 0, 0, 1, 0);
            page(fixture.request("GET", "/" + resource + "?page=7" + suffix, null, a.access(), 200), Set.of(), 2, 7, 1, 2);
            page(fixture.request("GET", "/" + resource + "?page=0&size=10&sort=id,asc", null, admin.access(), 200), Set.of(entry.get(1), entry.get(2), entry.get(3)), 3, 0, 10, 1);
            page(fixture.request("GET", "/" + resource + "/search?query=Hidden&page=0&size=10", null, admin.access(), 200), Set.of(entry.get(3)), 1, 0, 10, 1);
            check(fixture.request("GET", "/" + resource + "/" + entry.get(3), null, b.access(), 404).path("code").asText().equals("RESOURCE_NOT_FOUND"));
            fixture.request("GET", "/" + resource, null, null, 401);
        }
        var graph = fixture.graph();
        check(fixture.request("DELETE", "/tasks/" + taskId + "?hardDelete=true", null, null, 401).path("code").asText().equals("AUTHENTICATION_FAILED"));
        check(fixture.graph().equals(graph));
        for (String actor : List.of(a.access(), b.access())) {
            check(fixture.request("DELETE", "/tasks/" + taskId + "?hardDelete=true", null, actor, 403).path("code").asText().equals("ACCESS_DENIED"));
            check(fixture.graph().equals(graph));
        }
        check(fixture.request("DELETE", "/companies/" + companyId, null, a.access(), 409).path("code").asText().equals("BUSINESS_CONFLICT"));
        check(fixture.graph().equals(graph));
        fixture.request("DELETE", "/tasks/" + taskId, null, a.access(), 204);
        graph = fixture.graph();
        check(fixture.request("DELETE", "/clients/" + clientId + "?hardDelete=true", null, admin.access(), 409).path("code").asText().equals("BUSINESS_CONFLICT"));
        check(fixture.graph().equals(graph));
        var remaining = new HashMap<String, Map<String, List<String>>>(graph);
        for (var deleted : List.of(Map.entry("tareas", taskId), Map.entry("clientes", clientId), Map.entry("empresas", companyId))) {
            var rows = new HashMap<>(remaining.get(deleted.getKey())); rows.remove(deleted.getValue().replace("-", "").toLowerCase(Locale.ROOT)); remaining.put(deleted.getKey(), Map.copyOf(rows));
        }
        fixture.request("DELETE", "/tasks/" + taskId + "?hardDelete=true", null, admin.access(), 204);
        fixture.request("DELETE", "/clients/" + clientId + "?hardDelete=true", null, admin.access(), 204);
        fixture.request("DELETE", "/companies/" + companyId + "?hardDelete=true", null, admin.access(), 204);
        check(fixture.graph().equals(remaining));
    }); }
    private Map<String, Object> company(String name, String cuit, String email) { return Map.of("name", name, "cuit", cuit, "email", email, "phone", "1234567890"); }
    private Map<String, Object> client(String name, String dni, String email, String company, String user) {
        return Map.of("name", name, "lastname", "Cliente", "email", email, "dni", dni, "dateOfBirth", "1990-01-01", "phone", "1234567890", "companyId", company, "responsibleUserId", user);
    }
    private Map<String, Object> task(String title, String client, String user) {
        return Map.of("title", title, "description", "Prueba real", "dueDate", LocalDate.now().plusDays(2).toString(), "clientId", client, "assignedUserId", user);
    }
    private void page(JsonNode response, Set<String> ids, long total, int number, int size, int pages) {
        var fields = new HashSet<String>(); response.fieldNames().forEachRemaining(fields::add);
        check(fields.equals(Set.of("content", "page", "size", "totalElements", "totalPages")) && response.path("content").isArray());
        var actual = new HashSet<String>(); response.path("content").forEach(row -> check(actual.add(row.path("id").asText())));
        check(actual.equals(ids) && response.path("totalElements").asLong() == total && response.path("page").asInt() == number
                && response.path("size").asInt() == size && response.path("totalPages").asInt() == pages);
    }
}
