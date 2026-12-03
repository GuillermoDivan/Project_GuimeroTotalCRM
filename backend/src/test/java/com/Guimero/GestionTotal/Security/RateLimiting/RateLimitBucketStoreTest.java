package com.Guimero.GestionTotal.Security.RateLimiting;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.IntFunction;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.core.env.MapPropertySource;
import org.springframework.scheduling.annotation.EnableScheduling;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RateLimitBucketStoreTest {
    private final RateLimitProperties properties = new RateLimitProperties();
    private final AtomicLong clock = new AtomicLong();
    private final RateLimitBucketStore store = new RateLimitBucketStore(properties, clock::get);

    @Test void refillAndCeilingUseControlledTime() {
        properties.getPolicies().put("auth-login-ip", new RateLimitProperties.Policy(1, Duration.ofMillis(1200)));
        assertTrue(store.consume("auth-login-ip", "ip").allowed());
        assertEquals(2, store.consume("auth-login-ip", "ip").retryAfterSeconds());
        clock.set(200_000_000);
        assertEquals(1, store.consume("auth-login-ip", "ip").retryAfterSeconds());
        clock.set(1_200_000_000);
        assertTrue(store.consume("auth-login-ip", "ip").allowed());
    }

    @Test void everyDimensionHasAnIndependentBudget() {
        properties.getPolicies().forEach((name, policy) -> {
            for (int i = 0; i < policy.getCapacity(); i++) assertTrue(store.consume(name, "same").allowed(), name);
            assertFalse(store.consume(name, "same").allowed(), name);
            assertTrue(store.consume(name, "other").allowed(), name);
        });
    }

    @Test void sameKeyConcurrentConsumptionCannotOverdraw() throws Exception {
        properties.getPolicies().put("auth-login-ip", new RateLimitProperties.Policy(8, Duration.ofMinutes(1)));
        var results = concurrent(200, i -> store.consume("auth-login-ip", "same"));
        assertEquals(8, results.stream().filter(RateLimitBucketStore.Decision::allowed).count());
        assertEquals(1, store.size());
    }

    @Test void concurrentNewKeysCannotExceedCardinalityOrKeepExtraMetadata() throws Exception {
        properties.setMaxBuckets(17);
        var results = concurrent(500, i -> store.consume("auth-login-ip", Integer.toString(i)));
        assertEquals(17, store.size());
        assertEquals(483, results.stream().filter(RateLimitBucketStore.Decision::degraded).count());
        assertTrue(results.stream().allMatch(RateLimitBucketStore.Decision::allowed));
        clock.set(Duration.ofHours(1).toNanos());
        store.cleanupExpired();
        assertEquals(0, store.size());
        assertEquals(17, store.expirations());
        assertFalse(store.consume("auth-login-ip", "new").degraded());
    }

    @Test void shortTtlAndConsumptionNearExpiryCannotResetBudget() {
        properties.setBucketTtl(Duration.ofSeconds(1));
        properties.getPolicies().put("auth-register-email", new RateLimitProperties.Policy(1, Duration.ofHours(1)));
        store.consume("auth-register-email", "email");
        clock.set(Duration.ofHours(1).minusSeconds(1).toNanos());
        assertFalse(store.consume("auth-register-email", "email").allowed());
        clock.set(Duration.ofHours(1).toNanos());
        assertTrue(store.consume("auth-register-email", "email").allowed());
        clock.addAndGet(Duration.ofSeconds(1).toNanos());
        store.cleanupExpired();
        assertFalse(store.consume("auth-register-email", "email").allowed());
        clock.addAndGet(Duration.ofHours(1).toNanos());
        store.cleanupExpired();
        assertEquals(0, store.size());
    }

    @Test void backwardsClockDoesNotRefillTwiceAndRestartLosesState() {
        properties.getPolicies().put("auth-login-ip", new RateLimitProperties.Policy(1, Duration.ofSeconds(2)));
        store.consume("auth-login-ip", "ip");
        clock.set(1_000_000_000);
        assertFalse(store.consume("auth-login-ip", "ip").allowed());
        clock.set(0);
        assertFalse(store.consume("auth-login-ip", "ip").allowed());
        clock.set(1_000_000_000);
        assertFalse(store.consume("auth-login-ip", "ip").allowed());
        assertTrue(new RateLimitBucketStore(properties, clock::get).consume("auth-login-ip", "ip").allowed());
    }

    @Test void invalidConfigurationIsVisibleRatherThanSilentlyPermissive() {
        properties.getPolicies().get("auth-login-ip").setCapacity(0);
        assertThrows(IllegalArgumentException.class, properties::validate);
        properties.getPolicies().get("auth-login-ip").setCapacity(1);
        properties.setBucketTtl(Duration.ofDays(366));
        assertThrows(IllegalArgumentException.class, properties::validate);
    }

    @Test void scheduledCleanupReclaimsCapacityWithoutTraffic() throws Exception {
        try (var context = new AnnotationConfigApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("fixture",
                    Map.of("security.rate-limit.cleanup-interval", "20ms")));
            context.register(CleanupFixture.class);
            context.refresh();
            var scheduled = context.getBean(RateLimitBucketStore.class);
            scheduled.consume("auth-login-ip", "one");
            long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(2);
            while (scheduled.size() != 0 && System.nanoTime() < until) Thread.sleep(10);
            assertEquals(0, scheduled.size());
            assertEquals(1, scheduled.expirations());
        }
    }

    @Test void cleanupCannotDetachAConsumptionAlreadyInsideItsAtomicSection() throws Exception {
        properties.setBucketTtl(Duration.ofSeconds(1));
        properties.getPolicies().get("auth-login-ip").setCapacity(1);
        properties.getPolicies().get("auth-login-ip").setWindow(Duration.ofSeconds(1));
        var captured = new CountDownLatch(1);
        var resume = new CountDownLatch(1);
        var reads = new AtomicInteger();
        var time = new AtomicLong();
        var raced = new RateLimitBucketStore(properties, () -> {
            long now = time.get();
            if (reads.incrementAndGet() == 2) {
                captured.countDown();
                try { if (!resume.await(5, TimeUnit.SECONDS)) throw new AssertionError("Fixture did not resume"); }
                catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new AssertionError(e); }
            }
            return now;
        });
        assertTrue(raced.consume("auth-login-ip", "same").allowed());
        try (var pool = Executors.newFixedThreadPool(2)) {
            var consume = pool.submit(() -> raced.consume("auth-login-ip", "same"));
            assertTrue(captured.await(5, TimeUnit.SECONDS));
            time.set(Duration.ofSeconds(1).toNanos());
            var clean = pool.submit(raced::cleanupExpired);
            try { assertFalse(clean.isDone()); } finally { resume.countDown(); }
            assertFalse(consume.get(5, TimeUnit.SECONDS).allowed());
            clean.get(5, TimeUnit.SECONDS);
            assertEquals(0, raced.size());
            assertEquals(1, raced.expirations());
            assertTrue(raced.consume("auth-login-ip", "same").allowed());
            assertFalse(raced.consume("auth-login-ip", "same").allowed());
        } finally { resume.countDown(); }
    }

    @TestConfiguration
    @EnableScheduling
    static class CleanupFixture {
        @Bean RateLimitProperties fixtureProperties() {
            var properties = new RateLimitProperties();
            properties.setBucketTtl(Duration.ofMillis(20));
            properties.getPolicies().get("auth-login-ip").setWindow(Duration.ofMillis(20));
            return properties;
        }
        @Bean RateLimitBucketStore fixtureStore(RateLimitProperties properties) {
            return new RateLimitBucketStore(properties);
        }
    }

    private List<RateLimitBucketStore.Decision> concurrent(int count,
            IntFunction<RateLimitBucketStore.Decision> work) throws Exception {
        try (var pool = Executors.newFixedThreadPool(32)) {
            var start = new CountDownLatch(1);
            var tasks = new ArrayList<Future<RateLimitBucketStore.Decision>>();
            for (int i = 0; i < count; i++) {
                int index = i;
                tasks.add(pool.submit(() -> { start.await(); return work.apply(index); }));
            }
            start.countDown();
            var results = new ArrayList<RateLimitBucketStore.Decision>();
            for (var task : tasks) results.add(task.get(10, TimeUnit.SECONDS));
            return results;
        }
    }
}
