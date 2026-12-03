package com.Guimero.GestionTotal;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.cors.CorsConfiguration;

import static com.Guimero.GestionTotal.PrivacyCase.require;

/** Pure bean characterization; no Spring refresh, sockets, DB, SMTP or real HTTP. */
public class HttpPerimeterConfigTest {
    private static final String CONFIGURED = "http://configured.example.invalid:4300";
    private CorsConfiguration cors(String path) {
        var value = new SecurityConfig().corsConfigurationSource(CONFIGURED).getCorsConfiguration(new MockHttpServletRequest("GET", path));
        require(value != null); return value;
    }
    @Test void p02LocalPatternsAndAdversaries() {
        var value = cors("/api/users");
        for (String origin : List.of("http://localhost:4301", "http://127.0.0.1:65500")) require(origin.equals(value.checkOrigin(origin)));
        for (String origin : List.of("http://unrelated.example.invalid", "http://localhost.evil:4301", "http://127.0.0.1.evil:4301",
                "https://localhost:4301", "http://[::1]:4301", "null")) require(value.checkOrigin(origin) == null);
        require(value.checkOrigin(null) == null);
    }
    @Test void p04ExactCorsContract() {
        for (String path : List.of("/api/users", "/actuator/metrics", "/swagger-ui/index.html", "/fixture-not-an-endpoint")) {
            var value = cors(path);
            require(value.getAllowedOriginPatterns().equals(List.of(CONFIGURED, "http://localhost:*", "http://127.0.0.1:*")));
            require(value.getAllowedMethods().equals(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")));
            require(value.getAllowedHeaders().equals(List.of("*")) && value.getExposedHeaders().equals(List.of("Retry-After")) && Boolean.FALSE.equals(value.getAllowCredentials()));
        }
    }
}
