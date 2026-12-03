package com.Guimero.GestionTotal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicReference;

/** An owned fixture object, never a static clock, environment override or HTTP time endpoint. */
final class BusinessClock extends Clock {
    private final AtomicReference<Instant> now = new AtomicReference<>(Instant.now());
    @Override public ZoneId getZone() { return ZoneOffset.UTC; }
    @Override public Clock withZone(ZoneId zone) {
        Objects.requireNonNull(zone);
        if (zone.equals(ZoneOffset.UTC)) return this;
        var owner = this;
        return new Clock() {
            @Override public ZoneId getZone() { return zone; }
            @Override public Clock withZone(ZoneId next) { return owner.withZone(next); }
            @Override public Instant instant() { return owner.instant(); }
        };
    }
    @Override public Instant instant() { return now.get(); }
    void advance(Duration elapsed) {
        if (elapsed.isNegative()) throw new IllegalArgumentException("BUSINESS_CLOCK_REVERSE_REJECTED");
        now.updateAndGet(value -> value.plus(elapsed));
    }
}
