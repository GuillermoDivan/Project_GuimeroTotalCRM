package com.Guimero.GestionTotal.Migrations;

import com.Guimero.GestionTotal.GestionTotalApplication;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.persistence.EntityManagerFactory;
import java.io.IOException;
import java.io.Reader;
import java.io.StringReader;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLFeatureNotSupportedException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.SortedMap;
import java.util.TreeMap;
import java.util.Date;
import java.util.Enumeration;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.jar.JarEntry;
import java.util.jar.JarOutputStream;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.ResourceProvider;
import org.flywaydb.core.api.configuration.ClassicConfiguration;
import org.flywaydb.core.api.resource.LoadableResource;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.mockito.Mockito;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.orm.jpa.HibernateProperties;
import org.springframework.boot.autoconfigure.orm.jpa.HibernatePropertiesCustomizer;
import org.springframework.boot.autoconfigure.orm.jpa.HibernateSettings;
import org.springframework.boot.autoconfigure.orm.jpa.JpaProperties;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.web.context.WebServerInitializedEvent;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.context.ApplicationListener;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.core.env.Environment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.jdbc.datasource.AbstractDataSource;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNotSame;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Focal opt-in migration tests. Programmatic Boot context, not a disabled legacy QA fixture. */
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
public class SchemaMigrationIT {
    static OwnedMigrationMysql database;
    static Path report;
    static final AtomicInteger webStarted = new AtomicInteger();
    static final AtomicInteger jpaInitialized = new AtomicInteger();
    static HikariDataSource lastMysqlPool;
    static final String USER = "00000000000000000000000000000001", COMPANY = "00000000000000000000000000000002",
            CLIENT = "00000000000000000000000000000003", TASK = "00000000000000000000000000000004";

