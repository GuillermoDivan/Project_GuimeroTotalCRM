package com.Guimero.GestionTotal.Security.RateLimiting;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.Map;
import java.util.function.LongSupplier;

/** One short lock coordinates consume, expiry and cardinality; no detached buckets or expiry queue. */
@Component
public class RateLimitBucketStore {
    private final RateLimitProperties properties;
    private final LongSupplier clock;
    private final Map<String, Bucket> buckets = new HashMap<>();
    private long expirations;

    @Autowired
    public RateLimitBucketStore(RateLimitProperties properties) {
        this(properties, System::nanoTime);
    }

    RateLimitBucketStore(RateLimitProperties properties, LongSupplier clock) {
        this.properties = properties;
        this.clock = clock;
    }

    public synchronized Decision consume(String policyName, String key) {
        var policy = properties.getPolicies().get(policyName);
        if (policy == null) throw new IllegalArgumentException("Política desconocida");
        if (!policy.isEnabled()) return Decision.permit();
        long window = policy.getWindow().toNanos();
        long ttl = Math.max(properties.getBucketTtl().toNanos(), window);
        long now = clock.getAsLong(); // Captured inside the atomic section, never before waiting for it.
        String bucketKey = policyName + ":" + key;
        Bucket bucket = buckets.get(bucketKey);
        if (bucket != null && now - bucket.lastActivity >= bucket.ttl) {
            buckets.remove(bucketKey);
            expirations++;
            bucket = null;
        }
        if (bucket == null) {
            if (buckets.size() >= properties.getMaxBuckets()) cleanup(now);
            if (buckets.size() >= properties.getMaxBuckets()) return new Decision(true, 0, true);
            bucket = new Bucket(policy.getCapacity(), now, ttl);
            buckets.put(bucketKey, bucket);
        }
        long elapsed = Math.max(0, now - bucket.lastRefill);
        bucket.tokens = Math.min(policy.getCapacity(), bucket.tokens + elapsed * (double) policy.getCapacity() / window);
        if (elapsed > 0) bucket.lastRefill = now;
        // Attempts (including rejects) extend inactivity; this cannot replenish an exhausted bucket early.
        if (now - bucket.lastActivity > 0) bucket.lastActivity = now;
        if (bucket.tokens >= 1) {
            bucket.tokens -= 1;
            return Decision.permit();
        }
        long seconds = Math.max(1, (long) Math.ceil((1 - bucket.tokens) * window / policy.getCapacity() / 1_000_000_000.0));
        return new Decision(false, seconds, false);
    }

    @Scheduled(fixedDelayString = "${security.rate-limit.cleanup-interval:30s}")
    public synchronized void cleanupExpired() { cleanup(clock.getAsLong()); }

    private void cleanup(long now) {
        int before = buckets.size();
        buckets.values().removeIf(bucket -> now - bucket.lastActivity >= bucket.ttl);
        expirations += before - buckets.size();
    }

    public synchronized int size() { return buckets.size(); }
    public synchronized long expirations() { return expirations; }

    public record Decision(boolean allowed, long retryAfterSeconds, boolean degraded) {
        public static Decision permit() { return new Decision(true, 0, false); }
    }

    private static final class Bucket {
        double tokens;
        long lastRefill;
        long lastActivity;
        final long ttl;
        Bucket(int capacity, long now, long ttl) {
            tokens = capacity;
            lastRefill = now;
            lastActivity = now;
            this.ttl = ttl;
        }
    }
}
