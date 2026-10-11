package com.Guimero.GestionTotal.Security.RateLimiting;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;
import org.springframework.scheduling.annotation.EnableScheduling;
import jakarta.annotation.PostConstruct;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

@Component
@EnableScheduling
@ConfigurationProperties(prefix = "security.rate-limit")
public class RateLimitProperties {

    private boolean enabled = true;
    public enum Mode { DISABLED, OBSERVE, ENFORCE }
    private Mode mode = Mode.ENFORCE;
    private boolean metricsEnabled = true;
    private Duration cleanupInterval = Duration.ofSeconds(30);
    private Map<String, Mode> operations = new LinkedHashMap<>();
    private int globalConcurrency = 100;
    private int maxBuckets = 10000;
    private Duration bucketTtl = Duration.ofHours(1);
    private Map<String, Policy> policies = defaults();

    private static Map<String, Policy> defaults() {
        Map<String, Policy> result = new LinkedHashMap<>();
        add(result, "auth-login", Duration.ofMinutes(5), 30, 15, 8, 300);
        add(result, "auth-register", Duration.ofHours(1), 10, 5, 5, 100);
        add(result, "admin-user-create", Duration.ofHours(1), 10, 5, 5, 300);
        result.put("admin-user-create-user", new Policy(30, Duration.ofHours(1)));
        add(result, "auth-refresh", Duration.ofMinutes(5), 60, 0, 0, 600);
        result.put("auth-refresh-token", new Policy(30, Duration.ofMinutes(5)));
        add(result, "auth-logout", Duration.ofMinutes(5), 30, 0, 0, 300);
        result.put("auth-logout-token", new Policy(30, Duration.ofMinutes(5)));
        add(result, "auth-verify", Duration.ofMinutes(15), 10, 0, 0, 100);
        result.put("auth-verify-token", new Policy(5, Duration.ofMinutes(15)));
        add(result, "auth-resend", Duration.ofHours(1), 10, 3, 2, 100);
        add(result, "contact", Duration.ofMinutes(15), 10, 0, 0, 100);
        result.put("contact-email", new Policy(5, Duration.ofHours(1)));
        result.put("contact-pair", new Policy(5, Duration.ofHours(1)));
        add(result, "authenticated-search", Duration.ofMinutes(1), 60, 0, 0, 600);
        result.put("authenticated-search-user", new Policy(30, Duration.ofMinutes(1)));
        add(result, "authenticated-write", Duration.ofMinutes(1), 120, 0, 0, 1200);
        result.put("authenticated-write-user", new Policy(60, Duration.ofMinutes(1)));
        add(result, "authenticated-delete", Duration.ofMinutes(1), 40, 0, 0, 400);
        result.put("authenticated-delete-user", new Policy(20, Duration.ofMinutes(1)));
        for (String resource : new String[]{"clients", "companies", "tasks", "users", "contact-message"}) {
            result.put("authenticated-search-" + resource + "-global", new Policy(600, Duration.ofMinutes(1)));
            if (!resource.equals("contact-message")) {
                result.put("authenticated-write-" + resource + "-global", new Policy(1200, Duration.ofMinutes(1)));
                result.put("authenticated-delete-" + resource + "-global", new Policy(400, Duration.ofMinutes(1)));
            }
        }
        result.put("application-global", new Policy(3000, Duration.ofMinutes(1)));
        return result;
    }

    private static void add(Map<String, Policy> result, String operation, Duration window,
                            int ip, int email, int pair, int global) {
        result.put(operation + "-ip", new Policy(ip, window));
        if (email > 0) result.put(operation + "-email", new Policy(email, window));
        if (pair > 0) result.put(operation + "-pair", new Policy(pair, window));
        result.put(operation + "-global", new Policy(global, window));
    }

    public static String operation(String policy) {
        if (policy.equals("application-global")) return "application";
        for (String operation : new String[]{"authenticated-search", "authenticated-write", "authenticated-delete"}) {
            if (policy.startsWith(operation + "-")) return operation;
        }
        return policy.substring(0, policy.lastIndexOf('-'));
    }

    public Mode modeFor(String operation) {
        if (!enabled || mode == Mode.DISABLED) return Mode.DISABLED;
        // Global observe is a safety ceiling: an operation cannot enforce under it.
        Mode selected = operations.getOrDefault(operation, mode);
        return mode == Mode.OBSERVE && selected == Mode.ENFORCE ? Mode.OBSERVE : selected;
    }

    @PostConstruct
    public void validate() {
        if (globalConcurrency < 1 || maxBuckets < 1 || mode == null) {
            throw new IllegalArgumentException("Configuración inválida de rate limiting");
        }
        validateDuration(bucketTtl);
        validateDuration(cleanupInterval);
        Map<String, Policy> catalog = defaults();
        if (!policies.keySet().equals(catalog.keySet())) {
            throw new IllegalArgumentException("Catálogo incompleto o desconocido de rate limiting");
        }
        policies.values().forEach(policy -> {
            if (policy == null || policy.capacity < 1) throw new IllegalArgumentException("Capacidad inválida");
            validateDuration(policy.window);
        });
        operations.forEach((operation, selected) -> {
            if (selected == null || catalog.keySet().stream().noneMatch(p -> operation(p).equals(operation))) {
                throw new IllegalArgumentException("Operación inválida de rate limiting");
            }
        });
    }

    private static void validateDuration(Duration value) {
        if (value == null || value.isZero() || value.isNegative() || value.compareTo(Duration.ofDays(365)) > 0) {
            throw new IllegalArgumentException("Duración inválida de rate limiting (máximo 365 días)");
        }
        value.toNanos();
    }

    public Mode getMode() { return mode; }
    public void setMode(Mode mode) { this.mode = mode; }
    public boolean isMetricsEnabled() { return metricsEnabled; }
    public void setMetricsEnabled(boolean enabled) { metricsEnabled = enabled; }
    public Duration getCleanupInterval() { return cleanupInterval; }
    public void setCleanupInterval(Duration interval) { cleanupInterval = interval; }
    public Map<String, Mode> getOperations() { return operations; }
    public void setOperations(Map<String, Mode> operations) { this.operations = operations; }

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public int getGlobalConcurrency() {
        return globalConcurrency;
    }

    public void setGlobalConcurrency(int globalConcurrency) {
        this.globalConcurrency = globalConcurrency;
    }

    public int getMaxBuckets() {
        return maxBuckets;
    }

    public void setMaxBuckets(int maxBuckets) {
        this.maxBuckets = maxBuckets;
    }

    public Duration getBucketTtl() {
        return bucketTtl;
    }

    public void setBucketTtl(Duration bucketTtl) {
        this.bucketTtl = bucketTtl;
    }

    public Map<String, Policy> getPolicies() {
        return policies;
    }

    public void setPolicies(Map<String, Policy> policies) {
        this.policies = policies;
    }

    public static class Policy {

        private int capacity;
        private Duration window;
        private boolean enabled = true;

        public Policy() { }
        public Policy(int capacity, Duration window) { this.capacity = capacity; this.window = window; }
        public boolean isEnabled() { return enabled; }
        public void setEnabled(boolean enabled) { this.enabled = enabled; }

        public int getCapacity() {
            return capacity;
        }

        public void setCapacity(int capacity) {
            this.capacity = capacity;
        }

        public Duration getWindow() {
            return window;
        }

        public void setWindow(Duration window) {
            this.window = window;
        }
    }
}
