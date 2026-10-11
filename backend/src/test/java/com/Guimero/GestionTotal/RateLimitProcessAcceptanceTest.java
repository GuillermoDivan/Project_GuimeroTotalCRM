package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitProperties;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

class RateLimitProcessAcceptanceTest {
    private final ObjectMapper json = new ObjectMapper();
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).version(HttpClient.Version.HTTP_1_1).build();
    private final String login = "{\"email\":\"process@example.test\",\"password\":\"process-password-123\"}";
    private final String contact = "{\"name\":\"Fixture\",\"email\":\"process-contact@example.test\",\"subject\":\"Fixture\",\"message\":\"Synthetic fixture\"}";

    @Test @Timeout(240)
    void restartLosesBucketsAndRefreshIdsAndExternalGroupsChangeWithoutRebuilding() throws Exception {
        String compiled = compiledDigest();
        String refresh;
        long oldPid;
        try (var instance = new Instance()) {
            oldPid = instance.process.pid();
            var allowed = post(instance, "/api/auth/login", login);
            assertEquals(200, allowed.statusCode());
            refresh = json.readTree(allowed.body()).get("refresh").asText();
            assertEquals(429, post(instance, "/api/auth/login", login).statusCode());
        }
        try (var instance = new Instance()) {
            assertNotEquals(oldPid, instance.process.pid());
            assertEquals(200, post(instance, "/api/auth/login", login).statusCode()); // Exhausted before actual process exit.
            assertEquals(429, post(instance, "/api/auth/login", login).statusCode());
            assertEquals(401, post(instance, "/api/auth/refresh", json.writeValueAsString(Map.of("refresh", refresh))).statusCode());
        }
        // Application enforces; public auth/search observe, contact enforces. Actual bound config, not object mutation.
        try (var instance = new Instance("--security.rate-limit.operations.auth-login=observe",
                "--security.rate-limit.operations.authenticated-search=observe")) {
            String access = json.readTree(post(instance, "/api/auth/login", login).body()).get("access").asText();
            assertEquals(200, post(instance, "/api/auth/login", login).statusCode());
            assertEquals(200, get(instance, "/api/users", access).statusCode());
            assertEquals(200, get(instance, "/api/users", access).statusCode());
            assertEquals(201, post(instance, "/api/contact-message", contact).statusCode());
            assertEquals(429, post(instance, "/api/contact-message", contact).statusCode());
            assertTrue(metric(instance, access, "auth-login-email", "would-reject") > 0);
            assertTrue(metric(instance, access, "auth-login-pair", "would-reject") > 0);
            assertTrue(metric(instance, access, "authenticated-search-user", "would-reject") > 0);
        }
        try (var instance = new Instance("--security.rate-limit.mode=observe",
                "--security.rate-limit.operations.contact=enforce", "--security.rate-limit.operations.authenticated-search=disabled")) {
            String access = json.readTree(post(instance, "/api/auth/login", login).body()).get("access").asText();
            assertEquals(201, post(instance, "/api/contact-message", contact).statusCode());
            assertEquals(201, post(instance, "/api/contact-message", contact).statusCode()); // Global observe ceiling.
            assertTrue(metric(instance, access, "contact-email", "would-reject") > 0);
            assertEquals(200, get(instance, "/api/users", access).statusCode());
            assertEquals(200, get(instance, "/api/users", access).statusCode());
        }
        try (var instance = new Instance("--security.rate-limit.policies.auth-login-ip.capacity=2",
                "--security.rate-limit.policies.auth-login-email.capacity=2", "--security.rate-limit.policies.auth-login-pair.capacity=2")) {
            assertEquals(200, post(instance, "/api/auth/login", login).statusCode());
            assertEquals(200, post(instance, "/api/auth/login", login).statusCode());
            assertEquals(429, post(instance, "/api/auth/login", login).statusCode());
        }
        try (var instance = new Instance("--server.address=::1")) {
            assertEquals(200, post(instance, "/api/auth/login", login).statusCode());
            var spoofed = HttpRequest.newBuilder(URI.create(instance.base + "/api/auth/login"))
                    .timeout(Duration.ofSeconds(10)).header("Content-Type", "application/json")
                    .header("X-Forwarded-For", "2001:db8::99").header("Forwarded", "for=2001:db8::100")
                    .POST(HttpRequest.BodyPublishers.ofString(login)).build();
            assertEquals(429, client.send(spoofed, HttpResponse.BodyHandlers.ofString()).statusCode());
        }
        assertEquals(compiled, compiledDigest());
    }

    private double metric(Instance instance, String token, String policy, String result) throws Exception {
        var response = get(instance, "/actuator/metrics/crm.rate.limit.decisions?tag=policy:" + policy + "&tag=result:" + result, token);
        assertEquals(200, response.statusCode());
        return json.readTree(response.body()).get("measurements").get(0).get("value").asDouble();
    }
    private HttpResponse<String> post(Instance instance, String path, String body) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create(instance.base + path)).timeout(Duration.ofSeconds(10))
                .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
    }
    private HttpResponse<String> get(Instance instance, String path, String access) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create(instance.base + path)).timeout(Duration.ofSeconds(10))
                .header("Authorization", "Bearer " + access).GET().build(), HttpResponse.BodyHandlers.ofString());
    }
    private String compiledDigest() throws Exception {
        try (var code = RateLimitProperties.class.getResourceAsStream("RateLimitProperties.class")) {
            return HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(code.readAllBytes()));
        }
    }
    private static class Instance implements AutoCloseable {
        final Process process;
        final String base;
        Instance(String... overrides) throws Exception {
            var command = new ArrayList<>(List.of(System.getProperty("java.home") + "/bin/java.exe", "-cp",
                    System.getProperty("surefire.test.class.path", System.getProperty("java.class.path")), RateLimitProcessFixture.class.getName(),
                    "--server.address=127.0.0.1", "--server.port=0", "--server.forward-headers-strategy=none", "--spring.devtools.restart.enabled=false",
                    "--spring.datasource.url=jdbc:h2:mem:gestiontotal-process-qa;MODE=MySQL;DB_CLOSE_DELAY=-1",
                    "--spring.datasource.username=sa", "--spring.datasource.password=", "--spring.jpa.hibernate.ddl-auto=create-drop",
                    "--spring.jpa.hibernate.naming.physical-strategy=org.hibernate.boot.model.naming.PhysicalNamingStrategyStandardImpl",
                    "--spring.jpa.show-sql=false", "--spring.jpa.open-in-view=false",
                    "--security.jwt.secret=01234567890123456789012345678901", "--spring.mail.username=fixture@example.test",
                    "--spring.mail.password=synthetic-no-external-smtp", "--contact.notification.to=fixture@example.test",
                    "--management.health.mail.enabled=false", "--management.endpoints.web.exposure.include=health,metrics",
                    "--security.rate-limit.mode=enforce", "--security.rate-limit.policies.auth-login-ip.capacity=1",
                    "--security.rate-limit.policies.auth-login-ip.window=1h", "--security.rate-limit.policies.auth-login-email.capacity=1",
                    "--security.rate-limit.policies.auth-login-email.window=1h", "--security.rate-limit.policies.auth-login-pair.capacity=1",
                    "--security.rate-limit.policies.auth-login-pair.window=1h", "--security.rate-limit.policies.contact-email.capacity=1",
                    "--security.rate-limit.policies.contact-email.window=1h", "--security.rate-limit.policies.authenticated-search-user.capacity=1",
                    "--security.rate-limit.policies.authenticated-search-user.window=1h", "--logging.level.root=WARN"));
            for (String override : overrides) {
                String prefix = override.substring(0, override.indexOf('=') + 1);
                command.removeIf(argument -> argument.startsWith(prefix));
                command.add(override);
            }
            process = new ProcessBuilder(command).redirectErrorStream(true).start();
            var port = new CompletableFuture<Integer>();
            var diagnostic = new ArrayDeque<String>();
            Thread output = new Thread(() -> {
                try (var reader = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        synchronized (diagnostic) { if (diagnostic.size() == 20) diagnostic.removeFirst(); diagnostic.addLast(line); }
                        if (line.startsWith("DDOS_FIXTURE_PORT=")) port.complete(Integer.parseInt(line.substring("DDOS_FIXTURE_PORT=".length())));
                    }
                    if (!port.isDone()) port.completeExceptionally(new IOException("Owned fixture exited before readiness: " + diagnostic));
                } catch (Exception e) { port.completeExceptionally(e); }
            }, "ddos-owned-process-output");
            output.setDaemon(true); output.start();
            String host = command.contains("--server.address=::1") ? "[::1]" : "127.0.0.1";
            try { base = "http://" + host + ":" + port.get(45, TimeUnit.SECONDS); }
            catch (Exception failure) { process.destroyForcibly(); process.waitFor(10, TimeUnit.SECONDS); throw failure; }
        }
        @Override public void close() throws Exception {
            process.destroy();
            if (!process.waitFor(10, TimeUnit.SECONDS)) { process.destroyForcibly(); assertTrue(process.waitFor(10, TimeUnit.SECONDS)); }
        }
    }
}
