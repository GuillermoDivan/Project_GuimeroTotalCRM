package com.Guimero.GestionTotal.Migrations;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URISyntaxException;
import java.net.URLClassLoader;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.SortedMap;
import java.util.UUID;
import java.util.jar.JarFile;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationState;
import org.flywaydb.core.api.MigrationVersion;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;

/** Fixed CRM MySQL contract. Validation never repairs, baselines or updates an unknown schema. */
public final class CheckedMysqlMigration {
    public static final String LOCATION = "classpath:db/migration/mysql";
    private CheckedMysqlMigration() {}

    public static void migrate(Flyway flyway) {
        var config = flyway.getConfiguration();
        require(!config.isBaselineOnMigrate() && !config.isCreateSchemas() && config.isCleanDisabled()
                && config.isValidateOnMigrate() && !config.isOutOfOrder() && config.isValidateMigrationNaming()
                && config.isFailOnMissingLocations() && config.getIgnoreMigrationPatterns().length == 0
                && MigrationVersion.LATEST.equals(config.getTarget()) && config.getSchemas().length == 0
                && config.getDefaultSchema() == null && "flyway_schema_history".equals(config.getTable())
                && config.getLocations().length == 1 && LOCATION.equals(config.getLocations()[0].getDescriptor())
                && config.getInitSql() == null && config.getCallbacks().length == 0
                && config.getJavaMigrations().length == 0 && !config.isSkipExecutingMigrations()
                && Arrays.equals(config.getSqlMigrationSuffixes(), new String[]{".sql"})
                && "V".equals(config.getSqlMigrationPrefix()) && "__".equals(config.getSqlMigrationSeparator()), "CONFIGURATION");
        String operation = UUID.randomUUID().toString();
        try (Connection connection = config.getDataSource().getConnection()) {
            String schema = connection.getCatalog();
            require(schema != null && schema.matches("[a-zA-Z0-9_]{1,40}"), "SCHEMA_NAME");
            require(connection.getMetaData().getDatabaseProductName().equals("MySQL")
                    && connection.getMetaData().getDatabaseProductVersion().equals("8.0.36"), "MYSQL_VERSION");
            requireCompleteVisibility(connection, schema);
            // Lock covers our precheck, Flyway and postcheck on the same schema. No generic schema manager.
            String lock = "crm-schema:" + schema;
            try (var statement = connection.prepareStatement("SELECT GET_LOCK(?,0)")) {
                statement.setString(1, lock);
                try (var rs = statement.executeQuery()) { require(rs.next() && rs.getInt(1) == 1, "SINGLE_WRITER"); }
            }
            try {
                int version = precheck(connection, flyway);
                System.out.println("CRM_SCHEMA_CHECK operation=" + operation + " stage=pre version=" + version);
                flyway.migrate();
                require(historyVersion(connection, flyway) == 2, "FINAL_HISTORY");
                verify(connection, 2);
                flyway.validate();
                System.out.println("CRM_SCHEMA_CHECK operation=" + operation + " stage=post version=2");
            } finally {
                try (var statement = connection.prepareStatement("SELECT RELEASE_LOCK(?)")) {
                    statement.setString(1, lock); statement.execute();
                }
            }
        } catch (SQLException error) { throw failure("METADATA_OR_JDBC"); }
    }
    private static void requireCompleteVisibility(Connection connection, String schema) throws SQLException {
        boolean owner = false;
        try (var statement = connection.createStatement(); var rs = statement.executeQuery("SHOW GRANTS")) {
            while (rs.next()) {
                String grant = rs.getString(1);
                owner |= grant.startsWith("GRANT ALL PRIVILEGES ON *.* TO ")
                        || grant.startsWith("GRANT ALL PRIVILEGES ON `" + schema + "`.* TO ")
                        || grant.startsWith("GRANT ALL PRIVILEGES ON `" + schema.replace("_", "\\_") + "`.* TO ");
            }
        }
        require(owner, "COMPLETE_SCHEMA_VISIBILITY"); // Includes views/triggers/routines/events, not a partial SELECT inventory.
    }

