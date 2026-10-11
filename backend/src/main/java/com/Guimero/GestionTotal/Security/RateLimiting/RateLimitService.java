package com.Guimero.GestionTotal.Security.RateLimiting;

import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Locale;
import java.text.Normalizer;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import jakarta.annotation.PostConstruct;

@Service
@RequiredArgsConstructor
@Slf4j
public class RateLimitService {

    private final RateLimitProperties properties;
    private final RateLimitBucketStore bucketStore;
    private final MeterRegistry meters;
    private final AtomicInteger active = new AtomicInteger();
    private final AtomicLong lastWarning = new AtomicLong();

    @PostConstruct
    void registerGauges() {
        if (!properties.isMetricsEnabled()) return;
        meters.gauge("crm.rate.limit.concurrent.active", active);
        meters.gauge("crm.rate.limit.buckets", bucketStore, RateLimitBucketStore::size);
        meters.gauge("crm.rate.limit.metadata", bucketStore, RateLimitBucketStore::size);
        meters.gauge("crm.rate.limit.expirations", bucketStore, RateLimitBucketStore::expirations);
    }

    public RateLimitProperties.Mode modeFor(String operation) { return properties.modeFor(operation); }

    public void attempt(String operation) { count("crm.rate.limit.attempts", operation, "request", "attempt"); }

    public void completed(String operation, int status) {
        count("crm.rate.limit.requests", operation, "request", status == 429 ? "reject" : "allow");
        if (status == 429) count("crm.rate.limit.responses", operation, "request", "429");
    }

    public boolean enter(RateLimitProperties.Mode mode) {
        while (true) {
            int previous = active.get();
            if (previous >= properties.getGlobalConcurrency()) {
                count("crm.rate.limit.decisions", "application", "concurrency",
                        mode == RateLimitProperties.Mode.ENFORCE ? "reject" : "would-reject");
                if (mode == RateLimitProperties.Mode.ENFORCE) return false;
            }
            if (active.compareAndSet(previous, previous + 1)) return true;
        }
    }

    public void leave() { active.decrementAndGet(); }
    public int activeRequests() { return active.get(); }

    public void degraded(String operation, String policy) {
        count("crm.rate.limit.decisions", operation, policy, "fail-open");
        long now = System.nanoTime();
        long previous = lastWarning.get();
        if ((previous == 0 || now - previous >= TimeUnit.MINUTES.toNanos(1))
                && lastWarning.compareAndSet(previous, now)) {
            log.warn("Rate limiting degradado: fail-open; consultar métricas agregadas (sin diagnóstico individual)");
        }
    }

    private void count(String name, String operation, String policy, String result) {
        if (properties.isMetricsEnabled()) meters.counter(name, "operation", operation, "policy", policy, "result", result,
                "mode", properties.modeFor(operation).name().toLowerCase(Locale.ROOT)).increment();
    }

    public void checkIp(String policyName) {
        check(policyName, "ip:" + currentConnectionIp());
    }

    public void checkIp(String policyName, HttpServletRequest request) {
        check(policyName, "ip:" + normalizeIp(request.getRemoteAddr()));
    }

    public void checkEmail(String policyName, String email) {
        check(policyName, "email:" + normalizeEmail(email));
    }

    public void checkIpEmail(String policyName, String email) {
        check(policyName, "ip-email:" + currentConnectionIp() + ":" + normalizeEmail(email));
    }

    public void checkToken(String policyName, String token) {
        check(policyName, "token:" + token);
    }

    public void checkUser(String policyName, String userKey) {
        check(policyName, "user:" + userKey);
    }

    public void checkGlobal(String policyName) {
        check(policyName, "global");
    }

    private void check(String policyName, String rawKey) {
        String operation = RateLimitProperties.operation(policyName);
        var mode = properties.modeFor(operation);
        if (mode == RateLimitProperties.Mode.DISABLED) {
            return;
        }
        var policy = properties.getPolicies().get(policyName);
        if (policy != null && !policy.isEnabled()) {
            count("crm.rate.limit.decisions", operation, policyName, "disabled");
            return;
        }

        long started = System.nanoTime();
        try {
            RateLimitBucketStore.Decision decision = bucketStore.consume(policyName, fingerprint(rawKey));
            if (decision.degraded()) {
                degraded(operation, policyName);
                return;
            }
            count("crm.rate.limit.decisions", operation, policyName,
                    decision.allowed() ? "allow" : mode == RateLimitProperties.Mode.OBSERVE ? "would-reject" : "reject");
            if (!decision.allowed()) {
                if (mode == RateLimitProperties.Mode.ENFORCE) throw new RateLimitExceededException(decision.retryAfterSeconds());
            }
        } catch (RateLimitExceededException exception) {
            throw exception;
        } catch (RuntimeException exception) {
            count("crm.rate.limit.store.errors", operation, policyName, "error");
            degraded(operation, policyName);
        } finally {
            if (properties.isMetricsEnabled()) Timer.builder("crm.rate.limit.store.latency")
                    .tag("operation", operation).tag("policy", policyName).register(meters)
                    .record(System.nanoTime() - started, TimeUnit.NANOSECONDS);
        }
    }

    private String currentConnectionIp() {
        ServletRequestAttributes attributes =
                (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
        if (attributes == null) {
            return "unknown";
        }
        HttpServletRequest request = attributes.getRequest();
        return normalizeIp(request.getRemoteAddr());
    }

    static String normalizeEmail(String email) {
        return email == null ? "" : Normalizer.normalize(
                Normalizer.normalize(email.trim(), Normalizer.Form.NFC).toLowerCase(Locale.ROOT), Normalizer.Form.NFC);
    }

    static String normalizeIp(String ip) {
        return NumericPeerAddress.normalize(ip);
    }

    private String fingerprint(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("No se pudo preparar la clave de rate limiting", exception);
        }
    }
}
