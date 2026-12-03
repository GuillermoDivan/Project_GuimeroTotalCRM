package com.Guimero.GestionTotal;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

import static com.Guimero.GestionTotal.PrivacyCase.require;

/** Fixed native/replay comparisons, original data inspected in RAM only. No MVC multipart pre-parser at this seam. */
public class HttpPerimeterContractWireTest {
    private static int comparisons;
    private static final List<Integer> results = new ArrayList<>();
    private static int scopeChecks;
    private static int scopeFailure;
    private static final List<Integer> scopeStatuses = new ArrayList<>();
    static byte[] multipart(String field, String filename, boolean twoFiles) {
        String body = "--fixture\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + filename + "\"\r\n\r\nx\r\n";
        body += twoFiles ? "--fixture\r\nContent-Disposition: form-data; name=\"other\"; filename=\"other.txt\"\r\n\r\ny\r\n"
                : "--fixture\r\nContent-Disposition: form-data; name=\"field\"\r\n\r\n" + field + "\r\n";
        return (body + "--fixture--\r\n").getBytes(StandardCharsets.UTF_8);
    }
    static void compare(HttpPerimeterWireFixture fixture, String query, String order, byte[] bytes) throws Exception {
        var headers = Map.of("Content-Type", "multipart/form-data; boundary=fixture", "X-CRM-Contract", order);
        var nativeReply = fixture.exchange("POST", "/swagger-ui/contract" + query, headers, bytes, false);
        var replayReply = fixture.exchange("POST", "/api/auth/login/contract" + query, headers, bytes, false);
        fixture.checkStatus(nativeReply, 200); fixture.checkStatus(replayReply, 200);
        var baseline = fixture.json.readTree(nativeReply.body()); var replay = fixture.json.readTree(replayReply.body());
        results.add(baseline.path("first").asInt()); results.add(replay.path("first").asInt());
        require(baseline.equals(replay)); comparisons++;
    }
    @Test void b20MultipartBudgetMatchesNativeBothAccessOrders() throws Exception {
        try (var c = new PrivacyCase(); var fixture = new HttpPerimeterWireFixture(c, "", false)) {
            for (int max : List.of(1, 2, -1)) {
                fixture.parserLimits(max, 50, 2097152, 1048576, 10485760, 262144);
                for (String order : List.of("PARTS_PARAMS", "PARAMS_PARTS")) compare(fixture, "", order, multipart(c.body, "a.txt", true));
            }
            fixture.parserLimits(2, 50, 2097152, 1048576, 10485760, 262144);
            for (String order : List.of("PARTS_PARAMS", "PARAMS_PARTS")) compare(fixture, "?same=a&same=b", order, multipart(c.body, "a.txt", false));
        }
    }
    @Test void b21MultipartFieldsCharsetReadersAndFilenameMatchNative() throws Exception {
        try (var c = new PrivacyCase(); var fixture = new HttpPerimeterWireFixture(c, "", false)) {
            for (String order : List.of("PARTS_PARAMS", "PARAMS_PARTS", "PARTS_STREAM", "PARTS_READER", "PARTS_CHARSET", "STREAM_PARTS", "READER_PARTS")) compare(fixture, "", order, multipart(c.body + "é", "fixture.txt", false));
            for (String name : List.of("simple.txt", "a\\b.txt")) compare(fixture, "", "PARTS_PARAMS", multipart(c.body, name, false));
        }
    }
    @Test void b22ParserFailuresRespectNativeLimitsWithLargerBodyBudget() throws Exception {
        try (var c = new PrivacyCase(); var fixture = new HttpPerimeterWireFixture(c, "", false)) {
            byte[] ordinary = multipart(c.body, "fixture.txt", false);
            fixture.parserLimits(10000, 1, 2097152, 1048576, 10485760, 1048576); compare(fixture, "", "PARTS_PARAMS", ordinary);
            fixture.parserLimits(10000, 50, 2097152, 1048576, 10485760, 1048576); fixture.partHeaderLimit(48); compare(fixture, "", "PARTS_PARAMS", ordinary); fixture.partHeaderLimit(512);
            for (int length : List.of(262144, 262145)) {
                fixture.parserLimits(10000, 50, 2097152, 262144, 10485760, 1048576);
                String file = c.body + "x".repeat(length - c.body.length());
                byte[] large = new String(ordinary, StandardCharsets.UTF_8).replace("\r\nx\r\n", "\r\n" + file + "\r\n").getBytes(StandardCharsets.UTF_8);
                compare(fixture, "", "PARTS_PARAMS", large);
            }
            fixture.parserLimits(10000, 50, 2097152, 1048576, 100, 1048576); compare(fixture, "", "PARTS_PARAMS", ordinary);
            fixture.parserLimits(10000, 50, 4, 1048576, 10485760, 1048576); compare(fixture, "", "PARTS_PARAMS", ordinary);
            fixture.parserLimits(10000, 50, 2097152, 1048576, 10485760, 1048576); compare(fixture, "", "PARTS_PARAMS", Arrays.copyOf(ordinary, ordinary.length - 12));
        }
    }
    private static void scoped(HttpPerimeterWireFixture fixture, HttpPerimeterWireFixture.Reply reply, int expected, boolean api, String marker) {
        fixture.checkStatus(reply, expected);
        if (!"no-referrer".equals(reply.header("Referrer-Policy"))) scopeFailure = 4;
        require("no-referrer".equals(reply.header("Referrer-Policy")));
        boolean csp = api ? com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterHeaders.API_CSP.equals(reply.header("Content-Security-Policy")) : reply.header("Content-Security-Policy") == null;
        if (!csp) scopeFailure = 1;
        else if (reply.header("Content-Security-Policy-Report-Only") != null) scopeFailure = 2;
        else if (marker != null && !marker.equals(reply.header("X-CRM-Test-Layer"))) scopeFailure = 3;
        require(api ? com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterHeaders.API_CSP.equals(reply.header("Content-Security-Policy")) : reply.header("Content-Security-Policy") == null);
        require(reply.header("Content-Security-Policy-Report-Only") == null);
        if (marker != null) require(marker.equals(reply.header("X-CRM-Test-Layer")));
        scopeStatuses.add(reply.status()); scopeChecks++;
    }
    @Test void b23PathsLazyFirewallResetErrorAndAsyncHaveRealScopes() throws Exception {
        try (var c = new PrivacyCase()) {
            for (String context : List.of("", "/api")) try (var fixture = new HttpPerimeterWireFixture(c, context, false)) {
                for (String path : List.of("/v3/api-docs", "/swagger-ui/index.html", "/swagger", "/error", "/apiary")) scoped(fixture, fixture.exchange("GET", path, Map.of(), fixture.large(262145), false), path.startsWith("/v3/") || path.startsWith("/swagger-ui/") ? 204 : 401, false, null);
                fixture.clearCalls();
                for (int length : List.of(1, 262145)) {
                    var bytes = length == 1 ? new byte[]{1} : fixture.large(length);
                    scoped(fixture, fixture.exchange("POST", "/api/auth/login/contract", Map.of("Origin", "http://localhost:4200", "X-Fixture", "\u0081"), bytes, false), 400, true, null);
                    require(fixture.state.rawBytes.get() == 0); fixture.noAdmissionCosts();
                }
                scoped(fixture, fixture.exchange("POST", "/api/auth/login/contract", Map.of("X-CRM-Contract", "RESET"), new byte[0], false), 204, true, "TCP_RESET");
                scoped(fixture, fixture.exchange("POST", "/api/auth/login/contract", Map.of("X-CRM-Contract", "ASYNC"), new byte[0], false), 204, true, "TCP_ASYNC_REJECTED");
                scoped(fixture, fixture.exchange("POST", "/swagger-ui/contract", Map.of("X-CRM-Contract", "ASYNC"), new byte[0], false), 204, false, "TCP_ASYNC_DISPATCH");
                fixture.identity(); fixture.errorPage(true);
                try {
                    var reply = fixture.exchange("POST", "/api/wire-contract", Map.of("X-CRM-Contract", "ERROR", "Authorization", "Bearer fixture-wire-access"), new byte[0], false);
                    scoped(fixture, reply, 400, false, "TCP_ERROR_DISPATCH");
                    require("true".equals(reply.header("X-CRM-Preserved")) && fixture.json.readTree(reply.body()).path("errorDispatch").asBoolean());
                }
                finally { fixture.errorPage(false); }
            }
        }
    }
    public static Map<String, Object> coverage() { return Map.of("comparisons", comparisons, "outcomes", List.copyOf(results), "scopeChecks", scopeChecks, "scopeStatuses", List.copyOf(scopeStatuses), "scopeFailure", scopeFailure); }
}
