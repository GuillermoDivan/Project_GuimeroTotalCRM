package com.Guimero.GestionTotal.Migrations;

import java.net.URI;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.config.BeanFactoryPostProcessor;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.autoconfigure.flyway.FlywayConfigurationCustomizer;
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationStrategy;
import org.springframework.boot.autoconfigure.orm.jpa.JpaProperties;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;

@Configuration(proxyBeanMethods = false)
@Profile("local-migrated")
public class LocalMigratedConfiguration {
    @Bean static BeanFactoryPostProcessor migrationEnvironmentGate(Environment environment) {
        // Executed before DataSource, Flyway initializer and EntityManagerFactory beans.
        return factory -> validateEnvironment(environment);
    }
    public static void validateEnvironment(Environment env) {
        require(Runtime.version().feature() == 21, "JAVA21");
        require(Set.of(env.getActiveProfiles()).equals(Set.of("local-migrated")), "PROFILES");
        Map<String, String> required = Map.of(
                "spring.jpa.hibernate.ddl-auto", "validate", "spring.flyway.enabled", "true",
                "spring.sql.init.mode", "never", "spring.flyway.baseline-on-migrate", "false",
                "spring.flyway.create-schemas", "false", "spring.flyway.clean-disabled", "true",
                "spring.flyway.validate-on-migrate", "true", "spring.flyway.out-of-order", "false",
                "spring.flyway.locations", CheckedMysqlMigration.LOCATION);
        required.forEach((key, value) -> require(value.equals(env.getProperty(key)), "PROPERTY_" + key));
        require(!env.getProperty("spring.jpa.defer-datasource-initialization", Boolean.class, false), "NO_DEFER");
        JpaProperties bound = Binder.get(env).bind("spring.jpa", Bindable.of(JpaProperties.class)).orElseGet(JpaProperties::new);
        require(!bound.isGenerateDdl(), "BOUND_GENERATE_DDL");
        validateActions(bound.getProperties(), false); // Map binding includes bracket keys/legacy aliases.
        for (String key : List.of("spring.flyway.url", "spring.flyway.user", "spring.flyway.password", "spring.flyway.target",
                "spring.flyway.schemas", "spring.flyway.default-schema", "spring.datasource.hikari.connection-init-sql",
                "spring.datasource.hikari.jdbc-url", "spring.datasource.hikari.data-source-class-name", "spring.datasource.jndi-name",
                "spring.flyway.init-sqls", "spring.jpa.properties.hibernate.hbm2ddl.auto",
                "spring.jpa.properties.jakarta.persistence.schema-generation.database.action",
                "spring.jpa.properties.jakarta.persistence.schema-generation.scripts.action",
                "spring.jpa.properties.hibernate.default_schema", "spring.jpa.properties.hibernate.default_catalog",
                "spring.jpa.properties.hibernate.hbm2ddl.import_files"))
            require(env.getProperty(key) == null, "FORBIDDEN_OVERRIDE_" + key);
        String url = env.getRequiredProperty("spring.datasource.url");
        URI uri;
        try { uri = URI.create(url.substring(5)); } catch (RuntimeException error) { throw new IllegalStateException("CRM_SCHEMA_URL"); }
        require(url.startsWith("jdbc:mysql:") && "mysql".equals(uri.getScheme())
                && Set.of("localhost", "127.0.0.1", "::1").contains(uri.getHost())
                && uri.getPath().matches("/[a-zA-Z0-9_]{1,40}") && uri.getUserInfo() == null && uri.getFragment() == null, "LOCAL_MYSQL_URL");
        if (uri.getQuery() != null) {
            List<String> params = List.of(uri.getQuery().split("&"));
            require(params.size() == new HashSet<>(params).size() && params.stream().allMatch(Set.of(
                    "useSSL=false", "allowPublicKeyRetrieval=true", "connectTimeout=5000", "socketTimeout=10000")::contains), "URL_PARAMETERS");
        }
    }
    @Bean static BeanPostProcessor finalJpaActionGate() {
        return new BeanPostProcessor() {
            @Override public Object postProcessBeforeInitialization(Object bean, String name) {
                if (bean instanceof LocalContainerEntityManagerFactoryBean factory) {
                    Map<String, Object> effective = new HashMap<>();
                    if (factory.getJpaVendorAdapter() != null) effective.putAll(factory.getJpaVendorAdapter().getJpaPropertyMap());
                    effective.putAll(factory.getJpaPropertyMap()); // Same precedence as AbstractEntityManagerFactoryBean.
                    validateActions(effective, true);
                    System.out.println("CRM_SCHEMA_JPA_FINAL ddl=validate stage=before-initialization");
                }
                return bean;
            }
        };
    }
    static void validateActions(Map<String, ?> properties, boolean finalMap) {
        require(!properties.containsKey("hibernate.default_catalog") && !properties.containsKey("hibernate.default_schema"), "BOUND_JPA_DESTINATION");
        for (String key : properties.keySet()) {
            require(!key.startsWith("jakarta.persistence.schema-generation.")
                    && !key.startsWith("javax.persistence.schema-generation.")
                    && (!key.startsWith("hibernate.hbm2ddl.") || key.equals("hibernate.hbm2ddl.auto")), "BOUND_SCHEMA_ACTION");
        }
        Object ddl = properties.get("hibernate.hbm2ddl.auto");
        require(finalMap ? "validate".equals(ddl) : ddl == null || "validate".equals(ddl), "EFFECTIVE_HIBERNATE_ACTION");
    }
    @Bean FlywayConfigurationCustomizer strictMigrationPatterns() {
        return config -> config.ignoreMigrationPatterns(new String[0]); // Explicit; no Boot empty-list binding assumption.
    }
    @Bean FlywayMigrationStrategy checkedMysqlMigration() { return CheckedMysqlMigration::migrate; }
    private static void require(boolean condition, String code) {
        if (!condition) throw new IllegalStateException("CRM_SCHEMA_CONFIG_" + code);
    }
}
