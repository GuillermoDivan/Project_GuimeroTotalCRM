package com.Guimero.GestionTotal.Migrations;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.zaxxer.hikari.HikariDataSource;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.sql.Connection;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.context.ConfigurableApplicationContext;

/** Only the directly launched migration JVM's handles. Never looks up or kills another process. */
public final class MigrationFixtureControl {
    private static final Set<Connection> connections = ConcurrentHashMap.newKeySet();
    private static final Set<ConfigurableApplicationContext> contexts = ConcurrentHashMap.newKeySet();
    private static final Set<HikariDataSource> pools = ConcurrentHashMap.newKeySet();
    private static final Set<Thread> poolThreads = ConcurrentHashMap.newKeySet();
    private static final Set<OwnedMigrationMysql> databases = ConcurrentHashMap.newKeySet();
    private static final AtomicBoolean cancelled = new AtomicBoolean();
    private static final AtomicInteger opening = new AtomicInteger();
    private static final Map<String, Map<String, Object>> resources = new LinkedHashMap<>();
    private static final List<String> closeEvents = new ArrayList<>();
    private static final List<String> inventoryErrors = new ArrayList<>();
    private static String phase = "BOOTSTRAP";
    private MigrationFixtureControl() {}
    static void requireActive() { if (cancelled.get()) throw new IllegalStateException("CRM051_CANCELLED"); }
    static void database(OwnedMigrationMysql database) { requireActive(); databases.add(database); }
    static void opening() {
        opening.incrementAndGet();
        try { requireActive(); } catch (RuntimeException error) { opening.decrementAndGet(); throw error; }
    }
    static void opened(Connection connection) { connections.add(connection); requireActive(); }
    static void finishedOpening() { opening.decrementAndGet(); }
    static void closed(Connection connection) { connections.remove(connection); }
    static void context(ConfigurableApplicationContext context) { requireActive(); contexts.add(context); }
    static void pool(HikariDataSource pool) { requireActive(); pools.add(pool); }
    static Thread poolThread(Runnable work) {
        var thread = new Thread(work, "crm051-hikari-owned-" + poolThreads.size()); thread.setDaemon(true); poolThreads.add(thread); return thread;
    }
    static boolean awaitPoolThreads() {
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        for (var thread : List.copyOf(poolThreads)) {
            long remaining = until - System.nanoTime();
            if (remaining <= 0) break;
            try { thread.join(Math.max(1, TimeUnit.NANOSECONDS.toMillis(remaining))); }
            catch (InterruptedException error) { Thread.currentThread().interrupt(); return false; }
        }
        return poolThreads.stream().noneMatch(Thread::isAlive);
    }
    static void requireDatabaseClosable() {
        if (!connections.isEmpty() || opening.get() != 0 || contexts.stream().anyMatch(ConfigurableApplicationContext::isActive)
                || pools.stream().anyMatch(pool -> !pool.isClosed()) || poolThreads.stream().anyMatch(Thread::isAlive))
            throw new IllegalStateException("CRM051_DATABASE_BEFORE_CLIENT_CLOSE");
    }

