package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.SecurityConfig;
import io.jsonwebtoken.Jwts;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;

class SecurityConfigTest {

    private final SecurityConfig config = new SecurityConfig();

    @Test
    void passwordEncoderMatchesAndRejectsWrongPassword() {
        var encoder = config.passwordEncoder();
        String hash = encoder.encode("secret");
        assertTrue(encoder.matches("secret", hash));
        assertFalse(encoder.matches("wrong", hash));
    }

    @Test
    void jwtConverterLoadsEnabledUserAndRole() {
        UserRepository repository = Mockito.mock(UserRepository.class);
        var user = TestFixtures.user(RoleEnum.ADMIN, true);
        when(repository.findById(user.getId())).thenReturn(Optional.of(user));
        var converter = config.jwtAuthenticationConverter(repository);
        Jwt jwt = jwt(user, "access");

        Authentication authentication = converter.convert(jwt);

        assertNotNull(authentication);
        assertEquals(user.getEmail(), authentication.getName());
        assertTrue(authentication.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN")));
    }

    @Test
    void jwtConverterRejectsRefreshMissingUserAndStaleUser() {
        UserRepository repository = Mockito.mock(UserRepository.class);
        var user = TestFixtures.user(RoleEnum.USER, true);
        var converter = config.jwtAuthenticationConverter(repository);
        assertThrows(BadCredentialsException.class, () -> converter.convert(jwt(user, "refresh")));

        when(repository.findById(user.getId())).thenReturn(Optional.empty());
        assertThrows(BadCredentialsException.class, () -> converter.convert(jwt(user, "access")));

        when(repository.findById(user.getId())).thenReturn(Optional.of(TestFixtures.user(RoleEnum.USER, true)));
        Jwt stale = Jwt.withTokenValue("token").header("alg", "HS256").claim("type", "access")
                .claim("userId", user.getId().toString()).claim("userUpdatedAt", "old")
                .subject(user.getEmail()).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build();
        assertThrows(BadCredentialsException.class, () -> converter.convert(stale));
    }

    @Test
    void bearerResolverIgnoresAuthEndpointsOnly() throws Exception {
        var resolver = config.bearerTokenResolver();
        MockHttpServletRequest authRequest = new MockHttpServletRequest("GET", "/api/auth/login");
        authRequest.addHeader("Authorization", "Bearer token");
        assertNull(resolver.resolve(authRequest));

        MockHttpServletRequest apiRequest = new MockHttpServletRequest("GET", "/api/users");
        apiRequest.addHeader("Authorization", "Bearer token");
        assertEquals("token", resolver.resolve(apiRequest));
    }

    @Test
    void corsConfigurationAllowsLocalOriginsAndExpectedMethods() {
        var source = config.corsConfigurationSource("http://frontend.test");
        var cors = source.getCorsConfiguration(new MockHttpServletRequest("GET", "/api/users"));
        assertNotNull(cors);
        assertEquals("http://localhost:4200", cors.checkOrigin("http://localhost:4200"));
        assertTrue(cors.getAllowedMethods().contains("DELETE"));
        assertFalse(cors.getAllowCredentials());
    }

    private Jwt jwt(com.Guimero.GestionTotal.Entities.User user, String type) {
        return Jwt.withTokenValue("token").header("alg", "HS256").claim("type", type)
                .claim("userId", user.getId().toString()).claim("userUpdatedAt", user.getUpdatedAt().toString())
                .subject(user.getEmail()).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build();
    }
}
