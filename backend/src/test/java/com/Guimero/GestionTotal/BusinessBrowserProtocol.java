package com.Guimero.GestionTotal;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.LongSupplier;

import static com.Guimero.GestionTotal.BusinessAcceptanceFixture.check;

/** Private bounded framing; does not create or grant a fixture capability. */
final class BusinessBrowserProtocol {
    static final ObjectMapper JSON=new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    static JsonNode read(InputStream input,Socket socket) throws Exception {
        return readFrame(input,socket,180000,null,null);
    }
    /** Only the source-selected PF02 exchange calls this; deadline is created once, not per frame/ACK. */
    static JsonNode readBuild(InputStream input,Socket socket,boolean building,long deadline,LongSupplier clock) throws Exception {
        LongSupplier remaining=()->{
            long nanos=deadline-clock.getAsLong();
            return nanos<=0?0:Math.max(1,nanos/1000000);
        };
        return readFrame(input,socket,building?600000:180000,remaining,clock);
    }
    /** PUBLIC only: caller supplies retained auth-flushed/first-wait facts, never a frame flag. */
    static JsonNode readPublic(InputStream input,Socket socket,boolean authenticated,boolean firstRegistration,long deadline,LongSupplier clock) throws Exception {
        long authDeadline=clock.getAsLong()+5_000_000_000L;
        LongSupplier remaining=()->{
            long nanos=deadline-clock.getAsLong();
            if(!authenticated)nanos=Math.min(nanos,authDeadline-clock.getAsLong());
            return nanos<=0?0:Math.max(1,nanos/1_000_000L);
        };
        return readFrame(input,socket,!authenticated?5000:firstRegistration?600000:180000,remaining,clock);
    }
    private static int boundedTimeout(int maximum,LongSupplier remaining) throws SocketTimeoutException {
        long left=remaining==null?maximum:remaining.getAsLong();
        if(left<=0)throw new SocketTimeoutException("PRIVACY_BUILD_DEADLINE");
        return (int)Math.min(maximum,left);
    }
    private static JsonNode readFrame(InputStream input,Socket socket,int idle,LongSupplier remaining,LongSupplier clock) throws Exception {
        // Idle between UI operations is not a partly received frame. Once a frame starts it has 5s.
        int wait=boundedTimeout(idle,remaining);if(socket!=null)socket.setSoTimeout(wait);
        int first=input.read();boundedTimeout(idle,remaining);if(first<0){check(first==-1);return null;}
        wait=boundedTimeout(5000,remaining);if(socket!=null)socket.setSoTimeout(wait);
        // PF02's absolute budget also bounds every partial read; frame progress cannot renew either clock.
        final long frameDeadline=clock==null?0:clock.getAsLong()+5000000000L;
        LongSupplier partial=clock==null?null:()->Math.min(remaining.getAsLong(),Math.max(0,(frameDeadline-clock.getAsLong())/1000000));
        InputStream framed=partial==null?input:new FilterInputStream(input){
            private void gate() throws IOException {int timeout=boundedTimeout(5000,partial);if(socket!=null)socket.setSoTimeout(timeout);}
            @Override public int read() throws IOException {gate();int value=in.read();gate();return value;}
            @Override public int read(byte[] bytes,int offset,int length) throws IOException {gate();int value=in.read(bytes,offset,length);gate();return value;}
        };
        var data=new DataInputStream(framed);
        int length=(first<<24)|(data.readUnsignedByte()<<16)|(data.readUnsignedByte()<<8)|data.readUnsignedByte();
        check(length>0 && length<=4096);byte[] bytes=data.readNBytes(length);check(bytes.length==length);
        // Decode exactly UTF-8 before parsing: byte[] autodetection would also accept NUL-interleaved UTF-16/32.
        String text=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
        // Preserve the original reader's single leading UTF-8 BOM; no trim, normalization or other byte elision.
        if(!text.isEmpty()&&text.charAt(0)=='\ufeff')text=text.substring(1);
        var node=JSON.readTree(text);check(node!=null);boundedTimeout(5000,remaining);return node;
    }
    static void write(OutputStream output,Object value) throws Exception {
        byte[] bytes=JSON.writeValueAsBytes(value);check(bytes.length>0 && bytes.length<=4096);
        var data=new DataOutputStream(output);data.writeInt(bytes.length);data.write(bytes);data.flush();
    }
    static void fields(JsonNode node,Set<String> expected) {
        check(node!=null && node.isObject());var actual=new HashSet<String>();node.fieldNames().forEachRemaining(actual::add);check(actual.equals(expected));
    }
    record Binding(String run,String resource,String operation,String session,String nonce) {
        Binding { check(run!=null && resource!=null && operation!=null && session!=null && nonce!=null && nonce.matches("[A-Za-z0-9_-]{43}")); }
        void authenticate(JsonNode node,Set<String> fields) {
            BusinessBrowserProtocol.fields(node,fields);
            for(var pair:List.of(Map.entry("run",run),Map.entry("resource",resource),Map.entry("operation",operation),Map.entry("session",session)))
                check(node.path(pair.getKey()).isTextual() && node.path(pair.getKey()).asText().equals(pair.getValue()));
            check(node.path("nonce").isTextual() && MessageDigest.isEqual(nonce.getBytes(StandardCharsets.US_ASCII),node.path("nonce").asText().getBytes(StandardCharsets.US_ASCII)));
        }
        String operation(JsonNode node,String caseId) {
            String op=node.path("op").asText();check(Set.of("await-confirmation","assert-row").contains(op));
            authenticate(node,op.equals("assert-row")?Set.of("run","resource","operation","session","nonce","op","caseId","alias","assertion")
                    :Set.of("run","resource","operation","session","nonce","op","caseId","alias"));
            check(node.path("caseId").asText().equals(caseId) && Set.of("public","created","company","client","task","contact","channel").contains(node.path("alias").asText()));
            if(op.equals("assert-row"))check(Set.of("pending","confirmed","created","updated","hidden","absent","complete","closed").contains(node.path("assertion").asText()));
            else check(Set.of("public","created").contains(node.path("alias").asText()));
            return op;
        }
    }

