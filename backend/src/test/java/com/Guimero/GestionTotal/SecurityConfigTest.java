package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.JwtService;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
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
    void jwtConverterRejectsMissingMalformedAndDisabledUserClaims() {
        UserRepository repository = Mockito.mock(UserRepository.class);
        var user = TestFixtures.user(RoleEnum.USER, true);
        var converter = config.jwtAuthenticationConverter(repository);
        Jwt missingUserId = Jwt.withTokenValue("token").header("alg", "HS256").claim("type", "access")
                .claim("userUpdatedAt", user.getUpdatedAt().toString()).subject(user.getEmail())
                .issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build();
        assertThrows(BadCredentialsException.class, () -> converter.convert(missingUserId));
        Jwt blankUserId = Jwt.withTokenValue("token").header("alg", "HS256").claim("type", "access")
                .claim("userId", " ").claim("userUpdatedAt", user.getUpdatedAt().toString()).subject(user.getEmail())
                .issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build();
        assertThrows(BadCredentialsException.class, () -> converter.convert(blankUserId));

        Jwt malformedUserId = Jwt.withTokenValue("token").header("alg", "HS256").claim("type", "access")
                .claim("userId", "not-a-uuid").claim("userUpdatedAt", user.getUpdatedAt().toString())
                .subject(user.getEmail()).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build();
        assertThrows(BadCredentialsException.class, () -> converter.convert(malformedUserId));

        when(repository.findById(user.getId())).thenReturn(Optional.of(TestFixtures.user(RoleEnum.USER, false)));
        assertThrows(BadCredentialsException.class, () -> converter.convert(jwt(user, "access")));
    }

    @Test
    void securityBeansCreateAuthenticationManagerAndJwtDecoder() {
        var detailsService = Mockito.mock(com.Guimero.GestionTotal.Security.DatabaseUserDetailsService.class);
        PasswordEncoder encoder = config.passwordEncoder();
        assertNotNull(config.authenticationManager(detailsService, encoder));
        JwtService jwtService = new JwtService("01234567890123456789012345678901", 60_000, 120_000);
        assertNotNull(config.jwtDecoder(jwtService));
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

        MockHttpServletRequest similarlyNamedRequest = new MockHttpServletRequest("GET", "/api/authentication");
        similarlyNamedRequest.addHeader("Authorization", "Bearer token");
        assertEquals("token", resolver.resolve(similarlyNamedRequest));
    }

    @Test
    void corsConfigurationAllowsLocalOriginsAndExpectedMethods() {
        var source = config.corsConfigurationSource("http://frontend.test");
        var cors = source.getCorsConfiguration(new MockHttpServletRequest("GET", "/api/users"));
        assertNotNull(cors);
        assertEquals("http://frontend.test", cors.checkOrigin("http://frontend.test"));
        assertEquals("http://localhost:4200", cors.checkOrigin("http://localhost:4200"));
        assertEquals("http://127.0.0.1:4300", cors.checkOrigin("http://127.0.0.1:4300"));
        assertNull(cors.checkOrigin("http://unrelated.test"));
        assertTrue(cors.getAllowedMethods().contains("DELETE"));
        assertTrue(cors.getExposedHeaders().contains("Retry-After"));
        assertFalse(cors.getAllowCredentials());
    }

    private Jwt jwt(com.Guimero.GestionTotal.Entities.User user, String type) {
        return Jwt.withTokenValue("token").header("alg", "HS256").claim("type", type)
                .claim("userId", user.getId().toString()).claim("userUpdatedAt", user.getUpdatedAt().toString())
                .subject(user.getEmail()).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build();
    }
}
