package com.Guimero.GestionTotal.Migrations;

import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationInfo;
import org.flywaydb.core.api.MigrationInfoService;
import org.flywaydb.core.api.MigrationState;
import org.flywaydb.core.api.MigrationVersion;
import org.flywaydb.core.api.ResourceProvider;
import org.flywaydb.core.api.callback.Callback;
import org.flywaydb.core.api.configuration.FluentConfiguration;
import org.flywaydb.core.api.migration.JavaMigration;
import org.flywaydb.core.api.output.MigrateResult;
import org.flywaydb.core.api.output.ValidateResult;
import org.flywaydb.core.api.resource.LoadableResource;
import org.flywaydb.core.extensibility.MigrationType;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.fail;
import static org.mockito.Mockito.RETURNS_SELF;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.anyInt;
import static org.mockito.Mockito.anyString;
import static org.mockito.Mockito.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** Contract/ordering units over simulated JDBC metadata, NOT a MySQL/migration integration result. */
class CheckedMysqlMigrationTest {
    private static final List<String> SCRIPTS = List.of("V1__create_crm_tables.sql", "V2__enforce_crm_relations.sql");
    private static final List<String> HISTORY_COLUMNS = List.of("installed_rank", "version", "description", "type", "script", "checksum", "installed_by", "installed_on", "execution_time", "success");

