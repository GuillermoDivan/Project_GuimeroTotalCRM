package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.io.PrintStream;
import java.net.URLEncoder;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/** Test-only exact, bounded canaries. No universal decoding or application-logging claim. */
public final class PrivacyCanaries {
    public enum Kind { PASSWORD, ACCESS, REFRESH, VERIFICATION, EMAIL, BODY }
    public enum Sink { STDOUT, STDERR, MAIL_DEBUG, LOGBACK, DIAGNOSTIC }
    public enum State { CLEAN, LEAK, INCOMPLETE }
    public record Result(State state, Set<Kind> kinds, int observedSinks) {
        public Result { kinds = Set.copyOf(kinds); }
    }
    private static final int CASE_LIMIT = 1024 * 1024;
    private static final long OPERATION_LIMIT = 4L * CASE_LIMIT;
    private static final Budget OPERATION_BYTES = new Budget();
    private static final List<String> OPERATION_PATTERNS = new ArrayList<>();
    private final Map<Kind, Set<String>> patterns = new EnumMap<>(Kind.class);

    static boolean validValue(String value) {
        return value != null && value.length() >= 8 && value.length() <= 4096
                && StandardCharsets.UTF_8.newEncoder().canEncode(value) && value.getBytes(StandardCharsets.UTF_8).length <= 4096;
    }
    public void register(Kind kind, String value) {
        if (kind == null || !validValue(value)) throw new IllegalArgumentException("CANARY_REGISTRATION_INVALID");
        try {
            var variants = new LinkedHashSet<String>();
            variants.add(value);
            String json = new ObjectMapper().writeValueAsString(value);
            variants.add(json.substring(1, json.length() - 1));
            String form = URLEncoder.encode(value, StandardCharsets.UTF_8);
            variants.add(form); // Keep Java form-URL: '+' for a space is still a known representation.
            variants.add(form.replace("+", "%20").replace("%21", "!").replace("%27", "'")
                    .replace("%28", "(").replace("%29", ")").replace("%7E", "~")); // ECMAScript encodeURIComponent, no decoding.
            byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
            variants.add(Base64.getEncoder().encodeToString(bytes));
            variants.add(Base64.getEncoder().withoutPadding().encodeToString(bytes));
            variants.add(Base64.getUrlEncoder().encodeToString(bytes));
            variants.add(Base64.getUrlEncoder().withoutPadding().encodeToString(bytes));
            synchronized (OPERATION_PATTERNS) {
                if (OPERATION_PATTERNS.size() + variants.size() > 4096) throw new IllegalStateException("CANARY_REGISTRY_LIMIT");
                patterns.computeIfAbsent(kind, ignored -> new LinkedHashSet<>()).addAll(variants);
                OPERATION_PATTERNS.addAll(variants);
            }
        } catch (Exception failure) { throw new IllegalStateException("CANARY_REGISTRATION_FAILED"); }
    }
    private Set<Kind> matches(String text) {
        var found = EnumSet.noneOf(Kind.class);
        patterns.forEach((kind, values) -> { if (values.stream().anyMatch(text::contains)) found.add(kind); });
        return found;
    }
    static boolean operationLeak(String text) {
        synchronized (OPERATION_PATTERNS) { return OPERATION_PATTERNS.stream().anyMatch(text::contains); }
    }
    /** Fixed cumulative reservation; no reset. Separate instances are only for pure boundary controls. */
    static final class Budget {
        private long used;
        private boolean stopped;
        synchronized boolean admit(int length) {
            if (stopped || length < 0 || length > OPERATION_LIMIT - used) { stopped = true; return false; }
            used += length; return true;
        }
    }

    /** Independent sinks, whole UTF-8 stream at EOF, shared per-window quota and irreversible overflow. */
    public static final class Capture implements AutoCloseable {
        private final Map<Sink, ByteArrayOutputStream> bytes = new EnumMap<>(Sink.class);
        private final Set<Sink> required;
        private final int limit;
        private int size;
        private boolean invalid, closed;
        private PrintStream previousOut, previousErr, installedOut, installedErr;
        public Capture(Set<Sink> required) { this(required, CASE_LIMIT); }
        Capture(Set<Sink> required, int limit) {
            if (limit < 1 || limit > CASE_LIMIT) throw new IllegalArgumentException("CAPTURE_LIMIT_INVALID");
            this.required = Set.copyOf(required); this.limit = limit;
        }
        public OutputStream stream(Sink sink) {
            return new OutputStream() {
                @Override public void write(int value) { byte[] one = {(byte) value}; write(one, 0, 1); }
                @Override public void write(byte[] value, int offset, int length) {
                    synchronized (Capture.this) {
                        Objects.checkFromIndexSize(offset, length, value.length);
                        if (closed || invalid || length > limit - size || !OPERATION_BYTES.admit(length)) {
                            invalid = true; return;
                        }
                        bytes.computeIfAbsent(sink, ignored -> new ByteArrayOutputStream()).write(value, offset, length);
                        size += length;
                    }
                }
            };
        }
        public synchronized void installSystemStreams() {
            if (closed || previousOut != null) throw new IllegalStateException("CAPTURE_INSTALL_INVALID");
            previousOut = System.out; previousErr = System.err;
            installedOut = new PrintStream(stream(Sink.STDOUT), true, StandardCharsets.UTF_8);
            installedErr = new PrintStream(stream(Sink.STDERR), true, StandardCharsets.UTF_8);
            System.setOut(installedOut); System.setErr(installedErr);
        }
        synchronized boolean accepting() { return !closed && !invalid; } // Health only; never an EOF/privacy verdict.
        @Override public synchronized void close() {
            if (closed) return;
            if (previousOut != null) {
                if (System.out != installedOut || System.err != installedErr) invalid = true;
                installedOut.flush(); installedErr.flush();
                System.setOut(previousOut); System.setErr(previousErr);
            }
            closed = true;
        }
        private String decode(byte[] value) throws CharacterCodingException {
            return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(value)).toString();
        }
        public synchronized Result evaluate(PrivacyCanaries registry) {
            var found = EnumSet.noneOf(Kind.class);
            boolean incomplete = invalid || !closed || required.stream().anyMatch(sink -> !bytes.containsKey(sink) || bytes.get(sink).size() == 0);
            for (var value : bytes.values()) {
                try { found.addAll(registry.matches(decode(value.toByteArray()))); }
                catch (Exception failure) { incomplete = true; }
            }
            return new Result(incomplete ? State.INCOMPLETE : found.isEmpty() ? State.CLEAN : State.LEAK, found, bytes.size());
        }
        /** Real case windows must also reject canaries emitted by any earlier case in this JVM operation. */
        public synchronized Result evaluateOperation(PrivacyCanaries registry) {
            var local = evaluate(registry);
            // CLEAN already proves valid UTF-8, complete capture and closure. A remaining rejection
            // is a known operation canary; its kind is not inferred from the local registry.
            return local.state() == State.CLEAN && !safeForPublication()
                    ? new Result(State.LEAK, local.kinds(), local.observedSinks()) : local;
        }
        synchronized boolean safeForPublication() {
            if (invalid || !closed || required.stream().anyMatch(sink -> !bytes.containsKey(sink) || bytes.get(sink).size() == 0)) return false;
            for (var value : bytes.values()) {
                try { if (operationLeak(decode(value.toByteArray()))) return false; }
                catch (Exception failure) { return false; }
            }
            return true;
        }
    }
}
