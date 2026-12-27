package com.Guimero.GestionTotal;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.io.support.ResourcePropertySource;
import org.springframework.mock.env.MockEnvironment;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class QaBoundaryTest {
    @Test void rejectsExternalDatasourceBeforeAnyBeanCanConnect() {
        try (var context = new GenericApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("sentinel", Map.of(
                    "spring.datasource.url", "jdbc:mysql://127.0.0.1:1/sentinel", "spring.jpa.hibernate.ddl-auto", "create-drop")));
            var created = new AtomicBoolean();
            context.registerBean("sentinelDatasource", Object.class, () -> { created.set(true); return new Object(); });
            QaBoundary.install(context, "negative");
            assertThrows(IllegalStateException.class, context::refresh);
            assertFalse(created.get());
        }
    }
    @Test void admitsOnlyOwnH2AndDisablesMailDestination() {
        try (var context = new GenericApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("owned", Map.of(
                    "spring.datasource.url", "jdbc:h2:mem:gestiontotal-test;MODE=MySQL;DB_CLOSE_DELAY=-1", "spring.jpa.hibernate.ddl-auto", "create-drop")));
            QaBoundary.install(context, "default");
            context.refresh();
            assertEquals("0", context.getEnvironment().getProperty("spring.mail.port"));
        }
    }
    @Test void contextRegisteredBeforeRefreshAndFailureStillClosed() throws Exception {
        try (var context = new GenericApplicationContext()) {
            QaBoundary.install(context, "negative");
            assertTrue(QaBoundary.registeredContext(context));
            assertThrows(IllegalStateException.class, context::refresh);
            QaBoundary.closeOwnedContexts();
            assertFalse(QaBoundary.registeredContext(context));
        }
    }
    @Test void activeContextCannotBeCertifiedClosed() throws Exception {
        try (var context = new GenericApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("owned", Map.of(
                    "spring.datasource.url", "jdbc:h2:mem:gestiontotal-test;MODE=MySQL;DB_CLOSE_DELAY=-1", "spring.jpa.hibernate.ddl-auto", "create-drop")));
            QaBoundary.install(context, "default"); context.refresh();
            assertThrows(IllegalStateException.class, () -> QaBoundary.contextClosed(context));
        }
        QaBoundary.closeOwnedContexts();
    }
    @Test void runtimeAndEmptySessionDoNotOpenApp() {
        assertDoesNotThrow(QaBoundary::requireRuntime21);
        assertDoesNotThrow(QaBoundary::closeOwnedContexts);
        assertDoesNotThrow(QaBoundary::finishControl);
    }
    @Test void fixtureHoldCannotBeBypassed() {
        assertEquals("browser-validation", QaBoundary.FIXTURE_PHASE);
        assertFalse(QaBoundary.PROCESS_SAFETY_REVIEW_REQUIRED);
        assertDoesNotThrow(QaBoundary::requireFixtureEffectsActive);
        for (String layer : new String[]{"default", "negative", "process"}) assertDoesNotThrow(() -> QaBoundary.requireFixtureLayer(layer));
        for (String layer : new String[]{"browser-h2", "mysql-it", "all", "unknown"}) assertThrows(IllegalStateException.class, () -> QaBoundary.requireFixtureLayer(layer));
        assertThrows(IllegalStateException.class, () -> QaBoundary.mysql("unused"));
    }
    private MockEnvironment browserEnvironment() throws IOException {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("ddos-e2e");
        environment.getPropertySources().addLast(new ResourcePropertySource("classpath:/application-ddos-e2e.properties"));
        return environment;
    }
    @Test void browserH2AcceptsOnlyLocalLaunchSettings() throws IOException {
        var environment = browserEnvironment();
        assertDoesNotThrow(() -> QaBoundary.validateBrowserH2(environment));
        environment.setActiveProfiles("ddos-e2e", "other");
        assertThrows(IllegalStateException.class, () -> QaBoundary.validateBrowserH2(environment));
        for (var override : Map.of(
                "spring.datasource.url", "jdbc:h2:mem:gestiontotal-test;MODE=MySQL;DB_CLOSE_DELAY=-1",
                "server.address", "0.0.0.0",
                "server.port", "9090",
                "management.server.port", "9999",
                "security.cors.allowed-origin", "http://127.0.0.1:4201").entrySet()) {
            var changed = browserEnvironment().withProperty(override.getKey(), override.getValue());
            assertThrows(IllegalStateException.class, () -> QaBoundary.validateBrowserH2(changed));
        }
    }
    @Test void browserH2CannotRegisterAnUnboundContext() {
        try (var context = new GenericApplicationContext()) {
            assertThrows(IllegalStateException.class, () -> QaBoundary.install(context, "browser-h2"));
            assertFalse(QaBoundary.registeredContext(context));
        }
    }
    @Test void remoteDockerInputsRejectedBeforeContainerAndJdbc() {
        for (String endpoint : new String[]{"npipe:////remote/pipe/docker_engine", "tcp://sentinel.example:2375", "unix:///var/run/docker.sock?extra"}) {
            assertThrows(IllegalStateException.class, () -> QaBoundary.validateDockerEndpoint(endpoint));
        }
        assertDoesNotThrow(() -> QaBoundary.validateDockerEndpoint("npipe:////./pipe/docker_engine"));
    }
    @Test void hostPortSchemaIdDescriptorBoundBeforeJdbc() {
        String id = "a".repeat(64), url = "jdbc:mysql://localhost:54321/owned?useSSL=false&allowPublicKeyRetrieval=true";
        assertDoesNotThrow(() -> QaBoundary.validateMysqlDescriptor(url, "localhost", 54321, "owned", id, "localhost"));
        assertDoesNotThrow(() -> QaBoundary.validateMysqlDescriptor("jdbc:mysql://localhost:54321/owned", "localhost", 54321, "owned", id, "localhost"));
        assertThrows(IllegalStateException.class, () -> QaBoundary.validateMysqlDescriptor("jdbc:mysql://localhost:54321/owned?INIT=external", "localhost", 54321, "owned", id, "localhost"));
        assertThrows(IllegalStateException.class, () -> QaBoundary.validateMysqlDescriptor(url, "localhost", 3306, "owned", id, "localhost"));
        assertThrows(IllegalStateException.class, () -> QaBoundary.validateMysqlDescriptor(url, "localhost", 54321, "wrong", id, "localhost"));
        assertThrows(IllegalStateException.class, () -> QaBoundary.validateMysqlDescriptor(url, "localhost", 54321, "owned", id, "sentinel.example"));
        assertThrows(IllegalStateException.class, () -> QaBoundary.validateMysqlDescriptor(url, "localhost", 54321, "owned", null, "localhost"));
    }
}
