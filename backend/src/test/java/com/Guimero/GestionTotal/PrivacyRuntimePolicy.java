package com.Guimero.GestionTotal;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.Environment;
import org.springframework.core.env.MapPropertySource;

/** Pure admission checks shared by the real fixture and offline tests. Never discovers/adopts resources. */
final class PrivacyRuntimePolicy {
    static final String PROFILE = "crm052-privacy-real";
    static final String SCOPE = "CRM052_BACKEND_REAL";
    static final List<String> CASES = IntStream.rangeClosed(1, 10).mapToObj(i -> "REAL-R%02d".formatted(i)).toList();
    record Identity(String run, String daemon, String image, String container, String session, String host, int port,
                    String schema, Map<String, String> labels, List<String> mounts) { }
    static void require(boolean valid) { if (!valid) throw new IllegalStateException("PRIVACY_RUNTIME_ADMISSION_REJECTED"); }
    static void control(boolean bound, boolean stopped, boolean bootstrapAllowed) { require(bound && !stopped && bootstrapAllowed); }
    static boolean httpPath(String method, String path) {
        return path != null && (path.matches("/api/[a-zA-Z0-9/\\-]+") || "DELETE".equals(method)
                && path.matches("/api/users/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\\?hardDelete=true"));
    }
    static void identity(Identity expected, Identity observed) {
        require(expected != null && observed != null && expected.equals(observed));
        require(expected.run().matches("[a-zA-Z0-9-]{1,100}") && expected.daemon().matches("[A-Za-z0-9:-]+")
                && expected.image().matches("sha256:[a-f0-9]{64}") && expected.container().matches("[a-f0-9]{64}")
                && expected.session().matches("[a-f0-9-]{36}") && expected.host().equals("127.0.0.1")
                && expected.port() > 0 && expected.port() <= 65535 && expected.port() != 3306
                && expected.schema().matches("crm052_[a-f0-9]{24}"));
        require(expected.run().equals(expected.labels().get("crm.qa.run"))
                && "CRM-052".equals(expected.labels().get("crm.qa.privacy"))
                && expected.session().equals(expected.labels().get("org.testcontainers.sessionId"))
                && !expected.mounts().isEmpty() && expected.mounts().stream().allMatch(mount -> mount.matches("volume:[a-f0-9]{64}:/var/lib/mysql")));
    }
    static String url(Identity identity) { return "jdbc:mysql://" + identity.host() + ":" + identity.port() + "/" + identity.schema() + "?useSSL=false&allowPublicKeyRetrieval=true"; }
    interface ConnectionFactory { Connection open() throws SQLException; }
    static String firstConnection(Identity expected, Identity observed, ConnectionFactory connect) {
        identity(expected, observed); // Strictly before invoking DriverManager/supplier.
        try (var connection = connect.open(); var statement = connection.createStatement();
             var row = statement.executeQuery("SELECT VERSION(), DATABASE(), @@server_uuid")) {
            require("MySQL".equals(connection.getMetaData().getDatabaseProductName()));
            require(row.next()); String version = row.getString(1), database = row.getString(2), uuid = row.getString(3);
            sqlIdentity(version, database, uuid, expected.schema()); require(!row.next()); return uuid;
        } catch (SQLException failure) { throw new IllegalStateException("PRIVACY_SQL_IDENTITY_REJECTED"); }
    }
    static void sqlIdentity(String version, String database, String uuid, String schema) {
        require(version != null && version.matches("8\\.0\\.36(?:[-+].*)?") && schema.equals(database)
                && uuid != null && uuid.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"));
    }
    static void overlay(ConfigurableEnvironment environment, Map<String, Object> values) {
        environment.getPropertySources().addFirst(new MapPropertySource(SCOPE, Map.copyOf(values)));
    }
    static void properties(Environment env, String url, String username, String password, int smtpPort, String smtpUser, String smtpPassword) {
        require(Arrays.equals(env.getActiveProfiles(), new String[]{PROFILE}) && url.startsWith("jdbc:mysql://127.0.0.1:")
                && url.equals(env.getProperty("spring.datasource.url")) && username.equals(env.getProperty("spring.datasource.username"))
                && password.equals(env.getProperty("spring.datasource.password")) && "com.mysql.cj.jdbc.Driver".equals(env.getProperty("spring.datasource.driver-class-name"))
                && "create-drop".equals(env.getProperty("spring.jpa.hibernate.ddl-auto")) && "false".equals(env.getProperty("spring.flyway.enabled"))
                && "true".equals(env.getProperty("spring.jpa.show-sql")) && "127.0.0.1".equals(env.getProperty("server.address"))
                && "0".equals(env.getProperty("server.port")) && smtpPort > 0
                && "127.0.0.1".equals(env.getProperty("spring.mail.host")) && Integer.toString(smtpPort).equals(env.getProperty("spring.mail.port"))
                && smtpUser.equals(env.getProperty("spring.mail.username")) && smtpPassword.equals(env.getProperty("spring.mail.password")));
        for (String key : List.of("spring.mail.test-connection", "management.health.mail.enabled", "spring.flyway.enabled"))
            require("false".equals(env.getProperty(key)));
        for (String key : List.of("mail.debug", "mail.debug.auth", "mail.smtp.auth", "mail.smtp.starttls.enable", "mail.smtp.starttls.required", "mail.smtp.ssl.enable"))
            require("false".equals(env.getProperty("spring.mail.properties." + key)));
        require("org.springframework.boot.autoconfigure.mail.MailSenderAutoConfiguration".equals(env.getProperty("spring.autoconfigure.exclude")));
        require("1".equals(env.getProperty("security.rate-limit.policies.auth-logout-token.capacity")));
        require("5m".equals(env.getProperty("security.rate-limit.policies.auth-logout-token.window")));
        require("true".equals(env.getProperty("spring.jpa.properties.hibernate.jdbc.log.warnings")));
        // No inherited JNDI/session/proxy/socket factory may redirect the admitted manual sender or datasource.
        for (String key : List.of("spring.mail.jndi-name", "spring.datasource.jndi-name", "spring.mail.properties.mail.smtp.proxy.host",
                "spring.mail.properties.mail.smtp.socks.host", "spring.mail.properties.mail.smtp.socketFactory.class")) require(env.getProperty(key) == null);
    }
    static final class Requests {
        private int used;
        synchronized void admit() { require(used < 64); used++; }
        synchronized int count() { return used; }
    }
}
