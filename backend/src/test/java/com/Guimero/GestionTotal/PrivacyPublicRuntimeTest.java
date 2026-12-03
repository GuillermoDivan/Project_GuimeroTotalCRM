package com.Guimero.GestionTotal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.Socket;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.JSON;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.readPublic;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.write;

/** Explicit FAKE clocks/activity/socket-timeouts/Data. No listener, SQL, SMTP, browser or fixture ownership asserted. */
@Timeout(3)
class PrivacyPublicRuntimeTest {
    private static final long BUDGET=600_000_000_000L;
    private static final String RUN="20261027102200000-11111111-1111-4111-8111-111111111111";
    private static final UUID OP=UUID.fromString("22222222-2222-4222-8222-222222222222"),JVM=UUID.fromString("33333333-3333-4333-8333-333333333333");
    private static final String NODE="44444444-4444-4444-8444-444444444444";
    private static final Map<String,Object> ACCOUNT=Map.of("username","runtime-fixture","email","runtime@example.invalid","password","Runtime-password!","name","Prueba","lastname","Runtime");
    private static void need(boolean value){if(!value)throw new AssertionError("PUBLIC_RUNTIME_CONTROL_FAILED");}
    @FunctionalInterface interface Work {void run() throws Exception;}
    private static void reject(Work work) throws Exception {boolean failed=false;try{work.run();}catch(Exception failure){failed=true;}need(failed);}
    private static BusinessFixtureOutput.Ids ids(){return new BusinessFixtureOutput.Ids(RUN,OP,JVM);}
    private static Map<String,Object> bootstrap(){var result=new LinkedHashMap<String,Object>();
        result.putAll(Map.of("schema",1,"caseId","AUTH_MAIL","stage","PUBLIC_AUTH_MAIL","run",RUN,"operation",OP.toString(),
                "nodeResource",NODE,"jvmResource",JVM.toString(),"nonce","n".repeat(43),"origin","http://127.0.0.1:14567"));
        result.put("deadlineEpoch",1_600_000L);return result;}
    private static PrivacyBrowserFixtureIT.PublicBootstrap parse(Map<String,Object> value){
        return PrivacyBrowserFixtureIT.parsePublic(JSON.valueToTree(value),ids(),1_000_000L,1_000_000_000L,0);}
    private static byte[] frame(Object value) throws Exception {var out=new ByteArrayOutputStream();write(out,value);return out.toByteArray();}
    static final class FakeSocket extends Socket {
        final List<Integer> timeouts=new ArrayList<>();
        @Override public void setSoTimeout(int timeout){timeouts.add(timeout);}
    }
    static final class FakeData implements PrivacyPublicAuthMailBridge.Data {
        int queries,mails,graphs,mints,absenceChecks;boolean confirmed;
        Runnable activity=()->{};
        final String negativeToken="negative-"+UUID.randomUUID();
        final LoopbackSmtpFixture.Attempt assigned=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,"To: runtime@example.invalid\n\nprivate-runtime-MIME");
        LoopbackSmtpFixture.Observation smtp;
        public void active(){activity.run();}
        public String userState(){queries++;return confirmed?"USER:1:1":"USER:1:0";}
        public String tokenCount(boolean consumed){queries++;return "1";}
        public String confirmation(){mails++;smtp=new LoopbackSmtpFixture.Observation(1,assigned,assigned,0,false,false,false,false);return "v".repeat(43);}
        public Map<String,Map<String,List<String>>> graph(){graphs++;var result=new LinkedHashMap<String,Map<String,List<String>>>();
            for(String table:List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto"))result.put(table,Map.of());return result;}
        public void noPendingMail(){}
        public LoopbackSmtpFixture.Observation mailObservation(){active();return smtp;}
        public void validTokenUnconsumed(){active();if(confirmed)throw new IllegalStateException("SYNTHETIC_TOKEN_CONSUMED");}
        public String mintNegativeVerification(){active();mints++;return negativeToken;}
        public void requireNegativeAbsent(String value){active();absenceChecks++;if(!negativeToken.equals(value))throw new IllegalStateException("SYNTHETIC_UNASSIGNED_NEGATIVE");}
    }
    static final class Session {
        long now;boolean alive=true;final FakeData data=new FakeData();
        final Binding binding=new Binding(RUN,JVM.toString(),OP.toString(),"55555555-5555-4555-8555-555555555555","n".repeat(43));
        final PrivacyCanaries registry=new PrivacyCanaries();
        final PrivacyPublicAuthMailBridge bridge;
        final PrivacyBrowserFixtureIT.PublicExchange exchange;
        Session(){this(false,false);}
        Session(boolean withInvalid){this(withInvalid,withInvalid);}
        Session(boolean invalidBridge,boolean invalidExchange){
            data.activity=()->{active();if(now>=BUDGET)throw new IllegalStateException("SYNTHETIC_DATA_DEADLINE");};
            var oracle=new PrivacyPublicAuthMailBridge.Oracle(data);
            bridge=invalidBridge?PrivacyPublicAuthMailBridge.forControlWithInvalid(binding,registry,ACCOUNT,"http://127.0.0.1:14567","http://127.0.0.1:14568",oracle,this::active,()->now,BUDGET)
                    :new PrivacyPublicAuthMailBridge(binding,registry,ACCOUNT,"http://127.0.0.1:14567","http://127.0.0.1:14568",oracle,this::active,()->now,BUDGET);
            exchange=invalidExchange?PrivacyBrowserFixtureIT.PublicExchange.withInvalid(bridge,BUDGET,()->now,this::active)
                    :new PrivacyBrowserFixtureIT.PublicExchange(bridge,BUDGET,()->now,this::active);
        }
        void active(){if(!alive)throw new IllegalStateException("SYNTHETIC_STOP");}
        Map<String,Object> base(){return new LinkedHashMap<>(Map.of("run",binding.run(),"resource",binding.resource(),"operation",binding.operation(),"session",binding.session(),"nonce",binding.nonce()));}
        void auth() throws Exception {exchange.authenticateAndWrite(JSON.valueToTree(base()),new ByteArrayOutputStream());}
        Map<String,Object> registration(int seq,String kind,String value,String phase){var result=base();result.putAll(Map.of("op","register-known","caseId","AUTH_MAIL","seq",seq,"kind",kind,"value",value,"phase",phase));return result;}
        Map<String,Object> action(int seq,String action){var result=base();result.putAll(Map.of("op","public-auth-mail","caseId","AUTH_MAIL","source","PUBLIC","seq",seq,"action",action));return result;}
        void send(Map<String,Object> value) throws Exception {var node=exchange.readNext(new ByteArrayInputStream(frame(value)),new FakeSocket());exchange.dispatchAndWrite(node,new ByteArrayOutputStream());}
        void throughMail() throws Exception {auth();send(registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"));
            send(registration(2,"PASSWORD",(String)ACCOUNT.get("password"),"INPUTS"));send(action(1,"pending"));send(action(2,"mail"));}
        void bothTokens() throws Exception {throughMail();send(registration(3,"VERIFICATION","v".repeat(43),"TOKENS"));send(registration(4,"VERIFICATION",data.negativeToken,"TOKENS"));}
        void unchanged() throws Exception {bothTokens();send(action(3,"invalid-unchanged"));}
        void confirmedInvalid() throws Exception {unchanged();data.confirmed=true;send(action(4,"confirmed"));}
        void completeInvalid() throws Exception {confirmedInvalid();send(action(5,"idempotent"));}
    }
    @Test void publicBootstrapHasTenExactFieldsSameIdsAndRetainsPreparationBudget() throws Exception {
        var parsed=parse(bootstrap());need(parsed.base().run().equals(RUN)&&parsed.base().nodeResource().equals(NODE));
        need(parsed.deadlineEpoch()==1_600_000L&&parsed.deadlineNanos()==600_000_000_000L); // 599s left, preparation already consumed 1s.
        for(String key:bootstrap().keySet()){var missing=bootstrap();missing.remove(key);reject(()->parse(missing));}
        for(var change:List.<Map.Entry<String,Object>>of(Map.entry("stage","BUILD_REGISTER_INPUTS"),Map.entry("caseId","SESSION"),Map.entry("schema",1.0),
                Map.entry("run","foreign"),Map.entry("operation",JVM.toString()),Map.entry("jvmResource",NODE),Map.entry("nodeResource",JVM.toString()),
                Map.entry("nonce","bad"),Map.entry("origin","http://127.0.0.1:8080"),Map.entry("extra",true))){var invalid=bootstrap();invalid.put(change.getKey(),change.getValue());reject(()->parse(invalid));}
        reject(()->PrivacyBrowserFixtureIT.parseBuild(JSON.valueToTree(bootstrap()),ids()));
        reject(()->PrivacyBrowserFixtureIT.parseSetup(JSON.valueToTree(bootstrap()),ids()));
    }
    @Test void deadlineRejectsExpiredNonCanonicalUnsafeOrMoreThan600Seconds() throws Exception {
        for(Object deadline:List.of(1_000_000L,999_999L,1_600_001L,1_600_000.0,"1600000",9_007_199_254_740_992L)){
            var value=bootstrap();value.put("deadlineEpoch",deadline);reject(()->parse(value));}
        reject(()->PrivacyBrowserFixtureIT.parsePublic(JSON.valueToTree(bootstrap()),ids(),1_000_000L,BUDGET,0));
        var reduced=PrivacyBrowserFixtureIT.parsePublic(JSON.valueToTree(bootstrap()),ids(),1_500_000L,500_000_000_000L,0);
        need(reduced.deadlineNanos()==BUDGET); // Epoch and monotonic remaining agree, never now+600.
    }
    @Test void longBuildWaitRequiresActuallyFlushedAuthNotAFrameOrOutputFailure() throws Exception {
        var s=new Session();var socket=new FakeSocket();reject(()->s.exchange.readNext(new ByteArrayInputStream(new byte[0]),socket));need(socket.timeouts.isEmpty());
        var failed=new Session();var output=new ByteArrayOutputStream(){@Override public void flush() throws IOException {throw new IOException("SYNTHETIC_FLUSH");}};
        reject(()->failed.exchange.authenticateAndWrite(JSON.valueToTree(failed.base()),output));
        var denied=new FakeSocket();reject(()->failed.exchange.readNext(new ByteArrayInputStream(new byte[0]),denied));need(denied.timeouts.isEmpty());
        var forged=new Session();var auth=forged.base();auth.put("authFlushed",true);reject(()->forged.exchange.authenticateAndWrite(JSON.valueToTree(auth),new ByteArrayOutputStream()));
    }
    @Test void onlyFirstPostAuthWaitMayConsumeBuildRemainingThenOrdinaryIdle180() throws Exception {
        var s=new Session();s.auth();var first=new FakeSocket();
        var one=s.exchange.readNext(new ByteArrayInputStream(frame(s.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"))),first);
        need(first.timeouts.getFirst()==600000);s.exchange.dispatchAndWrite(one,new ByteArrayOutputStream());
        var second=new FakeSocket();s.exchange.readNext(new ByteArrayInputStream(frame(s.registration(2,"PASSWORD",(String)ACCOUNT.get("password"),"INPUTS"))),second);
        need(second.timeouts.getFirst()==180000);
        var reduced=new Session();reduced.auth();reduced.now=500_000_000_000L;var remaining=new FakeSocket();
        reduced.exchange.readNext(new ByteArrayInputStream(frame(reduced.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"))),remaining);
        need(remaining.timeouts.getFirst()==100000);
    }
    @Test void authFiveSecondsPartialFiveSecondsAnd4096BoundAreNotRenewed() throws Exception {
        long[] clock={0};var late=new ByteArrayInputStream(frame(Map.of("ok",true))){@Override public synchronized int read(){clock[0]=6_000_000_000L;return super.read();}};
        reject(()->readPublic(late,new FakeSocket(),false,false,BUDGET,()->clock[0]));
        long[] progress={0};var partial=new ByteArrayInputStream(frame(Map.of("ok",true))){@Override public synchronized int read(){progress[0]+=2_000_000_000L;return super.read();}};
        reject(()->readPublic(partial,new FakeSocket(),true,true,BUDGET,()->progress[0]));
        reject(()->readPublic(new ByteArrayInputStream(new byte[]{0,0,16,1}),new FakeSocket(),true,true,BUDGET,()->0));
    }
    @Test void stopOrAbsoluteExpiryAfterReadIncludingEofDeniesDispatchAckAndOracle() throws Exception {
        for(boolean eof:List.of(false,true))for(boolean expiry:List.of(false,true)){
            var s=new Session();s.auth();byte[] bytes=eof?new byte[0]:frame(s.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"));
            var input=new ByteArrayInputStream(bytes){@Override public synchronized int read(){if(expiry)s.now=BUDGET;else s.alive=false;return super.read();}};
            reject(()->s.exchange.readNext(input,new FakeSocket()));need(s.data.queries==0);
            reject(()->s.exchange.dispatchAndWrite(JSON.valueToTree(s.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS")),new ByteArrayOutputStream()));
        }
    }
    @Test void ackFlushStopDoesNotEnableBuildIdleAndClockRollbackCannotRenewRetainedDeadline() throws Exception {
        var s=new Session();var output=new ByteArrayOutputStream(){@Override public void flush(){s.alive=false;}};
        reject(()->s.exchange.authenticateAndWrite(JSON.valueToTree(s.base()),output));need(s.data.queries==0);
        var fixed=new Session();fixed.auth();fixed.now=BUDGET;reject(()->fixed.exchange.readNext(new ByteArrayInputStream(new byte[0]),new FakeSocket()));
        fixed.now=0;reject(()->fixed.exchange.readNext(new ByteArrayInputStream(new byte[0]),new FakeSocket())); // invalid is sticky even with fake monotonic rollback.
    }
    @Test void actualBridgeKeepsThreeRegistrationsFourActionsAndEofWithoutGlobalSeal() throws Exception {
        var s=new Session();s.auth();s.send(s.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"));
        s.send(s.registration(2,"PASSWORD",(String)ACCOUNT.get("password"),"INPUTS"));s.send(s.action(1,"pending"));s.send(s.action(2,"mail"));
        s.send(s.registration(3,"VERIFICATION","v".repeat(43),"TOKENS"));s.data.confirmed=true;s.send(s.action(3,"confirmed"));s.send(s.action(4,"idempotent"));
        s.exchange.expectedEof(s.exchange.readNext(new ByteArrayInputStream(new byte[0]),new FakeSocket()));
        var early=new Session();early.auth();reject(()->early.exchange.expectedEof(null));
        var replay=new Session();replay.auth();replay.send(replay.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"));
        reject(()->replay.send(replay.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS")));
    }
    @Test void publicSummaryNeverFabricatesSequenceFromBooleansOrGlobalPassAndLegacySelectionsStayLiteral() {
        var summary=PrivacyBrowserFixtureIT.publicSummary(true);need(Boolean.FALSE.equals(summary.get("passed"))&&Boolean.FALSE.equals(summary.get("controlPassed")));
        need(Boolean.FALSE.equals(summary.get("publicSequenceObserved"))&&summary.get("c3").equals("INCOMPLETE")&&summary.get("stage").equals("PUBLIC_AUTH_MAIL"));
        need(!summary.containsKey("browserRequests")&&!summary.containsKey("apiOrigin"));
        need(PrivacyTestLauncher.privacyBrowserPublicSelections().equals(List.of(new PrivacyTestLauncher.Selection("PF03",PrivacyBrowserFixtureIT.class.getName(),"publicAuthMailEndsPartialAfterOwnedCleanup"))));
        need(PrivacyTestLauncher.privacyBrowserReadySelections().equals(List.of(new PrivacyTestLauncher.Selection("PF00",PrivacyBrowserFixtureIT.class.getName(),"backendReadinessAndBoundRegistrationBridge"))));
        need(PrivacyTestLauncher.privacyBrowserSetupSelections().getFirst().id().equals("PF01")&&PrivacyTestLauncher.privacyBrowserSetupSelections().getFirst().method().equals("nodeBootstrapOnlyEndsIncompleteWithoutBrowserTerminal"));
        need(PrivacyTestLauncher.privacyBrowserBuildSelections().getFirst().id().equals("PF02")&&PrivacyTestLauncher.privacyBrowserBuildSelections().getFirst().method().equals("ownedBuildAndInputRegistrationEndIncomplete"));
    }
    private static int flushedDispatches(Session s) throws Exception {
        return flushedDispatches(s.exchange);
    }
    private static int flushedDispatches(PrivacyBrowserFixtureIT.PublicExchange exchange) throws Exception {
        var field=PrivacyBrowserFixtureIT.PublicExchange.class.getDeclaredField("dispatched");field.setAccessible(true);return field.getInt(exchange);
    }
    private static void rejectedExchange(Work work) throws Exception {
        boolean failed=false;try{work.run();}catch(IllegalStateException failure){failed="PRIVACY_PUBLIC_READ_REJECTED".equals(failure.getMessage())&&failure.getCause()==null;}need(failed);
    }
    @Test void invalidExchangeHasNineFlushedDispatchesAuthSeparateAndDelegatesFinalEofToActualBridge() throws Exception {
        var s=new Session(true);need(flushedDispatches(s)==0);s.auth();need(flushedDispatches(s)==0);
        s.send(s.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"));need(flushedDispatches(s)==1);
        s.send(s.registration(2,"PASSWORD",(String)ACCOUNT.get("password"),"INPUTS"));s.send(s.action(1,"pending"));s.send(s.action(2,"mail"));
        need(flushedDispatches(s)==4&&s.data.mails==1&&s.data.mints==1&&s.data.absenceChecks==1&&s.data.graphs==1);
        s.send(s.registration(3,"VERIFICATION","v".repeat(43),"TOKENS"));s.send(s.registration(4,"VERIFICATION",s.data.negativeToken,"TOKENS"));
        need(flushedDispatches(s)==6);s.send(s.action(3,"invalid-unchanged"));need(flushedDispatches(s)==7&&!s.data.confirmed);
        s.data.confirmed=true;s.send(s.action(4,"confirmed"));need(flushedDispatches(s)==8);s.send(s.action(5,"idempotent"));need(flushedDispatches(s)==9);
        s.exchange.expectedEof(s.exchange.readNext(new ByteArrayInputStream(new byte[0]),new FakeSocket()));
        need(s.data.mails==1&&s.data.mints==1&&s.data.graphs==4);rejectedExchange(()->s.exchange.expectedEof(null));
    }
    @Test void invalidExchangeEofSevenOrEightNeverMeansNineAndExtraTenthDoesNotReachOracle() throws Exception {
        var seven=new Session(true);seven.unchanged();need(flushedDispatches(seven)==7);rejectedExchange(()->seven.exchange.expectedEof(null));
        var eight=new Session(true);eight.confirmedInvalid();need(flushedDispatches(eight)==8);rejectedExchange(()->eight.exchange.expectedEof(null));
        var extra=new Session(true);extra.completeInvalid();int queries=extra.data.queries,graphs=extra.data.graphs;
        rejectedExchange(()->extra.exchange.dispatchAndWrite(JSON.valueToTree(extra.action(6,"idempotent")),new ByteArrayOutputStream()));
        need(flushedDispatches(extra)==9&&extra.data.queries==queries&&extra.data.graphs==graphs);
    }
    @Test void invalidExchangeUnauthenticatedOrMetadataClaimCannotCountAsAFlushedDispatch() throws Exception {
        var s=new Session(true);var out=new ByteArrayOutputStream();
        rejectedExchange(()->s.exchange.dispatchAndWrite(JSON.valueToTree(s.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS")),out));
        need(flushedDispatches(s)==0&&out.size()==0&&s.data.queries==0);
        var forged=new Session(true);var auth=forged.base();auth.put("expectedDispatches",9);
        rejectedExchange(()->forged.exchange.authenticateAndWrite(JSON.valueToTree(auth),new ByteArrayOutputStream()));need(flushedDispatches(forged)==0);
    }
    @Test void invalidExchangePartialOrFailedAckFlushNeverIncrementsAndCannotReplayAfterRecovery() throws Exception {
        for(boolean partial:List.of(false,true)){
            var s=new Session(true);s.auth();var node=s.exchange.readNext(new ByteArrayInputStream(frame(s.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"))),new FakeSocket());
            var output=new ByteArrayOutputStream(){@Override public synchronized void write(byte[] bytes,int offset,int length){
                if(partial){super.write(bytes,offset,Math.min(1,length));throw new IllegalStateException("SYNTHETIC_PARTIAL_ACK");}super.write(bytes,offset,length);}
                @Override public void flush() throws IOException{throw new IOException("SYNTHETIC_FLUSH");}};
            rejectedExchange(()->s.exchange.dispatchAndWrite(node,output));need(flushedDispatches(s)==0&&output.size()>0);
            rejectedExchange(()->s.exchange.dispatchAndWrite(node,new ByteArrayOutputStream()));need(flushedDispatches(s)==0);
            rejectedExchange(()->s.exchange.expectedEof(null));
        }
    }
    @Test void invalidExchangeStopOrExpiryDuringFinalAckFlushRetainsEightWithoutFalseCompletion() throws Exception {
        for(boolean expiry:List.of(false,true)){
            var s=new Session(true);s.confirmedInvalid();need(flushedDispatches(s)==8);
            var node=s.exchange.readNext(new ByteArrayInputStream(frame(s.action(5,"idempotent"))),new FakeSocket());
            var output=new ByteArrayOutputStream(){@Override public void flush(){if(expiry)s.now=BUDGET;else s.alive=false;}};
            rejectedExchange(()->s.exchange.dispatchAndWrite(node,output));need(output.size()>0&&flushedDispatches(s)==8);
            s.now=0;s.alive=true;rejectedExchange(()->s.exchange.expectedEof(null));need(flushedDispatches(s)==8);
        }
    }
    @Test void invalidExchangeExpiryInItsOwnPostFlushGateDoesNotCountAnOtherwiseSuccessfulBridgeAck() throws Exception {
        var s=new Session(true);boolean[] flushed={false};
        var exchange=PrivacyBrowserFixtureIT.PublicExchange.withInvalid(s.bridge,BUDGET,()->s.now,()->{s.active();if(flushed[0])s.now=BUDGET;});
        exchange.authenticateAndWrite(JSON.valueToTree(s.base()),new ByteArrayOutputStream());
        var node=exchange.readNext(new ByteArrayInputStream(frame(s.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"))),new FakeSocket());
        var output=new ByteArrayOutputStream(){@Override public void flush(){flushed[0]=true;}};
        rejectedExchange(()->exchange.dispatchAndWrite(node,output));need(output.size()>0&&flushedDispatches(exchange)==0);
        s.now=0;rejectedExchange(()->exchange.expectedEof(null));
    }
    @Test void invalidExchangeStopOrExpiryAfterFrameOrEofReadPreventsDispatchAndFurtherOracleEffects() throws Exception {
        for(boolean expiry:List.of(false,true))for(boolean eof:List.of(false,true)){
            var s=new Session(true);s.bothTokens();int queries=s.data.queries,graphs=s.data.graphs;
            var input=new ByteArrayInputStream(eof?new byte[0]:frame(s.action(3,"invalid-unchanged"))){@Override public synchronized int read(){
                if(expiry)s.now=BUDGET;else s.alive=false;return super.read();}};
            rejectedExchange(()->s.exchange.readNext(input,new FakeSocket()));
            s.now=0;s.alive=true;rejectedExchange(()->s.exchange.dispatchAndWrite(JSON.valueToTree(s.action(3,"invalid-unchanged")),new ByteArrayOutputStream()));
            need(flushedDispatches(s)==6&&s.data.queries==queries&&s.data.graphs==graphs);
        }
    }
    @Test void invalidExchangeCrossProfileCannotAcceptLegacySevenOrReplaceTheInvalidCheckpoint() throws Exception {
        var legacyBridge=new Session(false,true);legacyBridge.throughMail();legacyBridge.send(legacyBridge.registration(3,"VERIFICATION","v".repeat(43),"TOKENS"));
        legacyBridge.data.confirmed=true;legacyBridge.send(legacyBridge.action(3,"confirmed"));legacyBridge.send(legacyBridge.action(4,"idempotent"));
        need(flushedDispatches(legacyBridge)==7);rejectedExchange(()->legacyBridge.exchange.expectedEof(null));
        var legacyExchange=new Session(true,false);legacyExchange.unchanged();need(flushedDispatches(legacyExchange)==7);
        rejectedExchange(()->legacyExchange.exchange.expectedEof(null)); // The count alone cannot bless an unfinished negative bridge.
        var skip=new Session(true);skip.bothTokens();skip.data.confirmed=true;
        rejectedExchange(()->skip.send(skip.action(3,"confirmed")));need(flushedDispatches(skip)==6);
    }
    @Test void invalidExchangePreservesFirstBuildWaitOrdinaryIdleAndAuthPartialFrameBounds() throws Exception {
        var s=new Session(true);s.auth();var first=new FakeSocket();
        var node=s.exchange.readNext(new ByteArrayInputStream(frame(s.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"))),first);
        need(first.timeouts.getFirst()==600000);s.exchange.dispatchAndWrite(node,new ByteArrayOutputStream());var next=new FakeSocket();
        s.exchange.readNext(new ByteArrayInputStream(frame(s.registration(2,"PASSWORD",(String)ACCOUNT.get("password"),"INPUTS"))),next);need(next.timeouts.getFirst()==180000);
        var reduced=new Session(true);reduced.auth();reduced.now=500_000_000_000L;var remaining=new FakeSocket();
        reduced.exchange.readNext(new ByteArrayInputStream(frame(reduced.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"))),remaining);need(remaining.timeouts.getFirst()==100000);
        var auth=new Session(true);var input=new ByteArrayInputStream(frame(auth.base())){@Override public synchronized int read(){auth.now=6_000_000_000L;return super.read();}};
        rejectedExchange(()->auth.exchange.readAuth(input,new FakeSocket()));need(flushedDispatches(auth)==0);
        var partial=new Session(true);partial.auth();var bytes=new ByteArrayInputStream(frame(partial.registration(1,"EMAIL",(String)ACCOUNT.get("email"),"INPUTS"))){
            @Override public synchronized int read(){partial.now+=2_000_000_000L;return super.read();}};
        rejectedExchange(()->partial.exchange.readNext(bytes,new FakeSocket()));need(flushedDispatches(partial)==0);
        var oversized=new Session(true);oversized.auth();rejectedExchange(()->oversized.exchange.readNext(new ByteArrayInputStream(new byte[]{0,0,16,1}),new FakeSocket()));
    }
}
