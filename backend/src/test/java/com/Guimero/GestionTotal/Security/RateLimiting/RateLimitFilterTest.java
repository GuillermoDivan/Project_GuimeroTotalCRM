package com.Guimero.GestionTotal.Security.RateLimiting;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.ServletException;
import java.io.IOException;
import java.util.ArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

class RateLimitFilterTest {
    private final RateLimitProperties properties = new RateLimitProperties();
    private final RateLimitService service = new RateLimitService(properties, new RateLimitBucketStore(properties),
            new io.micrometer.core.instrument.simple.SimpleMeterRegistry());
    private final RateLimitFilter filter = new RateLimitFilter(properties, service, new RateLimitRouteResolver(), new ObjectMapper());

    @Test void hundredHeldRequestsReject101AndReleaseExactlyOnce() throws Exception {
        properties.getPolicies().values().forEach(policy -> policy.setEnabled(false));
        var entered = new CountDownLatch(100);
        var release = new CountDownLatch(1);
        var tasks = new ArrayList<Future<?>>();
        try (var pool = Executors.newFixedThreadPool(100)) {
            try {
                for (int i = 0; i < 100; i++) tasks.add(pool.submit(() -> {
                    try {
                        filter.doFilter(request(), new MockHttpServletResponse(), (req, res) -> {
                            entered.countDown();
                            try { if (!release.await(10, TimeUnit.SECONDS)) throw new AssertionError("No release"); }
                            catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new AssertionError(e); }
                        });
                    } catch (Exception e) { throw new AssertionError(e); }
                }));
                assertTrue(entered.await(10, TimeUnit.SECONDS));
                var response = new MockHttpServletResponse();
                filter.doFilter(request(), response, (req, res) -> fail("101 cannot execute business work"));
                assertEquals(429, response.getStatus());
                assertEquals("1", response.getHeader("Retry-After"));
                assertEquals("RATE_LIMIT_EXCEEDED", new ObjectMapper().readTree(response.getContentAsString()).get("code").asText());
                assertEquals(100, service.activeRequests());
            } finally { release.countDown(); }
            for (var task : tasks) task.get(10, TimeUnit.SECONDS);
        }
        assertEquals(0, service.activeRequests());
    }

    @Test void downstreamExceptionsAreNotSwallowedAndPermitsAreReturned() {
        for (Exception failure : new Exception[]{new IOException("io"), new ServletException("servlet"), new IllegalStateException("business")}) {
            assertThrows(failure.getClass(), () -> filter.doFilter(request(), new MockHttpServletResponse(), (req, res) -> {
                if (failure instanceof IOException e) throw e;
                if (failure instanceof ServletException e) throw e;
                throw (RuntimeException) failure;
            }));
            assertEquals(0, service.activeRequests());
        }
    }

    @Test void earlyRejectReturnsPermitAndDoesNotEnterEndpoint() throws Exception {
        properties.getPolicies().get("auth-login-ip").setCapacity(1);
        filter.doFilter(request(), new MockHttpServletResponse(), (req, res) -> { });
        var response = new MockHttpServletResponse();
        filter.doFilter(request(), response, (req, res) -> fail("Rejected before endpoint"));
        assertEquals(429, response.getStatus());
        assertEquals(0, service.activeRequests());
    }

    @Test void methodsQueryTrailingSlashAndIndividualReadsResolveIndependently() {
        var resolver = new RateLimitRouteResolver();
        for (String resource : new String[]{"clients", "companies", "tasks", "users"}) {
            var request = new MockHttpServletRequest("GET", "/api/" + resource + "/search/");
            request.setQueryString("query=not-a-label");
            assertEquals("authenticated-search-user", resolver.resolve(request).userPolicy());
            request.setRequestURI("/api/" + resource + "/id");
            assertNull(resolver.resolve(request).userPolicy());
            request.setMethod("PUT");
            assertEquals("authenticated-write-user", resolver.resolve(request).userPolicy());
            request.setMethod("DELETE");
            assertEquals("authenticated-delete-user", resolver.resolve(request).userPolicy());
        }
        assertEquals("admin-user-create-user", resolver.resolve(new MockHttpServletRequest("POST", "/api/users/")).userPolicy());
    }

    @Test void earlyFilterUsesItsOwnPeerEvenWithoutOrWithAnUnrelatedRequestContext() throws Exception {
        properties.getPolicies().get("auth-login-ip").setCapacity(1);
        var unrelated = request();
        unrelated.setRemoteAddr("203.0.113.1");
        RequestContextHolder.setRequestAttributes(
                new ServletRequestAttributes(unrelated));
        try {
            for (String peer : new String[]{"192.0.2.1", "192.0.2.2"}) {
                var request = request();
                request.setRemoteAddr(peer);
                request.addHeader("X-Forwarded-For", "203.0.113.1");
                var first = new MockHttpServletResponse();
                filter.doFilter(request, first, (req, res) -> { });
                assertEquals(200, first.getStatus());
                var repeated = new MockHttpServletResponse();
                filter.doFilter(request, repeated, (req, res) -> fail("Same peer is exhausted"));
                assertEquals(429, repeated.getStatus());
            }
        } finally { RequestContextHolder.resetRequestAttributes(); }
    }

    private MockHttpServletRequest request() { return new MockHttpServletRequest("POST", "/api/auth/login"); }
}
