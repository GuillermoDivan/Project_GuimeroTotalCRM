package com.Guimero.GestionTotal;

import org.junit.jupiter.api.AfterAll;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.TestContextManager;

import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Same full-chain tests on an owned real MySQL container when the daemon is available. Never auto-skipped. */
@Testcontainers
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class RateLimitHttpMySqlIT extends RateLimitHttpAcceptanceTest {
    @Container static final MySQLContainer<?> MYSQL = QaBoundary.mysql("gestiontotal_http_ddos_qa");
    @DynamicPropertySource static void datasource(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> QaBoundary.mysqlUrl(MYSQL));
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
    }

    @AfterAll
    static void closeOwnedContextBeforeContainer() {
        // Close JPA/Hikari while this class's container still exists; never wait at JVM shutdown.
        // Remove the closed context from Spring's cache before its afterTestClass listeners run.
        var testContext = new TestContextManager(RateLimitHttpMySqlIT.class).getTestContext();
        var context = (ConfigurableApplicationContext) testContext.getApplicationContext();
        testContext.markApplicationContextDirty(DirtiesContext.HierarchyMode.CURRENT_LEVEL);
        QaBoundary.contextClosed(context);
        QaBoundary.containerPoolsClosed(MYSQL.getContainerId());
    }
}
