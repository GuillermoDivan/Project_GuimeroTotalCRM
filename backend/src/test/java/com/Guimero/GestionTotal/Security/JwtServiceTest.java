package com.Guimero.GestionTotal.Security;

import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.TestFixtures;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import java.time.Instant;
import java.util.Date;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class JwtServiceTest {

    private static final String SECRET = "01234567890123456789012345678901";

    @Test
    void issueTokensContainsExpectedAccessAndRefreshClaims() {
        JwtService service = new JwtService(SECRET, 60_000, 120_000);
        User user = TestFixtures.user(RoleEnum.ADMIN, true);

        var tokens = service.issueTokens(user);
        Claims refresh = service.extractRefreshClaims(tokens.refresh());
        Claims access = Jwts.parser().verifyWith(service.getSigningKey()).build()
                .parseSignedClaims(tokens.access()).getPayload();

        assertEquals(user.getEmail(), refresh.getSubject());
        assertEquals("refresh", refresh.get("type", String.class));
        assertEquals("access", access.get("type", String.class));
        assertEquals("ADMIN", tokens.role());
        assertNotNull(refresh.getId());
    }

    @Test
    void refreshClaimsRejectAccessAndMalformedTokens() {
        JwtService service = new JwtService(SECRET, 60_000, 120_000);
        var tokens = service.issueTokens(TestFixtures.user(RoleEnum.USER, true));

        assertThrows(IllegalArgumentException.class, () -> service.extractRefreshClaims(tokens.access()));
        assertThrows(RuntimeException.class, () -> service.extractRefreshClaims("not-a-jwt"));
    }

    @Test
    void refreshClaimsRequireIdentityVersionAndJti() {
        JwtService service = new JwtService(SECRET, 60_000, 120_000);
        Instant now = Instant.now();
        String token = Jwts.builder()
                .subject("user@example.com")
                .claim("type", "refresh")
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(60)))
                .signWith(service.getSigningKey(), Jwts.SIG.HS256)
                .compact();

        assertThrows(IllegalArgumentException.class, () -> service.extractRefreshClaims(token));

        String missingSubject = Jwts.builder().id("id").claim("type", "refresh")
                .claim("userUpdatedAt", "version").issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(60))).signWith(service.getSigningKey(), Jwts.SIG.HS256).compact();
        assertThrows(IllegalArgumentException.class, () -> service.extractRefreshClaims(missingSubject));

        String missingVersion = Jwts.builder().id("id").subject("user@example.com").claim("type", "refresh")
                .issuedAt(Date.from(now)).expiration(Date.from(now.plusSeconds(60)))
                .signWith(service.getSigningKey(), Jwts.SIG.HS256).compact();
        assertThrows(IllegalArgumentException.class, () -> service.extractRefreshClaims(missingVersion));

        String missingId = Jwts.builder().subject("user@example.com").claim("type", "refresh")
                .claim("userUpdatedAt", "version").issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(60))).signWith(service.getSigningKey(), Jwts.SIG.HS256).compact();
        assertThrows(IllegalArgumentException.class, () -> service.extractRefreshClaims(missingId));
    }
}