    static synchronized void resource(String operation, Map<String, Object> item) {
        var merged = new LinkedHashMap<String, Object>(resources.getOrDefault(operation, Map.of()));
        merged.putAll(item); resources.put(operation, merged); persist();
    }
    static synchronized void inventoryFailure(String operation, Throwable error) {
        inventoryErrors.add(operation + ":" + error.getClass().getSimpleName()); persist();
    }
    static synchronized void stage(String value) { phase = value; persist(); }
    static void checkpoint(String value) {
        stage(value);
        String mode = System.getProperty("crm051.controlMode", "suite");
        if (mode.equals("early-fail") && value.equals("STARTING")) throw new IllegalStateException("CRM051_INDUCED_EARLY_FAILURE");
        if (!mode.equals(value.toLowerCase(Locale.ROOT)) && !value.equals(System.getProperty("crm051.cancelCheckpoint"))) return;
        System.out.println("CRM051_CONTROL_PHASE phase=" + value);
        if (value.equals("MIGRATE")) return; // The JDBC probe below remains in flight until abort, not just a sleeping Java thread.
        while (!cancelled.get()) {
            try { Thread.sleep(50); } catch (InterruptedException error) { Thread.currentThread().interrupt(); throw new IllegalStateException("CRM051_CANCELLED"); }
        }
        throw new IllegalStateException("CRM051_CANCELLED");
    }
    static void cancel(Thread worker) {
        cancelled.set(true);
        worker.interrupt(); // The exact worker in THIS JVM, not an OS PID/tree lookup.
    }
    static synchronized boolean closeOwned() {
        boolean complete = true;
        for (Connection connection : List.copyOf(connections)) {
            try { connection.abort(Runnable::run); connection.close(); connections.remove(connection); }
            catch (Exception error) { complete = false; inventoryErrors.add("connection-close:" + error.getClass().getSimpleName()); }
        }
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (opening.get() > 0 && System.nanoTime() < until) {
            try { Thread.sleep(50); } catch (InterruptedException error) { Thread.currentThread().interrupt(); complete = false; break; }
        }
        closeEvents.add("CONNECTIONS:" + connections.size() + ":OPENING:" + opening.get());
        for (var context : List.copyOf(contexts)) {
            try { context.close(); if (context.isActive()) complete = false; else contexts.remove(context); }
            catch (Exception error) { complete = false; inventoryErrors.add("context-close:" + error.getClass().getSimpleName()); }
        }
        closeEvents.add("CONTEXTS:" + contexts.size());
        for (var pool : List.copyOf(pools)) {
            try { pool.close(); if (pool.isClosed()) pools.remove(pool); else complete = false; }
            catch (Exception error) { complete = false; inventoryErrors.add("pool-close:" + error.getClass().getSimpleName()); }
        }
        closeEvents.add("POOLS:" + pools.size());
        boolean threadsClosed = awaitPoolThreads(); complete &= threadsClosed;
        closeEvents.add("POOL_THREADS:" + poolThreads.stream().filter(Thread::isAlive).count());
        // Never stop a database while an application/context/connection remains live.
        if (connections.isEmpty() && contexts.isEmpty() && pools.isEmpty() && threadsClosed && opening.get() == 0) {
            for (var database : List.copyOf(databases)) {
                try { database.close(); databases.remove(database); }
                catch (Exception error) { complete = false; inventoryErrors.add("database-close:" + error.getClass().getSimpleName()); }
            }
        } else complete = false;
        closeEvents.add("DATABASES:" + databases.size());
        persist();
        return complete && connections.isEmpty() && opening.get() == 0 && contexts.isEmpty() && pools.isEmpty() && databases.isEmpty();
    }
    static synchronized Map<String, Object> state() {
        var result = new LinkedHashMap<String, Object>();
        result.put("phase", phase); result.put("cancelled", cancelled.get()); result.put("resources", new ArrayList<>(resources.values()));
        result.put("openConnections", connections.size()); result.put("openingConnections", opening.get());
        result.put("activeContexts", contexts.stream().filter(ConfigurableApplicationContext::isActive).count());
        result.put("registeredContexts", contexts.size()); result.put("openPools", pools.stream().filter(pool -> !pool.isClosed()).count());
        result.put("livePoolThreads", poolThreads.stream().filter(Thread::isAlive).map(Thread::getName).toList());
        result.put("databases", databases.size()); result.put("closeEvents", new ArrayList<>(closeEvents)); result.put("inventoryErrors", new ArrayList<>(inventoryErrors));
        return result;
    }
    private static void persist() {
        String directory = System.getProperty("crm051.reportDir");
        if (directory == null) return; // Offline diagnostic has its separate receipt, no invented control.
        try {
            Path root = Path.of(directory).toRealPath();
            Path temporary = root.resolve("resources.tmp"), destination = root.resolve("resources.json");
            Files.writeString(temporary, new ObjectMapper().writeValueAsString(state()));
            Files.move(temporary, destination, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (Exception error) {
            inventoryErrors.add("durable-inventory:" + error.getClass().getSimpleName());
            throw new IllegalStateException("CRM051_INVENTORY_INCOMPLETE", error);
        }
    }
}
