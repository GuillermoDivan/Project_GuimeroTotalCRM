package com.Guimero.GestionTotal;

import com.github.dockerjava.api.command.InspectContainerResponse;
import com.github.dockerjava.api.model.ExposedPort;
import com.github.dockerjava.api.model.PortBinding;
import com.github.dockerjava.api.model.Ports;
import java.net.InetAddress;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.DockerImageName;
import org.testcontainers.utility.ResourceReaper;

/** CRM-054 resource only. No JDBC readiness, no reuse/pull, one effective start attempt. */
final class BusinessMysql extends MySQLContainer<BusinessMysql> {
    static final String IMAGE = "sha256:a532724022429812ec797c285c1b540a644c15e248579c6bfdf12a8fbaab4964";
    final String operation = UUID.randomUUID().toString(), schema = "crm054_" + UUID.randomUUID().toString().replace("-", "");
    private final BusinessFixtureSession owner;
    private final String daemon;
    private String created, sqlUuid;
    private int attempts;
    private List<String> volumes = List.of();
    private final String route;
    private BusinessLoopbackRelay relay;
    private int recordedJdbcPort;
    private ContactCleanup contactCleanup;

    BusinessMysql(BusinessFixtureSession owner) throws Exception {
        super(DockerImageName.parse("mysql@" + IMAGE).asCompatibleSubstituteFor("mysql"));
        this.owner = owner; owner.active(true);
        String endpoint = System.getenv("DOCKER_HOST");
        require(endpoint != null); QaBoundary.validateDockerEndpoint(endpoint);
        route=System.getenv("CRM_QA_DOCKER_ROUTE_HOST");
        require(route != null && !"true".equals(System.getenv("TESTCONTAINERS_RYUK_DISABLED")));
        daemon = System.getenv("CRM_QA_DOCKER_ID");
        BusinessFixtureMain.session(owner.ids, DockerClientFactory.SESSION_ID);
        require(daemon != null && daemon.equals(DockerClientFactory.instance().client().infoCmd().exec().getId()));
        validateRoute(endpoint);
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
            var reaper = ResourceReaper.instance();
            require(reaper.getClass().getName().equals("org.testcontainers.utility.RyukResourceReaper"));
            var field = reaper.getClass().getDeclaredField("ryukContainer"); field.setAccessible(true);
            var owned = (GenericContainer<?>) field.get(reaper);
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
        require(route.equals(getHost()));
    }
    private void validateRoute(String endpoint) throws Exception {
        require(route.equals(System.getenv("TESTCONTAINERS_HOST_OVERRIDE")));
        if(Set.of("127.0.0.1","localhost").contains(route))return;
        require(System.getProperty("os.name").equals("Linux") && endpoint.startsWith("unix:///"));
        var socket=Path.of(URI.create(endpoint)).toRealPath();
        require((((Number)Files.getAttribute(socket,"unix:mode")).intValue() & 0170000)==0140000);
        String runner=System.getenv("CRM_QA_DOCKER_RUNNER_ID"), override=System.getenv("TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE");
        require(runner != null && runner.matches("[a-f0-9]{64}"));
        var own=DockerClientFactory.instance().client().inspectContainerCmd(runner).exec();
        String hostname=Files.readString(Path.of("/etc/hostname")).trim();
        require(runner.equals(own.getId()) && runner.startsWith(hostname) && hostname.equals(own.getConfig().getHostName())
                && "CRM-048".equals(own.getConfig().getLabels().get("crm.qa.runner")));
        require(override != null && own.getMounts().stream().anyMatch(m->{
            try{return Path.of(m.getDestination().getPath()).toRealPath().equals(socket) && override.equals(m.getSource());}
            catch(Exception failure){return false;}
        }));
        String gateway=Files.readAllLines(Path.of("/proc/net/route")).stream().map(line->line.trim().split("\\s+"))
                .filter(parts->parts.length>2 && parts[1].equals("00000000")).map(parts->{
                    String h=parts[2];return Integer.parseInt(h.substring(6,8),16)+"."+Integer.parseInt(h.substring(4,6),16)+"."+Integer.parseInt(h.substring(2,4),16)+"."+Integer.parseInt(h.substring(0,2),16);
                }).findFirst().orElse("");
        require(Set.of("host.docker.internal","gateway.docker.internal").contains(route) || route.equals(gateway));
        for(var address:InetAddress.getAllByName(route)) require(address.isLoopbackAddress() || address.isSiteLocalAddress());
    }
    synchronized String url() {
        bound();int port=getMappedPort(3306);
        if(!Set.of("localhost","127.0.0.1").contains(route)) {
            try { if(relay==null)relay=new BusinessLoopbackRelay(route,port);port=relay.port(); }
            catch(Exception failure){throw new IllegalStateException("BUSINESS_MYSQL_RELAY_INCOMPLETE");}
        }
        if(recordedJdbcPort==0){recordedJdbcPort=port;BusinessFixtureMain.route(created,route,getMappedPort(3306),port);}
        require(recordedJdbcPort==port);
        return "jdbc:mysql://127.0.0.1:"+port+"/"+schema+"?useSSL=false&allowPublicKeyRetrieval=true&connectTimeout=5000&socketTimeout=10000";
    }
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
    /** Inactive CONTACT-only reservation. The original holder exists BEFORE JDBC creation; never a pool or caller URL. */
    synchronized ContactCleanup reserveContactCleanup(BusinessFixtureSession expectedOwner) {
        bound(); require(owner == expectedOwner && created != null && sqlUuid != null && contactCleanup == null);
        return contactCleanup = new ContactCleanup();
    }
    final class ContactCleanup {
        private final BusinessFixtureSession originalOwner = owner;
        private final String originalContainer = created, originalUuid = sqlUuid, originalOperation = operation,
                originalSchema = schema, originalRun = owner.ids.run();
        private Connection connection;
        private boolean openAttempted, closeAttempted;
        private ContactCleanup() { }
        Connection openOriginal() throws SQLException {
            require(!openAttempted); openAttempted = true;
            connection = DriverManager.getConnection(url(), getUsername(), getPassword()); // FIRST returned reference.
            return connection;
        }
        void identity(Connection exact) throws SQLException {
            require(contactCleanup == this && exact != null && exact == connection && owner == originalOwner
                    && originalRun.equals(owner.ids.run()) && originalOperation.equals(operation)
                    && originalContainer.equals(created) && originalSchema.equals(schema) && originalUuid.equals(sqlUuid)
                    && !closeAttempted && !exact.isClosed() && exact.getAutoCommit() && schema.equals(exact.getCatalog()));
            verifySql(exact); // No active()/bound()/pool lookup: the SAME reserved connection remains usable after STOP.
        }
        void closeOriginal(Connection exact) throws SQLException {
            require(contactCleanup == this && exact == connection && exact != null && !closeAttempted);
            closeAttempted = true; exact.close(); require(exact.isClosed()); // A thrown close is UNKNOWN, never retried.
        }
    }
    private void inventory(String stage) {
        require(created != null && created.matches("[a-f0-9]{64}"));
        // Fixed schema, validated non-secret identifiers only. Original tool diagnostics stay captured.
        BusinessFixtureMain.resource(owner.ids, created, DockerClientFactory.SESSION_ID, volumes, stage);
    }
    void disposeOwned() {
        if(relay!=null) { try { relay.close(); } catch(Exception failure){throw new IllegalStateException("BUSINESS_MYSQL_RELAY_CLOSE_INCOMPLETE");} }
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
