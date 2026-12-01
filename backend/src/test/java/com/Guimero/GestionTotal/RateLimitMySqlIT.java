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

/** Opt-in: clean verify -Pmysql-it; never disabled without Docker. */
@Testcontainers
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
public class RateLimitMySqlIT extends RateLimitIntegrationTest {
    @Container static final MySQLContainer<?> MYSQL = QaBoundary.mysql("gestiontotal_ddos_qa");
    @DynamicPropertySource static void datasource(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> QaBoundary.mysqlUrl(MYSQL));
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
    }

    @AfterAll
    static void closeOwnedContextBeforeContainer() {
        // JUnit lifecycle method runs before Testcontainers' afterAll stops the owned database.
        // Invalidate the shared Spring cache as well as closing JPA/Hikari before class listeners run.
        var testContext = new TestContextManager(RateLimitMySqlIT.class).getTestContext();
        var context = (ConfigurableApplicationContext) testContext.getApplicationContext();
        testContext.markApplicationContextDirty(DirtiesContext.HierarchyMode.CURRENT_LEVEL);
        QaBoundary.contextClosed(context);
        QaBoundary.containerPoolsClosed(MYSQL.getContainerId());
    }
}
