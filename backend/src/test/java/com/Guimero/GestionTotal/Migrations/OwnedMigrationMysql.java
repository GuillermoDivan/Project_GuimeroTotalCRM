package com.Guimero.GestionTotal.Migrations;

import com.github.dockerjava.api.command.InspectContainerResponse;
import com.github.dockerjava.api.model.ExposedPort;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
import java.net.URI;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.DockerImageName;

/** Separate migration fixture; never disables or enters the existing QA boundary. */
public final class OwnedMigrationMysql extends MySQLContainer<OwnedMigrationMysql> {
    public static final String IMAGE_ID = "sha256:a532724022429812ec797c285c1b540a644c15e248579c6bfdf12a8fbaab4964";
    private final String run = required("CRM051_RUN", "crm051-[a-z0-9-]+"), operation = UUID.randomUUID().toString();
    private final String daemon = required("CRM051_DAEMON", "[a-z0-9-]+"), resource;
    private String createdId, serverUuid;
    private int attempts, connections;
    private final long began = System.nanoTime();

    public OwnedMigrationMysql(String purpose) {
        super(DockerImageName.parse("mysql@" + IMAGE_ID).asCompatibleSubstituteFor("mysql"));
        require(Runtime.version().feature() == 21, "JDK21_REQUIRED");
        require("npipe:////./pipe/dockerDesktopLinuxEngine".equals(System.getenv("DOCKER_HOST")), "LOCAL_ENDPOINT_REQUIRED");
        require("false".equals(System.getenv("TESTCONTAINERS_RYUK_DISABLED")), "RYUK_REQUIRED");
        require(Set.of("diagnostic", "migration", "guard").contains(purpose), "FIXED_PURPOSE_REQUIRED");
        resource = run + "-" + purpose + "-" + operation;
        MigrationFixtureControl.database(this);
        withDatabaseName("crm051_" + purpose).withUsername("crm051_test").withPassword("synthetic-crm051-owned-only")
                .withLabel("crm.schema.run", run).withLabel("crm.schema.operation", operation)
                .withLabel("crm.schema.resource", resource).withReuse(false);
        // JDBC readiness in JdbcDatabaseContainer is intentionally replaced, not silently trusted.
        waitingFor(Wait.forLogMessage(".*ready for connections.*port: 3306.*\\n", 1).withStartupTimeout(Duration.ofSeconds(120)));
        withCreateContainerCmdModifier(command -> {
            require(daemon.equals(DockerClientFactory.instance().client().infoCmd().exec().getId()), "DAEMON_BEFORE_CREATE");
            require(command.getImage().equals("mysql@" + IMAGE_ID), "IMAGE_BEFORE_CREATE");
            require(resource.equals(command.getLabels().get("crm.schema.resource")), "RESOURCE_BEFORE_CREATE");
            System.out.println("CRM051_INTENT operation=" + operation + " resource=" + resource + " schema=" + getDatabaseName());
        });
    }

