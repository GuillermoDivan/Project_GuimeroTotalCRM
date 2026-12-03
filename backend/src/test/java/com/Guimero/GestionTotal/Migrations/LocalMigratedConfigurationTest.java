package com.Guimero.GestionTotal.Migrations;

import java.util.List;
import java.util.Map;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.ConfigurableListableBeanFactory;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

/** Configuration/bean-boundary units only. No context refresh, DataSource, JDBC or MySQL execution. */
class LocalMigratedConfigurationTest {
    private static final Map<String, String> REQUIRED = Map.of(
            "spring.jpa.hibernate.ddl-auto", "validate", "spring.flyway.enabled", "true",
            "spring.sql.init.mode", "never", "spring.flyway.baseline-on-migrate", "false",
            "spring.flyway.create-schemas", "false", "spring.flyway.clean-disabled", "true",
            "spring.flyway.validate-on-migrate", "true", "spring.flyway.out-of-order", "false",
            "spring.flyway.locations", CheckedMysqlMigration.LOCATION);
    private MockEnvironment environment() {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("local-migrated");
        REQUIRED.forEach(environment::setProperty);
        environment.setProperty("spring.datasource.url", "jdbc:mysql://127.0.0.1:49152/crm054_guard");
        return environment;
    }
    private void reject(MockEnvironment environment, String code) {
        assertEquals("CRM_SCHEMA_CONFIG_" + code,
                assertThrows(IllegalStateException.class, () -> LocalMigratedConfiguration.validateEnvironment(environment)).getMessage());
    }
    @Test void onlyExplicitMigratedProfileAndValidateConfigurationAreAdmitted() {
        assertDoesNotThrow(() -> LocalMigratedConfiguration.validateEnvironment(environment()));
        for (String[] profiles : List.of(new String[0], new String[]{"default"}, new String[]{"local-migrated", "other"})) {
            var environment = environment(); environment.setActiveProfiles(profiles); reject(environment, "PROFILES");
        }
        REQUIRED.forEach((key, value) -> {
            var environment = environment(); environment.setProperty(key, "different"); reject(environment, "PROPERTY_" + key);
        });
        var deferred = environment().withProperty("spring.jpa.defer-datasource-initialization", "true");
        reject(deferred, "NO_DEFER");
        reject(environment().withProperty("spring.jpa.generate-ddl", "true"), "BOUND_GENERATE_DDL");
    }
    @Test void connectionAndFlywayOverridesCannotEscapeTheOwnedDestination() {
        for (String key : List.of("spring.flyway.url", "spring.flyway.user", "spring.flyway.password", "spring.flyway.target",
                "spring.flyway.schemas", "spring.flyway.default-schema", "spring.datasource.hikari.connection-init-sql",
                "spring.datasource.hikari.jdbc-url", "spring.datasource.hikari.data-source-class-name", "spring.datasource.jndi-name",
                "spring.flyway.init-sqls")) reject(environment().withProperty(key, "not-admitted"), "FORBIDDEN_OVERRIDE_" + key);
        // Hibernate map aliases are rejected at binding, before their literal-property guard.
        for (String key : List.of("hibernate.default_catalog", "hibernate.default_schema"))
            reject(environment().withProperty("spring.jpa.properties[" + key + "]", "other"), "BOUND_JPA_DESTINATION");
        for (String key : List.of("jakarta.persistence.schema-generation.database.action", "javax.persistence.schema-generation.database.action",
                "jakarta.persistence.schema-generation.scripts.action", "hibernate.hbm2ddl.import_files"))
            reject(environment().withProperty("spring.jpa.properties[" + key + "]", "create"), "BOUND_SCHEMA_ACTION");
        reject(environment().withProperty("spring.jpa.properties[hibernate.hbm2ddl.auto]", "update"), "EFFECTIVE_HIBERNATE_ACTION");
        reject(environment().withProperty("spring.jpa.properties.hibernate.hbm2ddl.auto", "validate"),
                "FORBIDDEN_OVERRIDE_spring.jpa.properties.hibernate.hbm2ddl.auto");
    }
    @Test void jdbcGrammarAdmitsOnlyLoopbackMysqlAndClosedQueryParameters() {
        for (String url : List.of("jdbc:mysql://localhost:49152/crm054_guard", "jdbc:mysql://127.0.0.1:49152/crm054_guard",
                "jdbc:mysql://127.0.0.1:49152/crm054_guard?useSSL=false&allowPublicKeyRetrieval=true&connectTimeout=5000&socketTimeout=10000"))
            assertDoesNotThrow(() -> LocalMigratedConfiguration.validateEnvironment(environment().withProperty("spring.datasource.url", url)));
        for (String url : List.of("jdbc:h2:mem:test", "jdbc:mysql://remote.invalid:3306/crm054_guard", "jdbc:mysql://127.0.0.1:49152/not-allowed",
                "jdbc:mysql://user@localhost:49152/crm054_guard", "jdbc:mysql://localhost:49152/crm054_guard#fragment"))
            reject(environment().withProperty("spring.datasource.url", url), "LOCAL_MYSQL_URL");
        for (String query : List.of("useSSL=false&useSSL=false", "allowLoadLocalInfile=true", "connectTimeout=1"))
            reject(environment().withProperty("spring.datasource.url", "jdbc:mysql://127.0.0.1:49152/crm054_guard?" + query), "URL_PARAMETERS");
        assertEquals("CRM_SCHEMA_URL", assertThrows(IllegalStateException.class,
                () -> LocalMigratedConfiguration.validateEnvironment(environment().withProperty("spring.datasource.url", "x"))).getMessage());
    }
    @Test void effectiveJpaActionsRejectAliasesAndPreserveValidationPrecedence() {
        assertDoesNotThrow(() -> LocalMigratedConfiguration.validateActions(Map.of(), false));
        for (boolean finalMap : List.of(false, true)) {
            assertDoesNotThrow(() -> LocalMigratedConfiguration.validateActions(Map.of("hibernate.hbm2ddl.auto", "validate", "hibernate.format_sql", "false"), finalMap));
            for (String action : List.of("none", "update", "create", "create-drop", ""))
                assertEquals("CRM_SCHEMA_CONFIG_EFFECTIVE_HIBERNATE_ACTION", assertThrows(IllegalStateException.class,
                        () -> LocalMigratedConfiguration.validateActions(Map.of("hibernate.hbm2ddl.auto", action), finalMap)).getMessage());
        }
        assertThrows(IllegalStateException.class, () -> LocalMigratedConfiguration.validateActions(Map.of(), true));
        var gate = LocalMigratedConfiguration.finalJpaActionGate();
        Object unrelated = new Object(); assertSame(unrelated, gate.postProcessBeforeInitialization(unrelated, "unrelated"));
        var factory = new LocalContainerEntityManagerFactoryBean(); factory.setJpaPropertyMap(Map.of("hibernate.hbm2ddl.auto", "validate"));
        assertSame(factory, gate.postProcessBeforeInitialization(factory, "entityManagerFactory"));
        var vendor = new HibernateJpaVendorAdapter(); vendor.setGenerateDdl(true); factory.setJpaVendorAdapter(vendor);
        assertSame(factory, gate.postProcessBeforeInitialization(factory, "entityManagerFactory")); // Explicit validate wins over vendor update.
        factory.setJpaPropertyMap(Map.of("hibernate.hbm2ddl.auto", "create"));
        assertThrows(IllegalStateException.class, () -> gate.postProcessBeforeInitialization(factory, "entityManagerFactory"));
    }
    @Test void beansApplyTheirGuardsWithoutOpeningResources() {
        var beans = mock(ConfigurableListableBeanFactory.class);
        assertDoesNotThrow(() -> LocalMigratedConfiguration.migrationEnvironmentGate(environment()).postProcessBeanFactory(beans));
        assertThrows(IllegalStateException.class, () -> LocalMigratedConfiguration.migrationEnvironmentGate(
                environment().withProperty("spring.flyway.enabled", "false")).postProcessBeanFactory(beans));
        verifyNoInteractions(beans);
        var configuration = Flyway.configure().ignoreMigrationPatterns("*:pending");
        var component = new LocalMigratedConfiguration(); component.strictMigrationPatterns().customize(configuration);
        assertEquals(0, configuration.getIgnoreMigrationPatterns().length);
        assertNotNull(component.checkedMysqlMigration());
    }
}
