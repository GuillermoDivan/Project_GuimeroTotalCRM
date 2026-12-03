package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;
import org.junit.jupiter.api.Test;

import static com.Guimero.GestionTotal.BusinessAcceptanceFixture.check;

/** PF00 is backend+broker readiness with a SAME-JVM Java TCP peer, not Node/Chromium/E2-B. */
class PrivacyBrowserFixtureIT {
    private static int manualHttp, fixtureHttp, registered;
    private static boolean graphObserved, originClosed, brokerClosed, backendClosed;
    static String summaryJson() {
        try { return BusinessBrowserProtocol.JSON.writeValueAsString(Map.of("manualHttp",manualHttp,"fixtureHttp",fixtureHttp,"nodeRequests",0,
                "registered",registered,"graphObserved",graphObserved,"originClosed",originClosed,"brokerClosed",brokerClosed,"backendClosed",backendClosed)); }
        catch(Exception failure){return "{}";}
    }
    // PF01 is a separate source-fixed setup exchange. These records are data, NOT resource/cleanup capabilities.
    record SetupBootstrap(String run,String operation,String nodeResource,String jvmResource,String nonce,String origin) { }
    private static SetupBootstrap setup;
    private static BusinessFixtureSession setupOwner;
    private static boolean setupObserved, setupPeerEof, setupBrokerClosed, setupBackendClosed;
    private static boolean buildPrepared,buildObserved,buildPeerEof,buildBrokerClosed,buildBackendClosed;
    record PublicBootstrap(SetupBootstrap base,long deadlineEpoch,long deadlineNanos) { }
    private static PublicBootstrap publicBootstrap;
    private static boolean publicObserved,publicPeerEof,publicBrokerClosed,publicBackendClosed;
    private static int publicHelperHttp;
    static boolean publicSequenceObserved(boolean finalCaptureAndCleanup) {
        return finalCaptureAndCleanup&&publicObserved&&publicPeerEof&&publicBrokerClosed&&publicBackendClosed;
    }
    static Map<String,Object> publicSummary(boolean finalCaptureAndCleanup) {
        var result=new LinkedHashMap<String,Object>();result.put("schema",1);result.put("scope","OWNED_PUBLIC_AUTH_MAIL_PARTIAL");
        result.put("caseId","AUTH_MAIL");result.put("stage","PUBLIC_AUTH_MAIL");result.put("result","INCOMPLETE_PRIVACY");
        result.put("c3","INCOMPLETE");result.put("passed",false);result.put("controlPassed",false);
        result.put("publicSequenceObserved",publicSequenceObserved(finalCaptureAndCleanup));result.put("peerEof",publicPeerEof);
        result.put("brokerClosed",publicBrokerClosed);result.put("backendClosed",publicBackendClosed);result.put("helperHttp",publicHelperHttp);
        return Collections.unmodifiableMap(result);
    }
    static String publicSummaryJson(boolean finalCaptureAndCleanup) {
        try{return BusinessBrowserProtocol.JSON.writeValueAsString(publicSummary(finalCaptureAndCleanup));}catch(Exception failure){return "{}";}
    }
    static String buildSummaryJson() {
        try{return BusinessBrowserProtocol.JSON.writeValueAsString(Map.of("phaseObserved",buildObserved,"peerEof",buildPeerEof,
                "brokerClosed",buildBrokerClosed,"backendClosed",buildBackendClosed,"inputs",buildObserved?3:0,"tokenRegistrations",0,"functionalRegistrations",0));}
        catch(Exception failure){return "{}";}
    }
    static String setupSummaryJson() {
        try{return BusinessBrowserProtocol.JSON.writeValueAsString(Map.of("setupObserved",setupObserved,"peerEof",setupPeerEof,
                "brokerClosed",setupBrokerClosed,"backendClosed",setupBackendClosed,"functionalRegistrations",0));}
        catch(Exception failure){return "{}";}
    }
    static String loopbackOrigin(String value) {
        check(value!=null&&value.length()<=64);var uri=URI.create(value);int port=uri.getPort();
        check(port>=1024&&port<=65535&&port!=8080&&port!=4200&&value.equals("http://127.0.0.1:"+port));return value;
    }
    static SetupBootstrap parseSetup(JsonNode node,BusinessFixtureOutput.Ids ids) {
        return parseBootstrap(node,ids,"BOOTSTRAP_ONLY");
    }
    static SetupBootstrap parseBuild(JsonNode node,BusinessFixtureOutput.Ids ids) {
        return parseBootstrap(node,ids,"BUILD_REGISTER_INPUTS");
    }
    private static SetupBootstrap parseBootstrap(JsonNode node,BusinessFixtureOutput.Ids ids,String stage) {
        BusinessBrowserProtocol.fields(node,Set.of("schema","caseId","stage","run","operation","nodeResource","jvmResource","nonce","origin"));
        check(node.path("schema").isIntegralNumber()&&node.path("schema").canConvertToInt()&&node.path("schema").intValue()==1
                &&node.path("caseId").isTextual()&&node.path("caseId").textValue().equals("AUTH_MAIL")
                &&node.path("stage").isTextual()&&node.path("stage").textValue().equals(stage));
        for(String key:List.of("run","operation","nodeResource","jvmResource","nonce","origin"))check(node.path(key).isTextual());
        String run=node.path("run").textValue(),operation=node.path("operation").textValue(),nodeId=node.path("nodeResource").textValue(),jvmId=node.path("jvmResource").textValue(),nonce=node.path("nonce").textValue();
        check(run.equals(ids.run())&&operation.equals(ids.operation().toString())&&jvmId.equals(ids.resource().toString())
                &&nodeId.matches("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}")&&!nodeId.equals(jvmId)&&nonce.matches("[A-Za-z0-9_-]{43}"));
        return new SetupBootstrap(run,operation,nodeId,jvmId,nonce,loopbackOrigin(node.path("origin").textValue()));
    }
    static void prepare(InputStream input) throws Exception {
        check(BusinessFixtureMain.privacyBrowserSetup()&&input==System.in&&setup==null&&setupOwner==null);
        var owner=BusinessFixtureSession.current();owner.active(false);var parsed=parseSetup(BusinessBrowserProtocol.read(input,null),owner.ids);owner.active(false);
        owner.registry.register(PrivacyCanaries.Kind.PASSWORD,parsed.nonce());setupOwner=owner;setup=parsed;
    }
    static void prepareBuild(InputStream input) throws Exception {
        check(BusinessFixtureMain.privacyBrowserBuild()&&input==System.in&&setup==null&&setupOwner==null);
        var owner=BusinessFixtureSession.current();owner.active(false);var parsed=parseBuild(BusinessBrowserProtocol.read(input,null),owner.ids);owner.active(false);
        owner.registry.register(PrivacyCanaries.Kind.PASSWORD,parsed.nonce());setupOwner=owner;setup=parsed;buildPrepared=true;
    }
    static PublicBootstrap parsePublic(JsonNode node,BusinessFixtureOutput.Ids ids,long nowEpoch,long nowNanos,long preparationNanos) {
        BusinessBrowserProtocol.fields(node,Set.of("schema","caseId","stage","run","operation","nodeResource","jvmResource","nonce","origin","deadlineEpoch"));
        var deadline=node.path("deadlineEpoch");check(deadline.isIntegralNumber()&&deadline.canConvertToLong());long end=deadline.longValue();
        check(nowEpoch>=0&&end>nowEpoch&&end<=9_007_199_254_740_991L&&end-nowEpoch<=600000);
        long elapsed=nowNanos-preparationNanos;check(elapsed>=0&&elapsed<600_000_000_000L);
        long remaining=Math.min((end-nowEpoch)*1_000_000L,600_000_000_000L-elapsed);check(remaining>0);
        var base=((ObjectNode)node).deepCopy();base.remove("deadlineEpoch");
        return new PublicBootstrap(parseBootstrap(base,ids,"PUBLIC_AUTH_MAIL"),end,nowNanos+remaining);
    }
    static void preparePublic(InputStream input) throws Exception {
        check(BusinessFixtureMain.privacyBrowserPublic()&&input==System.in&&setup==null&&setupOwner==null&&publicBootstrap==null);
        long preparation=System.nanoTime();var owner=BusinessFixtureSession.current();owner.active(false);
        var node=BusinessBrowserProtocol.readPublic(input,null,false,false,preparation+600_000_000_000L,System::nanoTime);owner.active(false);
        var parsed=parsePublic(node,owner.ids,System.currentTimeMillis(),System.nanoTime(),preparation);
        owner.registry.register(PrivacyCanaries.Kind.PASSWORD,parsed.base().nonce());setupOwner=owner;setup=parsed.base();publicBootstrap=parsed;
        publicActive(owner);
    }
    static void publicActive(BusinessFixtureSession owner) throws Exception {
        check(publicBootstrap!=null&&setupOwner==owner&&owner==BusinessFixtureSession.current()
                &&publicBootstrap.deadlineNanos()-System.nanoTime()>0);owner.active(false);
    }
    static void admitPreparedOrigin(String origin) throws Exception {
        check(setup!=null&&setupOwner==BusinessFixtureSession.current()&&setup.origin().equals(origin));setupOwner.active(false);
        if(BusinessFixtureMain.privacyBrowserPublic())publicActive(setupOwner);
    }
    /** Retained facts around the genuine bridge; test controls may pass an explicitly fake Activity/clock. */
    static final class PublicExchange {
        private final PrivacyPublicAuthMailBridge bridge;private final PrivacyPublicAuthMailBridge.Activity activity;
        private final long deadline;private final LongSupplier clock;
        private final int expectedDispatches;
        private boolean authenticated,authFlushed,firstRegistration=true,invalid;private int dispatched;
        PublicExchange(PrivacyPublicAuthMailBridge bridge,long deadline,LongSupplier clock,PrivacyPublicAuthMailBridge.Activity activity) {
            this(bridge,deadline,clock,activity,false);
        }
        /** Source-fixed negative exchange; the legacy seven-dispatch constructor remains for positive controls. */
        static PublicExchange withInvalid(PrivacyPublicAuthMailBridge bridge,long deadline,LongSupplier clock,PrivacyPublicAuthMailBridge.Activity activity) {
            return new PublicExchange(bridge,deadline,clock,activity,true);
        }
        private PublicExchange(PrivacyPublicAuthMailBridge bridge,long deadline,LongSupplier clock,PrivacyPublicAuthMailBridge.Activity activity,boolean withInvalid) {
            this.bridge=Objects.requireNonNull(bridge);this.deadline=deadline;this.clock=Objects.requireNonNull(clock);this.activity=Objects.requireNonNull(activity);
            expectedDispatches=withInvalid?9:7;
        }
        private void gate() throws Exception {check(!invalid&&deadline-clock.getAsLong()>0);activity.check();check(deadline-clock.getAsLong()>0);}
        JsonNode readAuth(InputStream input,Socket socket) throws Exception {
            try{gate();check(!authenticated&&!authFlushed);var node=BusinessBrowserProtocol.readPublic(input,socket,false,false,deadline,clock);gate();return node;}
            catch(Exception failure){invalid=true;throw new IllegalStateException("PRIVACY_PUBLIC_READ_REJECTED");}
        }
        void authenticateAndWrite(JsonNode node,OutputStream output) throws Exception {
            try{gate();check(!authenticated&&!authFlushed);var ack=bridge.authenticate(node);authenticated=true;
                gate();bridge.writeAck(output,ack);gate();authFlushed=true;
            }catch(Exception failure){invalid=true;throw new IllegalStateException("PRIVACY_PUBLIC_READ_REJECTED");}
        }
        JsonNode readNext(InputStream input,Socket socket) throws Exception {
            try{gate();check(authenticated&&authFlushed);var node=BusinessBrowserProtocol.readPublic(input,socket,true,firstRegistration,deadline,clock);
                gate();firstRegistration=false;return node;
            }catch(Exception failure){invalid=true;throw new IllegalStateException("PRIVACY_PUBLIC_READ_REJECTED");}
        }
        void dispatchAndWrite(JsonNode node,OutputStream output) throws Exception {
            try{gate();check(authFlushed&&dispatched<expectedDispatches);var ack=bridge.dispatch(node);gate();bridge.writeAck(output,ack);gate();dispatched++;}
            catch(Exception failure){invalid=true;throw new IllegalStateException("PRIVACY_PUBLIC_READ_REJECTED");}
        }
        void expectedEof(JsonNode node) throws Exception {try{gate();check(dispatched==expectedDispatches);bridge.expectedEof(node);gate();}
            catch(Exception failure){invalid=true;throw new IllegalStateException("PRIVACY_PUBLIC_READ_REJECTED");}}
    }
    static final class SetupExchange {
        private final BusinessBrowserProtocol.Binding binding;private final String apiOrigin;
        private boolean invalid,replied,eof;
        SetupExchange(BusinessBrowserProtocol.Binding binding,String apiOrigin){this.binding=Objects.requireNonNull(binding);this.apiOrigin=loopbackOrigin(apiOrigin);}
        Map<String,Object> authenticate(JsonNode node) {
            try{check(!invalid&&!replied&&!eof);binding.authenticate(node,Set.of("run","resource","operation","session","nonce"));replied=true;
                return Map.of("schema",1,"ok",true,"caseId","AUTH_MAIL","stage","BOOTSTRAP_ONLY","apiOrigin",apiOrigin);
            }catch(Exception failure){invalid=true;throw new IllegalStateException("PRIVACY_SETUP_REJECTED");}
        }
        void expectedEof(JsonNode node) {
            try{check(!invalid&&replied&&!eof&&node==null);eof=true;}catch(Exception failure){invalid=true;throw new IllegalStateException("PRIVACY_SETUP_REJECTED");}
        }
        boolean observedIncomplete(){return !invalid&&replied&&eof;}
    }
    /** PF02 preparation seam only. No selector/fixture launch; one registration owner, no C3 completion. */
    static final class BuildInputExchange {
        private final BusinessBrowserProtocol.Binding binding;
        private final BusinessBrowserProtocol.PrivacyRegistration registration;
        private final String apiOrigin;
        private int inputs,acknowledgedInputs;
        private final LongSupplier clock;
        @FunctionalInterface interface Activity {void check() throws Exception;}
        private final Activity activity;
        private final long deadline;
        private boolean authenticated, tokens, eof, invalid;
        BuildInputExchange(BusinessBrowserProtocol.Binding binding,PrivacyCanaries registry,String apiOrigin) {
            this(binding,registry,apiOrigin,System::nanoTime);
        }
        BuildInputExchange(BusinessBrowserProtocol.Binding binding,PrivacyCanaries registry,String apiOrigin,LongSupplier clock) {
            this(binding,registry,apiOrigin,clock,()->{});
        }
        BuildInputExchange(BusinessBrowserProtocol.Binding binding,PrivacyCanaries registry,String apiOrigin,LongSupplier clock,Activity activity) {
            this.binding=Objects.requireNonNull(binding);this.apiOrigin=loopbackOrigin(apiOrigin);
            this.clock=Objects.requireNonNull(clock);this.activity=Objects.requireNonNull(activity);deadline=clock.getAsLong()+600000000000L;
            registration=BusinessBrowserProtocol.privacyOperation(binding,registry,BusinessBrowserProtocol.PrivacyFlow.AUTH_MAIL,BusinessBrowserProtocol.PrivacyPhase.INPUTS);
        }
        // Called only after the corresponding ACK has actually been flushed to the retained socket.
        private void requireActive() throws Exception {activity.check();if(deadline-clock.getAsLong()<=0)throw new SocketTimeoutException("PRIVACY_BUILD_DEADLINE");}
        void inputAcknowledged() {try{requireActive();check(!invalid&&authenticated&&!tokens&&!eof&&acknowledgedInputs<3&&inputs==acknowledgedInputs+1);acknowledgedInputs++;}catch(Exception failure){throw rejected();}}
        JsonNode readNext(InputStream input,Socket socket) throws Exception {
            try{requireActive();check(!invalid&&!eof);
                var node=BusinessBrowserProtocol.readBuild(input,socket,authenticated&&inputs==3&&acknowledgedInputs==3&&!tokens,deadline,clock);
                requireActive();return node; // The retained owner's STOP/deadline may have changed while blocked, including EOF.
            }catch(Exception failure){invalid=true;throw failure;}
        }
        private IllegalStateException rejected(){invalid=true;return new IllegalStateException("PRIVACY_BUILD_INPUTS_REJECTED");}
        Map<String,Object> authenticate(JsonNode node) {
            try{requireActive();check(!invalid&&!authenticated&&!eof);binding.authenticate(node,Set.of("run","resource","operation","session","nonce"));authenticated=true;
                return Map.of("schema",1,"ok",true,"caseId","AUTH_MAIL","stage","BUILD_REGISTER_INPUTS","apiOrigin",apiOrigin);
            }catch(Exception failure){throw rejected();}
        }
        Map<String,Object> dispatch(JsonNode node) {
            try {
                requireActive();check(!invalid&&authenticated&&!tokens&&!eof&&node!=null);
                if(inputs<3) {
                    String kind=List.of("EMAIL","PASSWORD","BODY").get(inputs);
                    check(node.path("kind").isTextual()&&node.path("kind").textValue().equals(kind));
                    var ack=registration.acceptRegister(node);inputs++;return ack;
                }
                binding.authenticate(node,Set.of("run","resource","operation","session","nonce","op","caseId"));
                check(node.path("op").isTextual()&&node.path("op").textValue().equals("inputs-complete")
                        &&node.path("caseId").isTextual()&&node.path("caseId").textValue().equals("AUTH_MAIL"));
                registration.expectTokens();tokens=true;
                return Map.of("schema",1,"ok",true,"caseId","AUTH_MAIL","phase","TOKENS");
            }catch(Exception failure){throw rejected();}
        }
        void expectedEof(JsonNode node) {
            try{requireActive();check(!invalid&&authenticated&&inputs==3&&tokens&&!eof&&node==null);eof=true;}
            catch(Exception failure){throw rejected();}
        }
        boolean observedIncomplete(){return !invalid&&authenticated&&inputs==3&&tokens&&eof;}
    }
    @Test void nodeBootstrapOnlyEndsIncompleteWithoutBrowserTerminal() throws Exception {
        check(setup!=null&&setupOwner==BusinessFixtureSession.current());admitPreparedOrigin(setup.origin());
        var f=BusinessAcceptanceFixture.openPrivacyBrowser(setup.origin());
        try(f){try{
            check(f.privacyFrontendMatches(setup.origin())&&f.requestCount()==0&&f.mailAttempts()==0);
            try(var broker=new NodeSetupBroker(f)){broker.serve();setupObserved=broker.authenticated;setupPeerEof=broker.eof;}
            setupBrokerClosed=true;check(f.requestCount()==0&&f.mailAttempts()==0);
        }catch(Throwable failure){f.diagnostic(failure);throw new IllegalStateException("PRIVACY_NODE_SETUP_CONTROL_FAILED");}}
        setupBackendClosed=f.physicallyClosedApplications(1);check(setupObserved&&setupPeerEof&&setupBrokerClosed&&setupBackendClosed);
    }
    @Test void ownedBuildAndInputRegistrationEndIncomplete() throws Exception {
        check(BusinessFixtureMain.privacyBrowserBuild()&&buildPrepared&&setup!=null&&setupOwner==BusinessFixtureSession.current());admitPreparedOrigin(setup.origin());
        var f=BusinessAcceptanceFixture.openPrivacyBrowser(setup.origin());
        try(f){try{
            check(f.privacyFrontendMatches(setup.origin())&&f.requestCount()==0&&f.mailAttempts()==0);
            try(var broker=new NodeSetupBroker(f,true)){broker.serve();buildObserved=broker.authenticated&&broker.eof;buildPeerEof=broker.eof;}
            buildBrokerClosed=true;check(f.requestCount()==0&&f.mailAttempts()==0);
        }catch(Throwable failure){f.diagnostic(failure);throw new IllegalStateException("PRIVACY_BUILD_REGISTRATION_CONTROL_FAILED");}}
        buildBackendClosed=f.physicallyClosedApplications(1);check(buildObserved&&buildPeerEof&&buildBrokerClosed&&buildBackendClosed);
    }
    private static final class NodeSetupBroker implements AutoCloseable {
        private final BusinessAcceptanceFixture f;private final BusinessBrowserProtocol.Binding binding;private final boolean buildInputs;
        private ServerSocket listener;private Socket accepted;private boolean listenerAttempt,acceptAttempt,authenticated,eof,closed;
        NodeSetupBroker(BusinessAcceptanceFixture f) throws Exception {
            this(f,false);
        }
        NodeSetupBroker(BusinessAcceptanceFixture f,boolean buildInputs) throws Exception {
            this.f=f;this.buildInputs=buildInputs;check(!buildInputs||BusinessFixtureMain.privacyBrowserBuild()&&buildPrepared);
            binding=new BusinessBrowserProtocol.Binding(f.owner.ids.run(),f.owner.ids.resource().toString(),f.owner.ids.operation().toString(),UUID.randomUUID().toString(),setup.nonce());
            synchronized(f){f.registerBrowserBroker(this);f.active();listenerAttempt=true;listener=new ServerSocket();
                listener.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),0));listener.setSoTimeout(5000);}
        }
        void serve() throws Exception {
            f.active();BusinessFixtureMain.brokerReady(listener.getLocalPort(),binding.session());
            acceptAttempt=true;accepted=listener.accept();listener.close();accepted.setSoTimeout(5000);f.active();
            var input=accepted.getInputStream();var output=accepted.getOutputStream();
            if(buildInputs){
                var exchange=new BuildInputExchange(binding,f.owner.registry,f.apiOrigin(),System::nanoTime,f::active);
                var auth=BusinessBrowserProtocol.read(input,null);f.active();BusinessBrowserProtocol.write(output,exchange.authenticate(auth));authenticated=true;
                for(int step=0;step<4;step++){f.active();var node=exchange.readNext(input,accepted);f.active();var ack=exchange.dispatch(node);f.active();BusinessBrowserProtocol.write(output,ack);if(step<3)exchange.inputAcknowledged();}
                exchange.expectedEof(exchange.readNext(input,accepted));eof=exchange.observedIncomplete();
            }else{
                var exchange=new SetupExchange(binding,f.apiOrigin());
                BusinessBrowserProtocol.write(output,exchange.authenticate(BusinessBrowserProtocol.read(input,null)));authenticated=true;
                exchange.expectedEof(BusinessBrowserProtocol.read(input,accepted));eof=exchange.observedIncomplete();
            }
            check(eof);accepted.shutdownOutput();accepted.close();
        }
        @Override public synchronized void close() throws Exception {
            if(closed)return;boolean complete=true;
            if(accepted!=null){try{accepted.close();complete&=accepted.isClosed();}catch(Exception failure){complete=false;}}
            if(listener!=null){try{listener.close();complete&=listener.isClosed();}catch(Exception failure){complete=false;}}
            check(complete&&(!listenerAttempt||listener!=null)&&(!acceptAttempt||accepted!=null));closed=true;
        }
    }
    @Test void publicAuthMailEndsPartialAfterOwnedCleanup() throws Exception {
        check(BusinessFixtureMain.privacyBrowserPublic());publicActive(BusinessFixtureSession.current());admitPreparedOrigin(setup.origin());
        var f=BusinessAcceptanceFixture.openPrivacyBrowser(setup.origin());
        try(f){try{
            f.active();check(f.privacyFrontendMatches(setup.origin()));
            try(var broker=new NodePublicBroker(f)){broker.serve();publicObserved=broker.observed;publicPeerEof=broker.eof;}
            publicBrokerClosed=true;f.active();f.noPendingMail();f.active();
        }catch(Throwable failure){f.diagnostic();throw new IllegalStateException("PRIVACY_PUBLIC_CONTROL_FAILED");}
        finally{publicHelperHttp=f.requestCount();}}
        publicBackendClosed=f.physicallyClosedApplications(1);check(publicSequenceObserved(true));
    }
    private static final class NodePublicBroker implements AutoCloseable {
        private final BusinessAcceptanceFixture f;private final BusinessBrowserProtocol.Binding binding;private final long deadline;
        private ServerSocket listener;private Socket accepted;private boolean listenerAttempt,acceptAttempt,closing,closed,observed,eof;
        NodePublicBroker(BusinessAcceptanceFixture f) throws Exception {
            this.f=f;publicActive(f.owner);deadline=publicBootstrap.deadlineNanos();
            binding=new BusinessBrowserProtocol.Binding(f.owner.ids.run(),f.owner.ids.resource().toString(),f.owner.ids.operation().toString(),UUID.randomUUID().toString(),setup.nonce());
            synchronized(f){f.registerBrowserBroker(this);f.active();listenerAttempt=true;listener=new ServerSocket();f.active();
                listener.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),0));f.active();listener.setSoTimeout(timeout());f.active();}
        }
        private int timeout() {long left=deadline-System.nanoTime();check(left>0);return (int)Math.min(5000,Math.max(1,left/1_000_000L));}
        void serve() throws Exception {
            f.active();BusinessFixtureMain.brokerReady(listener.getLocalPort(),binding.session());f.active();
            synchronized(this){check(!closing);acceptAttempt=true;}
            var peer=listener.accept();synchronized(this){accepted=peer;if(closing)peer.close();check(!closing);}
            listener.close();f.active();accepted.setSoTimeout(timeout());
            var input=accepted.getInputStream();var output=accepted.getOutputStream();
            var bridge=PrivacyPublicAuthMailBridge.forFixtureWithInvalid(f,binding,setup.origin(),deadline);
            var exchange=PublicExchange.withInvalid(bridge,deadline,System::nanoTime,f::active);
            var auth=exchange.readAuth(input,accepted);f.active();exchange.authenticateAndWrite(auth,output);
            for(int i=0;i<9;i++){var node=exchange.readNext(input,accepted);f.active();exchange.dispatchAndWrite(node,output);}
            exchange.expectedEof(exchange.readNext(input,accepted));f.active();eof=true;
            accepted.shutdownOutput();accepted.close();check(accepted.isClosed());observed=true;
        }
        @Override public synchronized void close() throws Exception {
            if(closed)return;closing=true;boolean complete=true;
            if(accepted!=null)try{accepted.close();complete&=accepted.isClosed();}catch(Exception failure){complete=false;}
            if(listener!=null)try{listener.close();complete&=listener.isClosed();}catch(Exception failure){complete=false;}
            check(complete&&(!listenerAttempt||listener!=null)&&(!acceptAttempt||accepted!=null));closed=true;
        }
    }
    @Test void backendReadinessAndBoundRegistrationBridge() throws Exception {
        // Pure guard controls, not resource proof: every unknown input must keep the new main alive.
        for(int mask=0;mask<8;mask++)check(BusinessFixtureMain.privacyMayExit((mask&1)!=0,(mask&2)!=0,(mask&4)!=0)==(mask==7));
        smtpSlotControls(); // Isolated Java memory fakes using the SAME slot as privacy SMTP, before any app factory.
        var f=BusinessAcceptanceFixture.openPrivacyBrowser();
        try(f) {
            try {
                check(f.scalar("SELECT VERSION()").equals("8.0.36"));
                check(f.scalar("SELECT COUNT(*) FROM flyway_schema_history WHERE success=1 AND version IN ('1','2')").equals("2"));
                var admin=f.admin();var user=f.account();var beforeLogin=f.graph();
                var client=f.privacyClient();
                // Deliberately outside f.request/f.login: no automatic JWT registration in those helpers.
                var login=post(client,f.apiOrigin()+"/api/auth/login",Map.of("email",admin.email(),"password",admin.password()),200);
                String access=login.path("access").asText(),refresh=login.path("refresh").asText();
                check(PrivacyCanaries.validValue(access)&&PrivacyCanaries.validValue(refresh)&&f.graph().equals(beforeLogin));
                var body=f.registration(user);String bodyText=BusinessBrowserProtocol.JSON.writeValueAsString(body);
                f.owner.registry.register(PrivacyCanaries.Kind.BODY,bodyText); // Known functional input before actual use.
                var created=post(client,f.apiOrigin()+"/api/auth/register",body,201);
                BusinessBrowserProtocol.fields(created,Set.of("message"));
                check(created.path("message").isTextual()&&created.path("message").textValue().equals("Cuenta creada. Revisá tu correo para confirmar la dirección."));
                check(f.scalar("SELECT CONCAT(role,':',CAST(enabled AS UNSIGNED),':',CAST(emailVerified AS UNSIGNED)) FROM usuarios WHERE email=?",user.email()).equals("USER:1:0"));
                String verification=f.confirmation(user);f.noPendingMail();check(f.mailAttempts()==1);
                var after=f.graph();
                check(after.size()==6&&after.get("usuarios").size()==beforeLogin.get("usuarios").size()+1
                        &&after.get("email_verification_tokens").size()==beforeLogin.get("email_verification_tokens").size()+1);
                for(var row:beforeLogin.get("usuarios").entrySet())check(after.get("usuarios").get(row.getKey()).equals(row.getValue()));
                for(String table:List.of("empresas","clientes","tareas","mensajes_contacto"))check(after.get(table).equals(beforeLogin.get(table)));
                try(var broker=new Broker(f)) {
                    broker.exchange(user.email(),user.password(),bodyText,access,refresh,verification);
                }
                brokerClosed=true;registered=6;check(f.graph().equals(after));graphObserved=true;
                fixtureHttp=f.requestCount();check(manualHttp==2&&fixtureHttp==0);
            } catch(Throwable failure){f.diagnostic(failure);throw new IllegalStateException("PRIVACY_BACKEND_BROKER_CONTROL_FAILED");}
        }
        originClosed=f.privacyOriginClosed();backendClosed=f.physicallyClosedApplications(1);check(originClosed&&backendClosed&&brokerClosed);
    }
    private static void smtpSlotControls() {
        // These are Java object fakes only: no SMTP socket/thread/component or admission flag on a live fixture.
        final class Resource { boolean started,closed;int closes;void close(){if(!closed){closed=true;closes++;}} }
        var denied=new BusinessAcceptanceFixture.PrivacySmtpSlot<Resource>();int[] calls={0};boolean rejected=false;
        try{denied.create(false,()->{calls[0]++;return new Resource();});}catch(IllegalStateException failure){rejected="PRIVACY_SMTP_ADMISSION_REJECTED".equals(failure.getMessage());}
        check(rejected&&calls[0]==0&&denied.phase()==BusinessAcceptanceFixture.PrivacySmtpSlot.Phase.NOT_ATTEMPTED&&denied.reference()==null);
        check(denied.closeObserved(value->{calls[0]++;return true;})&&calls[0]==0);
        var unknown=new BusinessAcceptanceFixture.PrivacySmtpSlot<Resource>();var escaped=new Resource();rejected=false;
        try{unknown.create(true,()->{
            check(unknown.phase()==BusinessAcceptanceFixture.PrivacySmtpSlot.Phase.CREATING&&unknown.reference()==null);
            calls[0]++;escaped.started=true;throw new AssertionError("SYNTHETIC_SMTP_AFTER_START");
        });}catch(IllegalStateException failure){rejected="PRIVACY_SMTP_FACTORY_UNKNOWN".equals(failure.getMessage())&&failure.getCause()==null;}
        check(rejected&&calls[0]==1&&escaped.started&&!escaped.closed&&unknown.phase()==BusinessAcceptanceFixture.PrivacySmtpSlot.Phase.UNKNOWN&&unknown.reference()==null);
        for(int attempt=0;attempt<2;attempt++)check(!unknown.closeObserved(value->{calls[0]++;value.close();return value.closed;}));
        check(calls[0]==1&&unknown.phase()==BusinessAcceptanceFixture.PrivacySmtpSlot.Phase.UNKNOWN);
        check(!BusinessFixtureMain.privacyMayExit(unknown.closeObserved(value->true),true,true));
        var observed=new BusinessAcceptanceFixture.PrivacySmtpSlot<Resource>();var resource=new Resource();
        Resource loose=observed.create(true,()->resource);check(loose==resource);loose=null;
        for(int attempt=0;attempt<2;attempt++)check(observed.closeObserved(value->{check(value==resource);value.close();return value.closed;}));
        check(observed.reference()==resource&&resource.closed&&resource.closes==1&&observed.phase()==BusinessAcceptanceFixture.PrivacySmtpSlot.Phase.OBSERVED);
    }
    private static JsonNode post(HttpClient client,String url,Object body,int status) throws Exception {
        var request=HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(10)).header("Content-Type","application/json")
                .POST(HttpRequest.BodyPublishers.ofByteArray(BusinessBrowserProtocol.JSON.writeValueAsBytes(body))).build();
        manualHttp++;var future=client.sendAsync(request,ignored->new DiagnosticPrivacyRuntimeIT.BoundedBody());
        HttpResponse<String> response;
        try{response=future.get(10,TimeUnit.SECONDS);}catch(Exception failure){future.cancel(true);throw new IllegalStateException("PRIVACY_OWN_HTTP_INCOMPLETE");}
        check(response.statusCode()==status&&response.headers().firstValue("Referrer-Policy").orElse("").equals("no-referrer"));
        return BusinessBrowserProtocol.JSON.readTree(response.body()); // Functional RAM only; never emitted to a diagnostic sink.
    }
    private static final class Broker implements AutoCloseable {
        private final BusinessAcceptanceFixture f;
        private final BusinessBrowserProtocol.Binding binding;
        private final BusinessBrowserProtocol.PrivacyRegistration registration;
        private ServerSocket listener;
        private volatile Socket accepted;
        private Socket client;
        private ExecutorService workers;
        private Future<?> serving;
        private boolean listenerAttempt,workerAttempt,clientAttempt;
        private volatile boolean acceptAttempt,serverFinished,serverEof,clientEof,closing;
        private boolean closed;
        Broker(BusinessAcceptanceFixture f) throws Exception {
            this.f=f;
            byte[] nonce=new byte[32];new SecureRandom().nextBytes(nonce);
            binding=new BusinessBrowserProtocol.Binding(f.owner.ids.run(),f.owner.ids.resource().toString(),f.owner.ids.operation().toString(),
                    UUID.randomUUID().toString(),Base64.getUrlEncoder().withoutPadding().encodeToString(nonce));
            f.owner.registry.register(PrivacyCanaries.Kind.PASSWORD,binding.nonce());
            registration=BusinessBrowserProtocol.privacyOperation(binding,f.owner.registry,BusinessBrowserProtocol.PrivacyFlow.AUTH_MAIL,BusinessBrowserProtocol.PrivacyPhase.INPUTS);
            synchronized(f){f.registerBrowserBroker(this);f.active();listenerAttempt=true;listener=new ServerSocket();
                listener.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),0));listener.setSoTimeout(5000);
                workerAttempt=true;workers=Executors.newSingleThreadExecutor();}
        }
        void exchange(String email,String password,String body,String access,String refresh,String verification) throws Exception {
            synchronized(this){check(!closing);serving=workers.submit(()->{try{serve();}catch(Exception failure){throw new IllegalStateException("PRIVACY_BROKER_SERVER_FAILED");}});
                clientAttempt=true;client=new Socket();client.connect(new InetSocketAddress("127.0.0.1",listener.getLocalPort()),5000);client.setSoTimeout(5000);}
            var output=client.getOutputStream();var input=client.getInputStream();
            BusinessBrowserProtocol.write(output,Map.of("run",binding.run(),"resource",binding.resource(),"operation",binding.operation(),"session",binding.session(),"nonce",binding.nonce()));
            var auth=BusinessBrowserProtocol.read(input,null);BusinessBrowserProtocol.fields(auth,Set.of("schema","ok"));check(auth.path("schema").asInt()==1&&auth.path("ok").asBoolean());
            register(output,input,1,PrivacyCanaries.Kind.EMAIL,email);register(output,input,2,PrivacyCanaries.Kind.PASSWORD,password);
            register(output,input,3,PrivacyCanaries.Kind.BODY,body);register(output,input,4,PrivacyCanaries.Kind.ACCESS,access);
            register(output,input,5,PrivacyCanaries.Kind.REFRESH,refresh);register(output,input,6,PrivacyCanaries.Kind.VERIFICATION,verification);
            BusinessBrowserProtocol.write(output,Map.of("run",binding.run(),"resource",binding.resource(),"operation",binding.operation(),"session",binding.session(),"nonce",binding.nonce(),"op","browser-closed","caseId","AUTH_MAIL"));
            var ack=BusinessBrowserProtocol.read(input,null);BusinessBrowserProtocol.fields(ack,Set.of("schema","ok","caseId","closed"));
            check(ack.path("schema").asInt()==1&&ack.path("ok").asBoolean()&&ack.path("closed").asBoolean()&&ack.path("caseId").asText().equals("AUTH_MAIL"));
            client.shutdownOutput();clientEof=input.read()==-1;check(clientEof);client.close();serving.get(10,TimeUnit.SECONDS);
            check(serverFinished&&serverEof); // Actual EOF of this Java peer, never evidence that a browser existed/closed.
        }
        private void register(OutputStream output,InputStream input,int seq,PrivacyCanaries.Kind kind,String value) throws Exception {
            var frame=new LinkedHashMap<String,Object>();frame.put("run",binding.run());frame.put("resource",binding.resource());frame.put("operation",binding.operation());
            frame.put("session",binding.session());frame.put("nonce",binding.nonce());frame.put("op","register-known");frame.put("caseId","AUTH_MAIL");
            frame.put("phase","INPUTS");frame.put("seq",seq);frame.put("kind",kind.name());frame.put("value",value);BusinessBrowserProtocol.write(output,frame);
            var ack=BusinessBrowserProtocol.read(input,null);BusinessBrowserProtocol.fields(ack,Set.of("schema","ok","seq","kind","counts"));
            check(ack.path("schema").asInt()==1&&ack.path("ok").asBoolean()&&ack.path("seq").asInt()==seq&&ack.path("kind").asText().equals(kind.name()));
            check(ack.path("counts").size()==6&&ack.path("counts").path(kind.name()).asInt()==1);
        }
        private void serve() throws Exception {
            try {
                acceptAttempt=true;accepted=listener.accept();listener.close();accepted.setSoTimeout(5000);check(!closing);
                var input=accepted.getInputStream();var output=accepted.getOutputStream();
                binding.authenticate(BusinessBrowserProtocol.read(input,null),Set.of("run","resource","operation","session","nonce"));
                BusinessBrowserProtocol.write(output,Map.of("schema",1,"ok",true));boolean terminal=false;int count=0;
                for(JsonNode node;(node=BusinessBrowserProtocol.read(input,null))!=null;) {
                    f.active();check(!terminal);
                    if(node.path("op").asText().equals("register-known")){BusinessBrowserProtocol.write(output,registration.acceptRegister(node));count++;}
                    else {
                        binding.authenticate(node,Set.of("run","resource","operation","session","nonce","op","caseId"));
                        check(node.path("op").asText().equals("browser-closed")&&node.path("caseId").asText().equals("AUTH_MAIL")&&count==6);
                        registration.closeRegistration();terminal=true;
                        BusinessBrowserProtocol.write(output,Map.of("schema",1,"ok",true,"caseId","AUTH_MAIL","closed",true));accepted.shutdownOutput();
                    }
                }
                serverEof=true;check(terminal);
            } finally {if(accepted!=null)accepted.close();serverFinished=true;}
        }
        @Override public synchronized void close() throws Exception {
            if(closed)return;closing=true;boolean complete=true;
            for(var socket:new Socket[]{client,accepted})if(socket!=null){try{socket.close();complete &= socket.isClosed();}catch(Exception failure){complete=false;}}
            if(listener!=null){try{listener.close();complete &= listener.isClosed();}catch(Exception failure){complete=false;}}
            if(workers!=null){workers.shutdown();complete &= workers.awaitTermination(5,TimeUnit.SECONDS);}
            complete &= (!listenerAttempt||listener!=null)&&(!workerAttempt||workers!=null)&&(!clientAttempt||client!=null)&&(!acceptAttempt||accepted!=null);
            complete &= (workers==null||workers.isTerminated())&&(client==null||client.isClosed())&&(accepted==null||accepted.isClosed());
            check(complete);closed=true;
        }
    }
}
