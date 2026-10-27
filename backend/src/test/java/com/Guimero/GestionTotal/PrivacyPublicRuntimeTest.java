package com.Guimero.GestionTotal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.io.*;
import java.net.Socket;
import java.util.*;
import com.fasterxml.jackson.databind.JsonNode;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.*;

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
        int queries;boolean confirmed;
        public void active(){}
        public String userState(){queries++;return confirmed?"USER:1:1":"USER:1:0";}
        public String tokenCount(boolean consumed){queries++;return "1";}
        public String confirmation(){return "v".repeat(43);}
        public Map<String,Map<String,List<String>>> graph(){var result=new LinkedHashMap<String,Map<String,List<String>>>();
            for(String table:List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto"))result.put(table,Map.of());return result;}
        public void noPendingMail(){}
    }
    static final class Session {
        long now;boolean alive=true;final FakeData data=new FakeData();
        final Binding binding=new Binding(RUN,JVM.toString(),OP.toString(),"55555555-5555-4555-8555-555555555555","n".repeat(43));
        final PrivacyCanaries registry=new PrivacyCanaries();
        final PrivacyPublicAuthMailBridge bridge=new PrivacyPublicAuthMailBridge(binding,registry,ACCOUNT,"http://127.0.0.1:14567","http://127.0.0.1:14568",
                new PrivacyPublicAuthMailBridge.Oracle(data),this::active,()->now,BUDGET);
        final PrivacyBrowserFixtureIT.PublicExchange exchange=new PrivacyBrowserFixtureIT.PublicExchange(bridge,BUDGET,()->now,this::active);
        void active(){if(!alive)throw new IllegalStateException("SYNTHETIC_STOP");}
        Map<String,Object> base(){return new LinkedHashMap<>(Map.of("run",binding.run(),"resource",binding.resource(),"operation",binding.operation(),"session",binding.session(),"nonce",binding.nonce()));}
        void auth() throws Exception {exchange.authenticateAndWrite(JSON.valueToTree(base()),new ByteArrayOutputStream());}
        Map<String,Object> registration(int seq,String kind,String value,String phase){var result=base();result.putAll(Map.of("op","register-known","caseId","AUTH_MAIL","seq",seq,"kind",kind,"value",value,"phase",phase));return result;}
        Map<String,Object> action(int seq,String action){var result=base();result.putAll(Map.of("op","public-auth-mail","caseId","AUTH_MAIL","source","PUBLIC","seq",seq,"action",action));return result;}
        void send(Map<String,Object> value) throws Exception {var node=exchange.readNext(new ByteArrayInputStream(frame(value)),new FakeSocket());exchange.dispatchAndWrite(node,new ByteArrayOutputStream());}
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
}
