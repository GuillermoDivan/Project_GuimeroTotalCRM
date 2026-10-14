package com.Guimero.GestionTotal.Migrations;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.ConfigurableApplicationContext;
import java.nio.file.*;
import java.sql.Connection;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** Only the directly launched migration JVM's handles. Never looks up or kills another process. */
public final class MigrationFixtureControl {
    private static final Set<Connection> connections = ConcurrentHashMap.newKeySet();
    private static final Set<ConfigurableApplicationContext> contexts = ConcurrentHashMap.newKeySet();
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
    static synchronized void opening() { requireActive(); opening.incrementAndGet(); }
    static void opened(Connection connection) { connections.add(connection); requireActive(); }
    static void finishedOpening() { opening.decrementAndGet(); }
    static void closed(Connection connection) { connections.remove(connection); }
    static void context(ConfigurableApplicationContext context) { requireActive(); contexts.add(context); }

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
        if (!mode.equals(value.toLowerCase(Locale.ROOT))) return;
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
        long until = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(10);
        while (opening.get() > 0 && System.nanoTime() < until) {
            try { Thread.sleep(50); } catch (InterruptedException error) { Thread.currentThread().interrupt(); complete = false; break; }
        }
        closeEvents.add("CONNECTIONS:" + connections.size() + ":OPENING:" + opening.get());
        for (var context : List.copyOf(contexts)) {
            try { context.close(); if (context.isActive()) complete = false; else contexts.remove(context); }
            catch (Exception error) { complete = false; inventoryErrors.add("context-close:" + error.getClass().getSimpleName()); }
        }
        closeEvents.add("CONTEXTS:" + contexts.size());
        // Never stop a database while an application/context/connection remains live.
        if (connections.isEmpty() && contexts.isEmpty() && opening.get() == 0) {
            for (var database : List.copyOf(databases)) {
                try { database.close(); databases.remove(database); }
                catch (Exception error) { complete = false; inventoryErrors.add("database-close:" + error.getClass().getSimpleName()); }
            }
        } else complete = false;
        closeEvents.add("DATABASES:" + databases.size());
        persist();
        return complete && connections.isEmpty() && opening.get() == 0 && contexts.isEmpty() && databases.isEmpty();
    }
    static synchronized Map<String, Object> state() {
        return Map.of("phase", phase, "cancelled", cancelled.get(), "resources", new ArrayList<>(resources.values()),
                "openConnections", connections.size(), "openingConnections", opening.get(), "activeContexts", contexts.stream().filter(ConfigurableApplicationContext::isActive).count(),
                "registeredContexts", contexts.size(), "databases", databases.size(), "closeEvents", new ArrayList<>(closeEvents), "inventoryErrors", new ArrayList<>(inventoryErrors));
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
