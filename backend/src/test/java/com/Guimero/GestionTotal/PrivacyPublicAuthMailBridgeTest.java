package com.Guimero.GestionTotal;

import java.lang.reflect.Method;
import org.junit.platform.launcher.LauncherSessionListener;

import org.junit.jupiter.api.Test;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.JSON;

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
        long now;String stateOverride,tokenOverride;boolean assignedTokenPending=true;Runnable afterRead=()->{};
        final LoopbackSmtpFixture.Attempt assigned=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,"To: "+EMAIL+"\n\nprivate-normalized-MIME");
        LoopbackSmtpFixture.Observation smtp;
        int smtpReads,negativeMints,negativeChecks;String negativeToken="negative-"+UUID.randomUUID().toString();boolean negativeHashPresent;
        Runnable afterMint=()->{},afterNegativeCheck=()->{};
        final Map<String,Map<String,List<String>>> graph=new LinkedHashMap<>();
        FakeData(){for(String table:List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto"))graph.put(table,new LinkedHashMap<>());
            graph.get("usuarios").put("fixture-id",new ArrayList<>(Arrays.asList("fixture-value",null)));}
        public void active(){if(!alive||now>=600_000_000_000L)throw new IllegalStateException("PRIVATE_FAKE_ACTIVITY");}
        public String userState(){queries++;return stateOverride!=null?stateOverride:confirmed?"USER:1:1":"USER:1:0";}
        public String tokenCount(boolean consumed){queries++;return tokenOverride!=null?tokenOverride:consumed==confirmed?"1":"0";}
        public String confirmation(){mails++;smtp=new LoopbackSmtpFixture.Observation(1,assigned,assigned,0,false,false,false,false);return TOKEN;}
        public Map<String,Map<String,List<String>>> graph(){graphs++;afterRead.run();return graph;}
        public void noPendingMail(){noMail++;}
        public LoopbackSmtpFixture.Observation mailObservation(){smtpReads++;afterRead.run();return smtp;}
        public void validTokenUnconsumed(){queries++;if(!assignedTokenPending||confirmed)throw new IllegalStateException("PRIVATE_FAKE_ASSIGNED_TOKEN_CHANGED");}
        public String mintNegativeVerification(){negativeMints++;afterMint.run();return negativeToken;}
        public void requireNegativeAbsent(String token){negativeChecks++;need(token.equals(negativeToken));afterNegativeCheck.run();
            if(negativeHashPresent)throw new IllegalStateException("PRIVATE_FAKE_NEGATIVE_HASH_PRESENT");}
    }
    static final class Session {
        final FakeData data=new FakeData();long now;boolean active=true;
        final PrivacyCanaries registry=new PrivacyCanaries();
        final PrivacyPublicAuthMailBridge bridge;
        Session(){this(false);}
        Session(boolean withInvalid){
            var oracle=new PrivacyPublicAuthMailBridge.Oracle(data);
            PrivacyPublicAuthMailBridge.Activity activity=()->{if(!active)throw new IllegalStateException("SYNTHETIC_STOP");};
            bridge=withInvalid?PrivacyPublicAuthMailBridge.forControlWithInvalid(binding(),registry,ACCOUNT,"http://127.0.0.1:14567",
                    "http://127.0.0.1:14568",oracle,activity,()->now,600_000_000_000L)
                    :new PrivacyPublicAuthMailBridge(binding(),registry,ACCOUNT,"http://127.0.0.1:14567",
                    "http://127.0.0.1:14568",oracle,activity,()->now,600_000_000_000L);
        }
        Map<String,Object> auth(){var ack=bridge.authenticate(JSON.valueToTree(base()));flush(ack);return ack;}
        void flush(Map<String,Object> ack){bridge.writeAck(new ByteArrayOutputStream(),ack);}
        Map<String,Object> send(Map<String,Object> frame){var ack=bridge.dispatch(JSON.valueToTree(frame));flush(ack);return ack;}
        void inputs(){auth();send(register(1,"EMAIL",EMAIL,"INPUTS"));send(register(2,"PASSWORD",PASSWORD,"INPUTS"));}
        void pending(){inputs();send(action(1,"pending"));}
        void mail(){pending();send(action(2,"mail"));}
        void confirmed(){mail();send(register(3,"VERIFICATION",TOKEN,"TOKENS"));data.confirmed=true;send(action(3,"confirmed"));}
        void bothTokens(){mail();send(register(3,"VERIFICATION",TOKEN,"TOKENS"));send(register(4,"VERIFICATION",data.negativeToken,"TOKENS"));}
        void unchanged(){bothTokens();send(action(3,"invalid-unchanged"));}
        void completeInvalid(){unchanged();data.confirmed=true;send(action(4,"confirmed"));send(action(5,"idempotent"));}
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

    private static PrivacyPublicAuthMailBridge.Oracle oracle(FakeData data) throws Exception {
        var oracle=new PrivacyPublicAuthMailBridge.Oracle(data);oracle.pending();oracle.mail();return oracle;
    }
    private static FakeData populated() {
        var data=new FakeData();
        for(var rows:data.graph.values())rows.put("private-id",new ArrayList<>(Arrays.asList("private-value",null,"00ff")));
        return data;
    }
    @Test void invalidBaselineNominalRereadsSixTablesAndOriginalConsumedMailWithoutSecondTake() throws Exception {
        var data=populated();var oracle=oracle(data);oracle.beforeInvalid();int graphs=data.graphs,reads=data.smtpReads;
        oracle.invalidUnchanged();need(data.graphs==graphs+1&&data.smtpReads==reads+2&&data.mails==1);
        need(data.smtp.consumed()==data.assigned&&data.smtp.last()==data.assigned);
        need(data.graph.get("usuarios").get("private-id").get(1)==null&&data.graph.get("usuarios").get("private-id").get(2).equals("00ff"));
    }
    @Test void invalidBaselineDetectsEveryTableRowValueIdAddDeleteNullAndBinaryMutation() throws Exception {
        for(String table:List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto"))
            for(String change:List.of("value","id","add","delete","null","binary")) {
                var data=populated();var oracle=oracle(data);oracle.beforeInvalid();var rows=data.graph.get(table);
                switch(change) {
                    case "value" -> rows.get("private-id").set(0,"changed");
                    case "id" -> rows.put("changed-id",rows.remove("private-id"));
                    case "add" -> rows.put("extra-id",List.of("extra"));
                    case "delete" -> rows.remove("private-id");
                    case "null" -> rows.get("private-id").set(1,"not-null");
                    case "binary" -> rows.get("private-id").set(2,"ff00");
                }
                reject(oracle::invalidUnchanged);
            }
    }
    @Test void invalidBaselineDeepFreezeCannotBeRebasedByMutableAliasesOrAfterDrift() throws Exception {
        var data=populated();var oracle=oracle(data);oracle.beforeInvalid();
        var alias=data.graph.get("usuarios").get("private-id");alias.set(0,"mutated");reject(oracle::invalidUnchanged);
        alias.set(0,"private-value");reject(oracle::invalidUnchanged);reject(oracle::beforeInvalid);reject(oracle::confirmed);
    }
    @Test void invalidBaselineRejectsRoleEnabledConfirmedAndTokenCountHashConsumedAtChanges() throws Exception {
        for(String state:List.of("ADMIN:1:0","USER:0:0","USER:1:1")) {
            var data=populated();var oracle=oracle(data);oracle.beforeInvalid();data.stateOverride=state;reject(oracle::invalidUnchanged);
        }
        for(String count:List.of("0","2")) {
            var data=populated();var oracle=oracle(data);oracle.beforeInvalid();data.tokenOverride=count;reject(oracle::invalidUnchanged);
        }
        for(int column:List.of(0,1)) { // Fixed graph columns stand for tokenHash/consumedAt in this explicit SQL-data FAKE.
            var data=populated();var oracle=oracle(data);oracle.beforeInvalid();
            data.graph.get("email_verification_tokens").get("private-id").set(column,"changed-token-column");reject(oracle::invalidUnchanged);
        }
        for(boolean before:List.of(false,true)) {
            var data=populated();var oracle=oracle(data);if(!before)oracle.beforeInvalid();data.assignedTokenPending=false;
            reject(before?oracle::beforeInvalid:oracle::invalidUnchanged);
        }
    }
    private static LoopbackSmtpFixture.Observation changedMail(FakeData data,String change) {
        var original=data.smtp;var changed=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,
                change.equals("to")?"To: other@example.invalid\n\nprivate-normalized-MIME":"To: "+EMAIL+"\n\nchanged-MIME");
        return new LoopbackSmtpFixture.Observation(change.equals("data")?2:1,
                change.equals("status")?new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.REJECTED,data.assigned.payload())
                        :Set.of("mime","to","last").contains(change)?changed:original.last(),
                Set.of("mime","to","consumed").contains(change)?changed:original.consumed(),change.equals("queue")?1:0,
                change.equals("failed"),change.equals("closed"),change.equals("pending"),change.equals("framing"));
    }
    @Test void invalidBaselineRejectsSmtpMimeToStatusNewDataEvenWhenQueueConsumedAndSourceHealthDrift() throws Exception {
        for(String change:List.of("mime","to","status","data","queue","failed","closed","pending","framing","last","consumed")) {
            var data=populated();var oracle=oracle(data);oracle.beforeInvalid();data.smtp=changedMail(data,change);reject(oracle::invalidUnchanged);
        }
    }
    @Test void invalidBaselineRejectsIncompleteSourceBeforeBaselineAndCannotRecoverAfterIt() throws Exception {
        for(String change:List.of("queue","failed","closed","pending","framing","status","data")) {
            var data=populated();var oracle=oracle(data);var good=data.smtp;data.smtp=changedMail(data,change);reject(oracle::beforeInvalid);
            data.smtp=good;reject(oracle::beforeInvalid);reject(oracle::invalidUnchanged);
        }
        for(int missing=0;missing<3;missing++) {
            var data=populated();var oracle=oracle(data);
            data.smtp=missing==0?null:new LoopbackSmtpFixture.Observation(1,missing==1?null:data.assigned,null,0,false,false,false,false);
            reject(oracle::beforeInvalid);
        }
    }
    @Test void invalidBaselineMissingRepeatedPreparationAndRepeatedComparisonAreStickyWithoutAnotherMail() throws Exception {
        var noMail=new PrivacyPublicAuthMailBridge.Oracle(populated());reject(noMail::beforeInvalid);reject(noMail::mail);
        var absent=oracle(populated());reject(absent::invalidUnchanged);reject(absent::beforeInvalid);
        var data=populated();var repeated=oracle(data);repeated.beforeInvalid();reject(repeated::beforeInvalid);reject(repeated::invalidUnchanged);need(data.mails==1);
        var once=oracle(populated());once.beforeInvalid();once.invalidUnchanged();reject(once::invalidUnchanged);
        var skipped=populated();var noCheck=oracle(skipped);noCheck.beforeInvalid();skipped.confirmed=true;reject(noCheck::confirmed);
        for(boolean comparison:List.of(false,true)) {
            var partial=populated();var source=oracle(partial);if(comparison)source.beforeInvalid();partial.graph.remove("clientes");
            reject(comparison?source::invalidUnchanged:source::beforeInvalid);
        }
    }
    @Test void invalidBaselineStopAndExpiryBeforeOrAfterFreshReadsNeverRestoreNominal() throws Exception {
        for(boolean expiry:List.of(false,true))for(boolean afterRead:List.of(false,true))for(boolean comparison:List.of(false,true)) {
            var data=populated();var oracle=oracle(data);if(comparison)oracle.beforeInvalid();
            Runnable stop=()->{if(expiry)data.now=600_000_000_000L;else data.alive=false;};
            if(afterRead)data.afterRead=stop;else stop.run();
            reject(comparison?oracle::invalidUnchanged:oracle::beforeInvalid);
            data.alive=true;data.now=0;data.afterRead=()->{};reject(oracle::invalidUnchanged);reject(oracle::beforeInvalid);
        }
    }
    @Test void invalidBaselineSmtpChangeDuringGraphReadIsDetectedByBracketedObservations() throws Exception {
        for(boolean comparison:List.of(false,true)) {
            var data=populated();var oracle=oracle(data);if(comparison)oracle.beforeInvalid();
            int graphRead=data.graphs;data.afterRead=()->{if(data.graphs>graphRead)data.smtp=changedMail(data,"data");};
            reject(comparison?oracle::invalidUnchanged:oracle::beforeInvalid);
        }
    }
    @Test void invalidBaselineAndPostConfirmedSnapshotAreIndependentAndPositiveIdempotenceIsPreserved() throws Exception {
        var data=populated();var oracle=oracle(data);oracle.beforeInvalid();oracle.invalidUnchanged();
        data.confirmed=true;data.graph.get("usuarios").get("private-id").set(0,"confirmed");
        data.graph.get("email_verification_tokens").get("private-id").set(1,"consumed");
        oracle.confirmed();oracle.idempotent();need(data.mails==1&&data.noMail==1);
        data.graph.get("usuarios").get("private-id").set(0,"later-drift");reject(oracle::idempotent);
    }
    @Test void invalidBaselineReadFailureIsSanitizedAndNeverRestoresTheBaseline() throws Exception {
        var data=populated();var oracle=oracle(data);oracle.beforeInvalid();
        data.afterRead=()->{throw new IllegalStateException(EMAIL+TOKEN);};reject(oracle::invalidUnchanged);
        data.afterRead=()->{};reject(oracle::invalidUnchanged);reject(oracle::beforeInvalid);
    }
    @Test void invalidProtocolNineDispatchAndOneAuthHaveExactAssignedMailAndRegistrationCounters() throws Exception {
        var s=new Session(true);s.pending();need(!PrivacyCanaries.operationLeak(s.data.negativeToken));
        var ack=s.bridge.dispatch(JSON.valueToTree(action(2,"mail")));
        need(ack.keySet().equals(Set.of("schema","ok","seq","action","mail"))&&ack.get("seq").equals(2)&&ack.get("action").equals("mail"));
        need(ack.get("mail") instanceof Map);var mail=(Map<?,?>)ack.get("mail");
        need(mail.keySet().equals(Set.of("to","url","invalidUrl"))&&mail.get("to").equals(EMAIL));
        need(mail.get("url").equals("http://127.0.0.1:14567/verificar-email?token="+TOKEN)
                &&mail.get("invalidUrl").equals("http://127.0.0.1:14567/verificar-email?token="+s.data.negativeToken));
        need(!s.data.negativeToken.equals(TOKEN)&&s.data.negativeToken.matches("[A-Za-z0-9_-]{32,256}")
                &&s.data.negativeMints==1&&s.data.negativeChecks==1&&s.data.mails==1&&s.data.graphs==1);
        need(PrivacyCanaries.operationLeak(s.data.negativeToken)); // Genuine registry knowledge BEFORE mail ACK flush, not a channel counter.
        s.flush(ack);var first=s.send(register(3,"VERIFICATION",TOKEN,"TOKENS"));var second=s.send(register(4,"VERIFICATION",s.data.negativeToken,"TOKENS"));
        need(first.get("seq").equals(3)&&second.get("seq").equals(4)&&first.get("counts") instanceof Map&&second.get("counts") instanceof Map);
        need(((Map<?,?>)first.get("counts")).get("VERIFICATION").equals(1));
        var counts=(Map<?,?>)second.get("counts");need(counts.keySet().equals(Set.of("EMAIL","PASSWORD","BODY","ACCESS","REFRESH","VERIFICATION")));
        need(counts.get("EMAIL").equals(1)&&counts.get("PASSWORD").equals(1)&&counts.get("VERIFICATION").equals(2)
                &&counts.get("BODY").equals(0)&&counts.get("ACCESS").equals(0)&&counts.get("REFRESH").equals(0));
        s.send(action(3,"invalid-unchanged"));need(s.data.graphs==2&&!s.data.confirmed);
        s.data.confirmed=true;s.data.graph.get("usuarios").get("fixture-id").set(0,"confirmed");
        s.send(action(4,"confirmed"));s.send(action(5,"idempotent"));s.bridge.expectedEof(null);
        need(s.data.graphs==4&&s.data.mails==1&&s.data.negativeMints==1&&s.data.noMail==1);
    }
    @Test void invalidProtocolRejectsEqualMalformedOrPresentNegativeWithoutRetryOrRebase() throws Exception {
        for(String value:List.of(TOKEN,"short","x".repeat(42)+"\n","x".repeat(257))) {
            var s=new Session(true);s.pending();s.data.negativeToken=value;
            reject(()->s.send(action(2,"mail")));need(s.data.negativeMints==1&&s.data.negativeChecks==0&&s.data.graphs==0);
            reject(()->s.send(action(2,"mail")));need(s.data.negativeMints==1);
        }
        var present=new Session(true);present.pending();present.data.negativeHashPresent=true;
        reject(()->present.send(action(2,"mail")));need(present.data.negativeMints==1&&present.data.negativeChecks==1&&present.data.graphs==0);
        present.data.negativeHashPresent=false;reject(()->present.send(action(2,"mail")));need(present.data.negativeMints==1);
    }
    @Test void invalidProtocolAdmitsOnlyTheTwoAssignedValuesInClosedRegistrationOrderAndPhase() throws Exception {
        for(String error:List.of("negative-first","foreign","replay-valid","wrong-phase","wrong-seq","extra","wrong-kind")) {
            var s=new Session(true);s.mail();Map<String,Object> frame;
            if(error.equals("negative-first"))frame=register(3,"VERIFICATION",s.data.negativeToken,"TOKENS");
            else if(error.equals("foreign"))frame=register(3,"VERIFICATION","foreign-"+UUID.randomUUID(),"TOKENS");
            else if(error.equals("wrong-phase"))frame=register(3,"VERIFICATION",TOKEN,"INPUTS");
            else if(error.equals("wrong-seq"))frame=register(4,"VERIFICATION",TOKEN,"TOKENS");
            else if(error.equals("wrong-kind"))frame=register(3,"BODY",TOKEN,"TOKENS");
            else if(error.equals("extra")){frame=register(3,"VERIFICATION",TOKEN,"TOKENS");frame.put("withInvalid",true);}
            else{s.send(register(3,"VERIFICATION",TOKEN,"TOKENS"));frame=register(4,"VERIFICATION",TOKEN,"TOKENS");}
            reject(()->s.send(frame));int queries=s.data.queries;reject(()->s.send(action(3,"invalid-unchanged")));need(s.data.queries==queries);
        }
        var early=new Session(true);early.pending();reject(()->early.send(register(3,"VERIFICATION",TOKEN,"TOKENS")));need(early.data.negativeMints==0);
    }
    @Test void invalidProtocolRequiresBothRegistrationAcksFlushedBeforeItsSingleCheckpoint() throws Exception {
        for(int registers:List.of(0,1)) {
            var s=new Session(true);s.mail();if(registers==1)s.send(register(3,"VERIFICATION",TOKEN,"TOKENS"));
            int graphs=s.data.graphs;reject(()->s.send(action(3,"invalid-unchanged")));need(s.data.graphs==graphs);
        }
        var unflushed=new Session(true);unflushed.mail();unflushed.send(register(3,"VERIFICATION",TOKEN,"TOKENS"));
        var ack=unflushed.bridge.dispatch(JSON.valueToTree(register(4,"VERIFICATION",unflushed.data.negativeToken,"TOKENS")));
        need(ack!=null);int graphs=unflushed.data.graphs;reject(()->unflushed.bridge.dispatch(JSON.valueToTree(action(3,"invalid-unchanged"))));need(unflushed.data.graphs==graphs);
        var mailUnflushed=new Session(true);mailUnflushed.pending();mailUnflushed.bridge.dispatch(JSON.valueToTree(action(2,"mail")));
        reject(()->mailUnflushed.send(register(3,"VERIFICATION",TOKEN,"TOKENS")));
        need(mailUnflushed.data.mails==1&&mailUnflushed.data.negativeMints==1&&mailUnflushed.data.graphs==1);
        var copied=new Session(true);copied.pending();var retained=copied.bridge.dispatch(JSON.valueToTree(action(2,"mail")));var output=new ByteArrayOutputStream();
        reject(()->copied.bridge.writeAck(output,new LinkedHashMap<>(retained)));need(output.size()==0);
    }
    @Test void invalidProtocolCannotSkipCheckpointReplayActionsOrCrossThePositiveSourceContract() throws Exception {
        var skip=new Session(true);skip.bothTokens();skip.data.confirmed=true;
        reject(()->skip.send(action(3,"confirmed")));need(skip.data.graphs==1);
        var replay=new Session(true);replay.unchanged();int graphs=replay.data.graphs;
        reject(()->replay.send(action(3,"invalid-unchanged")));need(replay.data.graphs==graphs);
        var positive=new Session();positive.mail();positive.send(register(3,"VERIFICATION",TOKEN,"TOKENS"));
        reject(()->positive.send(register(4,"VERIFICATION","negative-"+UUID.randomUUID(),"TOKENS")));need(positive.data.negativeMints==0);
        var crossed=new Session();crossed.mail();crossed.send(register(3,"VERIFICATION",TOKEN,"TOKENS"));
        reject(()->crossed.send(action(3,"invalid-unchanged")));need(crossed.data.negativeMints==0);
        var injected=new Session(true);var auth=base();auth.put("withInvalid",false);reject(()->injected.bridge.authenticate(JSON.valueToTree(auth)));
    }
    @Test void invalidProtocolEofIsExactlyAfterNineDispatchAndRejectsExtraFrames() throws Exception {
        for(int stage=0;stage<7;stage++) {
            var s=new Session(true);
            switch(stage){case 1->s.auth();case 2->s.inputs();case 3->s.pending();case 4->s.mail();case 5->s.bothTokens();case 6->s.unchanged();default->{}}
            reject(()->s.bridge.expectedEof(null));
        }
        var beforeRepeat=new Session(true);beforeRepeat.unchanged();beforeRepeat.data.confirmed=true;beforeRepeat.send(action(4,"confirmed"));
        reject(()->beforeRepeat.bridge.expectedEof(null));
        var extra=new Session(true);extra.completeInvalid();int graphs=extra.data.graphs;reject(()->extra.send(action(6,"idempotent")));need(extra.data.graphs==graphs);
        var eof=new Session(true);eof.completeInvalid();reject(()->eof.bridge.expectedEof(JSON.valueToTree(action(6,"idempotent"))));
        var ended=new Session(true);ended.completeInvalid();ended.bridge.expectedEof(null);reject(()->ended.send(action(6,"idempotent")));
    }
    @Test void invalidProtocolCheckpointUsesFreshSqlAndSmtpAndCannotRecoverAfterDrift() throws Exception {
        for(String table:List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto")) {
            var s=new Session(true);s.bothTokens();s.data.graph.get(table).put("drift-id",List.of("changed"));
            reject(()->s.send(action(3,"invalid-unchanged")));int graphs=s.data.graphs;s.data.graph.get(table).remove("drift-id");
            reject(()->s.send(action(3,"invalid-unchanged")));need(s.data.graphs==graphs);
        }
        for(String drift:List.of("data","pending","framing","failed","mime","to")) {
            var s=new Session(true);s.bothTokens();var old=s.data.smtp;s.data.smtp=changedMail(s.data,drift);
            reject(()->s.send(action(3,"invalid-unchanged")));s.data.smtp=old;reject(()->s.send(action(4,"confirmed")));
        }
    }
    @Test void invalidProtocolStopExpiryAtAssignmentAbsenceAndSnapshotForbidAckAndLaterEffects() throws Exception {
        for(boolean expiry:List.of(false,true))for(String phase:List.of("mint","absence","snapshot")) {
            var s=new Session(true);s.pending();Runnable stop=()->{if(expiry){s.now=600_000_000_000L;s.data.now=s.now;}else{s.active=false;s.data.alive=false;}};
            if(phase.equals("mint"))s.data.afterMint=stop;else if(phase.equals("absence"))s.data.afterNegativeCheck=stop;else s.data.afterRead=stop;
            reject(()->s.send(action(2,"mail")));need(s.data.negativeMints==1);
            if(phase.equals("mint"))need(s.data.negativeChecks==0&&s.data.graphs==0);
            if(phase.equals("absence"))need(s.data.graphs==0);
            s.active=true;s.now=0;s.data.alive=true;s.data.now=0;
            int queries=s.data.queries;reject(()->s.send(action(2,"mail")));need(s.data.queries==queries&&s.data.negativeMints==1);
        }
        for(boolean expiry:List.of(false,true)) {
            var s=new Session(true);s.mail();s.send(register(3,"VERIFICATION",TOKEN,"TOKENS"));
            var ack=s.bridge.dispatch(JSON.valueToTree(register(4,"VERIFICATION",s.data.negativeToken,"TOKENS")));
            if(expiry)s.now=600_000_000_000L;else s.active=false;var output=new ByteArrayOutputStream();
            reject(()->s.bridge.writeAck(output,ack));need(output.size()==0);s.active=true;s.now=0;
            reject(()->s.send(action(3,"invalid-unchanged")));
        }
    }
    @Test void invalidProtocolBindingSourceUnknownFieldsAndForeignAssignedValueRemainSticky() throws Exception {
        for(String field:List.of("run","resource","operation","session","nonce","caseId","source","op","action")) {
            var s=new Session(true);s.bothTokens();var frame=action(3,"invalid-unchanged");frame.put(field,"foreign");int graphs=s.data.graphs;
            reject(()->s.send(frame));need(s.data.graphs==graphs);reject(()->s.send(action(3,"invalid-unchanged")));
        }
        var extra=new Session(true);extra.bothTokens();var frame=action(3,"invalid-unchanged");frame.put("sql","not-admitted");reject(()->extra.send(frame));
    }
    @Test void invalidProtocolNewDataMethodsDefaultToClosedRejectionNotAFalseNegativeAssignmentProof() throws Exception {
        for(boolean explicitMint:List.of(false,true)) {
            var fake=new FakeData();
            var data=new PrivacyPublicAuthMailBridge.Data(){
                public void active(){fake.active();}
                public String userState(){return fake.userState();}
                public String tokenCount(boolean consumed){return fake.tokenCount(consumed);}
                public String confirmation(){return fake.confirmation();}
                public Map<String,Map<String,List<String>>> graph(){return fake.graph();}
                public void noPendingMail(){fake.noPendingMail();}
                public String mintNegativeVerification() throws Exception {
                    return explicitMint?fake.mintNegativeVerification():PrivacyPublicAuthMailBridge.Data.super.mintNegativeVerification();
                }
                // No requireNegativeAbsent override: a mint alone cannot prove absence in SQL.
            };
            var bridge=PrivacyPublicAuthMailBridge.forControlWithInvalid(binding(),new PrivacyCanaries(),ACCOUNT,
                    "http://127.0.0.1:14567","http://127.0.0.1:14568",new PrivacyPublicAuthMailBridge.Oracle(data),()->{},()->0,600_000_000_000L);
            var auth=bridge.authenticate(JSON.valueToTree(base()));bridge.writeAck(new ByteArrayOutputStream(),auth);
            for(var frame:List.of(register(1,"EMAIL",EMAIL,"INPUTS"),register(2,"PASSWORD",PASSWORD,"INPUTS"),action(1,"pending"))) {
                var ack=bridge.dispatch(JSON.valueToTree(frame));bridge.writeAck(new ByteArrayOutputStream(),ack);
            }
            reject(()->bridge.dispatch(JSON.valueToTree(action(2,"mail"))));need(fake.mails==1&&fake.graphs==0&&fake.negativeMints==(explicitMint?1:0));
            reject(()->bridge.dispatch(JSON.valueToTree(action(2,"mail"))));need(fake.mails==1);
        }
    }
    /** Closed pure-only entry for this class; uses the existing fixed JUnit launcher and its safety listener. */
    public static void main(String[] args) {
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());
        var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false;int expected=0;
        try {
            capture.installSystemStreams();need(args.length==0);
            var methods=Arrays.stream(PrivacyPublicAuthMailBridgeTest.class.getDeclaredMethods())
                    .filter(method->method.isAnnotationPresent(Test.class)).sorted(Comparator.comparing(Method::getName)).toList();
            expected=methods.size();need(expected>=11);
            var selections=methods.stream().map(method->new PrivacyTestLauncher.Selection(method.getName(),
                    PrivacyPublicAuthMailBridgeTest.class.getName(),method.getName())).toList();
            var execute=PrivacyTestLauncher.class.getDeclaredMethod("executeSelections",List.class,
                    LauncherSessionListener.class,boolean.class,Map.class);
            execute.setAccessible(true);outcome=(PrivacyTestLauncher.Outcome)execute.invoke(null,selections,null,false,new LinkedHashMap<String,String>());
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}
        finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=safe&&!outcome.rejected()&&!outcome.secondaryFailure()&&outcome.tests()==expected;
        output.println("INVALID_ORACLE_PURE tests="+outcome.tests()+" expected="+expected+" failed="+outcome.failed()
                +" skipped="+outcome.skipped()+" complete="+outcome.complete()+" captureSafe="+safe+" passed="+passed);
        if(!passed)System.exit(1);
    }
}