    private static int precheck(Connection connection, Flyway flyway) throws SQLException {
        verifyResolvedManifest(flyway); // Including empty schemas, BEFORE history creation or any migration DDL.
        var actual = MysqlSchemaSnapshot.capture(connection);
        require(actual.get("database").equals(expected(2).get("database")), "DATABASE_CONTRACT");
        boolean history;
        try (var statement = connection.createStatement(); var rs = statement.executeQuery(
                "SELECT TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='flyway_schema_history'")) {
            history = rs.next(); if (history) require("BASE TABLE".equals(rs.getString(1)), "HISTORY_OBJECT");
        }
        if (!history) {
            require(actual.entrySet().stream().filter(e -> !e.getKey().equals("database")).allMatch(e -> e.getValue().isEmpty()), "NONEMPTY_WITHOUT_HISTORY");
            return 0;
        }
        int version = historyVersion(connection, flyway);
        verify(connection, version);
        // After the recursive resource whitelist excludes SQL callbacks, validation ignores only pending,
        // never missing/future/failed; the actual migration configuration keeps ignore-patterns EMPTY.
        var validation = Flyway.configure().configuration(flyway.getConfiguration())
                .ignoreMigrationPatterns("*:pending").load().validateWithResult();
        require(validation.validationSuccessful, "HISTORY_CHECKSUM");
        return version;
    }

    private static void verifyResolvedManifest(Flyway flyway) {
        List<String> resources = new ArrayList<>();
        var provider = flyway.getConfiguration().getResourceProvider();
        if (provider != null) provider.getResources("", new String[]{".sql"}).forEach(resource -> resources.add(resource.getRelativePath()));
        else try {
            String root = "db/migration/mysql";
            var loader = flyway.getConfiguration().getClassLoader();
            var resolver = new PathMatchingResourcePatternResolver(loader);
            Map<String, String> physicalResources = new LinkedHashMap<>();
            for (var resource : resolver.getResources("classpath*:" + root + "/**/*.sql")) {
                String url = resource.getURL().toExternalForm(), marker = "/" + root + "/";
                int offset = url.lastIndexOf(marker);
                require(offset >= 0, "RESOLVED_RESOURCE_PATH");
                physicalResources.put(url, URLDecoder.decode(url.substring(offset + marker.length()), StandardCharsets.UTF_8));
            }
            // Flyway 11.7.2 falls back to walking URLClassLoader JARs when the location has no directory URL.
            // Match that case, including archives without directory entries; do not call info() to discover callbacks.
            if (!loader.getResources(root).hasMoreElements() && loader instanceof URLClassLoader urls) {
                for (var url : urls.getURLs()) if (url.getProtocol().equals("file") && url.getPath().endsWith(".jar")) {
                    try (var jar = new JarFile(Path.of(url.toURI()).toFile())) {
                        var entries = jar.entries();
                        while (entries.hasMoreElements()) {
                            var entry = entries.nextElement(); String name = entry.getName();
                            if (!entry.isDirectory() && name.startsWith(root) && name.endsWith(".sql")) {
                                String relative = name.startsWith(root + "/") ? name.substring(root.length() + 1) : name;
                                physicalResources.put("jar:" + url.toExternalForm() + "!/" + name, relative);
                            }
                        }
                    }
                }
            }
            resources.addAll(physicalResources.values()); // Same filename in different roots remains a duplicate, not silently deduplicated.
        } catch (URISyntaxException error) { throw failure("RESOLVED_RESOURCES_UNREADABLE");
        } catch (IOException error) { throw failure("RESOLVED_RESOURCES_UNREADABLE"); }
        Collections.sort(resources);
        require(resources.equals(List.of("V1__create_crm_tables.sql", "V2__enforce_crm_relations.sql")), "RESOLVED_RESOURCES");
        var infos = flyway.info().all(); // info can dispatch callbacks: call only AFTER the complete resource whitelist.
        require(infos.length == 2, "RESOLVED_MANIFEST");
        String[] scripts = {"V1__create_crm_tables.sql", "V2__enforce_crm_relations.sql"};
        String[] descriptions = {"create crm tables", "enforce crm relations"};
        for (int i = 0; i < infos.length; i++) {
            require(infos[i].getVersion() != null && Integer.toString(i + 1).equals(infos[i].getVersion().getVersion())
                    && "SQL".equals(infos[i].getType().name()) && scripts[i].equals(infos[i].getScript())
                    && descriptions[i].equals(infos[i].getDescription()) && infos[i].getChecksum() != null,
                    "RESOLVED_MANIFEST");
        }
    }

