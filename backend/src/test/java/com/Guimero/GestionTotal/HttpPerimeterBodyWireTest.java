package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterHeaders;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

import static com.Guimero.GestionTotal.PrivacyCase.require;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

/** Four methods, two fixed serial selectors. Every request/response is synthetic, bounded and inspected only in RAM. */
public class HttpPerimeterBodyWireTest {
    private static final int N = 262144;
    private static final AtomicInteger BOUNDARIES = new AtomicInteger(), REPLAYS = new AtomicInteger(), FRAMING = new AtomicInteger(), EXPECTS = new AtomicInteger(), BOOTSTRAP_FAILURES = new AtomicInteger();
    private static int julControls;
    private static final List<Integer> FRAME_OUTCOMES = new ArrayList<>();
    private static final List<Boolean> FRAME_REACHED = new ArrayList<>();
    private static final List<Boolean> FRAME_DOWNSTREAM = new ArrayList<>();
    private static final List<Integer> FRAME_READS = new ArrayList<>();
    private static final List<Boolean> EXPECT_INTERIM = new ArrayList<>();
    private static final String ORIGIN = "http://localhost:4200";
    private static final Map<String, String> JSON = Map.of("Content-Type", "application/json", "Origin", ORIGIN);

    private void headers(HttpPerimeterWireFixture.Reply reply, boolean api, boolean cors) {
        require("no-referrer".equals(reply.header("Referrer-Policy")) && "nosniff".equals(reply.header("X-Content-Type-Options")));
        require("DENY".equals(reply.header("X-Frame-Options")) && "0".equals(reply.header("X-XSS-Protection")));
        require("no-cache, no-store, max-age=0, must-revalidate".equals(reply.header("Cache-Control")) && "no-cache".equals(reply.header("Pragma")) && "0".equals(reply.header("Expires")));
        require(reply.header("Strict-Transport-Security") == null && reply.header("Content-Security-Policy-Report-Only") == null);
        require(reply.header("Access-Control-Allow-Credentials") == null);
        require(api ? HttpPerimeterHeaders.API_CSP.equals(reply.header("Content-Security-Policy")) : reply.header("Content-Security-Policy") == null);
        if (cors) {
            require(ORIGIN.equals(reply.header("Access-Control-Allow-Origin")) && "Retry-After".equals(reply.header("Access-Control-Expose-Headers")));
            var vary = new HashSet<String>();
            for (var value : reply.headers().getOrDefault("vary", List.of())) for (var token : value.split(",")) vary.add(token.trim().toLowerCase(Locale.ROOT));
            require(vary.containsAll(Set.of("origin", "access-control-request-method", "access-control-request-headers")));
        }
    }
    private void oversize(HttpPerimeterWireFixture fixture, HttpPerimeterWireFixture.Reply reply, int readBytes) throws Exception {
        fixture.checkStatus(reply, 413); headers(reply, true, true);
        require(reply.header("Retry-After") == null && "application/json;charset=UTF-8".equalsIgnoreCase(reply.header("Content-Type")));
        var body = fixture.json.readTree(reply.body());
        require(body.size() == 4 && body.path("status").isIntegralNumber() && body.path("status").intValue() == 413);
        require(body.path("code").isTextual() && "REQUEST_BODY_TOO_LARGE".equals(body.path("code").textValue()));
        require(body.path("message").isTextual() && "El cuerpo de la solicitud supera el límite permitido".equals(body.path("message").textValue()));
        require(body.path("errors").isObject() && body.path("errors").isEmpty());
        fixture.privacy.diagnostic(body);
        require(fixture.state.rawBytes.get() == readBytes && fixture.state.afterAdmissionReads.get() == 0 && !fixture.state.downstream);
        fixture.noAdmissionCosts(); BOUNDARIES.incrementAndGet();
    }
    @Test void b09FixedLengthBoundaryOverLoopback() throws Exception {
        try (var privacy = new PrivacyCase()) {
            for (String context : List.of("", "/api")) try (var fixture = new HttpPerimeterWireFixture(privacy, context, false)) {
                for (int n : List.of(N - 1, N, N + 1)) {
                    fixture.clearCalls(); var bytes = fixture.contact(n);
                    if (n <= N) fixture.expectContact();
                    var reply = fixture.exchange("POST", "/api/contact-message", JSON, bytes, false);
                    if (n > N) oversize(fixture, reply, 0);
                    else {
                        fixture.checkStatus(reply, 201); headers(reply, true, true); fixture.verifyContactBody();
                        require(fixture.state.rawBytes.get() == n && fixture.state.afterAdmissionReads.get() == 0); BOUNDARIES.incrementAndGet();
                    }
                }
                fixture.clearCalls();
                var rejected = fixture.exchange("POST", "/api/contact-message", Map.of("Origin", "http://foreign.example.invalid"), fixture.large(N + 1), false);
                fixture.checkStatus(rejected, 403); headers(rejected, true, false);
                require("Invalid CORS request".equals(new String(rejected.body(), StandardCharsets.UTF_8)) && rejected.header("Access-Control-Allow-Origin") == null);
                require(fixture.state.rawBytes.get() == 0); fixture.noAdmissionCosts();
                var preflight = fixture.exchange("OPTIONS", "/api/users", Map.of("Origin", ORIGIN, "Access-Control-Request-Method", "GET"), fixture.large(N + 1), false);
                fixture.checkStatus(preflight, 200); headers(preflight, true, true); require(fixture.state.rawBytes.get() == 0); fixture.noAdmissionCosts();
                var options = fixture.exchange("OPTIONS", "/actuator/metrics", Map.of(), new byte[0], false);
                fixture.checkStatus(options, 401); headers(options, false, false); fixture.noAdmissionCosts();
                for (var role : List.of(com.Guimero.GestionTotal.Entities.Enum.RoleEnum.USER, com.Guimero.GestionTotal.Entities.Enum.RoleEnum.ADMIN)) {
                    fixture.identity(role);
                    var authorizedOptions = fixture.exchange("OPTIONS", "/actuator/metrics", Map.of("Authorization", "Bearer fixture-wire-access"), new byte[0], false);
                    fixture.checkStatus(authorizedOptions, role == com.Guimero.GestionTotal.Entities.Enum.RoleEnum.ADMIN ? 204 : 403); headers(authorizedOptions, false, false);
                    require((authorizedOptions.header("X-CRM-Test-Layer") != null) == (role == com.Guimero.GestionTotal.Entities.Enum.RoleEnum.ADMIN));
                }
                verify(fixture.decoder, times(2)).decode("fixture-wire-access");
                require(fixture.state.corsCalls.get() == 8);
            }
        }
    }
    @Test void b10ChunkedBoundaryOverLoopback() throws Exception {
        try (var privacy = new PrivacyCase(); var fixture = new HttpPerimeterWireFixture(privacy, "", false)) {
            for (int n : List.of(N, N + 1)) {
                fixture.clearCalls(); if (n == N) fixture.expectContact();
                var reply = fixture.exchange("POST", "/api/contact-message", JSON, fixture.contact(n), true);
                if (n > N) oversize(fixture, reply, N + 1);
                else { fixture.checkStatus(reply, 201); headers(reply, true, true); fixture.verifyContactBody(); require(fixture.state.rawBytes.get() == N && fixture.state.afterAdmissionReads.get() == 0); BOUNDARIES.incrementAndGet(); }
            }
            for (String method : List.of("PUT", "PATCH", "DELETE")) {
                fixture.clearCalls(); oversize(fixture, fixture.exchange(method, "/api/auth/login/replay", Map.of("Origin", ORIGIN, "Content-Type", "application/x-www-form-urlencoded"), fixture.large(N + 1), true), N + 1);
            }
            fixture.clearCalls(); oversize(fixture, fixture.exchange("POST", "/api/auth/login/replay", Map.of("Origin", ORIGIN, "Content-Type", "multipart/form-data; boundary=fixture"), fixture.large(N + 1), true), N + 1);
            fixture.clearCalls();
            var rejected = fixture.exchange("POST", "/api/contact-message", Map.of("Origin", "http://foreign.example.invalid"), fixture.large(N + 1), true);
            fixture.checkStatus(rejected, 403); require(fixture.state.rawBytes.get() == 0); fixture.noAdmissionCosts();
            require(fixture.state.corsCalls.get() == 7);
        }
    }
    @Test void b11MalformedFramingRemainsAConnectorOutcome() throws Exception {
        try (var privacy = new PrivacyCase(); var fixture = new HttpPerimeterWireFixture(privacy, "", false)) {
            var cases = List.of(
                    Map.of("Content-Length", "0\r\nContent-Length: 1"),
                    Map.of("Content-Length", "0", "Transfer-Encoding", "invalid"),
                    Map.of("Content-Length", "4", "Transfer-Encoding", "chunked"),
                    Map.of("Content-Length", "512"),
                    Map.of("Transfer-Encoding", "chunked"));
            var bytes = List.of(new byte[0], new byte[0], "0\r\n\r\n".getBytes(StandardCharsets.US_ASCII), "short".getBytes(StandardCharsets.UTF_8), "10\r\nabc".getBytes(StandardCharsets.US_ASCII));
            for (int i = 0; i < cases.size(); i++) {
                int before = fixture.state.entered.get();
                fixture.clearCalls(); var reply = fixture.framing("POST", "/api/contact-message", cases.get(i), bytes.get(i), true);
                require(reply.status() != 413 && (reply.status() == 0 || reply.status() >= 400)); fixture.noBusinessOrIdentity();
                boolean reached = fixture.state.entered.get() > before;
                FRAME_OUTCOMES.add(reply.status()); FRAME_REACHED.add(reached); FRAME_DOWNSTREAM.add(reached && fixture.state.downstream); FRAME_READS.add(reached ? fixture.state.rawBytes.get() : 0); FRAMING.incrementAndGet();
            }
            fixture.clearCalls();
            var denied = fixture.raw("POST", "/api/contact-message", Map.of("Expect", "100-continue", "Content-Length", Integer.toString(N + 1), "Origin", ORIGIN), new byte[0], false, false, true);
            oversize(fixture, denied, 0);
            require(denied.interim() == !HttpPerimeterWireFixture.continueTiming.equals("ON_REQUEST_BODY_READ"));
            EXPECT_INTERIM.add(denied.interim()); EXPECTS.incrementAndGet();
            fixture.clearCalls(); fixture.expectContact(); var compact = fixture.contact(512);
            var allowed = fixture.raw("POST", "/api/contact-message", Map.of("Expect", "100-continue", "Content-Length", "512", "Content-Type", "application/json", "Origin", ORIGIN), compact, false, false, true);
            fixture.checkStatus(allowed, 201); require(allowed.interim()); fixture.verifyContactBody(); EXPECT_INTERIM.add(allowed.interim()); EXPECTS.incrementAndGet();
            for (int remainder : List.of(HttpPerimeterWireFixture.maxSwallow - 1, HttpPerimeterWireFixture.maxSwallow + 1)) {
                require(remainder > N && remainder < 4 * 1024 * 1024);
                fixture.clearCalls(); var payload = fixture.large(remainder);
                var reply = fixture.framing("POST", "/api/contact-message", Map.of("Content-Length", Integer.toString(remainder), "Origin", ORIGIN), payload, false);
                require(reply.status() == 413 || reply.status() == 0); fixture.noAdmissionCosts();
                require(fixture.state.rawBytes.get() == 0); FRAME_OUTCOMES.add(reply.status()); FRAME_REACHED.add(true); FRAME_DOWNSTREAM.add(fixture.state.downstream); FRAME_READS.add(fixture.state.rawBytes.get()); FRAMING.incrementAndGet();
            }
        }
    }
    @Test void b12OwnedServerAndResourcesCloseWithoutResidue() throws Exception {
        try (var privacy = new PrivacyCase()) {
            for (String context : List.of("", "/api")) try (var fixture = new HttpPerimeterWireFixture(privacy, context, false)) {
                fixture.identity();
                for (String path : List.of("/swagger-ui/replay", "/api/wire-replay")) {
                    fixture.state.expectedParameters = Map.of("same", new String[]{"query", privacy.body, "second"}, "encoded", new String[]{"é"});
                    for (String method : List.of("POST", "PUT", "PATCH", "DELETE")) {
                        var form = ("same=" + privacy.body + "&same=second&encoded=%C3%A9").getBytes(StandardCharsets.UTF_8);
                        var reply = fixture.exchange(method, path + "?same=query", Map.of("Content-Type", "application/x-www-form-urlencoded", "Origin", ORIGIN, "Authorization", "Bearer fixture-wire-access"), form, method.equals("PATCH"));
                        fixture.checkStatus(reply, 204); headers(reply, path.startsWith("/api/"), true); require("TCP_SERVLET_REPLAY_SEAM".equals(reply.header("X-CRM-Test-Layer")));
                        if (path.startsWith("/api/")) require(fixture.state.rawBytes.get() == form.length && fixture.state.afterAdmissionReads.get() == 0);
                        REPLAYS.incrementAndGet();
                    }
                    fixture.state.expectedParameters = Map.of("field", new String[]{privacy.body});
                    var multipart = "--fixture\r\nContent-Disposition: form-data; name=\"field\"\r\n\r\n" + privacy.body + "\r\n--fixture\r\nContent-Disposition: form-data; name=\"file\"; filename=\"fixture.txt\"\r\nContent-Type: text/plain\r\n\r\n" + privacy.body + "\r\n--fixture--\r\n";
                    var reply = fixture.exchange("POST", path, Map.of("Content-Type", "multipart/form-data; boundary=fixture", "Origin", ORIGIN, "Authorization", "Bearer fixture-wire-access"), multipart.getBytes(StandardCharsets.UTF_8), context.equals("/api"));
                    fixture.checkStatus(reply, 204); headers(reply, path.startsWith("/api/"), true); REPLAYS.incrementAndGet();
                }
                fixture.clearCalls();
                var docs = fixture.exchange("GET", "/swagger-ui/index.html", Map.of(), fixture.large(N + 1), false);
                fixture.checkStatus(docs, 204); headers(docs, false, false); require("TCP_AUTHORIZATION_SEAM".equals(docs.header("X-CRM-Test-Layer")));
                oversize(fixture, fixture.exchange("GET", "/api/unknown", Map.of("Origin", ORIGIN), fixture.large(N + 1), false), 0);
                oversize(fixture, fixture.exchange("POST", "/api/auth/login/replay", Map.of("Origin", ORIGIN, "Content-Type", "multipart/form-data; boundary=fixture"), fixture.large(N + 1), false), 0);
                for (String method : List.of("PUT", "PATCH", "DELETE")) oversize(fixture, fixture.exchange(method, "/api/auth/login/replay", Map.of("Origin", ORIGIN, "Content-Type", "application/x-www-form-urlencoded"), fixture.large(N + 1), false), 0);
            }
            try { new HttpPerimeterWireFixture(privacy, "", true); throw new AssertionError("BOOTSTRAP_CONTROL_MISSING"); }
            catch (HttpPerimeterWireFixture.ControlledBootstrapFailure expected) { BOOTSTRAP_FAILURES.incrementAndGet(); }
            julControls = PerimeterJulCapture.verifyControls(privacy);
        }
    }
    public static Map<String, Object> coverage() { return Map.ofEntries(Map.entry("boundaries", BOUNDARIES.get()), Map.entry("replays", REPLAYS.get()), Map.entry("framing", FRAMING.get()), Map.entry("expects", EXPECTS.get()), Map.entry("bootstrapFailures", BOOTSTRAP_FAILURES.get()), Map.entry("julControls", julControls), Map.entry("frameOutcomes", List.copyOf(FRAME_OUTCOMES)), Map.entry("frameReached", List.copyOf(FRAME_REACHED)), Map.entry("frameDownstream", List.copyOf(FRAME_DOWNSTREAM)), Map.entry("frameReads", List.copyOf(FRAME_READS)), Map.entry("expectInterim", List.copyOf(EXPECT_INTERIM))); }
}
