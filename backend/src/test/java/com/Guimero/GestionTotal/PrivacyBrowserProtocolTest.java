package com.Guimero.GestionTotal;

import org.junit.jupiter.api.Test;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static com.Guimero.GestionTotal.PrivacyCanaries.*;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.*;

/** Pure protocol/registry controls. No application, SQL, browser, fixture admission or resource ownership claim. */
class PrivacyBrowserProtocolTest {
    private static void require(boolean condition) { if (!condition) throw new AssertionError("PRIVACY_BROWSER_CONTROL_FAILED"); }
    private static Binding binding() { return new Binding("run","resource","operation","session","n".repeat(43)); }
    private static PrivacyRegistration session(PrivacyCanaries registry) { return privacyOperation(binding(), registry, PrivacyFlow.AUTH_MAIL, PrivacyPhase.INPUTS); }
    private static Map<String,Object> frame(int seq, Kind kind, String value) {
        var map = new LinkedHashMap<String,Object>();
        map.put("run","run"); map.put("resource","resource"); map.put("operation","operation"); map.put("session","session"); map.put("nonce","n".repeat(43));
        map.put("op","register-known"); map.put("caseId","AUTH_MAIL"); map.put("phase","INPUTS"); map.put("seq",seq); map.put("kind",kind.name()); map.put("value",value); return map;
    }
    private static byte[] rawFrame(String text) throws Exception {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8); var output = new ByteArrayOutputStream();
        new DataOutputStream(output).writeInt(bytes.length); output.write(bytes); return output.toByteArray();
    }
    private static Map<String,Object> send(PrivacyRegistration registration, Map<String,Object> frame) throws Exception {
        var output = new ByteArrayOutputStream(); write(output, frame);
        return registration.readRegister(new ByteArrayInputStream(output.toByteArray()), null);
    }
    private static void reject(PrivacyRegistration registration, byte[] frame) {
        boolean rejected = false;
        try { registration.readRegister(new ByteArrayInputStream(frame), null); }
        catch (IllegalStateException failure) { rejected = failure.getMessage().equals("PRIVACY_BROWSER_PROTOCOL_INVALID") && failure.getCause() == null; }
        require(rejected);
    }
    private static Capture diagnostic(String text) throws Exception {
        var capture = new Capture(Set.of(Sink.DIAGNOSTIC));
        for (byte part : text.getBytes(StandardCharsets.UTF_8)) capture.stream(Sink.DIAGNOSTIC).write(part);
        capture.close(); return capture;
    }

    @Test void retrospectiveRegistrationDetectsEcmaUriAndBenignCaptureIsClean() throws Exception {
        var registry = new PrivacyCanaries(); var registration = session(registry); int sequence = 0;
        String value = "fixture space + !'()~ ñ /?", uri = "fixture%20space%20%2B%20!'()~%20%C3%B1%20%2F%3F";
        for (var kind : Kind.values()) {
            String raw = kind.name() + "-" + value, encoded = kind.name() + "-" + uri;
            var capture = diagnostic(encoded); // Original closed BEFORE the real framed register-known, raw remains in RAM.
            var ack = send(registration, frame(++sequence, kind, raw));
            var result = capture.evaluate(registry); require(result.state() == State.LEAK && result.kinds().equals(Set.of(kind)));
            require(ack.keySet().equals(Set.of("schema","ok","seq","kind","counts")) && ack.get("schema").equals(1) && ack.get("ok").equals(true)
                    && ack.get("seq").equals(sequence) && ack.get("kind").equals(kind.name()) && ((Map<?,?>)ack.get("counts")).size() == 6);
            String projected = JSON.writeValueAsString(ack); require(!projected.contains(raw) && !projected.contains(encoded)
                    && !projected.contains(Base64.getEncoder().encodeToString(raw.getBytes(StandardCharsets.UTF_8))));
            require(diagnostic(java.net.URLEncoder.encode(raw, StandardCharsets.UTF_8)).evaluate(registry).state() == State.LEAK);
        }
        registration.closeRegistration(); require(diagnostic("ordinary nonempty diagnostic").evaluate(registry).state() == State.CLEAN);
    }

    @Test void authenticatedFramesRejectWrongFieldsValuesAndFramingWithoutRegistering() throws Exception {
        String value = "rejected-private-value"; var base = frame(1, Kind.ACCESS, value); var variants = new ArrayList<Map<String,Object>>();
        for (String field : List.of("run","resource","operation","session","nonce","op","caseId","phase","kind")) {
            var changed = new LinkedHashMap<>(base); changed.put(field,"foreign"); variants.add(changed);
        }
        for (String field : base.keySet()) { var changed = new LinkedHashMap<>(base); changed.remove(field); variants.add(changed); }
        for (Object seq : List.of(0,2,257,1.0,"1")) { var changed = new LinkedHashMap<>(base); changed.put("seq",seq); variants.add(changed); }
        for (Object wrong : List.of(7,"short","x".repeat(4097),"é".repeat(2049))) { var changed = new LinkedHashMap<>(base); changed.put("value",wrong); variants.add(changed); }
        for (String alias : List.of("access","JWT","TOKEN")) { var changed = new LinkedHashMap<>(base); changed.put("kind",alias); variants.add(changed); }
        var extra = new LinkedHashMap<>(base); extra.put("sql","not-executed"); variants.add(extra);
        var nullValue = new LinkedHashMap<>(base); nullValue.put("value",null); variants.add(nullValue);
        for (var invalid : variants) {
            var registry = new PrivacyCanaries(); var registration = session(registry);
            reject(registration, rawFrame(JSON.writeValueAsString(invalid)));
            reject(registration, rawFrame(JSON.writeValueAsString(base))); // Sticky failure, never ACK/register a later valid frame.
            require(diagnostic(value).evaluate(registry).state() == State.CLEAN);
        }
        String valid = JSON.writeValueAsString(base);
        for (byte[] invalid : List.of(rawFrame(valid + " {}"), rawFrame(valid.substring(0,valid.length()-1) + ",\"seq\":1}"),
                rawFrame(valid.replace(value,"\\uD800")), new byte[]{0,0,16,1}, new byte[]{0,0,0,4,'{'}, new byte[0])) {
            var registry = new PrivacyCanaries(); reject(session(registry), invalid);
            require(diagnostic(value).evaluate(registry).state() == State.CLEAN);
        }
    }

    @Test void sequencePhaseClosureAndCaseArePrivateStickyCapabilities() throws Exception {
        var registry = new PrivacyCanaries(); var registration = session(registry);
        var first = frame(1,Kind.ACCESS,"first-private-token"); send(registration,first);
        reject(registration,rawFrame(JSON.writeValueAsString(first)));
        reject(registration,rawFrame(JSON.writeValueAsString(frame(2,Kind.REFRESH,"replay-private-token"))));
        require(diagnostic("replay-private-token").evaluate(registry).state() == State.CLEAN);
        for (var flow : PrivacyFlow.values()) {
            var own = privacyOperation(binding(),new PrivacyCanaries(),flow,PrivacyPhase.INPUTS);
            var frame = frame(1,Kind.ACCESS,"phase-private-token"); frame.put("caseId",flow.name()); send(own,frame);
            own.expectTokens(); frame.put("phase","TOKENS"); frame.put("seq",2); send(own,frame);
            boolean missing = false; try { own.closeRegistration(); } catch (IllegalStateException failure) { missing = failure.getMessage().equals("PRIVACY_BROWSER_PROTOCOL_INVALID"); }
            require(missing); reject(own,rawFrame(JSON.writeValueAsString(frame)));
        }
        var closed = session(new PrivacyCanaries()); int seq = 0;
        for (var kind : Kind.values()) send(closed,frame(++seq,kind,"complete-private-token")); closed.closeRegistration();
        reject(closed,rawFrame(JSON.writeValueAsString(frame(7,Kind.ACCESS,"closed-private-token"))));
    }

    @Test void sequenceAndRegistrationBoundsDoNotResetOperationBudgets() throws Exception {
        var registry = new PrivacyCanaries(); var registration = session(registry); Map<String,Object> ack = Map.of();
        for (int seq = 1; seq <= 256; seq++) ack = send(registration,frame(seq,Kind.values()[(seq-1)%6],"shared-known-value"));
        require(ack.get("seq").equals(256) && ((Map<?,?>)ack.get("counts")).values().stream().mapToInt(value -> (Integer)value).sum() == 256);
        reject(registration,rawFrame(JSON.writeValueAsString(frame(257,Kind.ACCESS,"over-sequence-value"))));
        require(diagnostic("over-sequence-value").evaluate(registry).state() == State.CLEAN);
        for (String value : List.of("short","x".repeat(4097),"é".repeat(2049),"invalid-\ud800-value")) {
            boolean rejected = false; try { registry.register(Kind.ACCESS,value); }
            catch (IllegalArgumentException failure) { rejected = failure.getMessage().equals("CANARY_REGISTRATION_INVALID") && failure.getCause() == null; }
            require(rejected);
        }
        registry.register(Kind.BODY,"12345678"); registry.register(Kind.BODY,"z".repeat(4096));
        require(diagnostic("12345678").evaluate(registry).state() == State.LEAK);
        // This fixed selector contributes <1100 pattern entries / <16KiB captured raw, without resets or exhausting the JVM-wide4096/4MiB.
    }

    @Test void pureSelectorHasOnlyLiteralProtocolMethods() throws Exception {
        var entries = PrivacyTestLauncher.manifest("browser-protocol");
        require(entries.size() == 6 && entries.stream().map(PrivacyTestLauncher.Selection::id).toList().equals(List.of("PB00","PB01","PB02","PB03","PB04","PB05")));
        require(entries.getFirst().className().equals(BusinessBrowserProtocolTest.class.getName())
                && entries.getFirst().method().equals("privateFramesRejectForeignIdentityNonceOperationsLimitsAndPartialData")
                && entries.subList(1,6).stream().allMatch(entry -> entry.className().equals(PrivacyBrowserProtocolTest.class.getName())));
    }
}