    private static int historyVersion(Connection connection, Flyway flyway) throws SQLException {
        // Do not blindly exclude an arbitrary object merely because it has the history table name.
        List<String> columns = new ArrayList<>();
        try (var statement = connection.createStatement(); var rs = statement.executeQuery(
                "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='flyway_schema_history' ORDER BY ORDINAL_POSITION")) {
            while (rs.next()) columns.add(rs.getString(1));
        }
        require(columns.equals(List.of("installed_rank","version","description","type","script","checksum","installed_by","installed_on","execution_time","success")), "HISTORY_STRUCTURE");
        int count = 0;
        try (var statement = connection.createStatement(); var rs = statement.executeQuery(
                "SELECT installed_rank,version,type,script,checksum,success FROM flyway_schema_history ORDER BY installed_rank")) {
            while (rs.next()) {
                count++;
                String script = count == 1 ? "V1__create_crm_tables.sql" : "V2__enforce_crm_relations.sql";
                require(count <= 2 && rs.getInt(1) == count && Integer.toString(count).equals(rs.getString(2))
                        && "SQL".equals(rs.getString(3)) && script.equals(rs.getString(4))
                        && rs.getObject(5) != null && rs.getBoolean(6), "HISTORY_UNKNOWN_OR_FAILED");
            }
        }
        require(count == 1 || count == 2, "HISTORY_EMPTY");
        var infos = flyway.info().all();
        require(infos.length == 2, "HISTORY_RESOLVED_SET");
        for (int i = 0; i < infos.length; i++) {
            require(infos[i].getVersion() != null && Integer.toString(i + 1).equals(infos[i].getVersion().getVersion())
                    && infos[i].getState() == (i < count ? MigrationState.SUCCESS : MigrationState.PENDING), "HISTORY_STATE");
        }
        return count;
    }

    public static void verify(Connection connection, int version) throws SQLException {
        var actual = MysqlSchemaSnapshot.capture(connection);
        var expected = expected(version);
        for (String category : expected.keySet()) require(Objects.equals(actual.get(category), expected.get(category)), "DRIFT_" + category);
        require(actual.keySet().equals(expected.keySet()), "METADATA_INCOMPLETE");
    }
    public static SortedMap<String, List<List<String>>> expected(int version) {
        require(version == 1 || version == 2, "VERSION");
        try (var input = CheckedMysqlMigration.class.getResourceAsStream("/db/schema/mysql-v2.json")) {
            require(input != null, "CONTRACT_MISSING");
            SortedMap<String, List<List<String>>> result = new ObjectMapper().readValue(input, new TypeReference<>() {});
            if (version == 1) {
                Set<String> names = new HashSet<>(); result.get("foreignKeys").forEach(row -> names.add(row.get(1)));
                for (String category : List.of("constraints", "keys", "indexes")) result.put(category,
                        result.get(category).stream().filter(row -> !names.contains(row.get(1))).toList());
                result.put("foreignKeys", List.of());
            }
            return result;
        } catch (IOException error) { throw failure("CONTRACT_UNREADABLE"); }
    }
    private static IllegalStateException failure(String code) { return new IllegalStateException("CRM_SCHEMA_" + code); }
    private static void require(boolean condition, String code) { if (!condition) throw failure(code); }
}