    @Override protected void configure() {
        super.configure(); // MySQL 1.21.3 sets attempts=3 here.
        setStartupAttempts(1);
        require(getStartupAttempts() == 1, "EFFECTIVE_ATTEMPTS_ONE");
    }
    @Override protected void containerIsCreated(String id) {
        createdId = id;
        attempts++;
        require(attempts == 1 && getStartupAttempts() == 1, "ATTEMPT_POLICY");
        inventory("CREATED"); // Durable ID/mount/session BEFORE start/readiness, including failure paths.
        System.out.println("CRM051_CREATED container=" + id + " operation=" + operation + " attempt=" + attempts + " effectivePolicy=1 jdbc=0");
    }
    @Override protected void containerIsStarting(InspectContainerResponse info, boolean reused) {
        require(!reused, "NO_REUSE");
        assertBound(); // Ports assigned; BEFORE readiness (which itself is log-only).
        inventory("STARTING");
        MigrationFixtureControl.checkpoint("STARTING");
    }
    @Override protected void waitUntilContainerStarted() {
        assertBound();
        MigrationFixtureControl.checkpoint("READINESS");
        getWaitStrategy().waitUntilReady(this); // No super: superclass readiness opens JDBC.
        assertBound();
    }
    @Override protected void containerIsStarted(InspectContainerResponse info, boolean reused) {
        assertBound(); // No super: no init scripts and no JDBC in start().
        require(connections == 0, "READINESS_MUST_NOT_USE_JDBC");
        System.out.println("CRM051_READY container=" + createdId + " attempts=" + attempts + " jdbc=0 elapsedMs="
                + Duration.ofNanos(System.nanoTime() - began).toMillis() + " budgetSeconds=120 readiness=log");
        inventory("READY");
    }
    private void inventory(String stage) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("operation", operation); item.put("resource", resource); item.put("container", createdId);
        item.put("stage", stage); item.put("attempts", attempts); item.put("complete", false);
        MigrationFixtureControl.resource(operation, item); // Save the ID even if the inspect itself fails.
        try {
            var info = dockerClient.inspectContainerCmd(createdId).exec(); validateIdentity(info);
            var mounts = new ArrayList<Map<String, String>>();
            for (var mount : info.getMounts()) mounts.add(Map.of("name", Objects.toString(mount.getName(), ""),
                    "destination", mount.getDestination().getPath()));
            require(mounts.stream().anyMatch(m -> m.get("destination").equals("/var/lib/mysql") && !m.get("name").isEmpty()), "MYSQL_MOUNT_INVENTORY");
            item.put("mounts", mounts); item.put("session", info.getConfig().getLabels().get("org.testcontainers.sessionId"));
            if (stage.equals("CREATED") && System.getProperty("crm051.controlMode", "suite").equals("inventory-fail")) {
                MigrationFixtureControl.resource(operation, item);
                throw new IllegalStateException("CRM051_INDUCED_INVENTORY_FAILURE");
            }
            item.put("image", info.getImageId()); item.put("daemon", daemon); item.put("complete", true);
            MigrationFixtureControl.resource(operation, item);
        } catch (Throwable error) { MigrationFixtureControl.inventoryFailure(operation, error); throw error; }
    }
    private void validateIdentity(InspectContainerResponse info) {
        require(createdId != null && createdId.equals(info.getId()), "CONTAINER_ID");
        require(IMAGE_ID.equals(info.getImageId()), "CONTAINER_IMAGE");
        var labels = info.getConfig().getLabels();
        require(run.equals(labels.get("crm.schema.run")) && operation.equals(labels.get("crm.schema.operation"))
                && resource.equals(labels.get("crm.schema.resource")), "CONTAINER_LABELS");
        require(labels.get("org.testcontainers.sessionId") != null, "SESSION_REQUIRED");
    }
    public void assertBound() {
        MigrationFixtureControl.requireActive();
        require(daemon.equals(dockerClient.infoCmd().exec().getId()), "DAEMON_BINDING");
        var info = dockerClient.inspectContainerCmd(createdId).exec();
        validateIdentity(info);
        validateUrl(getJdbcUrl(), getHost(), getMappedPort(3306), getDatabaseName());
        var ports = info.getNetworkSettings().getPorts().getBindings().get(ExposedPort.tcp(3306));
        require(ports != null && Arrays.stream(ports).anyMatch(p -> p.getHostPortSpec().equals("" + getMappedPort(3306))), "PORT_BINDING");
    }
    public static void validateUrl(String url, String host, int port, String schema) {
        require(Set.of("localhost", "127.0.0.1", "::1").contains(host), "LOCAL_HOST");
        URI uri;
        try { uri = URI.create(url.substring(5)); } catch (RuntimeException e) { throw new IllegalStateException("URL_INVALID"); }
        require(url.startsWith("jdbc:mysql:") && "mysql".equals(uri.getScheme()) && host.equals(uri.getHost())
                && port > 0 && port != 3306 && port == uri.getPort() && ("/" + schema).equals(uri.getPath())
                && uri.getUserInfo() == null && uri.getFragment() == null, "URL_BINDING");
        if (uri.getQuery() != null) {
            List<String> params = List.of(uri.getQuery().split("&"));
            require(params.size() == new HashSet<>(params).size() && params.stream().allMatch(Set.of(
                    "useSSL=false", "allowPublicKeyRetrieval=true", "connectTimeout=5000", "socketTimeout=10000")::contains), "URL_PARAMETERS");
        }
    }
    @Override public Connection createConnection(String query, Properties info) throws SQLException {
        require(query.isEmpty() && info.isEmpty(), "NO_CONNECTION_OVERRIDES");
        return connect();
    }
    public Connection connect() throws SQLException {
        MigrationFixtureControl.opening();
        try { return connectBound(); } finally { MigrationFixtureControl.finishedOpening(); }
    }
    private Connection connectBound() throws SQLException {
        assertBound();
        connections++;
        String url = getJdbcUrl() + "?useSSL=false&allowPublicKeyRetrieval=true&connectTimeout=5000&socketTimeout=10000";
        validateUrl(url, getHost(), getMappedPort(3306), getDatabaseName());
        Connection connection = DriverManager.getConnection(url, getUsername(), getPassword());
        try (var statement = connection.createStatement()) {
            MigrationFixtureControl.opened(connection);
            statement.setQueryTimeout(10);
            try (var rs = statement.executeQuery("SELECT VERSION(), DATABASE(), @@server_uuid")) {
                require(rs.next() && rs.getString(1).equals("8.0.36") && rs.getString(2).equals(getDatabaseName()), "SQL_IDENTITY");
                if (serverUuid == null) serverUuid = rs.getString(3);
                require(serverUuid.equals(rs.getString(3)), "SERVER_UUID_BINDING");
                System.out.println("CRM051_SQL operation=" + operation + " container=" + createdId + " schema=" + getDatabaseName()
                        + " serverUuid=" + serverUuid + " driver=" + connection.getMetaData().getDriverVersion() + " connection=" + connections);
            }
            return (Connection) Proxy.newProxyInstance(Connection.class.getClassLoader(), new Class<?>[]{Connection.class}, (proxy, method, args) -> {
                try {
                    Object result = method.invoke(connection, args);
                    if (method.getName().equals("close")) MigrationFixtureControl.closed(connection);
                    if (result instanceof Statement statementHandle) return Proxy.newProxyInstance(Statement.class.getClassLoader(),
                            new Class<?>[]{result instanceof PreparedStatement ? PreparedStatement.class : Statement.class}, (p, m, a) -> {
                                if (m.getName().startsWith("execute") && a != null && a.length > 0 && a[0] instanceof String sql
                                        && sql.stripLeading().toUpperCase(Locale.ROOT).startsWith("CREATE TABLE")) {
                                    MigrationFixtureControl.checkpoint("MIGRATE");
                                    if (System.getProperty("crm051.controlMode", "suite").equals("migrate")) {
                                        System.out.println("CRM051_CONTROL_SQL query=sleep start=true");
                                        statementHandle.execute("SELECT SLEEP(120)"); // Own-DB, test-only in-flight JDBC cancellation; installed SQL bytes unchanged.
                                    }
                                }
                                try { return m.invoke(statementHandle, a); } catch (InvocationTargetException error) { throw error.getCause(); }
                            });
                    return result;
                } catch (InvocationTargetException error) { throw error.getCause(); }
            });
        } catch (Throwable error) { connection.close(); MigrationFixtureControl.closed(connection); throw error; }
    }
    public String operation() { return operation; }
    @Override public void close() { MigrationFixtureControl.requireDatabaseClosable(); super.close(); }
    public int connectionCount() { return connections; }
    public int attemptCount() { return attempts; }
    private static String required(String key, String pattern) {
        String value = System.getenv(key); require(value != null && value.matches(pattern), key + "_REQUIRED"); return value;
    }
    public static void require(boolean value, String code) { if (!value) throw new IllegalStateException(code); }
}
