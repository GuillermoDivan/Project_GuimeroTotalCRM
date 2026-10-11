package com.Guimero.GestionTotal;

import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Same full-chain tests on an owned real MySQL container when the daemon is available. Never auto-skipped. */
@Testcontainers
@org.springframework.test.annotation.DirtiesContext(classMode = org.springframework.test.annotation.DirtiesContext.ClassMode.AFTER_CLASS)
class RateLimitHttpMySqlIT extends RateLimitHttpAcceptanceTest {
    @Container static final MySQLContainer<?> MYSQL = new MySQLContainer<>("mysql:8.0.36")
            .withDatabaseName("gestiontotal_http_ddos_qa").withUsername("ddos_qa").withPassword("synthetic-ddos-qa-password");
    @DynamicPropertySource static void datasource(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", MYSQL::getJdbcUrl);
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
    }

    @org.junit.jupiter.api.AfterAll
    static void closeOwnedContextBeforeContainer() {
        // Close JPA/Hikari while this class's container still exists; never wait at JVM shutdown.
        // Remove the closed context from Spring's cache before its afterTestClass listeners run.
        new org.springframework.test.context.TestContextManager(RateLimitHttpMySqlIT.class).getTestContext()
                .markApplicationContextDirty(org.springframework.test.annotation.DirtiesContext.HierarchyMode.CURRENT_LEVEL);
    }
}
