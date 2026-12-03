package com.Guimero.GestionTotal;

import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.URLEncoder;

import org.junit.jupiter.api.Test;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import static com.Guimero.GestionTotal.PrivacyCanaries.Capture;
import static com.Guimero.GestionTotal.PrivacyCanaries.Kind;
import static com.Guimero.GestionTotal.PrivacyCanaries.Sink;
import static com.Guimero.GestionTotal.PrivacyCanaries.State;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.JSON;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyFlow;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyPhase;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyRegistration;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.privacyOperation;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.read;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.write;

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
            require(diagnostic(URLEncoder.encode(raw, StandardCharsets.UTF_8)).evaluate(registry).state() == State.LEAK);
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
        require(entries.size() == 10 && entries.stream().map(PrivacyTestLauncher.Selection::id).toList().equals(List.of("PB00","PB01","PB02","PB03","PB04","PB05","PB06","PB07","PB08","PB09")));
        require(entries.getFirst().className().equals(BusinessBrowserProtocolTest.class.getName())
                && entries.getFirst().method().equals("privateFramesRejectForeignIdentityNonceOperationsLimitsAndPartialData")
                && entries.subList(1,10).stream().allMatch(entry -> entry.className().equals(PrivacyBrowserProtocolTest.class.getName())));
        require(entries.get(6).method().equals("setupBootstrapHasDistinctResourcesStrictTypesAndNoFreeOriginAuthority")
                && entries.get(7).method().equals("setupReplyIsSingleAndOnlyAuthenticatedBootstrapEofIsExpectedIncomplete"));
    }
    @Test void setupBootstrapHasDistinctResourcesStrictTypesAndNoFreeOriginAuthority() throws Exception {
        var ids=new BusinessFixtureOutput.Ids("20261025090000000-11111111-1111-4111-8111-111111111111",
                UUID.fromString("22222222-2222-4222-8222-222222222222"),UUID.fromString("33333333-3333-4333-8333-333333333333"));
        var base=new LinkedHashMap<String,Object>();base.put("schema",1);base.put("caseId","AUTH_MAIL");base.put("stage","BOOTSTRAP_ONLY");
        base.put("run",ids.run());base.put("operation",ids.operation().toString());base.put("jvmResource",ids.resource().toString());
        base.put("nodeResource","44444444-4444-4444-8444-444444444444");base.put("nonce","n".repeat(43));base.put("origin","http://127.0.0.1:45123");
        var parsed=PrivacyBrowserFixtureIT.parseSetup(JSON.valueToTree(base),ids);require(!parsed.nodeResource().equals(parsed.jvmResource()));
        var invalid=new ArrayList<Map<String,Object>>();
        for(String field:base.keySet()){var missing=new LinkedHashMap<>(base);missing.remove(field);invalid.add(missing);}
        for(var field:List.of(Map.entry("schema",(Object)4294967297L),Map.entry("caseId",(Object)"B1"),Map.entry("stage",(Object)"TOKENS"),
                Map.entry("nodeResource",(Object)ids.resource().toString()),Map.entry("nonce",(Object)"n".repeat(32)),Map.entry("operation",(Object)"foreign"),
                Map.entry("jvmResource",(Object)"44444444-4444-4444-8444-444444444444"),Map.entry("origin",(Object)true))){var value=new LinkedHashMap<>(base);value.put(field.getKey(),field.getValue());invalid.add(value);}
        for(String origin:List.of("http://localhost:45123","http://127.0.0.1:8080","http://127.0.0.1:45123/","http://127.0.0.1:45123?token=private","http://user@127.0.0.1:45123")){
            var value=new LinkedHashMap<>(base);value.put("origin",origin);invalid.add(value);}
        var extra=new LinkedHashMap<>(base);extra.put("sql","not-permitted");invalid.add(extra);
        for(var value:invalid){boolean rejected=false;try{PrivacyBrowserFixtureIT.parseSetup(JSON.valueToTree(value),ids);}catch(RuntimeException failure){rejected=true;}require(rejected);}
        boolean denied=false;try{BusinessAcceptanceFixture.openPrivacyBrowser(parsed.origin());}catch(IllegalStateException failure){denied=true;}
        require(denied&&!BusinessFixtureSession.present()); // Before fixture construction/registration/SQL/SMTP: parsing is NOT a live admission.
        var selections=PrivacyTestLauncher.privacyBrowserSetupSelections();require(selections.size()==1&&selections.getFirst().id().equals("PF01")
                &&selections.getFirst().className().equals(PrivacyBrowserFixtureIT.class.getName())&&selections.getFirst().method().equals("nodeBootstrapOnlyEndsIncompleteWithoutBrowserTerminal"));
        var build=new LinkedHashMap<>(base);build.put("stage","BUILD_REGISTER_INPUTS");
        require(PrivacyBrowserFixtureIT.parseBuild(JSON.valueToTree(build),ids).equals(parsed));
        boolean cross=false;try{PrivacyBrowserFixtureIT.parseBuild(JSON.valueToTree(base),ids);}catch(RuntimeException failure){cross=true;}require(cross);
        cross=false;try{PrivacyBrowserFixtureIT.parseSetup(JSON.valueToTree(build),ids);}catch(RuntimeException failure){cross=true;}require(cross);
        var buildSelections=PrivacyTestLauncher.privacyBrowserBuildSelections();require(buildSelections.size()==1&&buildSelections.getFirst().id().equals("PF02")
                &&buildSelections.getFirst().method().equals("ownedBuildAndInputRegistrationEndIncomplete"));
        require(PrivacyTestLauncher.manifest("browser-protocol").stream().noneMatch(selection->selection.id().startsWith("PF")));
    }
    @Test void setupReplyIsSingleAndOnlyAuthenticatedBootstrapEofIsExpectedIncomplete() throws Exception {
        var binding=binding();var auth=Map.of("run",binding.run(),"resource",binding.resource(),"operation",binding.operation(),"session",binding.session(),"nonce",binding.nonce());
        var exchange=new PrivacyBrowserFixtureIT.SetupExchange(binding,"http://127.0.0.1:45124");var reply=exchange.authenticate(JSON.valueToTree(auth));
        require(reply.keySet().equals(Set.of("schema","ok","caseId","stage","apiOrigin"))&&reply.get("schema").equals(1)&&reply.get("ok").equals(true)
                &&reply.get("stage").equals("BOOTSTRAP_ONLY")&&reply.get("caseId").equals("AUTH_MAIL")&&!JSON.writeValueAsString(reply).contains(binding.nonce()));
        exchange.expectedEof(null);require(exchange.observedIncomplete());
        for(String mode:List.of("early-eof","wrong-nonce","replay","browser-terminal","registration")){
            var rejected=new PrivacyBrowserFixtureIT.SetupExchange(binding,"http://127.0.0.1:45124");boolean failed=false;
            try{if(mode.equals("early-eof"))rejected.expectedEof(null);
                else if(mode.equals("wrong-nonce")){var wrong=new LinkedHashMap<>(auth);wrong.put("nonce","x".repeat(43));rejected.authenticate(JSON.valueToTree(wrong));}
                else{rejected.authenticate(JSON.valueToTree(auth));if(mode.equals("replay"))rejected.authenticate(JSON.valueToTree(auth));
                    else rejected.expectedEof(JSON.valueToTree(mode.equals("browser-terminal")?Map.of("op","browser-closed","caseId","AUTH_MAIL"):frame(1,Kind.EMAIL,"not-registered-value")));}
            }catch(IllegalStateException failure){failed=true;}require(failed&&!rejected.observedIncomplete());
            failed=false;try{rejected.expectedEof(null);}catch(IllegalStateException failure){failed=true;}require(failed); // Sticky, no late EOF forgiveness.
        }
    }
    private static Map<String,Object> buildAuth() {
        var b=binding();return Map.of("run",b.run(),"resource",b.resource(),"operation",b.operation(),"session",b.session(),"nonce",b.nonce());
    }
    private static Map<String,Object> milestone() {
        var frame=new LinkedHashMap<String,Object>(buildAuth());frame.put("op","inputs-complete");frame.put("caseId","AUTH_MAIL");return frame;
    }
    private static PrivacyBrowserFixtureIT.BuildInputExchange buildExchange(PrivacyCanaries registry) {
        var exchange=new PrivacyBrowserFixtureIT.BuildInputExchange(binding(),registry,"http://127.0.0.1:45124");
        exchange.authenticate(JSON.valueToTree(buildAuth()));return exchange;
    }
    private static Map<String,Object> buildDispatch(PrivacyBrowserFixtureIT.BuildInputExchange exchange,Map<String,Object> frame) throws Exception {
        var output=new ByteArrayOutputStream();write(output,frame);return exchange.dispatch(read(new ByteArrayInputStream(output.toByteArray()),null));
    }
    private static void threeInputs(PrivacyBrowserFixtureIT.BuildInputExchange exchange) throws Exception {
        int seq=0;for(var kind:List.of(Kind.EMAIL,Kind.PASSWORD,Kind.BODY))buildDispatch(exchange,frame(++seq,kind,"build-private-input-"+kind.name()));
    }
    @Test void buildInputBridgeAcceptsOnlyThreeOrderedInputsAndOneAuthenticatedMilestone() throws Exception {
        buildWaitHasOneAbsoluteBudgetAndOnlyThreeFlushedAcksEnableLongIdle();
        var registry=new PrivacyCanaries();var exchange=buildExchange(registry);int seq=0;
        for(var kind:List.of(Kind.EMAIL,Kind.PASSWORD,Kind.BODY)) {
            String value="build-private-input-"+kind.name();var ack=buildDispatch(exchange,frame(++seq,kind,value));
            require(ack.keySet().equals(Set.of("schema","ok","seq","kind","counts"))&&ack.get("seq").equals(seq)
                    &&ack.get("kind").equals(kind.name())&&!JSON.writeValueAsString(ack).contains(value));
            require(diagnostic(value).evaluate(registry).state()==State.LEAK); // Same registry committed BEFORE ACK.
        }
        var ack=buildDispatch(exchange,milestone());require(ack.equals(Map.of("schema",1,"ok",true,"caseId","AUTH_MAIL","phase","TOKENS")));
        require(!exchange.observedIncomplete());exchange.expectedEof(null);require(exchange.observedIncomplete());
        require(diagnostic("ordinary nonempty build diagnostic").evaluate(registry).state()==State.CLEAN);
        // No token registers, closeRegistration/seal, browser source or application/process ownership is asserted.
    }
    @Test void buildInputBridgeRejectsTokensReplayEarlyEofAndMalformedMilestones() throws Exception {
        buildWaitStillBoundsPartialFramesAndRetainsStopAndEof();
        buildReadReturningAfterStopOrDeadlineCannotDispatchAcknowledgeOrCreditEof();
        for(String mode:List.of("no-auth","early-eof","early-milestone","wrong-kind","wrong-phase","wrong-seq","extra-input","replay","token-after","browser-terminal","duplicate-milestone")) {
            var exchange=mode.equals("no-auth")?new PrivacyBrowserFixtureIT.BuildInputExchange(binding(),new PrivacyCanaries(),"http://127.0.0.1:45124"):buildExchange(new PrivacyCanaries());
            boolean failed=false;
            try {
                if(mode.equals("early-eof"))exchange.expectedEof(null);
                else if(mode.equals("early-milestone"))buildDispatch(exchange,milestone());
                else if(Set.of("no-auth","wrong-kind","wrong-phase","wrong-seq","extra-input").contains(mode)) {
                    var input=frame(1,mode.equals("wrong-kind")?Kind.ACCESS:Kind.EMAIL,"rejected-build-input");
                    if(mode.equals("wrong-phase"))input.put("phase","TOKENS");if(mode.equals("wrong-seq"))input.put("seq",2);
                    if(mode.equals("extra-input"))input.put("extra",true);buildDispatch(exchange,input);
                }else{
                    threeInputs(exchange);
                    if(mode.equals("replay"))buildDispatch(exchange,frame(3,Kind.BODY,"replayed-build-input"));
                    else if(mode.equals("browser-terminal")){var end=milestone();end.put("op","browser-closed");buildDispatch(exchange,end);}
                    else{buildDispatch(exchange,milestone());buildDispatch(exchange,mode.equals("duplicate-milestone")?milestone():frame(4,Kind.ACCESS,"not-issued-token"));}
                }
            }catch(IllegalStateException failure){failed=failure.getMessage().equals("PRIVACY_BUILD_INPUTS_REJECTED")&&failure.getCause()==null;}
            require(failed&&!exchange.observedIncomplete());failed=false;try{exchange.expectedEof(null);}catch(IllegalStateException failure){failed=true;}require(failed);
        }
        var variants=new ArrayList<Map<String,Object>>();
        for(String key:milestone().keySet()){var changed=milestone();changed.remove(key);variants.add(changed);}
        for(String key:List.of("run","resource","operation","session","nonce","caseId","op")){var changed=milestone();changed.put(key,"foreign");variants.add(changed);}
        var extra=milestone();extra.put("phase","TOKENS");variants.add(extra);
        for(var frame:variants){var exchange=buildExchange(new PrivacyCanaries());threeInputs(exchange);boolean failed=false;
            try{buildDispatch(exchange,frame);}catch(IllegalStateException failure){failed=true;}require(failed&&!exchange.observedIncomplete());}
    }
    /** Fake clock/socket timeouts, real SUT framing/exchange/registry; never sleeps600s or starts a fixture. */
    private static final class BudgetSocket extends Socket {
        final List<Integer> waits=new ArrayList<>();
        @Override public void setSoTimeout(int timeout){waits.add(timeout);}
    }
    private static void readBudget(PrivacyBrowserFixtureIT.BuildInputExchange exchange,int expected) throws Exception {
        var socket=new BudgetSocket();var node=exchange.readNext(new ByteArrayInputStream(rawFrame("{}")),socket);
        require(node.isObject()&&socket.waits.getFirst()==expected&&socket.waits.subList(1,socket.waits.size()).stream().allMatch(wait->wait>0&&wait<=5000));
    }
    private static void buildWaitHasOneAbsoluteBudgetAndOnlyThreeFlushedAcksEnableLongIdle() throws Exception {
        long[] now={0};var exchange=new PrivacyBrowserFixtureIT.BuildInputExchange(binding(),new PrivacyCanaries(),"http://127.0.0.1:45124",()->now[0]);
        readBudget(exchange,180000);exchange.authenticate(JSON.valueToTree(buildAuth()));readBudget(exchange,180000);
        int seq=0;for(var kind:List.of(Kind.EMAIL,Kind.PASSWORD,Kind.BODY)){
            buildDispatch(exchange,frame(++seq,kind,"budget-private-input-"+kind));readBudget(exchange,180000);
            exchange.inputAcknowledged();if(seq<3)readBudget(exchange,180000);
        }
        readBudget(exchange,600000);now[0]=240001000000L;readBudget(exchange,359999);
        now[0]=300000000000L;readBudget(exchange,300000); // Progress/frames have not renewed the start.
        buildDispatch(exchange,milestone());readBudget(exchange,180000); // TOKENS is not BUILD.
        now[0]=599999000000L;readBudget(exchange,1);
        now[0]=600000000000L;boolean expired=false;
        try{exchange.readNext(new ByteArrayInputStream(new byte[0]),new BudgetSocket());}catch(SocketTimeoutException failure){expired=true;}
        require(expired&&!exchange.observedIncomplete());boolean sticky=false;try{exchange.expectedEof(null);}catch(IllegalStateException failure){sticky=true;}require(sticky);
    }
    private static PrivacyBrowserFixtureIT.BuildInputExchange waitingBuild(long[] now) throws Exception {
        var exchange=new PrivacyBrowserFixtureIT.BuildInputExchange(binding(),new PrivacyCanaries(),"http://127.0.0.1:45124",()->now[0]);
        exchange.authenticate(JSON.valueToTree(buildAuth()));int seq=0;
        for(var kind:List.of(Kind.EMAIL,Kind.PASSWORD,Kind.BODY)){buildDispatch(exchange,frame(++seq,kind,"wait-private-input-"+kind));exchange.inputAcknowledged();}
        return exchange;
    }
    private static void buildWaitStillBoundsPartialFramesAndRetainsStopAndEof() throws Exception {
        for(boolean absolute:List.of(false,true)){
            long[] now={0};var exchange=waitingBuild(now);if(absolute)now[0]=599999000000L;
            var partial=new InputStream(){int reads;
                @Override public int read(){if(reads++>0)now[0]+=absolute?2000000L:3000000000L;return 0;}};
            boolean expired=false;try{exchange.readNext(partial,new BudgetSocket());}catch(SocketTimeoutException failure){expired=true;}
            require(expired&&!exchange.observedIncomplete());
        }
        long[] now={0};var stopped=waitingBuild(now);var socket=new BudgetSocket();socket.close();
        boolean stop=false;try{stopped.readNext(new InputStream(){@Override public int read() throws IOException {throw new SocketException("FAKE_RETAINED_SOCKET_CLOSED");}},socket);}
        catch(SocketException failure){stop=true;}require(stop&&!stopped.observedIncomplete());
        var early=waitingBuild(now);require(early.readNext(new ByteArrayInputStream(new byte[0]),new BudgetSocket())==null);
        boolean denied=false;try{early.expectedEof(null);}catch(IllegalStateException failure){denied=true;}require(denied);
        var complete=waitingBuild(now);buildDispatch(complete,milestone());
        complete.expectedEof(complete.readNext(new ByteArrayInputStream(new byte[0]),new BudgetSocket()));require(complete.observedIncomplete());
    }
    private static void buildReadReturningAfterStopOrDeadlineCannotDispatchAcknowledgeOrCreditEof() throws Exception {
        for(String mode:List.of("input-stop","milestone-stop","eof-stop","milestone-deadline","eof-deadline")){
            long[] now={0};boolean[] stopped={false};int[] effects={0};var registry=new PrivacyCanaries();
            var exchange=new PrivacyBrowserFixtureIT.BuildInputExchange(binding(),registry,"http://127.0.0.1:45124",()->now[0],()->{if(stopped[0])throw new IllegalStateException("FAKE_OWNER_STOPPED");});
            exchange.authenticate(JSON.valueToTree(buildAuth()));
            if(!mode.equals("input-stop")){int seq=0;for(var kind:List.of(Kind.EMAIL,Kind.PASSWORD,Kind.BODY)){buildDispatch(exchange,frame(++seq,kind,"late-private-input-"+kind));exchange.inputAcknowledged();}}
            boolean eof=mode.startsWith("eof");if(eof)buildDispatch(exchange,milestone());
            byte[] bytes=eof?new byte[0]:rawFrame(JSON.writeValueAsString(mode.equals("input-stop")?frame(1,Kind.EMAIL,"unregistered-late-input"):milestone()));
            var input=new ByteArrayInputStream(bytes){
                private void returned(){if(available()==0){if(mode.endsWith("deadline"))now[0]=600000000000L;else stopped[0]=true;}}
                @Override public synchronized int read(){int value=super.read();returned();return value;}
                @Override public synchronized int read(byte[] target,int offset,int length){int value=super.read(target,offset,length);returned();return value;}
            };
            boolean rejected=false;try{var node=exchange.readNext(input,new BudgetSocket());if(eof)exchange.expectedEof(node);else{exchange.dispatch(node);effects[0]++;}}
            catch(Exception failure){rejected=true;}
            require(rejected&&effects[0]==0&&!exchange.observedIncomplete());
            require(diagnostic("unregistered-late-input").evaluate(registry).state()==State.CLEAN);
            boolean sticky=false;try{exchange.expectedEof(null);}catch(IllegalStateException failure){sticky=true;}require(sticky);
        }
    }
}
