package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Controllers.TaskController;
import com.Guimero.GestionTotal.Dtos.Auth.AuthTokenResponseDTO;
import com.Guimero.GestionTotal.Dtos.User.UpdateUserDTO;
import com.Guimero.GestionTotal.Entities.Client;
import com.Guimero.GestionTotal.Entities.Company;
import com.Guimero.GestionTotal.Entities.Task;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.CompanyRepository;
import com.Guimero.GestionTotal.Repositories.ContactRepository;
import com.Guimero.GestionTotal.Repositories.TaskRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.JwtService;
import com.Guimero.GestionTotal.Services.Interfaces.ITaskService;
import com.Guimero.GestionTotal.Services.TaskService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.Jwts;
import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.aop.support.AopUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Real services, MapStruct and H2 queries. Mock mail only; no ownership inferred from assignment. */
@SpringBootTest(properties = {"spring.jpa.open-in-view=false", "server.forward-headers-strategy=none"})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
@Transactional
class AuthorizationContractIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired EntityManager em;
    @Autowired UserRepository users;
    @Autowired ClientRepository clients;
    @Autowired CompanyRepository companies;
    @Autowired TaskRepository tasks;
    @Autowired PasswordEncoder passwords;
    @Autowired JwtService jwt;
    @Autowired ITaskService taskService;
    @Autowired TaskController taskController;
    @Autowired ContactRepository contacts;
    @MockitoBean JavaMailSender mail;

    private User a, b, admin, unconfirmed, disabled;
    private static final String PASSWORD = "synthetic-password-123";
    private static final AtomicInteger PEER = new AtomicInteger();
    private String peer;
    private String identitySuffix;

    @BeforeEach void accounts() {
        int fixtureId = PEER.incrementAndGet();
        peer = "192.0.2." + fixtureId;
        identitySuffix = "-" + fixtureId; // Per-method identity: buckets use the authenticated email, not the entity UUID.
        a = account("matrixa", RoleEnum.USER, true, true);
        b = account("matrixb", RoleEnum.USER, true, true);
        admin = account("matrixadmin", RoleEnum.ADMIN, true, true);
        unconfirmed = account("matrixpending", RoleEnum.USER, true, false);
        disabled = account("matrixdisabled", RoleEnum.USER, false, true);
        em.flush(); em.clear();
        a = reload(a); b = reload(b); admin = reload(admin);
        unconfirmed = reload(unconfirmed); disabled = reload(disabled);
    }

    @Test void ownAccountAllowedButForeignGetAndPutDeniedWithoutDatabaseChanges() throws Exception {
        List<Object> before = accountRows();
        for (User actor : List.of(a, b)) {
            User other = actor == a ? b : a;
            mvc.perform(bearer(get("/api/users/{id}", actor.getId()), actor))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(actor.getId().toString()));
            denied(mvc.perform(bearer(get("/api/users/{id}", other.getId()), actor)), 403, "ACCESS_DENIED");
            denied(mvc.perform(bearer(put("/api/users/{id}", other.getId()).contentType("application/json")
                    .content(update(other, "Changed", "new-password-123", RoleEnum.ADMIN, false)), actor)), 403, "ACCESS_DENIED");
        }
        assertEquals(before, accountRows(), "Rejected requests must preserve every account field and version");
    }

    @Test void userAdministrativePayloadIgnoredByRealMapperAndPersistence() throws Exception {
        for (User actor : List.of(a, b)) {
            var password = actor.getPassword();
            mvc.perform(bearer(put("/api/users/{id}", actor.getId()).contentType("application/json")
                            .content(update(actor, "Changed", null, RoleEnum.ADMIN, false)), actor))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("USER"))
                    .andExpect(jsonPath("$.enabled").value(true));
            em.flush(); em.clear();
            var stored = reload(actor);
            assertEquals("Changed", stored.getName());
            assertEquals(RoleEnum.USER, stored.getRole());
            assertTrue(stored.getEnabled()); assertTrue(stored.getEmailVerified());
            assertEquals(password, stored.getPassword());
        }
    }

    @Test void userOptionsQueryIncludesOtherConfirmedUsersButExcludesPendingAndDisabled() throws Exception {
        for (User actor : List.of(a, b)) {
            var page = body(mvc.perform(bearer(get("/api/users").param("sort", "username,asc"), actor)).andExpect(status().isOk()));
            assertEquals(Set.of(a.getId().toString(), b.getId().toString(), admin.getId().toString()), ids(page));
            assertEquals(3, page.get("totalElements").asInt());
            assertPageSet("/api/users", actor, "username", null, Set.of(a.getId(), b.getId(), admin.getId()));
            denied(mvc.perform(bearer(get("/api/users/search").param("query", "matrix"), actor)), 403, "ACCESS_DENIED");
        }
    }

    @Test void adminUserSearchIncludesPendingAndDisabledWithRealPagination() throws Exception {
        var extra = account("orchid", RoleEnum.USER, true, true);
        var extraHidden = account("cedar", RoleEnum.USER, false, false);
        em.flush(); em.clear();
        var matching = Set.of(a.getId(), b.getId(), admin.getId(), unconfirmed.getId(), disabled.getId());
        var listed = new HashSet<>(matching); listed.add(extra.getId()); listed.add(extraHidden.getId());
        assertPages("/api/users", admin, "username", listed, matching, "matrixpending", Set.of(unconfirmed.getId()));
    }

    @Test void clientsReadListSearchAndPaginationAreGlobalWithEnabledVisibility() throws Exception { resourceReads("clients"); }
    @Test void companiesReadListSearchAndPaginationAreGlobalWithEnabledVisibility() throws Exception { resourceReads("companies"); }
    @Test void tasksReadListSearchAndPaginationAreGlobalWithEnabledVisibility() throws Exception { resourceReads("tasks"); }

    @Test void taskHardDeleteThroughRealServiceProxyDeniesUsersAndPhysicallyDeletesForAdmin() throws Exception {
        assertTrue(AopUtils.isAopProxy(taskService), "Method authorization requires the Spring service proxy");
        assertEquals(TaskService.class, AopUtils.getTargetClass(taskService));
        assertSame(taskService, ReflectionTestUtils.getField(taskController, "taskService"),
                "HTTP must reach the same real proxy, not a mocked or directly instantiated service");

        var company = company("matrixdelete", true);
        var client = client("matrixdelete", b, company, true, "12345671");
        var target = task("matrixdelete", client, b, true);
        var survivor = task("matrixsurvivor", client, a, true);
        var beforeAccounts = accountRows();
        var beforeCompanies = companyRows();
        var beforeClients = clientRows();
        var beforeTasks = taskRows();
        assertEquals(2, beforeTasks.size());

        for (User actor : List.of(a, b)) {
            var response = mvc.perform(bearer(delete("/api/tasks/{id}", target.getId()).param("hardDelete", "true"), actor));
            denied(response, 403, "ACCESS_DENIED");
            assertInstanceOf(AccessDeniedException.class, response.andReturn().getResolvedException(),
                    "The denial must reach MVC from method security, not an early filter response");
            assertEquals(beforeAccounts, accountRows());
            assertEquals(beforeCompanies, companyRows());
            assertEquals(beforeClients, clientRows());
            assertEquals(beforeTasks, taskRows(), "Each denied DELETE must preserve fields, versions and foreign keys");
        }

        mvc.perform(bearer(delete("/api/tasks/{id}", target.getId()).param("hardDelete", "true"), admin))
                .andExpect(status().isNoContent()).andExpect(content().string(""));
        em.flush(); em.clear();
        assertTrue(tasks.findById(target.getId()).isEmpty(), "Hard delete must remove the row, not only disable it");
        assertTrue(tasks.findById(survivor.getId()).isPresent());
        assertEquals(beforeTasks.stream().filter(row -> !row.get(0).equals(target.getId())).toList(), taskRows());
        assertEquals(beforeAccounts, accountRows());
        assertEquals(beforeCompanies, companyRows());
        assertEquals(beforeClients, clientRows(), "Deleting a task must not cascade to its parent relations");
    }

    @Test void anonymousTaskHardDeleteDeniedWithoutDatabaseChanges() throws Exception {
        var company = company("matrixanonymousdelete", true);
        var client = client("matrixanonymousdelete", b, company, true, "12345671");
        var target = task("matrixanonymousdelete", client, b, true);
        var survivor = task("matrixanonymoussurvivor", client, a, true);
        var beforeAccounts = accountRows();
        var beforeCompanies = companyRows();
        var beforeClients = clientRows();
        var beforeTasks = taskRows();
        assertEquals(2, beforeTasks.size());

        var response = mvc.perform(delete("/api/tasks/{id}", target.getId()).param("hardDelete", "true")
                .with(request -> { request.setRemoteAddr(peer); return request; }));
        denied(response, 401, "AUTHENTICATION_FAILED");
        assertEquals("Autenticación requerida", body(response).get("message").asText());

        assertEquals(beforeAccounts, accountRows());
        assertEquals(beforeCompanies, companyRows());
        assertEquals(beforeClients, clientRows());
        assertEquals(beforeTasks, taskRows(), "Anonymous DELETE must preserve fields, timestamps and foreign keys");
        assertTrue(tasks.findById(target.getId()).isPresent());
        assertTrue(tasks.findById(survivor.getId()).isPresent());
    }

    @Test void responsibleUserFilterIsNotAnOwnershipGuard() throws Exception {
        var company = company("matrixcompany", true);
        var own = client("matrixown", a, company, true, "12345671");
        var other = client("matrixother", b, company, true, "12345672");
        var hidden = client("matrixhidden", b, company, false, "12345673");
        em.flush(); em.clear();
        for (User actor : List.of(a, b, admin)) {
            var page = body(mvc.perform(bearer(get("/api/clients").param("responsibleUserId", b.getId().toString()), actor))
                    .andExpect(status().isOk()));
            assertEquals(actor == admin ? Set.of(other.getId().toString(), hidden.getId().toString()) : Set.of(other.getId().toString()), ids(page));
            assertEquals(actor == admin ? 2 : 1, page.get("totalElements").asInt());
            assertFalse(ids(page).contains(own.getId().toString()));
        }
    }

    @Test void unconfirmedAndDisabledPrincipalsCannotUseAccessOrLogin() throws Exception {
        var before = accountRows();
        for (User actor : List.of(unconfirmed, disabled)) {
            denied(mvc.perform(bearer(get("/api/users"), actor)), 401, "AUTHENTICATION_FAILED");
            denied(mvc.perform(post("/api/auth/login").contentType("application/json")
                    .content(json.writeValueAsString(Map.of("email", actor.getEmail(), "password", PASSWORD)))),
                    actor == unconfirmed ? 403 : 401, actor == unconfirmed ? "EMAIL_NOT_VERIFIED" : "AUTHENTICATION_FAILED");
        }
        assertEquals(before, accountRows());
    }

    @Test void databaseRoleOverridesContradictorySignedRoleClaim() throws Exception {
        var request = get("/api/users/search").param("query", "matrix");
        denied(mvc.perform(request.header("Authorization", "Bearer " + signed(a, "ADMIN", "access", Instant.now().plusSeconds(600)))), 403, "ACCESS_DENIED");
        mvc.perform(get("/api/users/search").param("query", "matrix")
                        .header("Authorization", "Bearer " + signed(admin, "USER", "access", Instant.now().plusSeconds(600))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(5));
    }

    @Test void genuinelyExpiredSignedAccessAndRefreshRejectedWithoutDatabaseChanges() throws Exception {
        var before = accountRows();
        Instant expired = Instant.now().minusSeconds(120); // Beyond decoder clock skew; no sleep/lifetime change.
        String expiredRefresh = signed(a, "USER", "refresh", expired);
        assertThrows(ExpiredJwtException.class, () -> jwt.extractRefreshClaims(expiredRefresh),
                "The same signed refresh must fail expiration parsing before any inactive-ID lookup");
        denied(mvc.perform(get("/api/users").header("Authorization", "Bearer " + signed(a, "USER", "access", expired))), 401, "AUTHENTICATION_FAILED");
        denied(mvc.perform(post("/api/auth/refresh").contentType("application/json")
                .content(json.writeValueAsString(Map.of("refresh", expiredRefresh)))), 401, "AUTHENTICATION_FAILED");
        assertEquals(before, accountRows());
    }

    @Test void persistedPasswordChangeVersionsAndRejectsOldAccessAndRefresh() throws Exception { mutation("password"); }
    @Test void persistedRoleChangeVersionsAndRejectsOldAccessAndRefresh() throws Exception { mutation("role"); }
    @Test void persistedEnabledChangeVersionsAndRejectsOldAccessAndRefresh() throws Exception { mutation("enabled"); }

    @Test void realRefreshRotationReplayAndLogoutDoNotRevokeCurrentAccess() throws Exception {
        var tokens = login(a);
        var before = accountRows();
        var rotated = body(mvc.perform(post("/api/auth/refresh").contentType("application/json")
                .content(json.writeValueAsString(Map.of("refresh", tokens.refresh())))).andExpect(status().isOk()));
        String refresh = rotated.get("refresh").asText(), access = rotated.get("access").asText();
        assertNotEquals(jwt.extractRefreshClaims(tokens.refresh()).getId(), jwt.extractRefreshClaims(refresh).getId());
        denied(mvc.perform(post("/api/auth/refresh").contentType("application/json")
                .content(json.writeValueAsString(Map.of("refresh", tokens.refresh())))), 401, "AUTHENTICATION_FAILED");
        for (int i = 0; i < 2; i++) mvc.perform(post("/api/auth/logout").contentType("application/json")
                .content(json.writeValueAsString(Map.of("refresh", refresh)))).andExpect(status().isNoContent());
        denied(mvc.perform(post("/api/auth/refresh").contentType("application/json")
                .content(json.writeValueAsString(Map.of("refresh", refresh)))), 401, "AUTHENTICATION_FAILED");
        for (String valid : List.of(tokens.access(), access)) mvc.perform(get("/api/users/{id}", a.getId())
                .header("Authorization", "Bearer " + valid)).andExpect(status().isOk());
        assertEquals(before, accountRows());
    }

    private void mutation(String field) throws Exception {
        var tokens = login(a);
        var administrator = login(admin);
        var before = reload(a).getUpdatedAt();
        mvc.perform(put("/api/users/{id}", a.getId()).header("Authorization", "Bearer " + administrator.access())
                        .contentType("application/json").content(update(a, a.getName(), field.equals("password") ? "changed-password-123" : null,
                                field.equals("role") ? RoleEnum.ADMIN : null, field.equals("enabled") ? false : null)))
                .andExpect(status().isOk());
        em.flush(); em.clear();
        var stored = reload(a);
        assertNotEquals(before, stored.getUpdatedAt(), "Version must change on a persisted mutation");
        if (field.equals("password")) assertTrue(passwords.matches("changed-password-123", stored.getPassword()));
        if (field.equals("role")) assertEquals(RoleEnum.ADMIN, stored.getRole());
        if (field.equals("enabled")) assertFalse(stored.getEnabled());
        var after = accountRows();
        denied(mvc.perform(get("/api/users/{id}", a.getId()).header("Authorization", "Bearer " + tokens.access())), 401, "AUTHENTICATION_FAILED");
        denied(mvc.perform(post("/api/auth/refresh").contentType("application/json")
                .content(json.writeValueAsString(Map.of("refresh", tokens.refresh())))), 401, "AUTHENTICATION_FAILED");
        assertEquals(after, accountRows(), "Stale-token rejection must not undo or alter the stored mutation");
    }

    private void resourceReads(String resource) throws Exception {
        Company ca = company("matrixalpha", true), cb = company("matrixbeta", true), ch = company("matrixhidden", false);
        Client cla = client("matrixalpha", a, ca, true, "12345671"), clb = client("matrixbeta", b, cb, true, "12345672"),
                clh = client("matrixhidden", b, ch, false, "12345673");
        Task ta = task("matrixalpha", cla, a, true), tb = task("matrixbeta", clb, b, true), th = task("matrixhidden", clb, b, false);
        // No MATRIX in the nonmatching graph, including assigned username and joined client/responsible names.
        User unrelated = account("orchid", RoleEnum.USER, true, true);
        Company ce = company("orchid", true), cd = company("cedar", false);
        Client cle = client("orchid", unrelated, ce, true, "12345674"),
                cld = client("cedar", unrelated, cd, false, "12345675");
        Task te = task("orchid", cle, unrelated, true), td = task("cedar", cld, unrelated, false);
        UUID first = resource.equals("companies") ? ca.getId() : resource.equals("clients") ? cla.getId() : ta.getId();
        UUID other = resource.equals("companies") ? cb.getId() : resource.equals("clients") ? clb.getId() : tb.getId();
        UUID hidden = resource.equals("companies") ? ch.getId() : resource.equals("clients") ? clh.getId() : th.getId();
        UUID extra = resource.equals("companies") ? ce.getId() : resource.equals("clients") ? cle.getId() : te.getId();
        UUID extraHidden = resource.equals("companies") ? cd.getId() : resource.equals("clients") ? cld.getId() : td.getId();
        String path = "/api/" + resource, sort = resource.equals("tasks") ? "title" : "name";
        em.flush(); em.clear();
        denied(mvc.perform(get(path)), 401, "AUTHENTICATION_FAILED");
        for (User actor : List.of(a, b, admin)) {
            UUID requested = actor == b ? first : other;
            mvc.perform(bearer(get(path + "/{id}", requested), actor)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(requested.toString()));
            if (actor == admin) mvc.perform(bearer(get(path + "/{id}", hidden), actor)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(hidden.toString()));
            else denied(mvc.perform(bearer(get(path + "/{id}", hidden), actor)), 404, "RESOURCE_NOT_FOUND");
            assertPages(path, actor, sort,
                    actor == admin ? Set.of(first, other, hidden, extra, extraHidden) : Set.of(first, other, extra),
                    actor == admin ? Set.of(first, other, hidden) : Set.of(first, other), "alpha", Set.of(first));
        }
    }

    private void assertPages(String path, User actor, String sort, Set<UUID> listed, Set<UUID> matching,
                             String partialQuery, Set<UUID> partial) throws Exception {
        assertPageSet(path, actor, sort, null, listed);
        assertPageSet(path + "/search", actor, sort, "  MATRIX  ", matching);
        assertPageSet(path + "/search", actor, sort, partialQuery, partial);
        assertPageSet(path + "/search", actor, sort, "no-such-record", Set.of());
        assertPageSet(path + "/search", actor, sort, " ", Set.of());
    }

    private void assertPageSet(String endpoint, User actor, String sort, String query, Set<UUID> expected) throws Exception {
        int total = expected.size();
        Set<String> actual = new HashSet<>();
        // One additional out-of-range page verifies an empty window without losing the matching total.
        for (int page = 0; page <= total; page++) {
            var request = get(endpoint).param("page", "" + page).param("size", "1").param("sort", sort + ",asc");
            if (query != null) request.param("query", query);
            var response = body(mvc.perform(bearer(request, actor)).andExpect(status().isOk()));
            assertEquals(total, response.get("totalElements").asInt());
            assertEquals(total, response.get("totalPages").asInt());
            assertEquals(page, response.get("page").asInt()); assertEquals(1, response.get("size").asInt());
            assertEquals(page < total ? 1 : 0, response.get("content").size());
            if (page < total) assertTrue(actual.add(response.get("content").get(0).get("id").asText()), "Pages must not repeat records");
        }
        assertEquals(expected.stream().map(UUID::toString).collect(Collectors.toSet()), actual);
    }

    private User account(String username, RoleEnum role, boolean enabled, boolean confirmed) {
        username += identitySuffix; // Keep MATRIX/nonmatching prefixes while isolating identities across methods.
        var value = TestFixtures.user(role, enabled); value.setId(null); value.setUsername(username);
        value.setEmail(username + "@example.test"); value.setPassword(passwords.encode(PASSWORD)); value.setEmailVerified(confirmed);
        return users.saveAndFlush(value);
    }
    private Company company(String name, boolean enabled) {
        var value = TestFixtures.company(enabled); value.setId(null); value.setName(name); value.setCuit(name);
        value.setEmail(name + "@example.test"); return companies.saveAndFlush(value);
    }
    private Client client(String name, User responsible, Company company, boolean enabled, String dni) {
        var value = TestFixtures.client(responsible, company, enabled); value.setId(null); value.setName(name); value.setDni(dni);
        value.setEmail(name + "@example.test"); return clients.saveAndFlush(value);
    }
    private Task task(String title, Client client, User assigned, boolean enabled) {
        var value = TestFixtures.task(client, assigned, enabled); value.setId(null); value.setTitle(title); return tasks.saveAndFlush(value);
    }
    private User reload(User value) { return users.findById(value.getId()).orElseThrow(); }
    private List<Object> accountRows() {
        em.flush(); em.clear();
        return users.findAll().stream().sorted(Comparator.comparing(User::getUsername)).map(value -> (Object) List.of(value.getId(),
                value.getName(), value.getLastname(), value.getUsername(), value.getEmail(), value.getPassword(), value.getRole(),
                value.getEnabled(), value.getEmailVerified(), value.getCreatedAt(), value.getUpdatedAt())).toList();
    }
    private String update(User value, String name, String password, RoleEnum role, Boolean enabled) throws Exception {
        return json.writeValueAsString(new UpdateUserDTO(name, value.getLastname(), value.getUsername(), value.getEmail(), password, role, enabled));
    }

    @Test void missingAccountsRemainDistinctFromForbiddenAccountsAndAdminCanReadOthers() throws Exception {
        var before = graphRows();
        for (User actor : List.of(a, b, admin)) {
            UUID missing = UUID.randomUUID();
            denied(mvc.perform(bearer(get("/api/users/{id}", missing), actor)), 404, "RESOURCE_NOT_FOUND");
            denied(mvc.perform(bearer(put("/api/users/{id}", missing).contentType("application/json")
                    .content(update(a, "Changed", null, null, null)), actor)), 404, "RESOURCE_NOT_FOUND");
        }
        for (User target : List.of(a, b, unconfirmed, disabled))
            mvc.perform(bearer(get("/api/users/{id}", target.getId()), admin)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(target.getId().toString()));
        assertEquals(before, graphRows());
    }

    @Test void anonymousCrudAndUserAdministrativeWritesCannotChangeTheGraph() throws Exception {
        var company = company("matrixguards", true);
        var client = client("matrixguards", b, company, true, "12345671");
        var task = task("matrixguards", client, b, true);
        var before = graphRows();
        for (String resource : List.of("users", "clients", "companies", "tasks")) {
            UUID id = switch (resource) { case "users" -> b.getId(); case "clients" -> client.getId();
                case "companies" -> company.getId(); default -> task.getId(); };
            String payload = resource.equals("users") ? update(b, "Changed", null, null, null)
                    : writePayload(resource, "Changed", client, company);
            for (var request : List.of(get("/api/" + resource), get("/api/" + resource + "/search").param("query", "matrix"),
                    get("/api/" + resource + "/{id}", id), post("/api/" + resource).contentType("application/json").content(payload),
                    put("/api/" + resource + "/{id}", id).contentType("application/json").content(payload),
                    delete("/api/" + resource + "/{id}", id), delete("/api/" + resource + "/{id}", id).param("hardDelete", "true"))) {
                denied(mvc.perform(request.with(value -> { value.setRemoteAddr(peer); return value; })), 401, "AUTHENTICATION_FAILED");
                assertEquals(before, graphRows());
            }
            for (User actor : List.of(a, b)) {
                denied(mvc.perform(bearer(delete("/api/" + resource + "/{id}", id).param("hardDelete", "true"), actor)), 403, "ACCESS_DENIED");
                if (resource.equals("users")) {
                    denied(mvc.perform(bearer(delete("/api/users/{id}", id), actor)), 403, "ACCESS_DENIED");
                    denied(mvc.perform(bearer(post("/api/users").contentType("application/json")
                            .content(json.writeValueAsString(Map.of("name", "Ana", "lastname", "Test", "username", "blocked",
                                    "email", "blocked@example.test", "password", PASSWORD))), actor)), 403, "ACCESS_DENIED");
                }
                assertEquals(before, graphRows());
            }
        }
    }

    @Test void clientsGlobalWritesPreserveVisibilityAndAdminHardDelete() throws Exception { globalWrites("clients"); }
    @Test void companiesGlobalWritesPreserveVisibilityAndAdminHardDelete() throws Exception { globalWrites("companies"); }
    @Test void tasksGlobalWritesPreserveVisibilityAndAdminHardDelete() throws Exception { globalWrites("tasks"); }

    @Test void deleteConflictsIncludeHiddenRelationsAndPreserveTheGraph() throws Exception {
        var company = company("matrixconflict", true);
        var client = client("matrixconflict", b, company, true, "12345671");
        var task = task("matrixconflict", client, b, true);
        var before = graphRows();
        for (String resource : List.of("users", "companies")) {
            UUID id = resource.equals("users") ? b.getId() : company.getId();
            denied(mvc.perform(bearer(delete("/api/" + resource + "/{id}", id), admin)), 409, "BUSINESS_CONFLICT");
            assertEquals(before, graphRows());
        }
        // Hide children: hard delete still sees their real foreign keys, while soft checks ignore them.
        tasks.findById(task.getId()).orElseThrow().setEnabled(false);
        clients.findById(client.getId()).orElseThrow().setEnabled(false);
        before = graphRows();
        for (String resource : List.of("users", "clients", "companies")) {
            UUID id = resource.equals("users") ? b.getId() : resource.equals("clients") ? client.getId() : company.getId();
            denied(mvc.perform(bearer(delete("/api/" + resource + "/{id}", id).param("hardDelete", "true"), admin)), 409, "BUSINESS_CONFLICT");
            assertEquals(before, graphRows());
        }
        mvc.perform(bearer(delete("/api/users/{id}", b.getId()), admin)).andExpect(status().isNoContent());
        mvc.perform(bearer(delete("/api/companies/{id}", company.getId()), a)).andExpect(status().isNoContent());
        em.flush(); em.clear();
        assertFalse(reload(b).getEnabled());
        assertFalse(companies.findById(company.getId()).orElseThrow().getEnabled());
        assertTrue(tasks.findById(task.getId()).isPresent());
        assertTrue(clients.findById(client.getId()).isPresent());
    }

    @Test void adminUserSoftHardAndMissingDeleteUseRealPersistence() throws Exception {
        mvc.perform(bearer(delete("/api/users/{id}", b.getId()), admin)).andExpect(status().isNoContent());
        em.flush(); em.clear();
        assertFalse(reload(b).getEnabled());
        mvc.perform(bearer(delete("/api/users/{id}", b.getId()).param("hardDelete", "true"), admin)).andExpect(status().isNoContent());
        em.flush(); em.clear();
        assertTrue(users.findById(b.getId()).isEmpty());
        var before = graphRows();
        for (boolean hard : List.of(false, true))
            denied(mvc.perform(bearer(delete("/api/users/{id}", b.getId()).param("hardDelete", "" + hard), admin)), 404, "RESOURCE_NOT_FOUND");
        assertEquals(before, graphRows());
    }

    @Test void contactIsPublicButAllAdministrativeReadsRequireAdmin() throws Exception {
        Set<UUID> created = new HashSet<>();
        for (User actor : Arrays.asList(null, a, b, admin)) {
            String email = "contact" + created.size() + identitySuffix + "@example.test";
            var request = post("/api/contact-message").contentType("application/json").content(json.writeValueAsString(
                    Map.of("name", "Fixture", "email", email, "subject", "MATRIX", "message", "Synthetic message")));
            var result = body(mvc.perform(actor == null ? request.with(value -> { value.setRemoteAddr(peer); return value; }) : bearer(request, actor))
                    .andExpect(status().isCreated()));
            UUID id = UUID.fromString(result.get("id").asText());
            em.flush(); em.clear();
            assertEquals(email, contacts.findById(id).orElseThrow().getEmail());
            created.add(id);
        }
        UUID target = created.iterator().next();
        var before = rows("select c.id, c.name, c.email, c.company, c.subject, c.message, c.createdAt from Contact c order by c.id");
        for (User actor : Arrays.asList(null, a, b))
            for (String endpoint : List.of("/api/contact-message", "/api/contact-message/search?query=MATRIX", "/api/contact-message/" + target)) {
                var request = get(endpoint);
                denied(mvc.perform(actor == null ? request : bearer(request, actor)), actor == null ? 401 : 403,
                        actor == null ? "AUTHENTICATION_FAILED" : "ACCESS_DENIED");
                assertEquals(before, rows("select c.id, c.name, c.email, c.company, c.subject, c.message, c.createdAt from Contact c order by c.id"));
            }
        mvc.perform(bearer(get("/api/contact-message/{id}", target), admin)).andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(target.toString()));
        assertPageSet("/api/contact-message", admin, "id", null, created);
        assertPageSet("/api/contact-message/search", admin, "id", "MATRIX", created);
        assertPageSet("/api/contact-message/search", admin, "id", "absent", Set.of());
        assertPageSet("/api/contact-message/search", admin, "id", " ", Set.of());
        denied(mvc.perform(bearer(get("/api/contact-message/{id}", UUID.randomUUID()), admin)), 404, "RESOURCE_NOT_FOUND");
        assertEquals(before, rows("select c.id, c.name, c.email, c.company, c.subject, c.message, c.createdAt from Contact c order by c.id"));
    }

    @Test void refreshRejectsWrongTypeMissingAndIneligibleAccountsWithoutChangingPersistence() throws Exception {
        var removed = account("removed", RoleEnum.USER, true, true);
        String removedRefresh = signed(removed, "USER", "refresh", Instant.now().plusSeconds(600));
        users.delete(removed);
        var before = graphRows();
        denied(mvc.perform(post("/api/auth/refresh").contentType("application/json")
                .content(json.writeValueAsString(Map.of("refresh", removedRefresh)))), 401, "AUTHENTICATION_FAILED");
        for (User actor : List.of(a, unconfirmed, disabled)) {
            String refresh = signed(actor, actor.getRole().name(), "refresh", Instant.now().plusSeconds(600));
            denied(mvc.perform(post("/api/auth/refresh").contentType("application/json")
                    .content(json.writeValueAsString(Map.of("refresh", refresh)))), 401, "AUTHENTICATION_FAILED");
            assertEquals(before, graphRows());
        }
        var tokens = login(a);
        denied(mvc.perform(get("/api/users").header("Authorization", "Bearer " + tokens.refresh())), 401, "AUTHENTICATION_FAILED");
        for (String token : List.of(tokens.access(), "malformed"))
            denied(mvc.perform(post("/api/auth/refresh").contentType("application/json")
                    .content(json.writeValueAsString(Map.of("refresh", token)))), 401, "AUTHENTICATION_FAILED");
        for (String endpoint : List.of("refresh", "logout")) {
            var invalid = mvc.perform(post("/api/auth/" + endpoint).contentType("application/json").content("{}"))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.status").value(400))
                    .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                    .andExpect(jsonPath("$.errors.refresh").isArray());
            var envelope = body(invalid);
            Set<String> fields = new HashSet<>(); envelope.fieldNames().forEachRemaining(fields::add);
            assertEquals(Set.of("status", "code", "message", "errors"), fields);
            assertEquals(1, envelope.get("errors").size());
            assertFalse(envelope.get("errors").get("refresh").isEmpty());
        }
        mvc.perform(post("/api/auth/logout").contentType("application/json").content("{\"refresh\":\"malformed\"}"))
                .andExpect(status().isNoContent());
        assertEquals(before, graphRows());
    }

    private void globalWrites(String resource) throws Exception {
        var company = company("matrixparent", true);
        var client = client("matrixparent", b, company, true, "12345679");
        String path = "/api/" + resource;
        for (User actor : List.of(a, b, admin)) {
            String payload = writePayload(resource, "Original", client, company);
            var response = body(mvc.perform(bearer(post(path).contentType("application/json").content(payload), actor)).andExpect(status().isCreated()));
            UUID id = UUID.fromString(response.get("id").asText());
            em.flush(); em.clear();
            assertResource(resource, id, "Original", true);
            if (resource.equals("clients")) assertEquals(b.getId(), clients.findById(id).orElseThrow().getResponsibleUser().getId());
            if (resource.equals("tasks")) assertEquals(b.getId(), tasks.findById(id).orElseThrow().getAssignedUser().getId());
            // The other USER updates the row; relationship to B is not ownership.
            User editor = actor == b ? a : b;
            mvc.perform(bearer(put(path + "/{id}", id).contentType("application/json")
                    .content(writePayload(resource, "Changed", client, company)), editor)).andExpect(status().isOk());
            em.flush(); em.clear();
            assertResource(resource, id, "Changed", true);
            mvc.perform(bearer(delete(path + "/{id}", id), editor)).andExpect(status().isNoContent());
            em.flush(); em.clear();
            assertResource(resource, id, "Changed", false);
            var before = graphRows();
            for (User user : List.of(a, b)) {
                denied(mvc.perform(bearer(put(path + "/{id}", id).contentType("application/json")
                        .content(writePayload(resource, "Forbidden", client, company)), user)), 404, "RESOURCE_NOT_FOUND");
                denied(mvc.perform(bearer(delete(path + "/{id}", id), user)), 404, "RESOURCE_NOT_FOUND");
                assertEquals(before, graphRows());
            }
            mvc.perform(bearer(put(path + "/{id}", id).contentType("application/json")
                    .content(writePayload(resource, "Restored", client, company)), admin)).andExpect(status().isOk());
            em.flush(); em.clear();
            assertResource(resource, id, "Restored", true);
            mvc.perform(bearer(delete(path + "/{id}", id).param("hardDelete", "true"), admin)).andExpect(status().isNoContent());
            em.flush(); em.clear();
            assertTrue(switch (resource) { case "clients" -> clients.findById(id).isEmpty();
                case "companies" -> companies.findById(id).isEmpty(); default -> tasks.findById(id).isEmpty(); });
        }
        var before = graphRows();
        UUID missing = UUID.randomUUID();
        for (User actor : List.of(a, b, admin)) {
            denied(mvc.perform(bearer(get(path + "/{id}", missing), actor)), 404, "RESOURCE_NOT_FOUND");
            denied(mvc.perform(bearer(put(path + "/{id}", missing).contentType("application/json")
                    .content(writePayload(resource, "Missing", client, company)), actor)), 404, "RESOURCE_NOT_FOUND");
            denied(mvc.perform(bearer(delete(path + "/{id}", missing), actor)), 404, "RESOURCE_NOT_FOUND");
            assertEquals(before, graphRows());
        }
        denied(mvc.perform(bearer(delete(path + "/{id}", missing).param("hardDelete", "true"), admin)), 404, "RESOURCE_NOT_FOUND");
        assertEquals(before, graphRows());
    }

    private String writePayload(String resource, String name, Client client, Company company) throws Exception {
        Map<String, Object> value = new HashMap<>();
        if (resource.equals("tasks")) value.putAll(Map.of("title", name, "description", "Synthetic", "dueDate", "2099-01-01",
                "status", "PENDING", "clientId", client.getId(), "assignedUserId", b.getId()));
        else {
            value.putAll(Map.of("name", name, "email", "write@example.test", "phone", "1234567890"));
            if (resource.equals("companies")) value.put("cuit", "20-12345678-3");
            else value.putAll(Map.of("lastname", "Fixture", "dni", "12345678", "dateOfBirth", "1990-01-01",
                    "responsibleUserId", b.getId(), "companyId", company.getId()));
        }
        value.put("enabled", true);
        return json.writeValueAsString(value);
    }

    private void assertResource(String resource, UUID id, String name, boolean enabled) {
        if (resource.equals("clients")) { var value = clients.findById(id).orElseThrow(); assertEquals(name, value.getName()); assertEquals(enabled, value.getEnabled()); }
        else if (resource.equals("companies")) { var value = companies.findById(id).orElseThrow(); assertEquals(name, value.getName()); assertEquals(enabled, value.getEnabled()); }
        else { var value = tasks.findById(id).orElseThrow(); assertEquals(name, value.getTitle()); assertEquals(enabled, value.getEnabled()); }
    }

    private List<Object> graphRows() { return List.of(accountRows(), companyRows(), clientRows(), taskRows()); }
    private List<List<Object>> taskRows() {
        return rows("select t.id, t.title, t.description, t.dueDate, t.status, t.enabled, t.createdAt, t.updatedAt, "
                + "t.client.id, t.assignedUser.id from Task t order by t.id");
    }
    private List<List<Object>> clientRows() {
        return rows("select c.id, c.name, c.lastname, c.email, c.dni, c.dateOfBirth, c.phone, c.status, c.enabled, "
                + "c.createdAt, c.updatedAt, c.company.id, c.responsibleUser.id from Client c order by c.id");
    }
    private List<List<Object>> companyRows() {
        return rows("select c.id, c.name, c.cuit, c.email, c.phone, c.enabled, c.createdAt, c.updatedAt from Company c order by c.id");
    }
    private List<List<Object>> rows(String query) {
        em.flush(); em.clear();
        return em.createQuery(query, Object[].class).getResultList().stream().map(Arrays::asList).toList();
    }
    private MockHttpServletRequestBuilder bearer(MockHttpServletRequestBuilder request, User actor) {
        return request.with(value -> { value.setRemoteAddr(peer); return value; })
                .header("Authorization", "Bearer " + jwt.issueTokens(reload(actor)).access());
    }
    private AuthTokenResponseDTO login(User actor) throws Exception {
        return json.treeToValue(body(mvc.perform(post("/api/auth/login").contentType("application/json")
                .content(json.writeValueAsString(Map.of("email", actor.getEmail(), "password", PASSWORD)))).andExpect(status().isOk())), AuthTokenResponseDTO.class);
    }
    private String signed(User actor, String role, String type, Instant expiry) {
        return Jwts.builder().id(UUID.randomUUID().toString()).subject(actor.getEmail()).claim("userId", actor.getId().toString())
                .claim("role", role).claim("type", type).claim("userUpdatedAt", reload(actor).getUpdatedAt().toString())
                .issuedAt(Date.from(expiry.minusSeconds(600))).expiration(Date.from(expiry)).signWith(jwt.getSigningKey(), Jwts.SIG.HS256).compact();
    }
    private JsonNode body(ResultActions response) throws Exception { return json.readTree(response.andReturn().getResponse().getContentAsString()); }
    private Set<String> ids(JsonNode page) {
        Set<String> result = new HashSet<>(); page.get("content").forEach(row -> result.add(row.get("id").asText())); return result;
    }
    private void denied(ResultActions response, int status, String code) throws Exception {
        response.andExpect(status().is(status)).andExpect(content().contentTypeCompatibleWith("application/json"))
                .andExpect(jsonPath("$.status").value(status)).andExpect(jsonPath("$.code").value(code)).andExpect(jsonPath("$.errors").isEmpty());
        var envelope = body(response);
        Set<String> fields = new HashSet<>(); envelope.fieldNames().forEachRemaining(fields::add);
        assertEquals(Set.of("status", "code", "message", "errors"), fields);
        if (status == 403 && code.equals("ACCESS_DENIED")) assertEquals("No tenés permisos para realizar esta operación", envelope.get("message").asText());
    }
}
