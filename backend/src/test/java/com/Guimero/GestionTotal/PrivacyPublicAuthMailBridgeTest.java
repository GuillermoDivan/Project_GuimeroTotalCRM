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
        long now;String stateOverride,tokenOverride;boolean assignedTokenPending=true;Runnable afterRead=()->{};
        final LoopbackSmtpFixture.Attempt assigned=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,"To: "+EMAIL+"\n\nprivate-normalized-MIME");
        LoopbackSmtpFixture.Observation smtp;
        int smtpReads;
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
    /** Closed pure-only entry for this class; uses the existing fixed JUnit launcher and its safety listener. */
    public static void main(String[] args) {
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());
        var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false;int expected=0;
        try {
            capture.installSystemStreams();need(args.length==0);
            var methods=Arrays.stream(PrivacyPublicAuthMailBridgeTest.class.getDeclaredMethods())
                    .filter(method->method.isAnnotationPresent(Test.class)).sorted(Comparator.comparing(java.lang.reflect.Method::getName)).toList();
            expected=methods.size();need(expected>=11);
            var selections=methods.stream().map(method->new PrivacyTestLauncher.Selection(method.getName(),
                    PrivacyPublicAuthMailBridgeTest.class.getName(),method.getName())).toList();
            var execute=PrivacyTestLauncher.class.getDeclaredMethod("executeSelections",List.class,
                    org.junit.platform.launcher.LauncherSessionListener.class,boolean.class,Map.class);
            execute.setAccessible(true);outcome=(PrivacyTestLauncher.Outcome)execute.invoke(null,selections,null,false,new LinkedHashMap<String,String>());
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}
        finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=safe&&!outcome.rejected()&&!outcome.secondaryFailure()&&outcome.tests()==expected;
        output.println("INVALID_ORACLE_PURE tests="+outcome.tests()+" expected="+expected+" failed="+outcome.failed()
                +" skipped="+outcome.skipped()+" complete="+outcome.complete()+" captureSafe="+safe+" passed="+passed);
        if(!passed)System.exit(1);
    }
}
