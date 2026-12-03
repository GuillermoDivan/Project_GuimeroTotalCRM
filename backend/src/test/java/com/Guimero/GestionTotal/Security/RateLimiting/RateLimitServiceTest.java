package com.Guimero.GestionTotal.Security.RateLimiting;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class RateLimitServiceTest {
    private final RateLimitProperties properties = new RateLimitProperties();
    private final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    private final RateLimitBucketStore store = new RateLimitBucketStore(properties, () -> 0);
    private final RateLimitService service = new RateLimitService(properties, store, meters);

    @Test void normalizationIsCanonicalAndDoesNotUseProviderRulesOrDns() {
        assertEquals("usuario@ejemplo.test", RateLimitService.normalizeEmail(" Usuario@Ejemplo.test "));
        assertEquals(RateLimitService.normalizeEmail("É@EXAMPLE.TEST"), RateLimitService.normalizeEmail("E\u0301@example.test"));
        assertNotEquals(RateLimitService.normalizeEmail("u.ser@example.test"), RateLimitService.normalizeEmail("user@example.test"));
        assertNotEquals(RateLimitService.normalizeEmail("user+tag@example.test"), RateLimitService.normalizeEmail("user@example.test"));
        assertEquals(RateLimitService.normalizeIp("2001:db8::1"), RateLimitService.normalizeIp("2001:0db8:0:0:0:0:0:1"));
        assertEquals("127.0.0.1", RateLimitService.normalizeIp("127.0.0.1"));
        assertEquals("unknown", RateLimitService.normalizeIp("not-a-numeric-host.test"));
    }

    @Test void emailAcrossIpsAndSharedIpBudgetsAreIndependentAndForwardingIsIgnored() {
        properties.getPolicies().get("auth-login-email").setCapacity(1);
        properties.getPolicies().get("auth-login-ip").setCapacity(1);
        try {
            peer("192.0.2.1", "198.51.100.1");
            service.checkEmail("auth-login-email", " User@example.test ");
            service.checkIp("auth-login-ip");
            peer("192.0.2.1", "198.51.100.2");
            assertThrows(RateLimitExceededException.class, () -> service.checkIp("auth-login-ip"));
            service.checkEmail("auth-login-email", "other@example.test");
            peer("192.0.2.2", "198.51.100.1");
            service.checkIp("auth-login-ip");
            assertThrows(RateLimitExceededException.class, () -> service.checkEmail("auth-login-email", "user@EXAMPLE.test"));
            service.checkEmail("auth-register-email", "user@example.test");
            service.checkEmail("admin-user-create-email", "user@example.test");
        } finally { RequestContextHolder.resetRequestAttributes(); }
    }

    @Test void observeConsumesEveryDimensionWithoutRejectAndModesHaveExplicitPrecedence() {
        properties.setMode(RateLimitProperties.Mode.OBSERVE);
        properties.getPolicies().get("auth-login-email").setCapacity(1);
        service.checkEmail("auth-login-email", "x");
        service.checkEmail("auth-login-email", "x");
        assertEquals(1, meters.get("crm.rate.limit.decisions").tag("result", "would-reject").counter().count());
        properties.getOperations().put("auth-login", RateLimitProperties.Mode.ENFORCE);
        assertDoesNotThrow(() -> service.checkEmail("auth-login-email", "x"));
        properties.setMode(RateLimitProperties.Mode.ENFORCE);
        assertThrows(RateLimitExceededException.class, () -> service.checkEmail("auth-login-email", "x"));
        properties.setMode(RateLimitProperties.Mode.DISABLED);
        assertDoesNotThrow(() -> service.checkEmail("auth-login-email", "x"));
    }

    @Test void failuresAndCapacityAreFailOpenAndRecoveryCanReject() {
        var faulty = mock(RateLimitBucketStore.class);
        var limiter = new RateLimitService(properties, faulty, meters);
        when(faulty.consume(anyString(), anyString())).thenThrow(new IllegalStateException("PRIVATE_SYNTHETIC_TOKEN"));
        for (String policy : new String[]{"auth-login-email", "auth-register-email", "contact-email", "authenticated-write-user"}) {
            assertDoesNotThrow(() -> limiter.checkUser(policy, "identity"));
        }
        assertEquals(4, meters.find("crm.rate.limit.store.errors").counters().stream().mapToDouble(c -> c.count()).sum());
        doReturn(new RateLimitBucketStore.Decision(false, 2, false)).when(faulty).consume(anyString(), anyString());
        assertThrows(RateLimitExceededException.class, () -> limiter.checkToken("auth-refresh-token", "token"));
        properties.setMaxBuckets(1);
        service.checkToken("auth-refresh-token", "one");
        assertDoesNotThrow(() -> service.checkToken("auth-refresh-token", "two"));
        assertEquals(1, meters.get("crm.rate.limit.decisions").tag("result", "fail-open").tag("policy", "auth-refresh-token").counter().count());
        assertTrue(meters.getMeters().stream().flatMap(m -> m.getId().getTags().stream()).noneMatch(t -> t.getValue().contains("identity")));
    }

    @Test void concurrency100AndObservationCountActualWork() {
        for (int i = 0; i < 100; i++) assertTrue(service.enter(RateLimitProperties.Mode.ENFORCE));
        assertFalse(service.enter(RateLimitProperties.Mode.ENFORCE));
        assertTrue(service.enter(RateLimitProperties.Mode.OBSERVE));
        assertEquals(101, service.activeRequests());
        service.leave();
        for (int i = 0; i < 100; i++) service.leave();
        assertEquals(0, service.activeRequests());
        assertTrue(service.enter(RateLimitProperties.Mode.ENFORCE));
        service.leave();
    }

    @Test void slowStoreIsMeasuredAndAggregatedAlertsCannotLeakExceptionContent() {
        var faulty = mock(RateLimitBucketStore.class);
        var limiter = new RateLimitService(properties, faulty, meters);
        var logger = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(RateLimitService.class);
        var logs = new ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent>();
        logs.start();
        logger.addAppender(logs);
        try {
            doAnswer(invocation -> { Thread.sleep(5); throw new IllegalStateException("PRIVATE_SYNTHETIC_TOKEN_EMAIL_BODY"); })
                    .when(faulty).consume(anyString(), anyString());
            for (int i = 0; i < 10; i++) limiter.checkEmail("contact-email", "synthetic@example.test");
            assertTrue(meters.get("crm.rate.limit.store.latency").timer().totalTime(TimeUnit.MILLISECONDS) >= 50);
            assertEquals(1, logs.list.size());
            assertFalse(logs.list.getFirst().getFormattedMessage().contains("PRIVATE_SYNTHETIC"));
            assertNull(logs.list.getFirst().getThrowableProxy());
        } finally { logger.detachAppender(logs); logs.stop(); }
    }

    private void peer(String ip, String forwarded) {
        var request = new MockHttpServletRequest();
        request.setRemoteAddr(ip);
        request.addHeader("X-Forwarded-For", forwarded);
        request.addHeader("Forwarded", "for=" + forwarded);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
    }
}
