package com.Guimero.GestionTotal;

import com.github.dockerjava.api.exception.BadRequestException;
import java.io.IOException;
import java.io.PrintStream;
import java.net.SocketException;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.Objects;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;
import org.testcontainers.containers.ContainerLaunchException;

/** Diagnostic projection only. Never retains a Throwable/message, performs I/O, or authorizes success. */
final class PrivacyRuntimeDiagnostics {
    enum Stage { UNKNOWN, CONTROL_ADMISSION, CAPTURE_STREAMS, CAPTURE_LOGGING, MYSQL_FACTORY, MYSQL_START, MYSQL_BIND,
        MYSQL_POST_START, SQL_IDENTITY, SMTP_OPEN, SMTP_BIND, SPRING_PROPERTIES, SPRING_START, BEANS_READY, CASES,
        CLEANUP_HTTP, CLEANUP_POOLS, CLEANUP_SMTP, CLEANUP_DOCKER, CAPTURE_FINAL }
    enum Code { UNCLASSIFIED, ADMISSION_REJECTED, DOCKER_API_INCOMPATIBLE, DOCKER_BAD_REQUEST, CONTAINER_START_FAILED,
        READINESS_TIMEOUT, SQL_IDENTITY_REJECTED, ENDPOINT_IO, IO_FAILURE, LINKAGE_FAILURE, CAPTURE_INCOMPLETE,
        HTTP_FAILURE, PROPERTIES_REJECTED, CLEANUP_UNVERIFIED, CAPTURE_MISSING, CAPTURE_LEAK }
    enum Type { OTHER, DOCKER_BAD_REQUEST, CONTAINER_LAUNCH, ILLEGAL_STATE, SQL, SOCKET, IO, TIMEOUT, LINKAGE }
    record Observation(Stage stage, Code code, Type type) { }
    interface Work<T> { T run() throws Exception; }
    private volatile Stage stage = Stage.UNKNOWN;
    private Observation primary;
    private boolean primaryEmitted;
    void at(Stage stage) { this.stage = Objects.requireNonNull(stage); }
    <T> T step(Stage stage, Work<T> work) throws Exception {
        at(stage);
        try { return work.run(); }
        catch (Exception | Error failure) { remember(stage, failure); throw failure; } // Original failure still rejects the operation.
    }
    private synchronized Observation remember(Stage stage, Throwable failure) {
        if (primary == null) primary = classify(stage, failure);
        return primary;
    }
    synchronized Observation primary() { return primary; }
    synchronized void primary(PrintStream output, String run, Throwable failure) {
        var observation = remember(stage, failure);
        if (!primaryEmitted) { emit(output, run, "PRIMARY", observation); primaryEmitted = true; }
    }
    void secondary(PrintStream output, String run, Throwable failure) {
        if (primary() == null) primary(output, run, failure);
        else emit(output, run, "SECONDARY", classify(stage, failure));
    }
    synchronized void captureFailure(PrintStream output, String run, Code code) {
        if (code != Code.CAPTURE_MISSING && code != Code.CAPTURE_INCOMPLETE && code != Code.CAPTURE_LEAK) throw new IllegalArgumentException("CAPTURE_DIAGNOSTIC_INVALID");
        var observation = new Observation(Stage.CAPTURE_FINAL, code, Type.OTHER);
        if (primary == null) { primary = observation; primaryEmitted = true; emit(output, run, "PRIMARY", observation); }
        else emit(output, run, "SECONDARY", observation);
    }
    static Code captureCode(PrivacyCanaries.State... states) {
        if (Arrays.asList(states).contains(PrivacyCanaries.State.LEAK)) return Code.CAPTURE_LEAK;
        if (Arrays.asList(states).contains(PrivacyCanaries.State.INCOMPLETE)) return Code.CAPTURE_INCOMPLETE;
        return Arrays.asList(states).contains(null) ? Code.CAPTURE_MISSING : Code.UNCLASSIFIED;
    }
    private static void emit(PrintStream output, String run, String role, Observation observation) {
        if (!run.matches("[a-zA-Z0-9-]{1,100}")) throw new IllegalArgumentException("DIAGNOSTIC_RUN_INVALID");
        output.println("CRM_QA_PRIVACY_DIAGNOSTIC run=" + run + " stage=" + observation.stage().name() + " code=" + observation.code().name()
                + " type=" + observation.type().name() + " role=" + role);
    }
    static Observation classify(Stage stage, Throwable failure) {
        // Inspect a bounded cause chain only in RAM. Never toString/stack/suppressed serialization or secret fingerprints.
        try {
            var visited = Collections.newSetFromMap(new IdentityHashMap<Throwable, Boolean>());
            Observation fallback = new Observation(stage, Code.UNCLASSIFIED, Type.OTHER);
            for (int depth = 0; failure != null && depth < 16 && visited.add(failure); depth++, failure = failure.getCause()) {
                String message = failure.getMessage(); if (message != null && message.length() > 4096) message = null;
                if (failure instanceof BadRequestException) {
                    if (message != null && Pattern.compile("client version 1\\.[0-9]+ is too old\\. Minimum supported API version is 1\\.[0-9]+")
                            .matcher(message).find()) return new Observation(stage, Code.DOCKER_API_INCOMPATIBLE, Type.DOCKER_BAD_REQUEST);
                    fallback = new Observation(stage, Code.DOCKER_BAD_REQUEST, Type.DOCKER_BAD_REQUEST);
                } else if (failure instanceof SQLException) return new Observation(stage, Code.SQL_IDENTITY_REJECTED, Type.SQL);
                else if (failure instanceof LinkageError) return new Observation(stage, Code.LINKAGE_FAILURE, Type.LINKAGE);
                else if (failure instanceof SocketException) return new Observation(stage, Code.ENDPOINT_IO, Type.SOCKET);
                else if (failure instanceof TimeoutException) return new Observation(stage, Code.READINESS_TIMEOUT, Type.TIMEOUT);
                else if (failure instanceof IOException) fallback = new Observation(stage, Code.IO_FAILURE, Type.IO);
                else if (failure instanceof ContainerLaunchException && fallback.type() == Type.OTHER)
                    fallback = new Observation(stage, Code.CONTAINER_START_FAILED, Type.CONTAINER_LAUNCH);
                else if (failure instanceof IllegalStateException && fallback.type() == Type.OTHER)
                    fallback = new Observation(stage, Code.UNCLASSIFIED, Type.ILLEGAL_STATE);
                if (message != null) {
                    Code code = switch (message) {
                        case "PRIVACY_RUNTIME_ADMISSION_REJECTED" -> Code.ADMISSION_REJECTED;
                        case "PRIVACY_SQL_IDENTITY_REJECTED" -> Code.SQL_IDENTITY_REJECTED;
                        case "PRIVACY_BEAN_ADMISSION_REJECTED", "PRIVACY_SPRING_ADMISSION_REJECTED" -> Code.PROPERTIES_REJECTED;
                        case "PRIVACY_HTTP_FAILED" -> Code.HTTP_FAILURE;
                        case "LOGBACK_INSTALL_INCOMPLETE", "ORIGINAL_PROCESS_CAPTURE_INCOMPLETE" -> Code.CAPTURE_INCOMPLETE;
                        case "PRIVACY_POOL_CLOSE_UNVERIFIED", "PRIVACY_POOL_CLOSE_UNCONFIRMED", "PRIVACY_SMTP_CLOSE_UNCONFIRMED", "PRIVACY_BOOTSTRAP_CLOSE_UNCONFIRMED" -> Code.CLEANUP_UNVERIFIED;
                        default -> Code.UNCLASSIFIED;
                    };
                    if (code != Code.UNCLASSIFIED) return new Observation(stage, code, fallback.type());
                }
            }
            return fallback;
        } catch (Throwable diagnosticFailure) { return new Observation(stage, Code.UNCLASSIFIED, Type.OTHER); } // Classification cannot turn a failed operation into success.
    }
    static boolean below(String current, String minimum) {
        return current.matches("1\\.[0-9]+") && minimum.matches("1\\.[0-9]+")
                && Integer.parseInt(current.substring(2)) < Integer.parseInt(minimum.substring(2));
    }
}