    @Test void unsafeFlywaySettingsAreRejectedBeforeAnyConnectionOrMigration() throws Exception {
        List<Consumer<FluentConfiguration>> mutations = List.of(
                c -> c.baselineOnMigrate(true), c -> c.createSchemas(true), c -> c.cleanDisabled(false),
                c -> c.validateOnMigrate(false), c -> c.outOfOrder(true), c -> c.validateMigrationNaming(false),
                c -> c.failOnMissingLocations(false), c -> c.ignoreMigrationPatterns("*:missing"), c -> c.target("1"),
                c -> c.schemas("other"), c -> c.defaultSchema("other"), c -> c.table("other"),
                c -> c.locations("classpath:other"), c -> c.locations(CheckedMysqlMigration.LOCATION, "classpath:other"),
                c -> c.initSql("SELECT 1"), c -> c.callbacks(mock(Callback.class)),
                c -> c.javaMigrations(mock(JavaMigration.class)), c -> c.skipExecutingMigrations(true),
                c -> c.sqlMigrationSuffixes(".txt"), c -> c.sqlMigrationPrefix("R"), c -> c.sqlMigrationSeparator("_"));
        for (var mutation : mutations) {
            var fixture = new Metadata(0); mutation.accept(fixture.configuration);
            fixture.reject("CONFIGURATION"); verifyNoInteractions(fixture.dataSource); verify(fixture.flyway, never()).migrate();
        }
    }
    @Test void schemaVersionPrivilegesAndWriterLockAreAdmissionConditions() throws Exception {
        for (String schema : Arrays.asList(null, "", "not-allowed", "x".repeat(41))) {
            var fixture = new Metadata(0); when(fixture.connection.getCatalog()).thenReturn(schema); fixture.reject("SCHEMA_NAME");
        }
        for (String[] version : List.of(new String[]{"MariaDB", "8.0.36"}, new String[]{"MySQL", "8.4.0"})) {
            var fixture = new Metadata(0); when(fixture.database.getDatabaseProductName()).thenReturn(version[0]);
            when(fixture.database.getDatabaseProductVersion()).thenReturn(version[1]); fixture.reject("MYSQL_VERSION");
        }
        for (List<List<String>> grants : List.of(List.<List<String>>of(), List.of(List.of("GRANT SELECT ON `crm054_guard`.* TO user")))) {
            var fixture = new Metadata(0); fixture.grants = grants; fixture.reject("COMPLETE_SCHEMA_VISIBILITY");
        }
        for (int lock : List.of(0, -1)) { var fixture = new Metadata(0); fixture.lock = lock; fixture.reject("SINGLE_WRITER"); }
        var noRow = new Metadata(0); noRow.lockRow = false; noRow.reject("SINGLE_WRITER");
        var jdbc = new Metadata(0); when(jdbc.dataSource.getConnection()).thenThrow(new SQLException("synthetic")); jdbc.reject("METADATA_OR_JDBC");
    }
    @Test void emptySchemaMigrateAndPostcheckUseOneConnectionAndReleaseTheLock() throws Exception {
        for (String grant : List.of("GRANT ALL PRIVILEGES ON *.* TO user", "GRANT ALL PRIVILEGES ON `crm054_guard`.* TO user", "GRANT ALL PRIVILEGES ON `crm054\\_guard`.* TO user")) {
            var fixture = new Metadata(0); fixture.grants = List.of(List.of(grant));
            CheckedMysqlMigration.migrate(fixture.flyway);
            verify(fixture.dataSource).getConnection(); verify(fixture.flyway).migrate(); verify(fixture.flyway).validate();
            verify(fixture.connection).close(); assertEquals(1, fixture.releases); assertEquals(2, fixture.version);
        }
    }
    @Test void resolvedResourcesAndMigrationIdentitiesAreClosedBeforeDdl() throws Exception {
        for (List<String> scripts : List.of(List.<String>of(), List.of(SCRIPTS.getFirst()), List.of(SCRIPTS.getFirst(), SCRIPTS.getFirst()),
                List.of(SCRIPTS.getFirst(), SCRIPTS.getLast(), "beforeMigrate.sql"))) {
            var fixture = new Metadata(0); fixture.resources(scripts); fixture.reject("RESOLVED_RESOURCES"); assertEquals(1, fixture.releases);
        }
        var wrongCount = new Metadata(0); when(wrongCount.info.all()).thenReturn(new MigrationInfo[]{wrongCount.infos[0]}); wrongCount.reject("RESOLVED_MANIFEST");
        for (int variant = 0; variant < 6; variant++) {
            var fixture = new Metadata(0); var info = fixture.infos[0];
            switch (variant) {
                case 0 -> when(info.getVersion()).thenReturn(null);
                case 1 -> when(info.getVersion()).thenReturn(MigrationVersion.fromVersion("9"));
                case 2 -> when(info.getType().name()).thenReturn("BASELINE");
                case 3 -> when(info.getScript()).thenReturn("wrong.sql");
                case 4 -> when(info.getDescription()).thenReturn("different");
                case 5 -> when(info.getChecksum()).thenReturn(null);
                default -> fail();
            }
            fixture.reject("RESOLVED_MANIFEST"); assertEquals(1, fixture.releases);
        }
        var nonempty = new Metadata(0); nonempty.drift.put("tables", List.of(List.of("unknown"))); nonempty.reject("NONEMPTY_WITHOUT_HISTORY");
        var database = new Metadata(0); database.drift.put("database", List.of(List.of("different"))); database.reject("DATABASE_CONTRACT");
    }
    @Test void historicalRowsStatesAndFinalVersionCannotBeBlessedByMigrate() throws Exception {
        var view = new Metadata(1); view.historyType = "VIEW"; view.reject("HISTORY_OBJECT");
        var columns = new Metadata(1); columns.historyColumns = List.of("version"); columns.reject("HISTORY_STRUCTURE");
        var empty = new Metadata(1); empty.history = List.of(); empty.reject("HISTORY_EMPTY");
        for (int variant = 0; variant < 6; variant++) {
            var fixture = new Metadata(1); var row = new ArrayList<>(fixture.history.getFirst());
            row.set(variant, switch (variant) { case 0 -> "2"; case 1 -> "9"; case 2 -> "OTHER"; case 3 -> "other.sql"; case 4 -> null; default -> "0"; });
            fixture.history = List.of(row); fixture.reject("HISTORY_UNKNOWN_OR_FAILED"); assertEquals(1, fixture.releases);
        }
        var extra = new Metadata(2); var rows = new ArrayList<>(extra.history); rows.add(extra.history.getFirst()); extra.history = rows; extra.reject("HISTORY_UNKNOWN_OR_FAILED");
        var state = new Metadata(1); when(state.infos[0].getState()).thenReturn(MigrationState.FAILED); state.reject("HISTORY_STATE");
        var finalVersion = new Metadata(0); finalVersion.migrateTo = 1; finalVersion.reject("FINAL_HISTORY");
    }
    @Test void existingHistoryValidationAndRealResourceResolutionRemainMandatory() throws Exception {
        var fixture = new Metadata(1);
        var validator = mock(Flyway.class); var fluent = mock(FluentConfiguration.class, RETURNS_SELF);
        when(fluent.load()).thenReturn(validator);
        when(validator.validateWithResult()).thenReturn(new ValidateResult("11.7.2", "crm054_guard", null, true, 1, List.of(), List.of()));
        try (var factory = mockStatic(Flyway.class)) {
            factory.when(Flyway::configure).thenReturn(fluent);
            CheckedMysqlMigration.migrate(fixture.flyway);
            verify(validator).validateWithResult(); verify(fluent).ignoreMigrationPatterns("*:pending");
        }
        var checksum = new Metadata(1);
        when(validator.validateWithResult()).thenReturn(new ValidateResult("11.7.2", "crm054_guard", null, false, 1, List.of(), List.of()));
        try (var factory = mockStatic(Flyway.class)) { factory.when(Flyway::configure).thenReturn(fluent); checksum.reject("HISTORY_CHECKSUM"); }
        var actualResources = new Metadata(0); actualResources.configuration.resourceProvider(null);
        CheckedMysqlMigration.migrate(actualResources.flyway); verify(actualResources.flyway).migrate();
    }
    @Test void metadataSnapshotsAndBothSchemaVersionsAreCheckedWithoutIdentityEquality() throws Exception {
        for (int version : List.of(1, 2)) {
            var fixture = new Metadata(version);
            assertEquals(CheckedMysqlMigration.expected(version), MysqlSchemaSnapshot.capture(fixture.connection));
            CheckedMysqlMigration.verify(fixture.connection, version);
            for (String category : CheckedMysqlMigration.expected(version).keySet()) {
                fixture.drift.put(category, List.of(List.of("different")));
                assertEquals("CRM_SCHEMA_DRIFT_" + category, assertThrows(IllegalStateException.class,
                        () -> CheckedMysqlMigration.verify(fixture.connection, version)).getMessage());
                fixture.drift.clear();
            }
        }
        for (int version : List.of(0, 3)) assertEquals("CRM_SCHEMA_VERSION", assertThrows(IllegalStateException.class, () -> CheckedMysqlMigration.expected(version)).getMessage());
        assertFalse(CheckedMysqlMigration.expected(1).get("foreignKeys").iterator().hasNext());
        assertFalse(CheckedMysqlMigration.expected(2).get("foreignKeys").isEmpty());
    }

