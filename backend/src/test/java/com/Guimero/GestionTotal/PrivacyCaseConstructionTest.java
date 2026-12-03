package com.Guimero.GestionTotal;

import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.ServletRequestAttributes;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;

class PrivacyCaseConstructionTest {
    private record LoggerState(ch.qos.logback.classic.Level level, boolean additive,
            List<ch.qos.logback.core.Appender<ch.qos.logback.classic.spi.ILoggingEvent>> appenders,
            List<List<ch.qos.logback.core.filter.Filter<ch.qos.logback.classic.spi.ILoggingEvent>>> filters,
            List<Boolean> started) { }
    private java.io.PrintStream savedOut, savedErr;
    private org.springframework.security.core.context.SecurityContext savedSecurity;
    private org.springframework.web.context.request.RequestAttributes savedRequest;
    private boolean savedRequestInheritable;
    private Map<String, String> savedMdc;
    private ch.qos.logback.classic.LoggerContext loggerContext;
    private final Map<ch.qos.logback.classic.Logger, LoggerState> savedLoggers = new IdentityHashMap<>();
    private boolean stateCaptured;

    private static Object inheritedRequest() throws ReflectiveOperationException {
        var field = RequestContextHolder.class.getDeclaredField("inheritableRequestAttributesHolder");
        if (!field.trySetAccessible()) throw new IllegalStateException("TEST_REQUEST_MODE_UNAVAILABLE");
        return ((ThreadLocal<?>) field.get(null)).get();
    }
    private static int operationPatternCount() throws ReflectiveOperationException {
        var field = PrivacyCanaries.class.getDeclaredField("OPERATION_PATTERNS");
        if (!field.trySetAccessible()) throw new IllegalStateException("TEST_CANARY_COUNT_UNAVAILABLE");
        var patterns = (List<?>) field.get(null);
        synchronized (patterns) { return patterns.size(); }
    }
    @BeforeEach void rememberState() throws ReflectiveOperationException {
        savedOut = System.out; savedErr = System.err;
        savedSecurity = SecurityContextHolder.getContext();
        savedRequest = RequestContextHolder.getRequestAttributes(); savedMdc = MDC.getCopyOfContextMap();
        savedRequestInheritable = savedRequest != null && inheritedRequest() == savedRequest;
        loggerContext = (ch.qos.logback.classic.LoggerContext) LoggerFactory.getILoggerFactory();
        for (var logger : loggerContext.getLoggerList()) {
            var current = new ArrayList<ch.qos.logback.core.Appender<ch.qos.logback.classic.spi.ILoggingEvent>>();
            logger.iteratorForAppenders().forEachRemaining(current::add);
            savedLoggers.put(logger, new LoggerState(logger.getLevel(), logger.isAdditive(), current,
                    current.stream().map(ch.qos.logback.core.Appender::getCopyOfAttachedFiltersList).toList(),
                    current.stream().map(ch.qos.logback.core.Appender::isStarted).toList()));
        }
        stateCaptured = true;
    }
    @AfterEach void restoreState() {
        if (!stateCaptured) return; // BeforeEach has not mutated global state.
        boolean restored = true;
        try {
            var originals = java.util.Collections.newSetFromMap(
                    new IdentityHashMap<ch.qos.logback.core.Appender<ch.qos.logback.classic.spi.ILoggingEvent>, Boolean>());
            savedLoggers.values().forEach(state -> originals.addAll(state.appenders()));
            for (var logger : loggerContext.getLoggerList()) {
                var current = new ArrayList<ch.qos.logback.core.Appender<ch.qos.logback.classic.spi.ILoggingEvent>>();
                logger.iteratorForAppenders().forEachRemaining(current::add);
                for (var appender : current) { logger.detachAppender(appender); if (!originals.contains(appender)) appender.stop(); }
                var state = savedLoggers.get(logger);
                if (state != null) {
                    for (int i = 0; i < state.appenders().size(); i++) {
                        var appender = state.appenders().get(i); appender.clearAllFilters();
                        state.filters().get(i).forEach(appender::addFilter);
                        if (state.started().get(i) && !appender.isStarted()) appender.start();
                        if (!state.started().get(i) && appender.isStarted()) appender.stop();
                        logger.addAppender(appender);
                    }
                    logger.setLevel(state.level()); logger.setAdditive(state.additive());
                }
            }
        } catch (Throwable failure) { restored = false; }
        try { SecurityContextHolder.setContext(savedSecurity); } catch (Throwable failure) { restored = false; }
        try { RequestContextHolder.setRequestAttributes(savedRequest, savedRequestInheritable); } catch (Throwable failure) { restored = false; }
        try { if (savedMdc == null) MDC.clear(); else MDC.setContextMap(savedMdc); } catch (Throwable failure) { restored = false; }
        try { System.setOut(savedOut); } catch (Throwable failure) { restored = false; }
        try { System.setErr(savedErr); } catch (Throwable failure) { restored = false; }
        if (!restored) throw new IllegalStateException("TEST_CLEANUP_FAILED");
    }
    private static void restoreAppenders(ch.qos.logback.classic.Logger root,
            java.util.List<ch.qos.logback.core.Appender<ch.qos.logback.classic.spi.ILoggingEvent>> originals) {
        var current = new ArrayList<ch.qos.logback.core.Appender<ch.qos.logback.classic.spi.ILoggingEvent>>();
        root.iteratorForAppenders().forEachRemaining(current::add);
        for (var appender : current) {
            root.detachAppender(appender);
            if (!originals.contains(appender)) appender.stop();
        }
        originals.forEach(root::addAppender);
    }
    @Test void failedRegistrationRestoresAcquiredResourcesAndAllowsNextCase() {
        var previousOut = System.out;
        var previousErr = System.err;
        var previousSecurity = SecurityContextHolder.getContext();
        var previousRequest = RequestContextHolder.getRequestAttributes();
        var previousMdc = MDC.getCopyOfContextMap();
        var root = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME);
        var appenders = new ArrayList<ch.qos.logback.core.Appender<ch.qos.logback.classic.spi.ILoggingEvent>>();
        root.iteratorForAppenders().forEachRemaining(appenders::add);
        try {
            try (var construction = Mockito.mockConstruction(PrivacyCanaries.class, (mock, context) ->
                    doThrow(new IllegalStateException("synthetic-registration-failure")).when(mock).register(any(), any()))) {
                var failure = assertThrows(IllegalStateException.class, PrivacyCase::new);
                assertEquals("synthetic-registration-failure", failure.getMessage());
            }
            assertSame(previousOut, System.out);
            assertSame(previousErr, System.err);
            assertSame(previousSecurity, SecurityContextHolder.getContext());
            assertSame(previousRequest, RequestContextHolder.getRequestAttributes());
            assertEquals(previousMdc, MDC.getCopyOfContextMap());
            var restored = new ArrayList<ch.qos.logback.core.Appender<ch.qos.logback.classic.spi.ILoggingEvent>>();
            root.iteratorForAppenders().forEachRemaining(restored::add);
            assertEquals(appenders, restored);
            try (var next = new PrivacyCase()) {
                System.out.print("benign-after-constructor-failure");
            }
        } finally {
            System.setOut(previousOut);
            System.setErr(previousErr);
            SecurityContextHolder.setContext(previousSecurity);
            if (previousMdc == null) MDC.clear(); else MDC.setContextMap(previousMdc);
            restoreAppenders(root, appenders);
        }
    }

    @Test void failedMockSessionAcquisitionRestoresStreamsAndLogger() {
        var previousOut = System.out;
        var previousErr = System.err;
        var root = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME);
        var appenders = new ArrayList<ch.qos.logback.core.Appender<ch.qos.logback.classic.spi.ILoggingEvent>>();
        root.iteratorForAppenders().forEachRemaining(appenders::add);
        var session = Mockito.mockitoSession().startMocking();
        try {
            assertThrows(org.mockito.exceptions.misusing.UnfinishedMockingSessionException.class, PrivacyCase::new);
            assertSame(previousOut, System.out);
            assertSame(previousErr, System.err);
            var restored = new ArrayList<ch.qos.logback.core.Appender<ch.qos.logback.classic.spi.ILoggingEvent>>();
            root.iteratorForAppenders().forEachRemaining(restored::add);
            assertEquals(appenders, restored);
        } finally {
            session.finishMocking();
            System.setOut(previousOut);
            System.setErr(previousErr);
            restoreAppenders(root, appenders);
        }
        try (var next = new PrivacyCase()) { System.out.print("benign-after-partial-setup"); }
    }

    @Test void hiddenLogCleanupFailureIsSanitizedAndDetected() {
        var previousOut = System.out;
        var previousErr = System.err;
        var previousSecurity = SecurityContextHolder.getContext();
        var previousRequest = RequestContextHolder.getRequestAttributes();
        var previousMdc = MDC.getCopyOfContextMap();
        var root = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME);
        var appenders = new ArrayList<ch.qos.logback.core.Appender<ch.qos.logback.classic.spi.ILoggingEvent>>();
        root.iteratorForAppenders().forEachRemaining(appenders::add);
        var alien = new ch.qos.logback.core.AppenderBase<ch.qos.logback.classic.spi.ILoggingEvent>() {
            @Override protected void append(ch.qos.logback.classic.spi.ILoggingEvent event) { }
        };
        alien.start();
        try {
            try (var construction = Mockito.mockConstruction(PrivacyCanaries.class, (mock, context) ->
                    Mockito.doAnswer(invocation -> { root.addAppender(alien); throw new IllegalStateException("private-setup-detail"); })
                            .when(mock).register(any(), any()))) {
                var failure = assertThrows(IllegalStateException.class, PrivacyCase::new);
                assertEquals("PRIVACY_CASE_SETUP_CLEANUP_FAILED", failure.getMessage());
                assertNotNull(failure.getCause());
                assertEquals("PRIVACY_CASE_SETUP_FAILED", failure.getCause().getMessage());
            }
        } finally {
            System.setOut(previousOut); System.setErr(previousErr);
            SecurityContextHolder.setContext(previousSecurity);
            if (previousMdc == null) MDC.clear(); else MDC.setContextMap(previousMdc);
            restoreAppenders(root, appenders);
            alien.stop();
        }
        try (var next = new PrivacyCase()) { System.out.print("benign-after-detected-cleanup-failure"); }
    }

    @Test void failedConstructionRestoresInheritableRequest() throws Exception {
        var previousRequest = RequestContextHolder.getRequestAttributes();
        var previousOut = System.out;
        var previousErr = System.err;
        var attributes = new ServletRequestAttributes(new MockHttpServletRequest());
        try {
            RequestContextHolder.setRequestAttributes(attributes, true);
            try (var construction = Mockito.mockConstruction(PrivacyCanaries.class, (mock, context) ->
                    doThrow(new IllegalStateException("synthetic-registration-failure")).when(mock).register(any(), any()))) {
                assertThrows(IllegalStateException.class, PrivacyCase::new);
            }
            assertSame(attributes, inheritedRequest());
        } finally {
            System.setOut(previousOut); System.setErr(previousErr);
            RequestContextHolder.setRequestAttributes(previousRequest, savedRequestInheritable);
        }
    }

    @Test void successfulCaseRestoresInheritableRequestWithoutChildThread() throws Exception {
        var attributes = new ServletRequestAttributes(new MockHttpServletRequest());
        RequestContextHolder.setRequestAttributes(attributes, true);
        try (var current = new PrivacyCase()) { System.out.print("benign-inheritable-request"); }
        assertSame(attributes, RequestContextHolder.getRequestAttributes());
        assertSame(attributes, inheritedRequest());
    }

    @Test void failedSecurityRestorationStillRestoresRequestAndMdc() throws Exception {
        var originalSecurity = SecurityContextHolder.getContext();
        var attributes = new ServletRequestAttributes(new MockHttpServletRequest());
        RequestContextHolder.setRequestAttributes(attributes, true);
        MDC.put("privacy-test", "original");
        var current = new PrivacyCase();
        try {
            MDC.put("privacy-test", "changed");
            try (var security = Mockito.mockStatic(SecurityContextHolder.class, Mockito.CALLS_REAL_METHODS)) {
                security.when(() -> SecurityContextHolder.setContext(originalSecurity))
                        .thenThrow(new IllegalStateException("private-restore-detail"));
                var failure = assertThrows(PrivacyCase.Rejection.class, current::close);
                assertEquals(PrivacyCase.Code.CLEANUP, failure.code);
                assertSame(attributes, RequestContextHolder.getRequestAttributes());
                assertSame(attributes, inheritedRequest());
                assertEquals("original", MDC.get("privacy-test"));
            }
        } finally {
            current.close();
        }
    }

    @Test void failedLaterRegistrationsRetainPreviouslyRegisteredPatterns() throws Exception {
        for (int failAt = 2; failAt <= 4; failAt++) {
            var real = new PrivacyCanaries();
            var calls = new java.util.concurrent.atomic.AtomicInteger();
            int failureIndex = failAt;
            int before = operationPatternCount();
            try (var construction = Mockito.mockConstruction(PrivacyCanaries.class, (mock, context) ->
                    Mockito.doAnswer(invocation -> {
                        if (calls.incrementAndGet() == failureIndex) throw new IllegalStateException("synthetic-registration-failure");
                        real.register(invocation.getArgument(0), invocation.getArgument(1));
                        return null;
                    }).when(mock).register(any(), any()))) {
                var failure = assertThrows(IllegalStateException.class, PrivacyCase::new);
                assertEquals("synthetic-registration-failure", failure.getMessage());
            }
            assertEquals(failAt, calls.get());
            org.junit.jupiter.api.Assertions.assertTrue(operationPatternCount() >= before + failAt - 1);
            try (var next = new PrivacyCase()) { System.out.print("benign-after-later-registration-failure"); }
        }
    }
}
