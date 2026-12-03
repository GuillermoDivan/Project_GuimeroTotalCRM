package com.Guimero.GestionTotal.Security;

import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.SecurityConfig;
import com.Guimero.GestionTotal.TestFixtures;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Date;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.JwtValidationException;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class JwtClockTest {
    private static final String SECRET = "01234567890123456789012345678901";
    private static final class TestClock extends Clock {
        Instant now = Instant.parse("2030-01-01T00:00:00Z");
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return Clock.fixed(now, zone); }
        @Override public Instant instant() { return now; }
    }
    @Test void emissionRefreshParserAndNimbusAccessValidatorShareTheSuppliedClock() {
        var clock = new TestClock(); var jwt = new JwtService(SECRET, 7_200_000, 172_800_000, clock);
        var tokens = jwt.issueTokens(TestFixtures.user(RoleEnum.USER, true));
        var claims = jwt.extractRefreshClaims(tokens.refresh());
        assertEquals(Date.from(clock.now), claims.getIssuedAt());
        assertEquals(clock.now.plus(Duration.ofHours(48)), claims.getExpiration().toInstant());
        var decoder = new SecurityConfig().jwtDecoder(jwt);
        assertDoesNotThrow(() -> decoder.decode(tokens.access()));
        clock.now = clock.now.plus(Duration.ofHours(2)).plusSeconds(59);
        assertDoesNotThrow(() -> decoder.decode(tokens.access())); // Existing Nimbus skew is 60s.
        clock.now = clock.now.plusSeconds(2);
        assertThrows(JwtValidationException.class, () -> decoder.decode(tokens.access()));
        assertDoesNotThrow(() -> jwt.extractRefreshClaims(tokens.refresh()));
        clock.now = claims.getExpiration().toInstant().plusSeconds(1);
        assertThrows(io.jsonwebtoken.ExpiredJwtException.class, () -> jwt.extractRefreshClaims(tokens.refresh()));
    }
    @Test void defaultClockAndLegacyConstructorRemainUtcAndNullClockIsRejected() {
        assertEquals(ZoneOffset.UTC, new SecurityConfig().applicationClock().getZone());
        assertEquals(ZoneOffset.UTC, new JwtService(SECRET, 60000, 120000).getClock().getZone());
        assertThrows(NullPointerException.class, () -> new JwtService(SECRET, 60000, 120000, null));
    }
}
