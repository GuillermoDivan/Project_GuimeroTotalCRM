package com.Guimero.GestionTotal.Security.RateLimiting;

import com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler;
import com.Guimero.GestionTotal.PrivacyCase;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import static com.Guimero.GestionTotal.PrivacyCase.expect;
import static com.Guimero.GestionTotal.PrivacyCase.require;
import static org.mockito.Mockito.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

public class RateLimitPrivacyTest {
    private PrivacyCase c;
    @BeforeEach void setup() { c = new PrivacyCase(); }
    @AfterEach void cleanup() { if (c != null) c.close(); }
    @Test void a17ServiceAndDegradedStore() throws Exception {
        var properties = new RateLimitProperties(); var store = mock(RateLimitBucketStore.class);
        var meters = new SimpleMeterRegistry();
        try {
            var service = new RateLimitService(properties, store, meters);
            when(store.consume(eq("auth-login-email"), anyString())).thenReturn(new RateLimitBucketStore.Decision(false, 3, false));
            var failure = expect(RateLimitExceededException.class, () -> service.checkEmail("auth-login-email", c.email));
            var response = new GlobalExceptionHandler().handleRateLimit(failure);
            require(response.getStatusCode().value() == 429 && "3".equals(response.getHeaders().getFirst("Retry-After"))); c.diagnostic(response.getBody());
            when(store.consume(eq("auth-login-email"), anyString())).thenThrow(new IllegalStateException(c.password));
            service.checkEmail("auth-login-email", c.email);
            when(store.consume(eq("auth-login-email"), anyString())).thenReturn(new RateLimitBucketStore.Decision(true, 0, true));
            service.checkEmail("auth-login-email", c.email);
            for (var meter : meters.getMeters()) c.diagnosticText(meter.getId().toString());
        } finally { meters.close(); }
    }
    @Test void a18FiltersRejectAndFailOpen() throws Exception {
        var properties = new RateLimitProperties(); var service = mock(RateLimitService.class); var routes = new RateLimitRouteResolver();
        var mapper = new ObjectMapper(); var request = new MockHttpServletRequest("POST", "/api/users"); request.setRemoteAddr("127.0.0.1");
        request.addHeader("Authorization", c.password); request.setContent(c.body.getBytes(StandardCharsets.UTF_8));
        when(service.modeFor("application")).thenReturn(RateLimitProperties.Mode.ENFORCE); when(service.enter(RateLimitProperties.Mode.ENFORCE)).thenReturn(false);
        var calls = new AtomicInteger(); var pre = new MockHttpServletResponse();
        new RateLimitFilter(properties, service, routes, mapper).doFilter(request, pre, (req, res) -> calls.incrementAndGet());
        require(pre.getStatus() == 429 && "1".equals(pre.getHeader("Retry-After")) && calls.get() == 0); c.diagnosticText(pre.getContentAsString());
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(c.email, null, List.of()));
        doThrow(new RateLimitExceededException(2)).when(service).checkUser("admin-user-create-user", c.email);
        var authenticated = new MockHttpServletResponse();
        new AuthenticatedRateLimitFilter(properties, service, routes, mapper).doFilter(request, authenticated, (req, res) -> calls.incrementAndGet());
        require(authenticated.getStatus() == 429 && "2".equals(authenticated.getHeader("Retry-After")) && calls.get() == 0); c.diagnosticText(authenticated.getContentAsString());
        doThrow(new IllegalStateException(c.body)).when(service).checkUser("admin-user-create-user", c.email);
        new AuthenticatedRateLimitFilter(properties, service, routes, mapper).doFilter(request, new MockHttpServletResponse(), (req, res) -> calls.incrementAndGet());
        require(calls.get() == 1); verify(service).degraded("application", "identity-evaluation");
        when(service.modeFor("application")).thenThrow(new IllegalStateException(c.email));
        new RateLimitFilter(properties, service, routes, mapper).doFilter(request, new MockHttpServletResponse(), (req, res) -> calls.incrementAndGet());
        require(calls.get() == 2); verify(service).degraded("admin-user-create", "evaluation");
    }
}
