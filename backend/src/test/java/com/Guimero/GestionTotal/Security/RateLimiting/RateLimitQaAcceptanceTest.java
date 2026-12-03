package com.Guimero.GestionTotal.Security.RateLimiting;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletOutputStream;
import jakarta.servlet.WriteListener;
import java.io.IOException;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

/** Independent QA cases: real limiter/filter decisions, not a JWT or database substitute. */
class RateLimitQaAcceptanceTest {
    private final RateLimitProperties properties = new RateLimitProperties();
    private final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    private final RateLimitService limiter = new RateLimitService(properties,
            new RateLimitBucketStore(properties, () -> 0), meters);
    private final ObjectMapper mapper = new ObjectMapper();
    private final RateLimitRouteResolver routes = new RateLimitRouteResolver();
    private final RateLimitFilter outer = new RateLimitFilter(properties, limiter, routes, mapper);
    private final AuthenticatedRateLimitFilter identity = new AuthenticatedRateLimitFilter(properties, limiter, routes, mapper);

    @AfterEach void clearIdentity() { SecurityContextHolder.clearContext(); meters.close(); }

    @Test void everyPublicAndAdminCreationRouteRejectsBeforeDownstream() throws Exception {
        String[][] operations = {
                {"auth/login", "auth-login"}, {"auth/register", "auth-register"},
                {"auth/refresh", "auth-refresh"}, {"auth/logout", "auth-logout"},
                {"auth/verify-email", "auth-verify"}, {"auth/resend-verification", "auth-resend"},
                {"contact-message", "contact"}, {"users", "admin-user-create"}
        };
        properties.getPolicies().values().forEach(policy -> policy.setEnabled(false));
        for (var operation : operations) {
            var policy = properties.getPolicies().get(operation[1] + "-ip");
            policy.setEnabled(true);
            policy.setCapacity(1);
            AtomicInteger downstream = new AtomicInteger();
            FilterChain work = (request, response) -> downstream.incrementAndGet();
            outer.doFilter(request("POST", operation[0]), new MockHttpServletResponse(), work);
            var limited = new MockHttpServletResponse();
            outer.doFilter(request("POST", operation[0]), limited, work);
            assertEquals(1, downstream.get(), operation[0]);
            assert429(limited);
            assertEquals(0, limiter.activeRequests());
            policy.setEnabled(false);
        }
    }

    @Test void identityRejectsSearchWriteDeleteAndAdminWithoutBusinessOrPermitLeak() throws Exception {
        properties.getPolicies().values().forEach(policy -> policy.setEnabled(false));
        for (String policyName : List.of("authenticated-search-user", "authenticated-write-user",
                "authenticated-delete-user", "admin-user-create-user")) {
            var policy = properties.getPolicies().get(policyName);
            policy.setEnabled(true);
            policy.setCapacity(1);
            policy.setWindow(Duration.ofSeconds(1));
        }
        for (String resource : List.of("clients", "companies", "tasks", "users")) {
            authenticate("qa-" + resource);
            for (String method : List.of("GET", "PUT", "DELETE")) {
                String path = resource + (method.equals("GET") ? "/search" : "/id");
                assertIdentityRejection(method, path);
            }
            var read = new MockHttpServletResponse();
            outer.doFilter(request("GET", resource + "/id"), read,
                    (req, res) -> identity.doFilter(req, res, (r, s) -> s.setContentType("business-reached")));
            assertEquals("business-reached", read.getContentType());
            assertEquals(200, read.getStatus());
        }
        authenticate("qa-admin");
        assertIdentityRejection("POST", "users");
        assertEquals(13, meters.find("crm.rate.limit.responses").counters().stream().mapToDouble(c -> c.count()).sum());
        assertTrue(meters.getMeters().stream().flatMap(m -> m.getId().getTags().stream())
                .noneMatch(tag -> tag.getValue().contains("qa-") || tag.getValue().contains("/id")));
    }

    @Test void publicEmailNamespacesStayIndependentAfterLoginIsExhausted() {
        for (String operation : List.of("auth-login", "auth-register", "auth-resend", "contact", "admin-user-create")) {
            properties.getPolicies().get(operation + "-email").setCapacity(1);
            limiter.checkEmail(operation + "-email", " Same@example.test ");
            assertThrows(RateLimitExceededException.class,
                    () -> limiter.checkEmail(operation + "-email", "same@EXAMPLE.TEST"));
        }
    }

    @Test void identityWriterFailureStillReturnsTheSingleOuterPermit() throws Exception {
        properties.getPolicies().values().forEach(policy -> policy.setEnabled(false));
        var policy = properties.getPolicies().get("authenticated-search-user");
        policy.setEnabled(true);
        policy.setCapacity(1);
        authenticate("qa-writer");
        outer.doFilter(request("GET", "clients"), new MockHttpServletResponse(),
                (req, res) -> identity.doFilter(req, res, (r, s) -> { }));
        var broken = new MockHttpServletResponse() {
            @Override public ServletOutputStream getOutputStream() {
                return new ServletOutputStream() {
                    @Override public void write(int value) throws IOException { throw new IOException("synthetic-output-failure"); }
                    @Override public boolean isReady() { return true; }
                    @Override public void setWriteListener(WriteListener listener) { }
                };
            }
        };
        assertThrows(IOException.class, () -> outer.doFilter(request("GET", "clients"), broken,
                (req, res) -> identity.doFilter(req, res, (r, s) -> fail("Rejected work cannot run"))));
        assertEquals(0, limiter.activeRequests());
        assertTrue(limiter.enter(RateLimitProperties.Mode.ENFORCE));
        limiter.leave();
        assertEquals(0, limiter.activeRequests());
    }

    private void assertIdentityRejection(String method, String path) throws Exception {
        AtomicInteger business = new AtomicInteger();
        FilterChain chain = (req, res) -> identity.doFilter(req, res, (r, s) -> business.incrementAndGet());
        outer.doFilter(request(method, path), new MockHttpServletResponse(), chain);
        var limited = new MockHttpServletResponse();
        outer.doFilter(request(method, path), limited, chain);
        assertEquals(1, business.get(), method + " " + path);
        assert429(limited);
        assertEquals(0, limiter.activeRequests());
    }

    private void assert429(MockHttpServletResponse response) throws Exception {
        assertEquals(429, response.getStatus());
        assertTrue(Long.parseLong(response.getHeader("Retry-After")) > 0);
        var body = mapper.readTree(response.getContentAsString());
        assertEquals(429, body.get("status").asInt());
        assertEquals("RATE_LIMIT_EXCEEDED", body.get("code").asText());
        assertEquals(0, body.get("errors").size());
        assertFalse(body.get("message").asText().contains("qa-"));
    }

    private void authenticate(String name) {
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                name, null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))));
    }

    private MockHttpServletRequest request(String method, String path) {
        var request = new MockHttpServletRequest(method, "/api/" + path);
        request.setRemoteAddr("192.0.2.170");
        return request;
    }
}
