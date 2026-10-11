package com.Guimero.GestionTotal;

import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Explicit command: mvnw.cmd test "-Dtest=RateLimitMySqlIT"; no disabled-without-Docker PASS. */
@Testcontainers
@org.springframework.test.annotation.DirtiesContext(classMode = org.springframework.test.annotation.DirtiesContext.ClassMode.AFTER_CLASS)
public class RateLimitMySqlIT extends RateLimitIntegrationTest {
    @Container static final MySQLContainer<?> MYSQL = new MySQLContainer<>("mysql:8.0.36")
            .withDatabaseName("gestiontotal_ddos_qa").withUsername("ddos_qa").withPassword("synthetic-ddos-qa-password");
    @DynamicPropertySource static void datasource(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", MYSQL::getJdbcUrl);
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
    }

    @org.junit.jupiter.api.AfterAll
    static void closeOwnedContextBeforeContainer() {
        // JUnit lifecycle method runs before Testcontainers' afterAll stops the owned database.
        // Invalidate the shared Spring cache as well as closing JPA/Hikari before class listeners run.
        new org.springframework.test.context.TestContextManager(RateLimitMySqlIT.class).getTestContext()
                .markApplicationContextDirty(org.springframework.test.annotation.DirtiesContext.HierarchyMode.CURRENT_LEVEL);
    }
}
