package com.Guimero.GestionTotal;

import org.junit.jupiter.api.Test;
import java.io.ByteArrayOutputStream;
import java.util.*;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.*;

/** FAKE Data/clock, real finite dispatcher/registry/Oracle. No SQL/SMTP/Native ownership or PASS. */
class PrivacyPublicAuthMailBridgeTest {
    private static void need(boolean value){if(!value)throw new AssertionError("PUBLIC_BRIDGE_CONTROL_FAILED");}
    private static final String TOKEN="v".repeat(43),EMAIL="bridge@example.invalid",PASSWORD="Bridge-password!";
    private static final Map<String,Object> ACCOUNT=Map.of("username","bridge-fixture","email",EMAIL,"password",PASSWORD,"name","Prueba","lastname","Usuario");
    private static Binding binding(){return new Binding("run","resource","operation","session","n".repeat(43));}
    private static Map<String,Object> base(){var b=binding();return new LinkedHashMap<>(Map.of("run",b.run(),"resource",b.resource(),"operation",b.operation(),"session",b.session(),"nonce",b.nonce()));}
    private static Map<String,Object> action(int seq,String action){var map=base();map.putAll(Map.of("op","public-auth-mail","caseId","AUTH_MAIL","source","PUBLIC","seq",seq,"action",action));return map;}
    private static Map<String,Object> register(int seq,String kind,String value,String phase){var map=base();map.putAll(Map.of("op","register-known","caseId","AUTH_MAIL","seq",seq,"kind",kind,"value",value,"phase",phase));return map;}
    @FunctionalInterface interface Work {void run() throws Exception;}
    private static void reject(Work work) throws Exception {
        boolean rejected=false;try{work.run();}catch(IllegalStateException failure){rejected="PRIVACY_PUBLIC_BRIDGE_REJECTED".equals(failure.getMessage())&&failure.getCause()==null;}
        need(rejected);
    }
    static final class FakeData implements PrivacyPublicAuthMailBridge.Data {
        boolean alive=true,confirmed;int queries,graphs,mails,noMail;
        final Map<String,Map<String,List<String>>> graph=new LinkedHashMap<>();
        FakeData(){for(String table:List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto"))graph.put(table,new LinkedHashMap<>());
            graph.get("usuarios").put("fixture-id",new ArrayList<>(Arrays.asList("fixture-value",null)));}
        public void active(){need(alive);}
        public String userState(){queries++;return confirmed?"USER:1:1":"USER:1:0";}
        public String tokenCount(boolean consumed){queries++;return consumed==confirmed?"1":"0";}
        public String confirmation(){mails++;return TOKEN;}
        public Map<String,Map<String,List<String>>> graph(){graphs++;return graph;}
        public void noPendingMail(){noMail++;}
    }
    static final class Session {
        final FakeData data=new FakeData();long now;boolean active=true;
        final PrivacyPublicAuthMailBridge bridge=new PrivacyPublicAuthMailBridge(binding(),new PrivacyCanaries(),ACCOUNT,"http://127.0.0.1:14567",
                "http://127.0.0.1:14568",
                new PrivacyPublicAuthMailBridge.Oracle(data),()->{if(!active)throw new IllegalStateException("SYNTHETIC_STOP");},()->now,600_000_000_000L);
        Map<String,Object> auth(){var ack=bridge.authenticate(JSON.valueToTree(base()));flush(ack);return ack;}
        void flush(Map<String,Object> ack){bridge.writeAck(new ByteArrayOutputStream(),ack);}
        Map<String,Object> send(Map<String,Object> frame){var ack=bridge.dispatch(JSON.valueToTree(frame));flush(ack);return ack;}
        void inputs(){auth();send(register(1,"EMAIL",EMAIL,"INPUTS"));send(register(2,"PASSWORD",PASSWORD,"INPUTS"));}
        void pending(){inputs();send(action(1,"pending"));}
        void mail(){pending();send(action(2,"mail"));}
        void confirmed(){mail();send(register(3,"VERIFICATION",TOKEN,"TOKENS"));data.confirmed=true;send(action(3,"confirmed"));}
    }
    @Test void finiteActionsExactMailAndSequencesLeavePrivacyIncomplete() {
        var s=new Session();s.pending();var mail=s.send(action(2,"mail"));
        need(mail.keySet().equals(Set.of("schema","ok","seq","action","mail"))&&mail.get("ok").equals(true));
        need(mail.get("mail").equals(Map.of("to",EMAIL,"url","http://127.0.0.1:14567/verificar-email?token="+TOKEN)));
        s.send(register(3,"VERIFICATION",TOKEN,"TOKENS"));s.data.confirmed=true;s.send(action(3,"confirmed"));
        need(s.data.graphs==1);s.send(action(4,"idempotent"));need(s.data.graphs==2&&s.data.mails==1&&s.data.noMail==1);s.bridge.expectedEof(null);
    }
    @Test void bindingNonceUnknownFieldsCaseAndSourceRejectBeforeOracleAndAreSticky() throws Exception {
        for(String field:List.of("run","resource","operation","session","nonce","caseId","source","op","action")) {
            var s=new Session();s.inputs();var frame=action(1,"pending");frame.put(field,"foreign");reject(()->s.send(frame));
            reject(()->s.send(action(1,"pending")));need(s.data.queries==0&&s.data.mails==0);
        }
        var s=new Session();s.inputs();var extra=action(1,"pending");extra.put("sql","not-executed");reject(()->s.send(extra));need(s.data.queries==0);
        var bad=new Session();var auth=base();auth.put("nonce","b".repeat(43));reject(()->bad.bridge.authenticate(JSON.valueToTree(auth)));need(bad.data.queries==0);
    }
    @Test void exactOrderReplayAndIntegralSequenceAreMandatory() throws Exception {
        for(Object seq:List.of(0,2,1.0,"1")) {var s=new Session();s.inputs();var frame=action(1,"pending");frame.put("seq",seq);reject(()->s.send(frame));need(s.data.queries==0);}
        var s=new Session();s.pending();int queries=s.data.queries;reject(()->s.send(action(1,"pending")));need(s.data.queries==queries);
        var early=new Session();early.inputs();reject(()->early.send(action(1,"mail")));need(early.data.mails==0);
        var unauth=new Session();reject(()->unauth.send(action(1,"pending")));need(unauth.data.queries==0);
    }
    @Test void onlyAssignedInputsThenMailEnablesTokensAndVerificationMustPrecedeConfirmed() throws Exception {
        for(var frame:List.of(register(1,"PASSWORD",PASSWORD,"INPUTS"),register(1,"EMAIL","foreign@example.invalid","INPUTS"),
                register(1,"EMAIL",EMAIL,"TOKENS"),register(1,"BODY","synthetic-body","INPUTS"))) {
            var s=new Session();s.auth();reject(()->s.send(frame));need(s.data.queries==0);
        }
        var early=new Session();early.pending();reject(()->early.send(register(3,"VERIFICATION",TOKEN,"TOKENS")));need(early.data.mails==0);
        var before=new Session();before.mail();reject(()->before.send(action(3,"confirmed")));need(before.data.graphs==0);
        var wrong=new Session();wrong.mail();reject(()->wrong.send(register(3,"VERIFICATION","x".repeat(43),"TOKENS")));need(wrong.data.graphs==0);
        var replay=new Session();replay.auth();replay.send(register(1,"EMAIL",EMAIL,"INPUTS"));
        reject(()->replay.send(register(1,"EMAIL",EMAIL,"INPUTS")));need(replay.data.queries==0);
    }
    @Test void stoppedOrExpiredAfterCallerReadHasNoAckAndNoNewOracleQuery() throws Exception {
        for(boolean deadline:List.of(false,true)) {
            var s=new Session();s.inputs();var node=JSON.valueToTree(action(1,"pending"));
            if(deadline)s.now=600_000_000_000L;else s.active=false;
            reject(()->s.bridge.dispatch(node));need(s.data.queries==0&&s.data.graphs==0&&s.data.mails==0);
        }
        var s=new Session();s.inputs();var ack=s.bridge.dispatch(JSON.valueToTree(action(1,"pending")));s.active=false;
        int queries=s.data.queries;var output=new ByteArrayOutputStream();reject(()->s.bridge.writeAck(output,ack));need(output.size()==0&&s.data.queries==queries);
        var eof=new Session();eof.inputs();reject(()->eof.bridge.dispatch(null));need(eof.data.queries==0);
    }
    @Test void retainedGraphIsCapturedBeforeIdempotencyAndMutationCannotPoisonTheBaseline() throws Exception {
        var s=new Session();s.confirmed();need(s.data.graphs==1);
        s.data.graph.get("usuarios").get("fixture-id").set(0,"changed-fixture-value");
        reject(()->s.send(action(4,"idempotent")));need(s.data.graphs==2&&s.data.noMail==0);
        var early=new Session();early.mail();reject(()->early.send(action(4,"idempotent")));need(early.data.graphs==0);
    }
    @Test void missingFlushCannotAdvanceAndForeignAckCannotBeWritten() throws Exception {
        var s=new Session();var ack=s.bridge.authenticate(JSON.valueToTree(base()));
        reject(()->s.bridge.dispatch(JSON.valueToTree(register(1,"EMAIL",EMAIL,"INPUTS"))));need(s.data.queries==0);
        var other=new Session();var real=other.bridge.authenticate(JSON.valueToTree(base()));var output=new ByteArrayOutputStream();
        reject(()->other.bridge.writeAck(output,new LinkedHashMap<>(real)));need(output.size()==0&&ack!=null);
    }
    @Test void eofExtraActionsAndUnconsumedStateCannotBeAcceptedAsCompletion() throws Exception {
        var early=new Session();early.pending();reject(()->early.bridge.expectedEof(null));
        var s=new Session();s.confirmed();s.send(action(4,"idempotent"));int queries=s.data.queries;
        reject(()->s.send(action(5,"pending")));need(s.data.queries==queries);
        var wrong=new Session();wrong.mail();wrong.send(register(3,"VERIFICATION",TOKEN,"TOKENS"));
        reject(()->wrong.send(action(3,"confirmed")));need(wrong.data.graphs==0);
    }
    @Test void prebuildAuthenticationReturnsExactAccountAndDistinctApiWithoutRegistrationOrOracleWork() {
        var s=new Session();var ack=s.bridge.authenticate(JSON.valueToTree(base()));
        need(ack.keySet().equals(Set.of("schema","ok","caseId","source","account","apiOrigin")));
        need(ack.get("schema").equals(1)&&ack.get("ok").equals(true)&&ack.get("caseId").equals("AUTH_MAIL")&&ack.get("source").equals("PUBLIC"));
        need(ack.get("account").equals(ACCOUNT)&&ack.get("apiOrigin").equals("http://127.0.0.1:14568"));
        need(s.data.queries==0&&s.data.mails==0&&s.data.graphs==0);
        s.flush(ack);s.send(register(1,"EMAIL",EMAIL,"INPUTS"));s.send(register(2,"PASSWORD",PASSWORD,"INPUTS"));
        need(s.data.queries==0);s.send(action(1,"pending"));need(s.data.queries==2);
    }
    @Test void apiOriginMustBeCanonicalLoopbackDistinctFromFrontend() throws Exception {
        for(String api:List.of("http://127.0.0.1:14567","http://localhost:14568","https://127.0.0.1:14568",
                "http://127.0.0.1:14568/","http://127.0.0.1:14568/api","http://127.0.0.1:8080","http://127.0.0.1:80")) {
            reject(()->new PrivacyPublicAuthMailBridge(binding(),new PrivacyCanaries(),ACCOUNT,"http://127.0.0.1:14567",api,
                    new PrivacyPublicAuthMailBridge.Oracle(new FakeData()),()->{},()->0,600_000_000_000L));
        }
    }
    @Test void authAckRetainsIdentityAndStopOrExpiryCannotFlushItOrAdvanceRegistration() throws Exception {
        for(boolean deadline:List.of(false,true)) {
            var s=new Session();var ack=s.bridge.authenticate(JSON.valueToTree(base()));
            if(deadline)s.now=600_000_000_000L;else s.active=false;
            var output=new ByteArrayOutputStream();reject(()->s.bridge.writeAck(output,ack));
            need(output.size()==0&&s.data.queries==0&&s.data.mails==0);
            reject(()->s.bridge.dispatch(JSON.valueToTree(register(1,"EMAIL",EMAIL,"INPUTS"))));
        }
        var s=new Session();s.auth();reject(()->s.bridge.authenticate(JSON.valueToTree(base())));need(s.data.queries==0);
        var eof=new Session();var ack=eof.bridge.authenticate(JSON.valueToTree(base()));reject(()->eof.bridge.expectedEof(null));
        var output=new ByteArrayOutputStream();reject(()->eof.bridge.writeAck(output,ack));need(output.size()==0);
    }
}
