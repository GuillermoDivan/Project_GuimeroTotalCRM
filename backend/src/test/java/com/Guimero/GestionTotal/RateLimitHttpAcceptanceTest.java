package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Dtos.Auth.LoginRequestDTO;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.CompanyRepository;
import com.Guimero.GestionTotal.Repositories.ContactRepository;
import com.Guimero.GestionTotal.Repositories.EmailVerificationTokenRepository;
import com.Guimero.GestionTotal.Repositories.TaskRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.JwtService;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitBucketStore;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitProperties;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitRouteResolver;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService;
import com.Guimero.GestionTotal.Services.AuthService;
import com.Guimero.GestionTotal.Services.BusinessTransactions;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpMethod;
import org.springframework.mail.MailException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.anyString;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doCallRealMethod;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/** Actual MVC/Security/JWT/services/persistence; H2 is explicit, never a MySQL substitute. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:gestiontotal-http-acceptance;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.username=sa", "spring.datasource.password=", "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.jpa.show-sql=false", "spring.jpa.open-in-view=false",
        "security.jwt.secret=01234567890123456789012345678901",
        "spring.mail.username=fixture@example.test", "spring.mail.password=synthetic-no-external-smtp",
        "contact.notification.to=fixture-recipient@example.test", "management.health.mail.enabled=false"})
@TestPropertySource(locations = "file:src/main/resources/application.properties")
@AutoConfigureMockMvc
class RateLimitHttpAcceptanceTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired RateLimitProperties properties;
    @Autowired MeterRegistry meters;
    @Autowired AuthService auth;
    @Autowired Environment environment;
    @Autowired com.Guimero.GestionTotal.Services.EmailVerificationService verification;
    @MockitoSpyBean UserRepository users;
    @MockitoSpyBean ClientRepository clients;
    @MockitoSpyBean CompanyRepository companies;
    @MockitoSpyBean TaskRepository tasks;
    @MockitoSpyBean ContactRepository contacts;
    @MockitoSpyBean EmailVerificationTokenRepository confirmations;
    @MockitoSpyBean PasswordEncoder passwords;
    @MockitoSpyBean JwtService jwt;
    @MockitoSpyBean RateLimitService limiter;
    @MockitoSpyBean RateLimitBucketStore store;
    @MockitoSpyBean RateLimitRouteResolver routes;
    @MockitoSpyBean BusinessTransactions transactions;
    @MockitoBean JavaMailSender mail;
    User admin;
    String access;
    final String password = "synthetic-password-123";

    @BeforeEach void fixture() {
        synchronized (store) { ((Map<?, ?>) ReflectionTestUtils.getField(store, "buckets")).clear(); }
        properties.setMode(RateLimitProperties.Mode.ENFORCE);
        properties.getOperations().clear();
        properties.getPolicies().values().forEach(p -> { p.setEnabled(true); p.setCapacity(2000); p.setWindow(Duration.ofHours(1)); });
        admin = seed(RoleEnum.ADMIN);
        access = jwt.issueTokens(admin).access();
        clearWork();
    }

    @Test void realJwtIdentityRejectsEveryProtectedOperationBeforeBusinessButStillQueriesIdentity() throws Exception {
        for (String resource : new String[]{"clients", "companies", "tasks", "users"}) {
            for (String operation : new String[]{"GET:collection", "GET:search", "POST:collection", "PUT:id", "DELETE:id"}) {
                String[] parts = operation.split(":");
                String policy = parts[0].equals("GET") ? "authenticated-search-user" :
                        parts[0].equals("DELETE") ? "authenticated-delete-user" :
                                resource.equals("users") && parts[0].equals("POST") ? "admin-user-create-user" : "authenticated-write-user";
                primeUser(policy);
                clearWork();
                String path = "/api/" + resource + (parts[1].equals("search") ? "/search?query=fixture" : parts[1].equals("id") ? "/" + admin.getId() : "");
                assert429(request(parts[0], path, Map.of(), access));
                verify(users).findById(admin.getId()); // Necessary authentication query, not endpoint work.
                verify(users, never()).findByEmail(anyString());
                verifyNoInteractions(clients, companies, tasks, contacts, confirmations, transactions, mail);
                verify(passwords, never()).encode(anyString());
                verify(jwt, never()).issueTokens(any());
            }
        }
        for (String path : new String[]{"/api/contact-message", "/api/contact-message/search?query=fixture"}) {
            primeUser("authenticated-search-user"); clearWork();
            assert429(request("GET", path, null, access));
            verify(users).findById(admin.getId()); verifyNoInteractions(contacts);
        }
        // A legitimate individual read is independent of the exhausted search budget.
        assertEquals(200, request("GET", "/api/users/" + admin.getId(), null, access).getStatus());
        assertEquals(401, request("GET", "/api/clients", null, access + "tampered").getStatus());
    }

    @Test void bodyHandler429MatchesFiltersAndNeverDoesPasswordTokenTransactionOrSmtpWork() throws Exception {
        double responseCount = meters.find("crm.rate.limit.responses").counters().stream().mapToDouble(counter -> counter.count()).sum();
        String email = "limited@example.test";
        for (String[] route : new String[][]{
                {"auth/login", "auth-login-email"}, {"auth/register", "auth-register-email"},
                {"auth/resend-verification", "auth-resend-email"}, {"contact-message", "contact-email"},
                {"users", "admin-user-create-email"}}) {
            properties.getPolicies().get(route[1]).setCapacity(1);
            limiter.checkEmail(route[1], email);
            clearWork();
            Map<String, Object> body = route[0].equals("contact-message") ? contact(email) : registration(email);
            assert429(request("POST", "/api/" + route[0], body, route[0].equals("users") ? access : null));
            if (route[0].equals("users")) verify(users).findById(admin.getId());
            else verifyNoInteractions(users);
            verifyNoInteractions(contacts, confirmations, clients, companies, tasks, transactions, mail);
            verify(passwords, never()).encode(anyString()); verify(passwords, never()).matches(any(), any());
            verify(jwt, never()).issueTokens(any());
        }
        String validRefresh = auth.login(new LoginRequestDTO(admin.getEmail(), password)).refresh();
        verification.createAndSend(admin);
        var verificationMessage = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mail).send(verificationMessage.capture());
        String validConfirmation = verificationMessage.getValue().getText().split("token=", 2)[1].split("\\s", 2)[0];
        for (String[] route : new String[][]{{"auth/refresh", "auth-refresh-token"}, {"auth/logout", "auth-logout-token"}, {"auth/verify-email", "auth-verify-token"}}) {
            for (String token : new String[]{route[0].endsWith("verify-email") ? validConfirmation : validRefresh, "nonexistent-token", "malformed-token"}) {
                properties.getPolicies().get(route[1]).setCapacity(1);
                limiter.checkToken(route[1], token); clearWork();
                assert429(request("POST", "/api/" + route[0], Map.of(route[0].endsWith("verify-email") ? "token" : "refresh", token), null));
                verify(jwt, never()).extractRefreshClaims(anyString());
                verifyNoInteractions(users, confirmations, transactions, mail);
            }
        }
        assertEquals(responseCount + 14, meters.find("crm.rate.limit.responses").counters().stream().mapToDouble(counter -> counter.count()).sum());
    }

    @Test void httpUnicodeAndCaseShareBudgetWhileExactAcceptedEmailPersistsAndValidationIsNotRelaxed() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String decomposed = "E\u0301" + suffix + "@Example.TEST";
        properties.getPolicies().get("auth-register-email").setCapacity(1);
        assertEquals(201, request("POST", "/api/auth/register", registration(decomposed), null).getStatus());
        assertEquals(decomposed, users.findByEmail(decomposed).orElseThrow().getEmail());
        var messages = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mail).send(messages.capture());
        assertEquals(decomposed, messages.getValue().getTo()[0]);
        clearWork();
        assert429(request("POST", "/api/auth/register", registration("é" + suffix + "@example.test"), null));
        verifyNoInteractions(users, mail, confirmations, transactions);
        verify(passwords, never()).encode(anyString());
        assertEquals(400, request("POST", "/api/auth/register", registration(" " + decomposed + " "), null).getStatus());
        // IPv6 MockMvc peer (not a real remote IPv6 network), both representations and forged forwarding.
        properties.getPolicies().get("auth-login-ip").setCapacity(1);
        var first = mvc.perform(post("/api/auth/login").with(r -> { r.setRemoteAddr("2001:db8::1"); return r; })
                .contentType("application/json").content(json.writeValueAsString(registration("missing@example.test")))).andReturn().getResponse();
        assertEquals(401, first.getStatus());
        var second = mvc.perform(post("/api/auth/login").with(r -> { r.setRemoteAddr("2001:0db8:0:0:0:0:0:1"); return r; })
                .header("Forwarded", "for=2001:db8::99").header("X-Forwarded-For", "2001:db8::99")
                .contentType("application/json").content(json.writeValueAsString(registration("other@example.test")))).andReturn().getResponse();
        assert429(second);
    }

    @Test void wholeChainStoreFailureAndRecoveryKeepBusinessPermissionsAndRestorePublicAndProtectedRejection() throws Exception {
        doThrow(new IllegalStateException("private-fixture-body-token")).when(store).consume(anyString(), anyString());
        try {
            assertEquals(200, request("POST", "/api/auth/login", registration(admin.getEmail()), null).getStatus());
            String email = "failopen" + UUID.randomUUID().toString().substring(0, 8) + "@example.test";
            assertEquals(201, request("POST", "/api/auth/register", registration(email), null).getStatus());
            assertEquals(email, users.findByEmail(email).orElseThrow().getEmail());
            assertEquals(201, request("POST", "/api/contact-message", contact("recover@example.test"), null).getStatus());
            assertEquals(201, request("POST", "/api/companies", company(), access).getStatus());
            User regular = seed(RoleEnum.USER);
            String userAccess = jwt.issueTokens(regular).access();
            assertEquals(403, request("POST", "/api/users", registration("forbidden@example.test"), userAccess).getStatus());
            assertTrue(meters.find("crm.rate.limit.store.errors").counters().stream().mapToDouble(c -> c.count()).sum() > 0);
        } finally { doCallRealMethod().when(store).consume(anyString(), anyString()); }
        properties.getPolicies().get("contact-email").setCapacity(1);
        limiter.checkEmail("contact-email", "recover@example.test"); clearWork();
        assert429(request("POST", "/api/contact-message", contact("recover@example.test"), null));
        verifyNoInteractions(contacts, transactions, mail);
        primeUser("authenticated-write-user"); clearWork();
        assert429(request("POST", "/api/companies", company(), access));
        verifyNoInteractions(companies, transactions, mail);
        assertEquals(0, limiter.activeRequests());
    }

    @Test void resolverAndIdentityEvaluationFaultsAreFailOpenWithoutBypassingAuthenticationOrAuthorization() throws Exception {
        doThrow(new IllegalStateException("fixture resolver failure")).when(routes).resolve(any());
        try { assertEquals(201, request("POST", "/api/contact-message", contact("resolver@example.test"), null).getStatus()); }
        finally { doCallRealMethod().when(routes).resolve(any()); }
        doAnswer(call -> {
            if (SecurityContextHolder.getContext().getAuthentication() instanceof JwtAuthenticationToken) throw new IllegalStateException("fixture identity evaluation failure");
            return call.callRealMethod();
        }).when(routes).resolve(any());
        try {
            assertEquals(201, request("POST", "/api/companies", company(), access).getStatus());
            assertEquals(401, request("POST", "/api/companies", company(), null).getStatus());
            User regular = seed(RoleEnum.USER);
            assertEquals(403, request("POST", "/api/users", registration("forbidden@example.test"), jwt.issueTokens(regular).access()).getStatus());
        } finally { doCallRealMethod().when(routes).resolve(any()); }
        assertEquals(0, limiter.activeRequests());
    }

    @Test void wholeChainCardinalityDegradesWithoutGrowthAndStoreLatencyIsMeasuredBeforeRecovery() throws Exception {
        properties.setMaxBuckets(1);
        try {
            assertEquals(201, request("POST", "/api/contact-message", contact("capacity@example.test"), null).getStatus());
            assertEquals(1, store.size());
            assertTrue(decisions("contact-email", "fail-open") > 0);
            assertEquals(0, limiter.activeRequests());
        } finally { properties.setMaxBuckets(10000); }
        double before = meters.find("crm.rate.limit.store.latency").timers().stream()
                .mapToDouble(timer -> timer.totalTime(TimeUnit.MILLISECONDS)).sum();
        doAnswer(call -> { Thread.sleep(5); return call.callRealMethod(); }).when(store).consume(anyString(), anyString());
        try { assertEquals(200, request("POST", "/api/auth/login", registration(admin.getEmail()), null).getStatus()); }
        finally { doCallRealMethod().when(store).consume(anyString(), anyString()); }
        double after = meters.find("crm.rate.limit.store.latency").timers().stream()
                .mapToDouble(timer -> timer.totalTime(TimeUnit.MILLISECONDS)).sum();
        assertTrue(after - before >= 5);
        properties.getPolicies().get("contact-email").setCapacity(1);
        limiter.checkEmail("contact-email", "capacity@example.test"); clearWork();
        assert429(request("POST", "/api/contact-message", contact("capacity@example.test"), null));
        verifyNoInteractions(contacts, transactions, mail);
        assertEquals(0, limiter.activeRequests());
    }

    @Test void commonLoggingDoesNotExposeSecuritySmtpBodiesOrExceptionsAndInternalTransportRetryChargesOnce() throws Exception {
        assertEquals("INFO", environment.getProperty("logging.level.org.springframework.security"));
        assertEquals("false", environment.getProperty("spring.mail.properties.mail.debug"));
        var root = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME);
        var logs = new ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent>();
        logs.start(); root.addAppender(logs);
        var debug = new ByteArrayOutputStream();
        String email = "privacy" + UUID.randomUUID().toString().substring(0, 8) + "@example.test";
        try (var smtp = new LoopbackSmtpFixture(true)) {
            var sender = smtp.sender(Boolean.parseBoolean(environment.getProperty("spring.mail.properties.mail.debug")), new PrintStream(debug));
            doAnswer(call -> {
                SimpleMailMessage message = call.getArgument(0);
                try { sender.send(message); } catch (MailException transientFixtureFailure) { sender.send(message); }
                return null;
            }).when(mail).send(any(SimpleMailMessage.class));
            double emailBefore = decisions("contact-email", "allow");
            double pairBefore = decisions("contact-pair", "allow");
            assertEquals(201, request("POST", "/api/contact-message", contact(email), null).getStatus());
            assertTrue(smtp.take().contains("private-fixture-body-token"));
            assertTrue(smtp.take().contains("private-fixture-body-token"));
            verify(mail).send(any(SimpleMailMessage.class));
            verify(contacts).saveAndFlush(any());
            assertEquals(emailBefore + 1, decisions("contact-email", "allow"));
            assertEquals(pairBefore + 1, decisions("contact-pair", "allow"));
            assertEquals(0, debug.size()); // Actual JavaMail session/wire, not a mock of logging.
            String privateFailure = email + " " + password + " " + access + " private-fixture-body-token";
            doThrow(new MailSendException(privateFailure)).when(mail).send(any(SimpleMailMessage.class));
            assertEquals(201, request("POST", "/api/auth/register", registration(email), null).getStatus());
            assertEquals(201, request("POST", "/api/contact-message", contact(email), null).getStatus());
            assertEquals(200, request("POST", "/api/auth/login", registration(admin.getEmail()), null).getStatus());
            assertEquals(401, request("GET", "/api/users", null, "private-invalid-token").getStatus());
            doThrow(new IllegalStateException(privateFailure)).when(companies).findAll(any(Pageable.class));
            assertEquals(500, request("GET", "/api/companies", null, access).getStatus());
            String captured = logs.list.stream().map(event -> event.getFormattedMessage() +
                    (event.getThrowableProxy() == null ? "" : ch.qos.logback.classic.spi.ThrowableProxyUtil.asString(event.getThrowableProxy())))
                    .collect(Collectors.joining("\n"));
            for (String value : new String[]{email, password, access, "private-invalid-token", "private-fixture-body-token"}) {
                assertFalse(captured.contains(value), "Private synthetic fixture value appeared in logs");
            }
            assertTrue(captured.contains("sin diagnóstico individual"));
        } finally { root.detachAppender(logs); logs.stop(); }
    }

    double decisions(String policy, String result) {
        return meters.find("crm.rate.limit.decisions").tag("policy", policy).tag("result", result).counters().stream().mapToDouble(c -> c.count()).sum();
    }

    User seed(RoleEnum role) {
        String id = UUID.randomUUID().toString().substring(0, 8);
        User user = new User(); user.setName("Fixture"); user.setLastname("Test"); user.setUsername("qa" + id);
        user.setEmail("qa" + id + "@example.test"); user.setPassword(passwords.encode(password));
        user.setEnabled(true); user.setEmailVerified(true); user.setRole(role);
        User saved = users.saveAndFlush(user);
        return users.findById(saved.getId()).orElseThrow();
    }
    void primeUser(String policy) {
        properties.getPolicies().get(policy).setCapacity(1);
        try { limiter.checkUser(policy, admin.getEmail()); } catch (RateLimitExceededException alreadyExhausted) { }
    }
    void clearWork() { clearInvocations(users, clients, companies, tasks, contacts, confirmations, passwords, jwt, transactions, mail); }
    MockHttpServletResponse request(String method, String path, Object body, String token) throws Exception {
        var request = MockMvcRequestBuilders.request(HttpMethod.valueOf(method), path);
        if (token != null) request.header("Authorization", "Bearer " + token);
        if (body != null) request.contentType("application/json").characterEncoding("UTF-8").content(json.writeValueAsString(body));
        return mvc.perform(request).andReturn().getResponse();
    }
    void assert429(MockHttpServletResponse response) throws Exception {
        assertEquals(429, response.getStatus()); assertTrue(Long.parseLong(response.getHeader("Retry-After")) > 0);
        var body = json.readTree(response.getContentAsString());
        assertEquals(4, body.size());
        assertEquals(429, body.get("status").asInt()); assertEquals("RATE_LIMIT_EXCEEDED", body.get("code").asText());
        assertEquals(new RateLimitExceededException(1).getMessage(), body.get("message").asText());
        assertEquals(0, body.get("errors").size());
        assertFalse(body.get("message").asText().contains("example.test"));
    }
    Map<String, Object> registration(String email) { return Map.of("name", "Fixture", "lastname", "Tester", "username", "qa" + UUID.randomUUID().toString().substring(0, 8), "email", email, "password", password); }
    Map<String, Object> contact(String email) { return Map.of("name", "Fixture", "email", email, "subject", "Synthetic subject", "message", "private-fixture-body-token"); }
    private static final AtomicInteger COMPANY_SEQUENCE = new AtomicInteger(10000000);
    Map<String, Object> company() { int number = COMPANY_SEQUENCE.incrementAndGet(); return Map.of("name", "Fixture", "cuit", "20-" + number + "-3", "email", "company" + number + "@example.test", "phone", "123456"); }
}