    @BeforeAll static void start() throws Exception {
        report = Path.of(System.getProperty("crm051.reportDir"));
        assertTrue(Files.isDirectory(report));
        assertEquals(21, Runtime.version().feature());
        database = new OwnedMigrationMysql("migration"); database.start();
        assertEquals(1, database.attemptCount()); assertEquals(0, database.connectionCount());
        snapshot("empty");
    }
    @AfterAll static void stop() {
        if (database != null) { MigrationFixtureControl.requireDatabaseClosable(); database.close(); System.out.println("CRM051_TEST_STOP pools=closed contexts=closed completed=true"); }
    }
    static class BoundSource extends AbstractDataSource {
        @Override public Connection getConnection() throws SQLException { return database.connect(); }
        @Override public Connection getConnection(String user, String password) throws SQLException { throw new SQLException("No overrides"); }
        @Override public int getLoginTimeout() { return 5; } // Actual fixed Connector/J connectTimeout=5000, not AbstractDataSource's zero.
        @Override public void setLoginTimeout(int seconds) throws SQLException {
            if (seconds < 5) throw new SQLFeatureNotSupportedException("Fixed owned connect timeout is five seconds");
        }
    }
    @TestConfiguration(proxyBeanMethods = false)
    static class FixtureBeans {
        @Bean @Primary DataSource dataSource() { return new BoundSource(); }
        @Bean @Primary JavaMailSender mailSender() { return Mockito.mock(JavaMailSender.class); }
    }
    @TestConfiguration(proxyBeanMethods = false)
    static class HikariMysqlFixtureBeans {
        @Bean @Primary JavaMailSender mailSender() { return Mockito.mock(JavaMailSender.class); }
        @Bean(destroyMethod = "close") @Primary HikariDataSource dataSource() {
            var pool = new HikariDataSource();
            pool.setPoolName("crm051-owned-mysql"); pool.setDataSource(new BoundSource());
            pool.setMaximumPoolSize(2); pool.setMinimumIdle(0); pool.setConnectionTimeout(15000);
            pool.setThreadFactory(MigrationFixtureControl::poolThread);
            pool.setInitializationFailTimeout(1); MigrationFixtureControl.pool(pool); lastMysqlPool = pool;
            return pool;
        }
        @Bean ApplicationRunner poolFailure(Environment env) {
            return args -> { if (env.getProperty("fixture.pool.fail", Boolean.class, false)) throw new IllegalStateException("CRM051_INDUCED_POOL_STARTUP_FAILURE"); };
        }
    }
    @TestConfiguration(proxyBeanMethods = false)
    static class H2FixtureBeans {
        @Bean @Primary JavaMailSender mailSender() { return Mockito.mock(JavaMailSender.class); }
    }
    @TestConfiguration(proxyBeanMethods = false)
    static class LateJpaOverride {
        @Bean HibernatePropertiesCustomizer lateCreate() {
            return properties -> properties.put("hibernate.hbm2ddl.auto", "create");
        }
    }
    @TestConfiguration(proxyBeanMethods = false)
    static class LateCatalogOverride {
        @Bean HibernatePropertiesCustomizer lateDestination(Environment env) {
            return properties -> properties.put(env.getRequiredProperty("fixture.jpa.destination-key"), "other_crm_schema");
        }
    }
    static Flyway flyway(String... extra) {
        var configuration = Flyway.configure().dataSource(new BoundSource()).locations(CheckedMysqlMigration.LOCATION)
                .ignoreMigrationPatterns(new String[0]).createSchemas(false).baselineOnMigrate(false).cleanDisabled(true)
                .outOfOrder(false).validateOnMigrate(true).validateMigrationNaming(true).failOnMissingLocations(true);
        if (extra.length > 0) configuration.target(extra[0]);
        return configuration.load();
    }
    static ConfigurableApplicationContext context(Map<String, String> extra) {
        return context(extra, false);
    }
    static ConfigurableApplicationContext context(Map<String, String> extra, boolean lateOverride) {
        return context(extra, lateOverride, false);
    }
    static ConfigurableApplicationContext hikariContext(Map<String, String> extra) {
        return context(extra, false, true);
    }
    private static ConfigurableApplicationContext context(Map<String, String> extra, boolean lateOverride, boolean hikari) {
        database.assertBound();
        var app = extra.containsKey("fixture.jpa.destination-key") ? new SpringApplication(GestionTotalApplication.class, FixtureBeans.class, LateCatalogOverride.class)
                : lateOverride ? new SpringApplication(GestionTotalApplication.class, FixtureBeans.class, LateJpaOverride.class)
                : new SpringApplication(GestionTotalApplication.class, hikari ? HikariMysqlFixtureBeans.class : FixtureBeans.class);
        app.addInitializers(application -> {
            MigrationFixtureControl.context(application);
            application.addBeanFactoryPostProcessor(factory -> factory.addBeanPostProcessor(new BeanPostProcessor() {
                @Override public Object postProcessBeforeInitialization(Object bean, String name) {
                    if (bean instanceof LocalContainerEntityManagerFactoryBean) MigrationFixtureControl.checkpoint("CONTEXT");
                    return bean;
                }
                @Override public Object postProcessAfterInitialization(Object bean, String name) {
                    if (bean instanceof LocalContainerEntityManagerFactoryBean) jpaInitialized.incrementAndGet();
                    return bean;
                }
            }));
        });
        app.addListeners((ApplicationListener<WebServerInitializedEvent>) event -> webStarted.incrementAndGet());
        var props = new TreeMap<String, String>(Map.ofEntries(
                Map.entry("DB_URL", database.getJdbcUrl()), Map.entry("DB_USERNAME", database.getUsername()), Map.entry("DB_PASSWORD", database.getPassword()),
                Map.entry("JWT_SECRET", "01234567890123456789012345678901"), Map.entry("MAIL_USERNAME", "fixture@example.test"),
                Map.entry("MAIL_PASSWORD", "synthetic-no-mail"), Map.entry("CONTACT_NOTIFICATION_TO", "fixture@example.test"),
                Map.entry("spring.profiles.active", "local-migrated"), Map.entry("server.address", "127.0.0.1"), Map.entry("server.port", "0"),
                Map.entry("spring.main.allow-bean-definition-overriding", "true"), Map.entry("spring.jpa.open-in-view", "false"),
                Map.entry("spring.config.location", "file:" + Path.of("src/main/resources/application.properties").toAbsolutePath().toUri().getPath()),
                Map.entry("management.health.mail.enabled", "false"), Map.entry("spring.mail.host", "127.0.0.1"), Map.entry("spring.mail.port", "0")));
        props.putAll(extra);
        return app.run(props.entrySet().stream().map(e -> "--" + e.getKey() + "=" + e.getValue()).toArray(String[]::new));
    }
    @Test @Order(1) void guardsRejectUnknownDescriptorWithoutJdbc() {
        int count = database.connectionCount();
        assertThrows(IllegalStateException.class, () -> OwnedMigrationMysql.validateUrl("jdbc:mysql://localhost:3306/foreign", "localhost", 3306, "foreign"));
        assertThrows(IllegalStateException.class, () -> OwnedMigrationMysql.validateUrl("jdbc:mysql://localhost:50000/owned?INIT=external", "localhost", 50000, "owned"));
        assertThrows(IllegalStateException.class, () -> OwnedMigrationMysql.validateUrl("jdbc:mysql://remote:50000/owned", "remote", 50000, "owned"));
        assertEquals(count, database.connectionCount());
        try (var invalid = new OwnedMigrationMysql("guard")) {
            invalid.withLabel("crm.schema.resource", "foreign-resource");
            assertThrows(RuntimeException.class, invalid::start);
            assertEquals(0, invalid.connectionCount()); assertEquals(0, invalid.attemptCount());
        }
    }
    @Test @Order(2) void emptyBootProfileMigratesAndValidatesBeforeServingThenNoOp() throws Exception {
        try (var app = context(Map.of())) {
            assertTrue(app.getBean(EntityManagerFactory.class).isOpen());
            assertTrue(((ServletWebServerApplicationContext) app).getWebServer().getPort() > 0);
            assertEquals("validate", app.getEnvironment().getProperty("spring.jpa.hibernate.ddl-auto"));
            assertEquals("validate", app.getBean(EntityManagerFactory.class).getProperties().get("hibernate.hbm2ddl.auto"));
            assertEquals(0, app.getBean(Flyway.class).getConfiguration().getIgnoreMigrationPatterns().length);
            assertSame(app.getBean(DataSource.class), app.getBean(Flyway.class).getConfiguration().getDataSource());
        }
        var before = snapshot("empty-migrated");
        try (var app = context(Map.of())) { assertNotNull(app.getBean(EntityManagerFactory.class)); }
        assertEquals(before, snapshot("repeat"));
    }
    @Test @Order(3) void relatedFixtureSurvivesV2AndRepeat() throws Exception {
        reset(); flyway("1").migrate();
        try (var c = database.connect()) { CheckedMysqlMigration.verify(c, 1); seed(c, false); }
        var before = data(); snapshot("v1-data");
        CheckedMysqlMigration.migrate(flyway());
        assertEquals(before, data()); snapshot("v2-data");
        CheckedMysqlMigration.migrate(flyway()); assertEquals(before, data());
        try (var c = database.connect()) { CheckedMysqlMigration.verify(c, 2); }
    }
    @Test @Order(4) void checksumAndUnknownHistoryFailWithoutChangingSchema() throws Exception {
        String before = snapshot("history-before");
        sql("UPDATE flyway_schema_history SET checksum=checksum+1 WHERE version='1'");
        assertThrows(RuntimeException.class, () -> CheckedMysqlMigration.migrate(flyway()));
        assertEquals(before, snapshot("checksum-rejected"));
        sql("UPDATE flyway_schema_history SET checksum=checksum-1 WHERE version='1'");
        sql("UPDATE flyway_schema_history SET version='99' WHERE version='2'");
        assertThrows(RuntimeException.class, () -> CheckedMysqlMigration.migrate(flyway()));
        assertEquals(before, snapshot("future-rejected"));
        sql("UPDATE flyway_schema_history SET version='2' WHERE version='99'");
        sql("UPDATE flyway_schema_history SET success=0 WHERE version='2'");
        assertThrows(RuntimeException.class, () -> CheckedMysqlMigration.migrate(flyway()));
        sql("UPDATE flyway_schema_history SET success=1 WHERE version='2'");
        sql("DELETE FROM flyway_schema_history WHERE version='1'");
        assertThrows(RuntimeException.class, () -> CheckedMysqlMigration.migrate(flyway()));
    }
    @Test @Order(5) void physicalDriftFailsClosedIncludingConstraints() throws Exception {
        for (String mutation : List.of(
                "ALTER TABLE mensajes_contacto DROP INDEX idx_contact_email",
                "ALTER TABLE usuarios DROP INDEX UKm2dvbwfge291euvmk6vkkocao",
                "ALTER TABLE tareas DROP FOREIGN KEY FKt9ooveosbq2u8wgibswixqisx",
                "ALTER TABLE clientes DROP CHECK clientes_chk_1",
                "ALTER TABLE clientes ALTER CHECK clientes_chk_1 NOT ENFORCED",
                "ALTER TABLE usuarios ALTER COLUMN emailVerified DROP DEFAULT",
                "ALTER TABLE empresas MODIFY phone varchar(20) NOT NULL",
                "ALTER TABLE mensajes_contacto MODIFY email varchar(50) COLLATE utf8mb4_bin NOT NULL",
                "ALTER TABLE usuarios MODIFY role enum('USER','ADMIN') NOT NULL",
                "CREATE TABLE unexpected (id int)",
                "ALTER TABLE empresas ADD COLUMN unexpected int")) {
            reset(); CheckedMysqlMigration.migrate(flyway()); sql(mutation);
            String before = snapshot("drift-" + Math.abs(mutation.hashCode()));
            assertThrows(RuntimeException.class, () -> CheckedMysqlMigration.migrate(flyway()), mutation);
            assertEquals(before, snapshot("drift-rejected-" + Math.abs(mutation.hashCode())));
        }
        // Real Boot startup fails during initializer, not a late ApplicationRunner check.
        assertBootFailsBeforeHttp();
    }
    @Test @Order(6) void unknownNonemptySchemaIsNotBaselined() throws Exception {
        reset(); sql("CREATE TABLE unexpected (id int)");
        String before = snapshot("unknown-schema");
        assertThrows(RuntimeException.class, () -> CheckedMysqlMigration.migrate(flyway()));
        assertEquals(before, snapshot("unknown-rejected"));
        try (var c = database.connect(); var s = c.createStatement(); var rs = s.executeQuery("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='flyway_schema_history'")) {
            rs.next(); assertEquals(0, rs.getInt(1));
        }
    }
    @Test @Order(7) void partialV2RestartAndExplicitRecoveryPreserveData() throws Exception {
        reset(); flyway("1").migrate();
        try (var c = database.connect()) { seed(c, true); }
        var before = data();
        assertThrows(RuntimeException.class, () -> CheckedMysqlMigration.migrate(flyway()));
        var partial = capture(); assertEquals(4, partial.get("foreignKeys").size());
        snapshot("partial"); assertEquals(before, data());
        assertBootFailsBeforeHttp(); // fresh context: no repair/HTTP on restart.
        assertEquals(partial, capture()); assertEquals(before, data());
        // Explicit test-only recovery: remove only actually new FK/indexes, restore V1, fix the orphan.
        var base = CheckedMysqlMigration.expected(1);
        for (var row : partial.get("foreignKeys")) sql("ALTER TABLE `" + row.get(0) + "` DROP FOREIGN KEY `" + row.get(1) + "`");
        for (var row : partial.get("indexes")) if (!base.get("indexes").contains(row))
            sql("ALTER TABLE `" + row.get(0) + "` DROP INDEX `" + row.get(1) + "`");
        sql("UPDATE tareas SET client_id=UNHEX('" + CLIENT + "') WHERE id=UNHEX('" + TASK + "')");
        try (var c = database.connect()) { CheckedMysqlMigration.verify(c, 1); }
        var repairedData = data();
        assertEquals(before.get("usuarios"), repairedData.get("usuarios"));
        assertEquals(before.get("clientes"), repairedData.get("clientes"));
        assertEquals(before.get("empresas"), repairedData.get("empresas"));
        assertEquals(before.get("mensajes_contacto"), repairedData.get("mensajes_contacto"));
        assertEquals(before.get("email_verification_tokens"), repairedData.get("email_verification_tokens"));
        var historyBefore = history();
        assertEquals(2, historyBefore.size()); assertEquals("0", historyBefore.getLast().getLast());
        var repair = flyway().repair(); assertEquals(1, repair.migrationsRemoved.size());
        var historyAfter = history(); assertEquals(List.of(historyBefore.getFirst()), historyAfter);
        CheckedMysqlMigration.migrate(flyway()); assertEquals(repairedData, data());
        new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(report.resolve("recovery-data-history.json").toFile(), Map.of(
                "beforeData", before, "repairedData", repairedData, "afterData", data(), "failedHistory", historyBefore,
                "repairedHistory", historyAfter, "successfulHistory", history(), "partialMetadata", partial));
        try (var c = database.connect()) { CheckedMysqlMigration.verify(c, 2); }
        snapshot("recovered");
        try (var app = context(Map.of())) { assertNotNull(app.getBean(EntityManagerFactory.class)); }
    }
    @Test @Order(8) void relationalAndUniqueConstraintsPreserveCurrentModel() throws Exception {
        reset(); flyway("1").migrate(); try (var c = database.connect()) { seed(c, false); }
        CheckedMysqlMigration.migrate(flyway());
        String other = "UNHEX('00000000000000000000000000000099')";
        // Eight uniqueness constraints, without weakening FK or inventing new business constraints.
        for (String expression : List.of(
                "INSERT INTO usuarios SELECT emailVerified,enabled,createdAt,updatedAt," + other + ",CONCAT('x',email),lastname,name,username,password,role FROM usuarios LIMIT 1",
                "INSERT INTO usuarios SELECT emailVerified,enabled,createdAt,updatedAt," + other + ",email,lastname,name,CONCAT('x',username),password,role FROM usuarios LIMIT 1",
                "INSERT INTO empresas SELECT enabled,createdAt,updatedAt," + other + ",phone,cuit,CONCAT('x',email),name FROM empresas LIMIT 1",
                "INSERT INTO empresas SELECT enabled,createdAt,updatedAt," + other + ",phone,CONCAT('x',cuit),email,name FROM empresas LIMIT 1",
                "INSERT INTO clientes SELECT enabled,status,createdAt,dateOfBirth,dni,updatedAt,company_id," + other + ",responsible_user_id,CONCAT('x',email),lastname,name,phone FROM clientes LIMIT 1",
                "INSERT INTO clientes SELECT enabled,status,createdAt,dateOfBirth,'87654321',updatedAt,company_id," + other + ",responsible_user_id,email,lastname,name,phone FROM clientes LIMIT 1",
                "INSERT INTO email_verification_tokens SELECT consumedAt,createdAt,expiresAt," + other + ",user_id,REPEAT('b',64) FROM email_verification_tokens LIMIT 1"))
            assertThrows(SQLException.class, () -> sql(expression));
        // Separate user is required to exercise tokenHash uniqueness independently of user_id.
        sql("INSERT INTO usuarios SELECT emailVerified,enabled,createdAt,updatedAt," + other + ",'other@example.test',lastname,name,'other',password,'ADMIN' FROM usuarios LIMIT 1");
        assertThrows(SQLException.class, () -> sql("INSERT INTO email_verification_tokens SELECT consumedAt,createdAt,expiresAt,UNHEX('00000000000000000000000000000098')," + other + ",tokenHash FROM email_verification_tokens LIMIT 1"));
        for (String expression : List.of(
                "UPDATE clientes SET company_id=UNHEX('00000000000000000000000000000097')",
                "UPDATE clientes SET responsible_user_id=UNHEX('00000000000000000000000000000097')",
                "UPDATE tareas SET client_id=UNHEX('00000000000000000000000000000097')",
                "UPDATE tareas SET assigned_user_id=UNHEX('00000000000000000000000000000097')",
                "UPDATE email_verification_tokens SET user_id=UNHEX('00000000000000000000000000000097')",
                "UPDATE clientes SET responsible_user_id=NULL", "UPDATE tareas SET client_id=NULL",
                "UPDATE tareas SET assigned_user_id=NULL", "UPDATE email_verification_tokens SET user_id=NULL",
                "UPDATE clientes SET dateOfBirth=NULL", "UPDATE clientes SET status=3",
                "UPDATE tareas SET status='UNKNOWN'", "UPDATE usuarios SET role='UNKNOWN'",
                "DELETE FROM usuarios WHERE id=UNHEX('" + USER + "')", "DELETE FROM clientes", "DELETE FROM empresas"))
            assertThrows(SQLException.class, () -> sql(expression));
        sql("UPDATE clientes SET company_id=NULL,status=NULL,enabled=NULL");
        for (int status : List.of(0,1,2)) sql("UPDATE clientes SET status=" + status);
        sql("INSERT INTO mensajes_contacto SELECT createdAt," + other + ",company,email,name,subject,message FROM mensajes_contacto LIMIT 1");
        try (var c = database.connect()) { CheckedMysqlMigration.verify(c, 2); }
        var finalData = data(); assertEquals(2, finalData.get("mensajes_contacto").size());
        new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(report.resolve("invariants-data.json").toFile(), finalData);
    }
    @Test @Order(9) void h2DefaultCoexistsWithFlywayDisabledAndPoolCloses() throws Exception {
        var app = new SpringApplication(GestionTotalApplication.class, H2FixtureBeans.class);
        app.addInitializers(MigrationFixtureControl::context);
        HikariDataSource pool;
        try (var context = app.run("--spring.config.location=" + Path.of("src/test/resources/application.properties").toAbsolutePath().toUri(),
                "--server.port=0", "--server.address=127.0.0.1", "--spring.main.allow-bean-definition-overriding=true",
                "--spring.mail.host=127.0.0.1", "--spring.mail.port=0", "--management.health.mail.enabled=false")) {
            assertEquals(0, context.getEnvironment().getActiveProfiles().length);
            assertEquals("create-drop", context.getEnvironment().getProperty("spring.jpa.hibernate.ddl-auto"));
            assertEquals("false", context.getEnvironment().getProperty("spring.flyway.enabled"));
            assertTrue(context.getBeansOfType(Flyway.class).isEmpty());
            assertTrue(context.getBean(EntityManagerFactory.class).isOpen());
            pool = context.getBean(HikariDataSource.class);
            assertEquals("jdbc:h2:mem:gestiontotal-test;MODE=MySQL;DB_CLOSE_DELAY=-1", pool.getJdbcUrl());
        }
        assertTrue(pool.isClosed()); System.out.println("CRM051_H2 poolClosed=true flyway=disabled");
    }
    static void assertBootFailsBeforeHttp() {
        int started = webStarted.get();
        assertThrows(RuntimeException.class, () -> context(Map.of()));
        assertEquals(started, webStarted.get()); // No usable web server initialization event.
    }
    @Test @Order(10) void resolvedManifestIsCheckedBeforeFirstDdlOnEmptySchema() throws Exception {
        for (String variant : List.of("extra", "missing", "repeatable", "callback")) {
            reset();
            var scripts = originalScripts();
            if (variant.equals("missing")) scripts.remove("V2__enforce_crm_relations.sql");
            else scripts.put(variant.equals("repeatable") ? "R__unexpected.sql" : variant.equals("callback") ? "beforeMigrate__unexpected.sql" : "V3__unexpected.sql",
                    "CREATE TABLE unexpected (id int);");
            String before = snapshot("resolved-" + variant + "-before");
            assertThrows(RuntimeException.class, () -> CheckedMysqlMigration.migrate(withScripts(scripts)));
            assertEquals(before, snapshot("resolved-" + variant + "-after"));
            assertEquals(List.of(), optionalHistory());
        }
        reset(); CheckedMysqlMigration.migrate(flyway());
        sql("INSERT INTO flyway_schema_history (installed_rank,version,description,type,script,checksum,installed_by,execution_time,success) VALUES (3,'99','unknown','SQL','V99__unknown.sql',1,'synthetic',0,1)");
        assertRejectedStateUnchanged("extra-history-99", () -> CheckedMysqlMigration.migrate(flyway()));
    }
    @Test @Order(11) void bracketJpaOverridesAreRejectedBeforeJdbcAndFinalMapIsValidate() throws Exception {
        var bindingEnvironment = new StandardEnvironment();
        bindingEnvironment.getPropertySources().addFirst(new MapPropertySource("bracket-counterexample", Map.of(
                "spring.jpa.hibernate.ddl-auto", "validate", "spring.jpa.properties[hibernate.hbm2ddl.auto]", "create")));
        var binder = Binder.get(bindingEnvironment);
        var jpa = binder.bind("spring.jpa", Bindable.of(JpaProperties.class)).get();
        var hibernate = binder.bind("spring.jpa.hibernate", Bindable.of(HibernateProperties.class)).get();
        assertEquals("create", hibernate.determineHibernateProperties(jpa.getProperties(), new HibernateSettings()).get("hibernate.hbm2ddl.auto"));
        // Actual Boot binding reproduces the old precedence without opening JPA/DB or claiming observed data loss.
        reset(); flyway("1").migrate(); try (var connection = database.connect()) { seed(connection, false); }
        CheckedMysqlMigration.migrate(flyway());
        for (String key : List.of("hibernate.hbm2ddl.auto", "jakarta.persistence.schema-generation.database.action", "javax.persistence.schema-generation.database.action")) {
            int started = webStarted.get();
            assertRejectedStateUnchanged("jpa-bracket-" + Math.abs(key.hashCode()), () -> {
                int connections = database.connectionCount();
                assertThrows(RuntimeException.class, () -> context(Map.of("spring.jpa.properties[" + key + "]", "create")));
                assertEquals(connections, database.connectionCount());
                assertEquals(started, webStarted.get());
                throw new IllegalStateException("EXPECTED_BOUND_JPA_REJECTION");
            });
        }
        int started = webStarted.get();
        assertRejectedStateUnchanged("jpa-final-customizer", () -> context(Map.of(), true));
        assertEquals(started, webStarted.get());
        try (var app = context(Map.of())) {
            assertEquals("validate", app.getBean(EntityManagerFactory.class).getProperties().get("hibernate.hbm2ddl.auto"));
        }
    }
    interface CheckedAction { void run() throws Exception; }
    @Test @Order(12) void nestedSqlResourcesAreRejectedBeforeInfoCallbacks() throws Exception {
        reset(); flyway("1").migrate(); try (var connection = database.connect()) { seed(connection, false); }
        CheckedMysqlMigration.migrate(flyway());
        for (String format : List.of("directory", "jar", "jar-no-directories")) {
            // A real location with only V1/V2 is accepted in each supported classpath representation.
            try (var loader = sqlClasspath(format + "-positive", format, null)) {
                CheckedMysqlMigration.migrate(flywayWithClassLoader(loader));
            }
            for (String script : List.of("sub/beforeInfo__unexpected.sql", "sub/beforeMigrate__unexpected.sql", "sub/V3__unexpected.sql", "sub/V1__create_crm_tables.sql")) {
                try (var loader = sqlClasspath(format + "-" + script.replace('/', '-'), format, script)) {
                    String name = "recursive-" + format + "-" + script.replace('/', '-').replace(".sql", "");
                    assertRejectedStateUnchanged(name, () -> CheckedMysqlMigration.migrate(flywayWithClassLoader(loader)));
                    assertEquals(0, callbackMarkerCount());
                    if (format.equals("directory") && script.contains("beforeInfo")) {
                        var before = Map.of("history", optionalHistory(), "data", data());
                        flywayWithClassLoader(loader).info(); // Own disposable DB only: prove the callback is actually recognized.
                        assertEquals(1, callbackMarkerCount());
                        assertEquals(before, Map.of("history", optionalHistory(), "data", data()));
                        sql("DROP TABLE nested_callback_probe");
                        try (var connection = database.connect()) { CheckedMysqlMigration.verify(connection, 2); }
                        new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(report.resolve("recognized-before-info.json").toFile(),
                                Map.of("callbackRecognized", true, "historyDataPreserved", true, "scope", "own-fixture-only"));
                    }
                }
            }
        }
    }
    @Test @Order(13) void boundJpaCatalogAndSchemaAreRejectedBeforeEntityManagerInitialization() throws Exception {
        reset(); flyway("1").migrate(); try (var connection = database.connect()) { seed(connection, false); }
        CheckedMysqlMigration.migrate(flyway());
        for (String key : List.of("hibernate.default_catalog", "hibernate.default_schema")) {
            int started = webStarted.get();
            int initialized = jpaInitialized.get();
            assertRejectedStateUnchanged("destination-bracket-" + key, () -> {
                int requests = database.connectionCount();
                RuntimeException error = assertThrows(RuntimeException.class, () -> context(Map.of("spring.jpa.properties[" + key + "]", "other_crm_schema")));
                assertTrue(hasCause(error, "CRM_SCHEMA_CONFIG_BOUND_JPA_DESTINATION"));
                assertEquals(requests, database.connectionCount()); assertEquals(started, webStarted.get()); assertEquals(initialized, jpaInitialized.get());
                throw error;
            });
            assertRejectedStateUnchanged("destination-customizer-" + key, () -> {
                RuntimeException error = assertThrows(RuntimeException.class, () -> context(Map.of("fixture.jpa.destination-key", key)));
                assertTrue(hasCause(error, "CRM_SCHEMA_CONFIG_BOUND_JPA_DESTINATION"));
                assertEquals(started, webStarted.get()); assertEquals(initialized, jpaInitialized.get()); throw error;
            });
        }
        try (var app = context(Map.of())) {
            var properties = app.getBean(EntityManagerFactory.class).getProperties();
            assertEquals("validate", properties.get("hibernate.hbm2ddl.auto"));
            assertNull(properties.get("hibernate.default_catalog")); assertNull(properties.get("hibernate.default_schema"));
        }
    }
    @Test @Order(14) void hikariMysqlJpaRoundtripPreservesTemporalUuidOrdinalAndNullValues() throws Exception {
        reset();
        var instant = Instant.parse("2026-01-02T03:04:05.123456Z");
        var local = LocalDateTime.parse("2026-02-03T04:05:06.123456");
        var birth = Date.from(Instant.parse("2000-02-03T12:34:56.123Z"));
        HikariDataSource pool;
        EntityManagerFactory factory;
        var observation = new LinkedHashMap<String, Object>();
        try (var app = hikariContext(Map.of())) {
            pool = app.getBean(HikariDataSource.class); factory = app.getBean(EntityManagerFactory.class);
            assertFalse(pool.isClosed()); assertTrue(factory.isOpen());
            assertEquals("validate", factory.getProperties().get("hibernate.hbm2ddl.auto"));
            assertSame(pool, app.getBean(Flyway.class).getConfiguration().getDataSource());
            try (var em = factory.createEntityManager()) {
                var transaction = em.getTransaction(); transaction.begin();
                try {
                    var user = com.Guimero.GestionTotal.Entities.User.builder().name("Roundtrip").lastname("Fixture")
                            .username("roundtrip").email("roundtrip@example.test").password("synthetic-no-login").build();
                    em.persist(user);
                    var client = com.Guimero.GestionTotal.Entities.Client.builder().name("Roundtrip").lastname("Fixture")
                            .email("roundtrip-client@example.test").dni("87654321").dateOfBirth(birth).createdAt(local)
                            .responsibleUser(user).status(com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum.ACTIVE)
                            .phone(null).company(null).enabled(null).build();
                    em.persist(client);
                    var token = new com.Guimero.GestionTotal.Entities.EmailVerificationToken();
                    token.setUser(user); token.setTokenHash("c".repeat(64)); token.setCreatedAt(instant);
                    token.setExpiresAt(instant.plusSeconds(3600)); token.setConsumedAt(null); em.persist(token);
                    var clientId = client.getId(); var userId = user.getId(); var tokenId = token.getId();
                    assertNotNull(clientId); assertNotNull(userId); assertNotNull(tokenId);
                    em.flush(); em.clear();
                    var loaded = em.find(com.Guimero.GestionTotal.Entities.Client.class, clientId);
                    assertNotSame(client, loaded); assertEquals(clientId, loaded.getId()); assertEquals(userId, loaded.getResponsibleUser().getId());
                    assertEquals(birth.getTime(), loaded.getDateOfBirth().getTime()); assertEquals(local, loaded.getCreatedAt());
                    assertEquals(com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum.ACTIVE, loaded.getStatus());
                    assertNull(loaded.getPhone()); assertNull(loaded.getCompany()); assertNull(loaded.getEnabled());
                    var loadedToken = em.find(com.Guimero.GestionTotal.Entities.EmailVerificationToken.class, tokenId);
                    assertNotSame(token, loadedToken); assertEquals(tokenId, loadedToken.getId()); assertEquals(userId, loadedToken.getUser().getId());
                    assertEquals(instant, loadedToken.getCreatedAt()); assertEquals(instant.plusSeconds(3600), loadedToken.getExpiresAt()); assertNull(loadedToken.getConsumedAt());
                    for (var status : com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum.values()) {
                        loaded.setStatus(status); em.flush(); em.clear();
                        loaded = em.find(com.Guimero.GestionTotal.Entities.Client.class, clientId); assertEquals(status, loaded.getStatus());
                        Number ordinal = (Number) em.createNativeQuery("SELECT status FROM clientes WHERE id=:id").setParameter("id", clientId).getSingleResult();
                        assertEquals(status.ordinal(), ordinal.intValue());
                    }
                    loaded.setStatus(null);
                    loadedToken = em.find(com.Guimero.GestionTotal.Entities.EmailVerificationToken.class, tokenId); loadedToken.setConsumedAt(instant.plusSeconds(60));
                    em.flush(); em.clear();
                    assertNull(em.find(com.Guimero.GestionTotal.Entities.Client.class, clientId).getStatus());
                    assertEquals(instant.plusSeconds(60), em.find(com.Guimero.GestionTotal.Entities.EmailVerificationToken.class, tokenId).getConsumedAt());
                    transaction.commit(); em.clear();
                    observation.put("ids", Map.of("client", clientId.toString(), "user", userId.toString(), "token", tokenId.toString()));
                    try (var connection = pool.getConnection(); var statement = connection.createStatement(); var rs = statement.executeQuery(
                            "SELECT VERSION(),DATABASE(),@@server_uuid,@@global.time_zone,@@session.time_zone,@@system_time_zone,"
                                    + "HEX(c.id),DATE_FORMAT(c.dateOfBirth,'%Y-%m-%d %H:%i:%s.%f'),DATE_FORMAT(c.createdAt,'%Y-%m-%d %H:%i:%s.%f'),"
                                    + "DATE_FORMAT(t.createdAt,'%Y-%m-%d %H:%i:%s.%f'),DATE_FORMAT(t.expiresAt,'%Y-%m-%d %H:%i:%s.%f'),"
                                    + "DATE_FORMAT(t.consumedAt,'%Y-%m-%d %H:%i:%s.%f'),c.status IS NULL,c.enabled IS NULL,c.company_id IS NULL,c.phone IS NULL "
                                    + "FROM clientes c JOIN email_verification_tokens t ON t.user_id=c.responsible_user_id")) {
                        assertTrue(rs.next()); assertEquals("8.0.36", rs.getString(1)); assertEquals(database.getDatabaseName(), rs.getString(2));
                        assertEquals(clientId.toString().replace("-", "").toUpperCase(Locale.ROOT), rs.getString(7));
                        assertEquals("2026-02-03 04:05:06.123456", rs.getString(9));
                        for (int column = 13; column <= 16; column++) assertTrue(rs.getBoolean(column));
                        var sql = new LinkedHashMap<String, String>();
                        for (int column = 1; column <= 16; column++) sql.put(rs.getMetaData().getColumnLabel(column), rs.getString(column));
                        observation.put("sql", sql); assertFalse(rs.next());
                    }
                } catch (Throwable error) { if (transaction.isActive()) transaction.rollback(); throw error; }
            }
            observation.put("runtime", Map.of("java", Runtime.version().toString(), "jvmZone", ZoneId.systemDefault().toString(),
                    "userTimezone", System.getProperty("user.timezone", "unset"), "hibernateJdbcTimezone", String.valueOf(factory.getProperties().get("hibernate.jdbc.time_zone")),
                    "inputDateEpochMillis", birth.getTime(), "inputInstant", instant.toString(), "inputLocalDateTime", local.toString()));
            assertEquals(0, pool.getHikariPoolMXBean().getActiveConnections());
            observation.put("pool", Map.of("name", pool.getPoolName(), "active", pool.getHikariPoolMXBean().getActiveConnections(),
                    "physical", pool.getHikariPoolMXBean().getTotalConnections(), "maximum", pool.getMaximumPoolSize()));
            assertTrue(pool.getHikariPoolMXBean().getTotalConnections() > 0);
        }
        assertTrue(pool.isClosed()); assertFalse(factory.isOpen()); assertTrue(MigrationFixtureControl.awaitPoolThreads());
        assertEquals(0, MigrationFixtureControl.state().get("openConnections"));
        observation.put("closedBeforeDatabase", true);
        new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(report.resolve("hikari-jpa-roundtrip.json").toFile(), observation);
        try (var connection = database.connect()) { CheckedMysqlMigration.verify(connection, 2); }
    }
    @Test @Order(15) void hikariMysqlStartupFailureClosesPoolAndContextBeforeDatabase() throws Exception {
        var before = Map.of("schema", capture(), "history", optionalHistory(), "data", data());
        RuntimeException failure = assertThrows(RuntimeException.class, () -> hikariContext(Map.of("fixture.pool.fail", "true")));
        assertTrue(hasCause(failure, "CRM051_INDUCED_POOL_STARTUP_FAILURE"));
        assertNotNull(lastMysqlPool); assertTrue(lastMysqlPool.isClosed()); assertTrue(MigrationFixtureControl.awaitPoolThreads());
        assertEquals(0, MigrationFixtureControl.state().get("openConnections"));
        assertEquals(0L, MigrationFixtureControl.state().get("activeContexts"));
        var after = Map.of("schema", capture(), "history", optionalHistory(), "data", data()); assertEquals(before, after);
        new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(report.resolve("hikari-startup-failure.json").toFile(),
                Map.of("before", before, "after", after, "poolClosed", lastMysqlPool.isClosed(), "databaseStillBound", true));
    }
    static boolean hasCause(Throwable error, String message) {
        for (Throwable t = error; t != null; t = t.getCause()) if (String.valueOf(t.getMessage()).contains(message)) return true;
        return false;
    }
    static int callbackMarkerCount() throws Exception {
        try (var c = database.connect(); var statement = c.createStatement(); var rs = statement.executeQuery(
                "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='nested_callback_probe'")) {
            rs.next(); return rs.getInt(1);
        }
    }
    static Flyway flywayWithClassLoader(ClassLoader loader) {
        var configuration = new ClassicConfiguration(flyway().getConfiguration());
        configuration.setClassLoader(loader); return new Flyway(configuration);
    }
    static URLClassLoader sqlClasspath(String name, String format, String additional) throws Exception {
        String root = "db/migration/mysql";
        var scripts = originalScripts();
        if (additional != null) scripts.put(additional, "CREATE TABLE nested_callback_probe (id int);");
        Path destination = report.resolve("classpath-probes").resolve(name); Files.createDirectories(destination);
        URL url;
        if (format.equals("directory")) {
            for (var entry : scripts.entrySet()) {
                Path file = destination.resolve(root).resolve(entry.getKey()); Files.createDirectories(file.getParent()); Files.writeString(file, entry.getValue());
            }
            url = destination.toUri().toURL();
        } else {
            Path jar = destination.resolve("own-sql-probe.jar");
            try (var out = new JarOutputStream(Files.newOutputStream(jar))) {
                if (format.equals("jar")) for (String directory : List.of("db/", "db/migration/", root + "/", root + "/sub/")) {
                    out.putNextEntry(new JarEntry(directory)); out.closeEntry();
                }
                for (var entry : scripts.entrySet()) {
                    out.putNextEntry(new JarEntry(root + "/" + entry.getKey()));
                    out.write(entry.getValue().getBytes(StandardCharsets.UTF_8)); out.closeEntry();
                }
            }
            url = jar.toUri().toURL();
        }
        return new URLClassLoader(new URL[]{url}, SchemaMigrationIT.class.getClassLoader()) {
            @Override public Enumeration<URL> getResources(String name) throws IOException {
                return name.equals(root) || name.equals(root + "/") ? findResources(name) : super.getResources(name);
            }
            @Override public URL getResource(String name) {
                return name.startsWith(root) ? findResource(name) : super.getResource(name);
            }
        };
    }
    static void assertRejectedStateUnchanged(String name, CheckedAction action) throws Exception {
        var before = Map.of("schema", capture(), "history", optionalHistory(), "data", data());
        assertThrows(Exception.class, action::run);
        var after = Map.of("schema", capture(), "history", optionalHistory(), "data", data());
        assertEquals(before, after);
        new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(report.resolve(name + "-state.json").toFile(), Map.of("before", before, "after", after));
    }
    static List<List<String>> optionalHistory() throws Exception {
        try (var c = database.connect(); var s = c.createStatement(); var rs = s.executeQuery("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='flyway_schema_history'")) {
            rs.next(); if (rs.getInt(1) == 0) return List.of();
        }
        return history();
    }
    static TreeMap<String, String> originalScripts() throws Exception {
        var result = new TreeMap<String, String>();
        for (String name : List.of("V1__create_crm_tables.sql", "V2__enforce_crm_relations.sql"))
            result.put(name, Files.readString(Path.of("src/main/resources/db/migration/mysql", name)));
        return result;
    }
    static Flyway withScripts(Map<String, String> scripts) {
        var resources = scripts.entrySet().stream().map(entry -> new LoadableResource() {
            public Reader read() { return new StringReader(entry.getValue()); }
            public String getAbsolutePath() { return "fixed-test/" + entry.getKey(); }
            public String getAbsolutePathOnDisk() { return null; }
            public String getFilename() { return entry.getKey(); }
            public String getRelativePath() { return entry.getKey(); }
        }).toList();
        return Flyway.configure().configuration(flyway().getConfiguration()).resourceProvider(new ResourceProvider() {
            public LoadableResource getResource(String name) { return resources.stream().filter(r -> r.getFilename().equals(name)).findFirst().orElse(null); }
            public Collection<LoadableResource> getResources(String prefix, String[] suffixes) {
                return resources.stream().filter(r -> r.getFilename().startsWith(prefix) && Arrays.stream(suffixes).anyMatch(r.getFilename()::endsWith))
                        .map(r -> (LoadableResource) r).toList();
            }
        }).load();
    }
    static SortedMap<String, List<List<String>>> capture() throws Exception {
        try (var c = database.connect()) { return MysqlSchemaSnapshot.capture(c); }
    }
    static String snapshot(String name) throws Exception {
        var data = capture(); new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(report.resolve(name + ".json").toFile(), data);
        return new ObjectMapper().writeValueAsString(data);
    }
    static void sql(String sql) throws Exception { try (var c = database.connect(); var s = c.createStatement()) { s.setQueryTimeout(10); s.execute(sql); } }
    static void reset() throws Exception {
        // Only the bound disposable fixture; never Flyway.clean or app startup repair.
        var snapshot = capture();
        for (var fk : snapshot.get("foreignKeys")) sql("ALTER TABLE `" + fk.get(0) + "` DROP FOREIGN KEY `" + fk.get(1) + "`");
        for (var table : snapshot.get("tables")) sql("DROP TABLE `" + table.getFirst() + "`");
        sql("DROP TABLE IF EXISTS flyway_schema_history");
    }
    static void seed(Connection c, boolean orphan) throws Exception {
        try (var s = c.createStatement()) {
            s.execute("INSERT INTO usuarios VALUES (0,1,'2026-01-02 03:04:05.123456','2026-01-02 03:04:05.123456',UNHEX('" + USER + "'),'user@example.test','Last','User','user','synthetic-password','USER')");
            s.execute("INSERT INTO empresas VALUES (1,'2026-01-02 03:04:05.123456','2026-01-02 03:04:05.123456',UNHEX('" + COMPANY + "'),NULL,'cuit','company@example.test','Company')");
            s.execute("INSERT INTO clientes VALUES (1,0,'2026-01-02 03:04:05.123456','2000-02-03 00:00:00','12345678','2026-01-02 03:04:05.123456',UNHEX('" + COMPANY + "'),UNHEX('" + CLIENT + "'),UNHEX('" + USER + "'),'client@example.test','Last','Client',NULL)");
            s.execute("INSERT INTO tareas VALUES ('2026-10-14',1,'2026-01-02 03:04:05.123456','2026-01-02 03:04:05.123456',UNHEX('" + USER + "'),UNHEX('" + (orphan ? "00000000000000000000000000000099" : CLIENT) + "'),UNHEX('" + TASK + "'),'Task','Description','PENDING')");
            s.execute("INSERT INTO mensajes_contacto VALUES ('2026-01-02 03:04:05.123456',UNHEX('00000000000000000000000000000005'),NULL,'contact@example.test','Contact','Subject','Message')");
            s.execute("INSERT INTO email_verification_tokens VALUES (NULL,'2026-01-02 03:04:05.123456','2026-01-03 03:04:05.123456',UNHEX('00000000000000000000000000000006'),UNHEX('" + USER + "'),'" + "a".repeat(64) + "')");
        }
    }
    static List<List<String>> history() throws Exception {
        try (var c = database.connect(); var s = c.createStatement(); var rs = s.executeQuery("SELECT installed_rank,version,type,script,checksum,success FROM flyway_schema_history ORDER BY installed_rank")) {
            var rows = new ArrayList<List<String>>(); while (rs.next()) rows.add(List.of(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6))); return rows;
        }
    }
    static SortedMap<String, List<List<String>>> data() throws Exception {
        var result = new TreeMap<String, List<List<String>>>();
        for (var table : CheckedMysqlMigration.expected(2).get("tables")) {
            String name = table.getFirst();
            // HEX makes UUID/BIT deterministic; JSON values include every persisted column, not counts alone.
            var columns = CheckedMysqlMigration.expected(2).get("columns").stream().filter(r -> r.getFirst().equals(name))
                    .map(r -> r.get(3).startsWith("binary") || r.get(3).startsWith("bit") ? "HEX(`" + r.get(1) + "`)" : "`" + r.get(1) + "`").toList();
            try (var c = database.connect(); var s = c.createStatement(); var rs = s.executeQuery("SELECT " + String.join(",", columns) + " FROM `" + name + "` ORDER BY id")) {
                var rows = new ArrayList<List<String>>();
                while (rs.next()) { var row = new ArrayList<String>(); for (int i = 1; i <= columns.size(); i++) row.add(rs.getString(i)); rows.add(row); }
                result.put(name, rows);
            }
        }
        return result;
    }
}