    private static final class Metadata {
        final DataSource dataSource = mock(DataSource.class);
        final Connection connection = mock(Connection.class);
        final DatabaseMetaData database = mock(DatabaseMetaData.class);
        final Flyway flyway = mock(Flyway.class);
        final MigrationInfoService info = mock(MigrationInfoService.class);
        final MigrationInfo[] infos = {mock(MigrationInfo.class), mock(MigrationInfo.class)};
        final FluentConfiguration configuration;
        final Map<String, List<List<String>>> drift = new HashMap<>();
        List<List<String>> grants = List.of(List.of("GRANT ALL PRIVILEGES ON *.* TO user"));
        List<String> historyColumns = HISTORY_COLUMNS;
        List<List<String>> history;
        String historyType = "BASE TABLE";
        int version, migrateTo = 2, lock = 1, releases;
        boolean lockRow = true;
        Metadata(int initialVersion) throws Exception {
            version = initialVersion; history = historyRows(version);
            configuration = Flyway.configure().dataSource(dataSource).locations(CheckedMysqlMigration.LOCATION).createSchemas(false)
                    .cleanDisabled(true).validateOnMigrate(true).validateMigrationNaming(true).failOnMissingLocations(true).ignoreMigrationPatterns(new String[0]);
            when(flyway.getConfiguration()).thenReturn(configuration); when(dataSource.getConnection()).thenReturn(connection);
            when(connection.getCatalog()).thenReturn("crm054_guard"); when(connection.getMetaData()).thenReturn(database);
            when(database.getDatabaseProductName()).thenReturn("MySQL"); when(database.getDatabaseProductVersion()).thenReturn("8.0.36");
            when(flyway.info()).thenReturn(info); when(info.all()).thenReturn(infos);
            for (int i = 0; i < 2; i++) {
                int index = i;
                var type = mock(MigrationType.class); when(type.name()).thenReturn("SQL");
                when(infos[i].getType()).thenReturn(type); when(infos[i].getVersion()).thenReturn(MigrationVersion.fromVersion(Integer.toString(i + 1)));
                when(infos[i].getScript()).thenReturn(SCRIPTS.get(i)); when(infos[i].getDescription()).thenReturn(i == 0 ? "create crm tables" : "enforce crm relations");
                when(infos[i].getChecksum()).thenReturn(100 + i);
                when(infos[i].getState()).thenAnswer(call -> index < version ? MigrationState.SUCCESS : MigrationState.PENDING);
            }
            resources(SCRIPTS);
            when(connection.createStatement()).thenAnswer(call -> {
                var statement = mock(Statement.class);
                when(statement.executeQuery(anyString())).thenAnswer(query -> rows(query(query.getArgument(0)))); return statement;
            });
            when(connection.prepareStatement(anyString())).thenAnswer(call -> {
                String sql = call.getArgument(0); var statement = mock(PreparedStatement.class);
                if (sql.equals("SELECT GET_LOCK(?,0)")) when(statement.executeQuery()).thenAnswer(query -> rows(lockRow ? List.of(List.of(Integer.toString(lock))) : List.of()));
                else if (sql.equals("SELECT RELEASE_LOCK(?)")) when(statement.execute()).thenAnswer(query -> { releases++; return true; });
                else throw new AssertionError("UNKNOWN_PREPARED_QUERY");
                return statement;
            });
            when(flyway.migrate()).thenAnswer(call -> { version = migrateTo; history = historyRows(version); return mock(MigrateResult.class); });
        }
        void resources(List<String> names) {
            var provider = mock(ResourceProvider.class);
            var resources = names.stream().map(name -> { var resource = mock(LoadableResource.class); when(resource.getRelativePath()).thenReturn(name); return resource; }).toList();
            when(provider.getResources(eq(""), any(String[].class))).thenReturn(resources); configuration.resourceProvider(provider);
        }
        void reject(String code) { assertEquals("CRM_SCHEMA_" + code, assertThrows(IllegalStateException.class, () -> CheckedMysqlMigration.migrate(flyway)).getMessage()); }
        private List<List<String>> query(String sql) {
            if (sql.equals("SHOW GRANTS")) return grants;
            if (sql.startsWith("SELECT TABLE_TYPE ")) return version == 0 ? List.of() : List.of(List.of(historyType));
            if (sql.startsWith("SELECT COLUMN_NAME ")) return historyColumns.stream().map(List::of).toList();
            if (sql.startsWith("SELECT installed_rank,")) return history;
            String category = sql.contains("@@character_set_database") ? "database"
                    : sql.contains("information_schema.TABLES ") ? "tables" : sql.contains("information_schema.COLUMNS ") ? "columns"
                    : sql.contains("information_schema.STATISTICS ") ? "indexes" : sql.contains("information_schema.TABLE_CONSTRAINTS ") ? "constraints"
                    : sql.contains("information_schema.KEY_COLUMN_USAGE ") ? "keys" : sql.contains("information_schema.REFERENTIAL_CONSTRAINTS ") ? "foreignKeys"
                    : sql.contains("information_schema.CHECK_CONSTRAINTS ") ? "checks" : sql.contains("information_schema.TRIGGERS ") ? "triggers"
                    : sql.contains("information_schema.ROUTINES ") ? "routines" : sql.contains("information_schema.EVENTS ") ? "events" : null;
            assertNotNull(category, "UNKNOWN_METADATA_QUERY");
            if (drift.containsKey(category)) return drift.get(category);
            return version == 0 && !category.equals("database") ? List.of() : CheckedMysqlMigration.expected(Math.max(1, version)).get(category);
        }
        private static List<List<String>> historyRows(int version) {
            var rows = new ArrayList<List<String>>();
            for (int i = 0; i < version; i++) rows.add(List.of(Integer.toString(i + 1), Integer.toString(i + 1), "SQL", SCRIPTS.get(i), "100", "1"));
            return rows;
        }
        private static ResultSet rows(List<List<String>> values) throws SQLException {
            var rows = mock(ResultSet.class); var metadata = mock(ResultSetMetaData.class); var index = new AtomicInteger(-1);
            when(rows.next()).thenAnswer(call -> index.incrementAndGet() < values.size());
            when(rows.getMetaData()).thenReturn(metadata); when(metadata.getColumnCount()).thenReturn(values.isEmpty() ? 1 : values.getFirst().size());
            when(rows.getString(anyInt())).thenAnswer(call -> values.get(index.get()).get((int) call.getArgument(0) - 1));
            when(rows.getInt(anyInt())).thenAnswer(call -> Integer.parseInt(values.get(index.get()).get((int) call.getArgument(0) - 1)));
            when(rows.getObject(anyInt())).thenAnswer(call -> values.get(index.get()).get((int) call.getArgument(0) - 1));
            when(rows.getBoolean(anyInt())).thenAnswer(call -> "1".equals(values.get(index.get()).get((int) call.getArgument(0) - 1)));
            return rows;
        }
    }
}
