package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Entities.EmailVerificationToken;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;

class BusinessClockTest {
    @Test void fixtureClockIsOwnedMonotonicAndZoneViewsShareItsInstant() {
        var first = new BusinessClock(); var second = new BusinessClock();
        var initial = first.instant(); var other = second.instant();
        var view = first.withZone(ZoneId.of("America/Argentina/Buenos_Aires"));
        first.advance(Duration.ofHours(48));
        assertEquals(initial.plusSeconds(172800), first.instant());
        assertEquals(first.instant(), view.instant()); assertEquals(other, second.instant());
        assertEquals(ZoneOffset.UTC, first.getZone()); assertSame(first, view.withZone(ZoneOffset.UTC));
        assertThrows(IllegalArgumentException.class, () -> first.advance(Duration.ofNanos(-1)));
        assertEquals(initial.plusSeconds(172800), first.instant());
        assertThrows(NullPointerException.class, () -> first.withZone(null));
    }
    @Test void prePersistRetainsExplicitCreatedAtAndInitializesOnlyMissingValue() {
        var explicit = Instant.parse("2030-01-01T00:00:00Z"); var token = new EmailVerificationToken();
        token.setCreatedAt(explicit); ReflectionTestUtils.invokeMethod(token, "onCreate");
        assertEquals(explicit, token.getCreatedAt());
        var fallback = new EmailVerificationToken(); var before = Instant.now();
        ReflectionTestUtils.invokeMethod(fallback, "onCreate");
        assertFalse(fallback.getCreatedAt().isBefore(before)); assertFalse(fallback.getCreatedAt().isAfter(Instant.now()));
    }
}
