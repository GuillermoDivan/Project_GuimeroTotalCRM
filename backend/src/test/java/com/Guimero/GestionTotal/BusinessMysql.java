package com.Guimero.GestionTotal;

import com.github.dockerjava.api.command.InspectContainerResponse;
import com.github.dockerjava.api.model.ExposedPort;
import com.github.dockerjava.api.model.PortBinding;
import com.github.dockerjava.api.model.Ports;
import java.sql.*;
import java.time.Duration;
import java.util.*;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.DockerImageName;

/** CRM-054 resource only. No JDBC readiness, no reuse/pull, one effective start attempt. */
final class BusinessMysql extends MySQLContainer<BusinessMysql> {
    static final String IMAGE = "sha256:a532724022429812ec797c285c1b540a644c15e248579c6bfdf12a8fbaab4964";
    final String operation = UUID.randomUUID().toString(), schema = "crm054_" + UUID.randomUUID().toString().replace("-", "");
    private final BusinessFixtureSession owner;
    private final String daemon;
    private String created, sqlUuid;
    private int attempts;
    private List<String> volumes = List.of();

    BusinessMysql(BusinessFixtureSession owner) throws Exception {
        super(DockerImageName.parse("mysql@" + IMAGE).asCompatibleSubstituteFor("mysql"));
        this.owner = owner; owner.active(true);
        String endpoint = System.getenv("DOCKER_HOST");
        require(endpoint != null); QaBoundary.validateDockerEndpoint(endpoint);
        require("127.0.0.1".equals(System.getenv("CRM_QA_DOCKER_ROUTE_HOST"))
                && !"true".equals(System.getenv("TESTCONTAINERS_RYUK_DISABLED")));
        daemon = System.getenv("CRM_QA_DOCKER_ID");
        BusinessFixtureMain.session(owner.ids, DockerClientFactory.SESSION_ID);
        require(daemon != null && daemon.equals(DockerClientFactory.instance().client().infoCmd().exec().getId()));
        withDatabaseName(schema).withUsername("business_test").withPassword(UUID.randomUUID().toString());
        owner.registry.register(PrivacyCanaries.Kind.PASSWORD, getPassword());
        withLabel("crm.qa.run", owner.ids.run()).withLabel("crm.qa.business", "CRM-054")
                .withLabel("crm.qa.operation", operation).withLabel("crm.qa.resource", owner.ids.resource().toString());
        withReuse(false).withImagePullPolicy(ignored -> false);
        withCreateContainerCmdModifier(command -> {
            checkActive(); require(daemon.equals(DockerClientFactory.instance().client().infoCmd().exec().getId()));
            command.getHostConfig().withPortBindings(new PortBinding(Ports.Binding.bindIp("127.0.0.1"), ExposedPort.tcp(3306)));
        });
        waitingFor(Wait.forLogMessage("[\\s\\S]*\\bmysqld(?:\\.exe)?: ready for connections\\.[^\\r\\n]*\\bport: 3306(?:[\\s,;]|$)[\\s\\S]*", 1).withStartupTimeout(Duration.ofSeconds(120)));
    }
    @Override protected void configure() { super.configure(); setStartupAttempts(1); require(getStartupAttempts() == 1); }
    @Override protected void containerIsCreated(String id) {
        created = id; attempts++; require(attempts == 1);
        inventory("CREATED"); // ID retained even if inspect/validation subsequently fails.
        inventoryReaper();
        var info = dockerClient.inspectContainerCmd(id).exec(); identity(info);
        volumes = info.getMounts().stream().map(mount -> {
            require(mount.getName() != null && mount.getName().matches("[a-f0-9]{64}") && "local".equals(mount.getDriver())
                    && Boolean.TRUE.equals(mount.getRW()) && "/var/lib/mysql".equals(mount.getDestination().getPath()));
            return mount.getName();
        }).toList();
        require(volumes.size() == 1); inventory("INVENTORIED");
    }
    private void inventoryReaper() {
        try {
            // TC1.21.3 has no public accessor. Read the actual factory-held object, never adopt by name/PID.
            var reaper = org.testcontainers.utility.ResourceReaper.instance();
            require(reaper.getClass().getName().equals("org.testcontainers.utility.RyukResourceReaper"));
            var field = reaper.getClass().getDeclaredField("ryukContainer"); field.setAccessible(true);
            var owned = (org.testcontainers.containers.GenericContainer<?>) field.get(reaper);
            String id = owned.getContainerId(); var info = dockerClient.inspectContainerCmd(id).exec();
            require(id.equals(info.getId()) && "true".equals(info.getConfig().getLabels().get("org.testcontainers.ryuk"))
                    && info.getName().equals("/testcontainers-ryuk-" + DockerClientFactory.SESSION_ID));
            BusinessFixtureMain.auxiliary(owner.ids, id, DockerClientFactory.SESSION_ID);
        } catch (Exception failure) { throw new IllegalStateException("BUSINESS_REAPER_INVENTORY_INCOMPLETE"); }
    }
    @Override protected void containerIsStarting(InspectContainerResponse info, boolean reused) { require(!reused); bound(); inventory("STARTING"); }
    @Override protected void waitUntilContainerStarted() { bound(); getWaitStrategy().waitUntilReady(this); bound(); }
    @Override protected void containerIsStarted(InspectContainerResponse info, boolean reused) { require(!reused); bound(); }
    private void checkActive() {
        try { owner.active(true); } catch (Exception failure) { throw new IllegalStateException("BUSINESS_MYSQL_ADMISSION_REJECTED"); }
    }
    private void identity(InspectContainerResponse info) {
        var labels = info.getConfig().getLabels();
        require(created != null && created.equals(info.getId()) && IMAGE.equals(info.getImageId())
                && owner.ids.run().equals(labels.get("crm.qa.run")) && operation.equals(labels.get("crm.qa.operation"))
                && owner.ids.resource().toString().equals(labels.get("crm.qa.resource"))
                && DockerClientFactory.SESSION_ID.equals(labels.get("org.testcontainers.sessionId")));
    }
    void bound() {
        checkActive(); require(daemon.equals(dockerClient.infoCmd().exec().getId()));
        var info = dockerClient.inspectContainerCmd(created).exec(); identity(info);
        var ports = info.getNetworkSettings().getPorts().getBindings().get(ExposedPort.tcp(3306));
        require(ports != null && ports.length == 1 && "127.0.0.1".equals(ports[0].getHostIp())
                && Integer.toString(getMappedPort(3306)).equals(ports[0].getHostPortSpec()) && getMappedPort(3306) != 3306);
        require(Set.of("localhost", "127.0.0.1").contains(getHost()));
    }
    String url() { bound(); return "jdbc:mysql://127.0.0.1:" + getMappedPort(3306) + "/" + schema + "?useSSL=false&allowPublicKeyRetrieval=true&connectTimeout=5000&socketTimeout=10000"; }
    Connection firstConnection() throws SQLException {
        var connection = DriverManager.getConnection(url(), getUsername(), getPassword());
        try { verifySql(connection); return connection; }
        catch (Throwable failure) { connection.close(); throw failure; }
    }
    void verifySql(Connection connection) throws SQLException {
        try (var statement = connection.createStatement()) {
            statement.setQueryTimeout(5);
            try (var rows = statement.executeQuery("SELECT VERSION(), DATABASE(), @@server_uuid")) {
                require(rows.next() && "8.0.36".equals(rows.getString(1)) && schema.equals(rows.getString(2)));
                if (sqlUuid == null) sqlUuid = rows.getString(3);
                require(sqlUuid != null && sqlUuid.equals(rows.getString(3)));
            }
        }
    }
    private void inventory(String stage) {
        require(created != null && created.matches("[a-f0-9]{64}"));
        // Fixed schema, validated non-secret identifiers only. Original tool diagnostics stay captured.
        BusinessFixtureMain.resource(owner.ids, created, DockerClientFactory.SESSION_ID, volumes, stage);
    }
    void disposeOwned() {
        if (created == null) return;
        require(daemon.equals(dockerClient.infoCmd().exec().getId()));
        identity(dockerClient.inspectContainerCmd(created).exec());
        stop();
        require(dockerClient.listContainersCmd().withShowAll(true).exec().stream().noneMatch(item -> created.equals(item.getId())));
        var remaining = dockerClient.listVolumesCmd().exec().getVolumes();
        require(remaining == null || remaining.stream().noneMatch(item -> volumes.contains(item.getName())));
        inventory("CLOSED"); created = null;
    }
    private static void require(boolean value) { if (!value) throw new IllegalStateException("BUSINESS_MYSQL_BINDING_REJECTED"); }
}