    enum PrivacyFlow { AUTH_MAIL, SESSION, CONTACT_LIMIT }
    enum PrivacyPhase { INPUTS, TOKENS }
    /** Private session capability; caller fixes the expected case/phase, never a frame or a JSON acknowledgement. */
    static PrivacyRegistration privacyOperation(Binding binding, PrivacyCanaries registry, PrivacyFlow flow, PrivacyPhase phase) {
        return new PrivacyRegistration(binding, registry, flow, phase);
    }
    static final class PrivacyRegistration {
        private static final Set<String> FIELDS = Set.of("run","resource","operation","session","nonce","op","caseId","phase","seq","kind","value");
        private final Binding binding;
        private final PrivacyCanaries registry;
        private final PrivacyFlow flow;
        private PrivacyPhase phase;
        private final int[] counts = new int[PrivacyCanaries.Kind.values().length];
        private int sequence;
        private boolean invalid, closed;
        private PrivacyRegistration(Binding binding, PrivacyCanaries registry, PrivacyFlow flow, PrivacyPhase phase) {
            if (binding == null || registry == null || flow == null || phase == null) throw rejected();
            this.binding = binding; this.registry = registry; this.flow = flow; this.phase = phase;
        }
        private static IllegalStateException rejected() { return new IllegalStateException("PRIVACY_BROWSER_PROTOCOL_INVALID"); }
        private void require(boolean condition) { if (!condition) throw rejected(); }
        synchronized Map<String,Object> readRegister(InputStream input, Socket socket) {
            try { require(!invalid && !closed && sequence < 256); return acceptRegister(read(input, socket)); }
            catch (Exception failure) { invalid = true; throw rejected(); }
        }
        /** Package-private dispatch of ONE node already obtained by strict read(<=4096); no reread/reserialization. */
        synchronized Map<String,Object> acceptRegister(JsonNode node) {
            try {
                require(!invalid && !closed && sequence < 256);
                binding.authenticate(node, FIELDS);
                require(node.path("op").isTextual() && node.path("op").asText().equals("register-known"));
                require(node.path("caseId").isTextual() && node.path("caseId").asText().equals(flow.name())
                        && node.path("phase").isTextual() && node.path("phase").asText().equals(phase.name()));
                require(node.path("seq").isIntegralNumber() && node.path("seq").canConvertToInt() && node.path("seq").intValue() == sequence + 1);
                require(node.path("kind").isTextual() && node.path("value").isTextual());
                var kind = PrivacyCanaries.Kind.valueOf(node.path("kind").textValue());
                String value = node.path("value").textValue(); require(PrivacyCanaries.validValue(value));
                registry.register(kind, value); // Commit before counters/ACK; a rejected registration is never replay-acknowledged.
                sequence++; counts[kind.ordinal()]++;
                return Map.of("schema",1,"ok",true,"seq",sequence,"kind",kind.name(),"counts",counts());
            } catch (Exception failure) { invalid = true; throw rejected(); } // No raw exception/message/cause/frame retained or exported.
        }
        private Map<String,Integer> counts() {
            var result = new LinkedHashMap<String,Integer>();
            for (var kind : PrivacyCanaries.Kind.values()) result.put(kind.name(), counts[kind.ordinal()]);
            return Collections.unmodifiableMap(result);
        }
        synchronized void expectTokens() {
            try { require(!invalid && !closed && phase == PrivacyPhase.INPUTS); phase = PrivacyPhase.TOKENS; }
            catch (Exception failure) { invalid = true; throw rejected(); }
        }
        synchronized void closeRegistration() {
            try { require(!invalid && !closed && Arrays.stream(counts).allMatch(count -> count > 0)); closed = true; }
            catch (Exception failure) { invalid = true; closed = true; throw rejected(); }
        }
    }
}
