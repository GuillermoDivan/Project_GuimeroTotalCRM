package com.Guimero.GestionTotal;

import java.lang.reflect.Method;
import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.engine.support.descriptor.MethodSource;
import org.junit.platform.launcher.LauncherSession;
import org.junit.platform.launcher.LauncherSessionListener;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestIdentifier;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.JSON;

/** Genuine Bridge/Oracle/registration/registry. Activity, clocks, streams, claims/HTTP/SQL/SMTP are all FAKE. */
class PrivacySessionBridgeTest {
    private static final long BUDGET=600_000_000_000L;
    private static final String EMAIL="session-bridge@example.invalid",GOOD="Session-correct-password!",BAD="Session-negative-password!",VERIFY="v".repeat(48);
    private static final String USER="b".repeat(32),TOKEN="c".repeat(32),A1="original-access-one",R1="original-refresh-one",A2="original-access-two",R2="original-refresh-two";
    private static final List<String> ACTIONS=List.of("inputs-complete","advance-access-expiry","old-refresh-rejected-unchanged","logout-refresh-rejected-unchanged");
    private static final List<String> TABLES=List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto");
    private static void need(boolean value){if(!value)throw new AssertionError("SESSION_BRIDGE_CONTROL_FAILED");}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    private static void reject(Work work) throws Exception {boolean rejected=false;try{work.run();}catch(IllegalStateException failure){rejected="PRIVACY_SESSION_BRIDGE_REJECTED".equals(failure.getMessage())&&failure.getCause()==null&&failure.getSuppressed().length==0;}need(rejected);}
    private static String uuid(String hex){return hex.substring(0,8)+"-"+hex.substring(8,12)+"-"+hex.substring(12,16)+"-"+hex.substring(16,20)+"-"+hex.substring(20);}
    private static List<String> row(String... values){return new ArrayList<>(Arrays.asList(values));}
    private static final class Data implements PrivacySessionOracle.Data {
        Instant instant=Instant.parse("2026-10-30T12:00:00Z");int calls,activeCalls,advances;String last;Runnable after=()->{};
        final Clock clock=new Clock(){public ZoneId getZone(){return ZoneOffset.UTC;}public Clock withZone(ZoneId zone){return this;}public Instant instant(){return instant;}};
        final Map<String,Map<String,List<String>>> graph=new LinkedHashMap<>();final List<String> aux=new ArrayList<>();
        final LoopbackSmtpFixture.Attempt attempt=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,"To: session-bridge@example.invalid\n\nprivate-original-MIME");
        String state="USER:1:1";
        Data(){for(String t:TABLES)graph.put(t,new LinkedHashMap<>());
            graph.get("usuarios").put(USER,row("1","1","2026-10-30 10:00:00","2026-10-30 11:00:00",USER,EMAIL,"User","Fixture","username","private-password-hash","USER"));
            graph.get("email_verification_tokens").put(TOKEN,row("2026-10-30 10:01:00","2026-10-30 10:00:00","2026-10-31 10:00:00",TOKEN,USER,"private-verification-hash"));}
        private void touch(String name){calls++;last=name;after.run();}
        public void active(){activeCalls++;}
        public String userState(){touch("state");return state;}public String userId(){touch("userId");return USER;}public String tokenId(){touch("tokenId");return TOKEN;}
        public String tokenCount(boolean consumed){touch("count");return consumed?"1":"0";}public void verificationConsumed(String token){touch("hash");need(token.equals(VERIFY));}
        public Map<String,Map<String,List<String>>> graph(){touch("graph");return graph;}
        public LoopbackSmtpFixture.Observation mailObservation(){touch("smtp");return new LoopbackSmtpFixture.Observation(1,attempt,attempt,0,false,false,false,false);}
        public void noPendingMail(){touch("noMail");}public Clock clock(){touch("clock");return clock;}public Clock tokenClock(){touch("tokenClock");return clock;}
        public long accessTtlMillis(){touch("accessTtl");return PrivacySessionOracle.ACCESS_TTL;}public long refreshTtlMillis(){touch("refreshTtl");return PrivacySessionOracle.REFRESH_TTL;}
        private PrivacySessionOracle.Token token(boolean second,boolean refresh){var issued=Instant.parse("2026-10-30T12:00:00Z").plusSeconds(second?7261:0);
            return new PrivacySessionOracle.Token(uuid((second?(refresh?"4":"3"):(refresh?"2":"1")).repeat(32)),EMAIL,uuid(USER),"USER","2026-10-30T11:00",refresh?"refresh":"access",issued,issued.plusMillis(refresh?PrivacySessionOracle.REFRESH_TTL:PrivacySessionOracle.ACCESS_TTL));}
        public PrivacySessionOracle.Token access(String value){touch("access");if(!Set.of(A1,A2).contains(value))throw new IllegalStateException("PRIVATE_BAD_JWT_"+value);return token(value.equals(A2),false);}
        public PrivacySessionOracle.Token refresh(String value){touch("refresh");if(!Set.of(R1,R2).contains(value))throw new IllegalStateException("PRIVATE_BAD_JWT_"+value);return token(value.equals(R2),true);}
        public void expiredAccess(String value){touch("expired");need(value.equals(A1));}public void advanceAccessExpiry(){touch("advance");advances++;instant=instant.plusSeconds(7261);}
        public PrivacySessionOracle.Rejection rejectRefresh(String value){touch("http");aux.add(value);return new PrivacySessionOracle.Rejection(401,JSON.valueToTree(Map.of("status",401,"code","AUTHENTICATION_FAILED","message","Autenticación inválida","errors",Map.of())));}
    }
    private static final class Session {
        final Data data=new Data();final PrivacyCanaries registry=new PrivacyCanaries();final PrivacySessionOracle oracle=new PrivacySessionOracle(data,EMAIL,VERIFY);
        final Binding binding=new Binding("20261030050000000-11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222","33333333-3333-4333-8333-333333333333","44444444-4444-4444-8444-444444444444","Q".repeat(43));
        long nanos,deadline=BUDGET;volatile boolean alive=true;int activities,clockReads;Runnable onActivity=()->{},onClock=()->{};
        final PrivacySessionBridge bridge;
        Session(){this(0,BUDGET,Map.of("email",EMAIL,"password",GOOD),BAD,VERIFY);}
        Session(long now,long deadline,Map<String,Object> account,String bad,String verification){this.nanos=now;this.deadline=deadline;
            bridge=new PrivacySessionBridge(binding,registry,account,bad,verification,"http://127.0.0.1:45567","http://127.0.0.1:45568",oracle,this::active,this::clock,deadline);}
        void active(){activities++;onActivity.run();if(!alive)throw new IllegalStateException("PRIVATE_STOP_"+VERIFY);}
        long clock(){clockReads++;onClock.run();return nanos;}
        Map<String,Object> base(){return new LinkedHashMap<>(Map.of("run",binding.run(),"resource",binding.resource(),"operation",binding.operation(),"session",binding.session(),"nonce",binding.nonce()));}
        JsonNode node(Object value){return JSON.valueToTree(value);}
        JsonNode auth(){return node(base());}
        Map<String,Object> register(int seq,String kind,String value,String phase){var m=base();m.putAll(Map.of("op","register-known","caseId","SESSION","phase",phase,"seq",seq,"kind",kind,"value",value));return m;}
        Map<String,Object> action(int seq){var m=base();m.putAll(Map.of("op","session","caseId","SESSION","source","USER","seq",seq,"action",ACTIONS.get(seq-1)));return m;}
        String body() throws Exception {var m=new LinkedHashMap<String,Object>();m.put("email",EMAIL);m.put("password",BAD);return JSON.writeValueAsString(m);}
        JsonNode frame(int index) throws Exception {return node(switch(index){
            case 0->register(1,"EMAIL",EMAIL,"INPUTS");case 1->register(2,"PASSWORD",GOOD,"INPUTS");case 2->register(3,"PASSWORD",BAD,"INPUTS");case 3->register(4,"BODY",body(),"INPUTS");
            case 4->action(1);case 5->register(5,"VERIFICATION",VERIFY,"TOKENS");case 6->register(6,"ACCESS",A1,"TOKENS");case 7->register(7,"REFRESH",R1,"TOKENS");case 8->action(2);
            case 9->register(8,"ACCESS",A2,"TOKENS");case 10->register(9,"REFRESH",R2,"TOKENS");case 11->action(3);case 12->action(4);default->throw new AssertionError("CLOSED_CONTROL_INDEX");});}
        void authenticate(){var ack=bridge.authenticate(auth());bridge.writeAck(new ByteArrayOutputStream(),ack);}
        Map<String,Object> send(JsonNode node){var ack=bridge.dispatch(node);bridge.writeAck(new ByteArrayOutputStream(),ack);return ack;}
        void prefix(int n) throws Exception {authenticate();for(int i=0;i<n;i++)send(frame(i));}
    }
    private static void sticky(Session s,Work work) throws Exception {reject(work);int calls=s.data.calls,activities=s.activities,clocks=s.clockReads;reject(()->s.bridge.dispatch(s.node(s.action(1))));reject(()->s.bridge.expectedEof(null));need(s.data.calls==calls&&s.activities==activities&&s.clockReads==clocks);}
    private static void swallow(Session s){boolean rejected=false;try{s.bridge.authenticate(s.auth());}catch(IllegalStateException failure){rejected="PRIVACY_SESSION_BRIDGE_REJECTED".equals(failure.getMessage())&&failure.getCause()==null;}need(rejected);}
    @Test void constructorIsClosedAndValidatesAssignedCredentialsWithoutEffects() throws Exception {
        reject(()->new Session(0,BUDGET,Map.of("email",EMAIL,"password",GOOD,"role","USER"),BAD,VERIFY));reject(()->new Session(0,BUDGET,Map.of("email",EMAIL,"password",GOOD),GOOD,VERIFY));
        for(String bad:List.of("short","x".repeat(51),"Bad-\npassword","Bad-\0password","\ud800".repeat(8)))reject(()->new Session(0,BUDGET,Map.of("email",EMAIL,"password",GOOD),bad,VERIFY));
        reject(()->new Session(0,BUDGET,Map.of("email","invalid","password",GOOD),BAD,VERIFY));reject(()->new Session(0,BUDGET,Map.of("email",EMAIL,"password",GOOD),BAD,"short"));
        for(boolean beforeAssignment:List.of(true,false)){
            var original=new Session();
            reject(()->new PrivacySessionBridge(original.binding,original.registry,Map.of("email",EMAIL,"password",GOOD),beforeAssignment?GOOD:BAD,VERIFY,
                    "http://127.0.0.1:45567","http://127.0.0.1:45568",original.oracle,original::active,original::clock,beforeAssignment?BUDGET:0));
            original.prefix(13);original.bridge.expectedEof(null); // A rejected constructor must not revoke an unrelated supplied Oracle.
        }
    }
    @Test void authAckHasExactSessionUserShapeAndAssignedFunctionalReferences(){
        var s=new Session();var ack=s.bridge.authenticate(s.auth());need(ack.keySet().equals(Set.of("schema","ok","caseId","source","account","invalidPassword","verification","apiOrigin"))
                &&ack.get("schema").equals(1)&&ack.get("ok").equals(true)&&ack.get("caseId").equals("SESSION")&&ack.get("source").equals("USER")&&ack.get("invalidPassword").equals(BAD)&&ack.get("verification").equals(VERIFY));
        s.bridge.writeAck(new ByteArrayOutputStream(),ack);need(s.data.calls==0);
    }
    @Test void authRejectsForeignBindingFieldsNonceTypesAndExtraSelector() throws Exception {
        for(String key:List.of("run","resource","operation","session","nonce")){var s=new Session();var m=s.base();m.put(key,"foreign");sticky(s,()->s.bridge.authenticate(s.node(m)));}
        var s=new Session();var m=s.base();m.put("op","session");sticky(s,()->s.bridge.authenticate(s.node(m)));
    }
    @Test void authIsOnceAndPendingOriginalAckMustFlushBeforeAnyDispatch() throws Exception {
        var s=new Session();s.bridge.authenticate(s.auth());sticky(s,()->s.bridge.dispatch(s.frame(0)));var t=new Session();t.authenticate();sticky(t,()->t.bridge.authenticate(t.auth()));
    }
    @Test void nominalThirteenDispatchesNineRegistrationsFourActionsEndOnlyAfterAllAcks() throws Exception {
        var s=new Session();s.prefix(13);s.bridge.expectedEof(null);need(s.data.advances==1&&s.data.aux.equals(List.of(R1,R2)));reject(()->s.bridge.expectedEof(null));
    }
    @Test void registrationAckIsOriginalSixCountShapeWithIndependentKindSequence() throws Exception {
        var s=new Session();s.authenticate();for(int i=0;i<4;i++){var ack=s.send(s.frame(i));need(ack.keySet().equals(Set.of("schema","ok","seq","kind","counts"))&&ack.get("seq").equals(i+1));
            var counts=(Map<?,?>)ack.get("counts");need(counts.keySet().equals(Set.of("EMAIL","PASSWORD","BODY","ACCESS","REFRESH","VERIFICATION")));}
    }
    @Test void bodyIsAssignedNegativeCandidateNotGoodLoginOrWrongOrderOrExtraJson() throws Exception {
        for(String body:List.of(JSON.writeValueAsString(Map.of("email",EMAIL,"password",GOOD)),"{\"password\":\""+BAD+"\",\"email\":\""+EMAIL+"\"}"," ")){
            var s=new Session();s.prefix(3);sticky(s,()->s.bridge.dispatch(s.node(s.register(4,"BODY",body,"INPUTS"))));}
    }
    private static final String[][] VECTORS={
        {"ñ@example.invalid","Bad-quote\"slash\\pwd","{\"email\":\"ñ@example.invalid\",\"password\":\"Bad-quote\\\"slash\\\\pwd\"}"},
        {"u@example.invalid","Bad-tab\tback\bform\fpwd","{\"email\":\"u@example.invalid\",\"password\":\"Bad-tab\\tback\\bform\\fpwd\"}"},
        {"emoji@example.invalid","Bad-😀-\u001f-pwd","{\"email\":\"emoji@example.invalid\",\"password\":\"Bad-😀-\\u001f-pwd\"}"}};
    @Test void threeBodyVectorsMatchNodeLiteralOrderUnicodeAndLowercaseControlEscapes(){
        for(String[] v:VECTORS){var s=new Session(0,BUDGET,Map.of("email",v[0],"password",GOOD),v[1],VERIFY);s.authenticate();
            s.send(s.node(s.register(1,"EMAIL",v[0],"INPUTS")));s.send(s.node(s.register(2,"PASSWORD",GOOD,"INPUTS")));s.send(s.node(s.register(3,"PASSWORD",v[1],"INPUTS")));
            var ack=s.send(s.node(s.register(4,"BODY",v[2],"INPUTS")));need(ack.get("kind").equals("BODY"));}
    }
    @Test void registrationRejectsWrongPhaseSequenceCaseKindFieldsAndSourceBinding() throws Exception {
        for(String key:List.of("phase","seq","caseId","kind","value","nonce")){var s=new Session();s.authenticate();var m=s.register(1,"EMAIL",EMAIL,"INPUTS");m.put(key,key.equals("seq")?2:"wrong");sticky(s,()->s.bridge.dispatch(s.node(m)));}
        var s=new Session();s.authenticate();var m=s.register(1,"EMAIL",EMAIL,"INPUTS");m.put("extra",true);sticky(s,()->s.bridge.dispatch(s.node(m)));
    }
    @Test void verificationMustEqualOriginalAuthAndFollowInputPhaseAck() throws Exception {
        var s=new Session();s.prefix(5);sticky(s,()->s.bridge.dispatch(s.node(s.register(5,"VERIFICATION","w".repeat(48),"TOKENS"))));
        var t=new Session();t.prefix(4);sticky(t,()->t.bridge.dispatch(t.node(t.register(5,"VERIFICATION",VERIFY,"TOKENS"))));
    }
    @Test void opaqueBadJwtOriginalsAreRegisteredAndAckedBeforeSemanticActionRejects() throws Exception {
        var s=new Session();s.prefix(6);var ack=s.send(s.node(s.register(6,"ACCESS","opaque-original-access","TOKENS")));need(ack.get("kind").equals("ACCESS"));
        s.send(s.node(s.register(7,"REFRESH","opaque-original-refresh","TOKENS")));sticky(s,()->s.bridge.dispatch(s.node(s.action(2))));need(s.data.advances==0);
    }
    @Test void duplicateRotationOriginalsGetProtocolCountsTwoBeforeNominalActionDenial() throws Exception {
        var s=new Session();s.prefix(9);s.send(s.node(s.register(8,"ACCESS",A1,"TOKENS")));var ack=s.send(s.node(s.register(9,"REFRESH",R1,"TOKENS")));
        need(((Map<?,?>)ack.get("counts")).get("ACCESS").equals(2)&&((Map<?,?>)ack.get("counts")).get("REFRESH").equals(2));sticky(s,()->s.bridge.dispatch(s.node(s.action(3))));need(s.data.aux.isEmpty());
    }
    @Test void actionFieldsOpCaseSourceSequenceAndArgumentsAreClosed() throws Exception {
        for(String key:List.of("op","caseId","source","seq","action","nonce")){var s=new Session();s.prefix(4);var m=s.action(1);m.put(key,key.equals("seq")?2:"wrong");sticky(s,()->s.bridge.dispatch(s.node(m)));}
        var s=new Session();s.prefix(4);var m=s.action(1);m.put("duration",7261);sticky(s,()->s.bridge.dispatch(s.node(m)));
    }
    @Test void incompleteRegistrationPrefixCannotAdvanceOrCallOracleAux() throws Exception {
        for(int count:List.of(0,3,6,7,9,10)){var s=new Session();s.prefix(count);sticky(s,()->s.bridge.dispatch(s.node(s.action(count<4?1:count<9?2:3))));need(s.data.aux.isEmpty());}
    }
    @Test void expectedEofRejectsEveryEarlyCheckpointNonNullAndPostEofReplay() throws Exception {
        for(int n=0;n<13;n++){var s=new Session();s.prefix(n);sticky(s,()->s.bridge.expectedEof(null));}
        var s=new Session();s.prefix(13);sticky(s,()->s.bridge.expectedEof(s.node(Map.of())));
        var t=new Session();t.prefix(13);t.bridge.expectedEof(null);reject(()->t.bridge.dispatch(t.frame(12)));
    }
    @Test void ackCloneWrongObjectOrUnflushedAckNeverOpensNextTurn() throws Exception {
        var s=new Session();var ack=s.bridge.authenticate(s.auth());sticky(s,()->s.bridge.writeAck(new ByteArrayOutputStream(),new LinkedHashMap<>(ack)));
        var t=new Session();t.authenticate();var a=t.bridge.dispatch(t.frame(0));sticky(t,()->t.bridge.dispatch(t.frame(1)));reject(()->t.bridge.writeAck(new ByteArrayOutputStream(),a));
    }
    @Test void originalAckFrameIsActuallyWrittenAndFlushedNotReplacedByMetadata() throws Exception {
        var s=new Session();var ack=s.bridge.authenticate(s.auth());var output=new ByteArrayOutputStream();s.bridge.writeAck(output,ack);var input=new DataInputStream(new ByteArrayInputStream(output.toByteArray()));
        int length=input.readInt();need(length>0&&length<=4096&&JSON.readTree(input.readNBytes(length)).equals(JSON.valueToTree(ack))&&input.read()==-1);
    }
    @Test void writeFailureKeepsRegisteredOriginalAndDeniesRetryWithoutRollback() throws Exception {
        var s=new Session();s.authenticate();var ack=s.bridge.dispatch(s.frame(0));var output=new ByteArrayOutputStream();
        sticky(s,()->s.bridge.writeAck(new OutputStream(){int bytes;public void write(int b)throws IOException{if(++bytes==2)throw new IOException(EMAIL+VERIFY);output.write(b);}},ack));
        need(output.size()==1&&ack.get("kind").equals("EMAIL"));reject(()->s.bridge.writeAck(new ByteArrayOutputStream(),ack));
    }
    @Test void flushFailureDoesNotClearPendingOriginalOrAcceptNextDispatch() throws Exception {
        var s=new Session();s.authenticate();var ack=s.bridge.dispatch(s.frame(0));int[] flushes={0};
        sticky(s,()->s.bridge.writeAck(new OutputStream(){public void write(int b){}public void flush()throws IOException{flushes[0]++;throw new IOException(VERIFY);}},ack));need(flushes[0]==1);
    }
    @Test void stopAfterFirstUnderlyingBytePreventsEveryFollowingWriteAndFlush() throws Exception {
        var s=new Session();var ack=s.bridge.authenticate(s.auth());int[] bytes={0},flushes={0};
        sticky(s,()->s.bridge.writeAck(new OutputStream(){public void write(int b){bytes[0]++;s.alive=false;}public void flush(){flushes[0]++;}},ack));need(bytes[0]==1&&flushes[0]==0);
    }
    @Test void deadlineExpiryAfterUnderlyingBytePreventsNewOutputOrOracleIo() throws Exception {
        var s=new Session();var ack=s.bridge.authenticate(s.auth());int[] bytes={0};sticky(s,()->s.bridge.writeAck(new OutputStream(){public void write(int b){bytes[0]++;s.nanos=BUDGET;}},ack));need(bytes[0]==1&&s.data.calls==0);
    }
    @Test void swallowedActivityReentryFailsBeforeFurtherClockReadsOrOutput() throws Exception {
        var s=new Session();int[] at={-1};s.onActivity=()->{at[0]=s.clockReads;swallow(s);};sticky(s,()->s.bridge.authenticate(s.auth()));need(s.clockReads==at[0]&&s.data.calls==0);
        var t=new Session();var ack=t.bridge.authenticate(t.auth());int[] bytes={0};sticky(t,()->t.bridge.writeAck(new OutputStream(){public void write(int b){bytes[0]++;swallow(t);}},ack));need(bytes[0]==1);
    }
    @Test void swallowedClockSupplierReentryCannotReachActivityOrWrite() throws Exception {
        var s=new Session();int before=s.activities;s.onClock=()->swallow(s);sticky(s,()->s.bridge.authenticate(s.auth()));need(s.activities==before&&s.data.calls==0);
    }
    @Test void oracleSemanticFailureRemainsTerminalAndNeverProducesSuccessAck() throws Exception {
        var s=new Session();s.prefix(4);s.data.state="USER:0:1";sticky(s,()->s.bridge.dispatch(s.node(s.action(1))));need(s.data.advances==0&&s.data.aux.isEmpty());
    }
    @Test void nativeActivityClockAndOutputErrorsNeverExposeOriginalMessagesOrCauses() throws Exception {
        var s=new Session();s.onActivity=()->{throw new IllegalStateException(EMAIL+VERIFY);};sticky(s,()->s.bridge.authenticate(s.auth()));
        var t=new Session();t.onClock=()->{throw new IllegalArgumentException(VERIFY);};sticky(t,()->t.bridge.authenticate(t.auth()));
    }
    @Test void frameTypesUnicodeAndOversizeAreRejectedBeforeRegistrationEffects() throws Exception {
        for(Object value:List.of("text",List.of(1),Map.of("extra","x".repeat(4096)))){var s=new Session();s.authenticate();sticky(s,()->s.bridge.dispatch(s.node(value)));need(s.data.calls==0);}
        var t=new Session();t.prefix(6);sticky(t,()->t.bridge.dispatch(t.node(t.register(6,"ACCESS","😀".repeat(1000),"TOKENS"))));
        var u=new Session();u.authenticate();sticky(u,()->u.bridge.dispatch(u.node(u.register(1,"EMAIL","\ud800".repeat(8),"INPUTS"))));
    }
    @Test void nanoTimeNegativeOriginAndLegitimateWrapUseOneBoundedRemainingBudget() throws Exception {
        for(long now:new long[]{-500,Long.MAX_VALUE-100}){var s=new Session(now,now+BUDGET,Map.of("email",EMAIL,"password",GOOD),BAD,VERIFY);s.prefix(13);s.bridge.expectedEof(null);}
        for(long remaining:new long[]{0,-1,BUDGET+1})reject(()->new Session(0,remaining,Map.of("email",EMAIL,"password",GOOD),BAD,VERIFY));
    }
    @Test void stopBeforeActionDoesNotAdvanceClockOrEmitAux() throws Exception {
        var s=new Session();s.prefix(8);s.alive=false;sticky(s,()->s.bridge.dispatch(s.node(s.action(2))));need(s.data.advances==0&&s.data.aux.isEmpty());
    }
    @Test void sourceFixedFactoryRemainsUncalledAndNoReadersOrClosersAreMinted() throws Exception {
        reject(()->PrivacySessionBridge.forFixture(null,null,"http://127.0.0.1:12345",0));
        need(Arrays.stream(PrivacySessionBridge.class.getDeclaredMethods()).noneMatch(m->Set.of("read","close","seal","evaluate","status").contains(m.getName())));
    }
    @Test void swallowedBridgeReentryInsideOriginalOracleMustStopItsFollowingDataIo() throws Exception {
        var s=new Session();s.prefix(8);int[] at={-1};s.data.after=()->{if("access".equals(s.data.last)&&at[0]<0){at[0]=s.data.calls;swallow(s);}};
        reject(()->s.bridge.dispatch(s.node(s.action(2))));
        // Acceptance requirement retained unchanged: revocation must cut the next Oracle IO.
        need(at[0]>0&&s.data.calls==at[0]&&s.data.advances==0&&s.data.aux.isEmpty());
    }
    @Test void originalBlockedWriteIsAwaitedUntilItSettlesThenNoFurtherOutputStarts() throws Exception {
        var s=new Session();var ack=s.bridge.authenticate(s.auth());var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var done=new CountDownLatch(1);int[] bytes={0};boolean[] rejected={false};
        Thread thread=new Thread(()->{try{s.bridge.writeAck(new OutputStream(){public void write(int b)throws IOException{bytes[0]++;entered.countDown();try{if(!release.await(5,TimeUnit.SECONDS))throw new IOException("FAKE_WAIT_TIMEOUT");}catch(InterruptedException failure){Thread.currentThread().interrupt();throw new IOException("FAKE_INTERRUPTED");}}},ack);}catch(IllegalStateException failure){rejected[0]="PRIVACY_SESSION_BRIDGE_REJECTED".equals(failure.getMessage());}finally{done.countDown();}},"session-bridge-fake-output");
        thread.start();try{need(entered.await(5,TimeUnit.SECONDS));s.alive=false;need(done.getCount()==1);release.countDown();thread.join(5000);need(!thread.isAlive()&&done.getCount()==0&&rejected[0]&&bytes[0]==1);}finally{release.countDown();thread.join(5000);need(!thread.isAlive());}
    }
    private static final List<String> METHODS=List.of(
        "constructorIsClosedAndValidatesAssignedCredentialsWithoutEffects","authAckHasExactSessionUserShapeAndAssignedFunctionalReferences",
        "authRejectsForeignBindingFieldsNonceTypesAndExtraSelector","authIsOnceAndPendingOriginalAckMustFlushBeforeAnyDispatch",
        "nominalThirteenDispatchesNineRegistrationsFourActionsEndOnlyAfterAllAcks","registrationAckIsOriginalSixCountShapeWithIndependentKindSequence",
        "bodyIsAssignedNegativeCandidateNotGoodLoginOrWrongOrderOrExtraJson","threeBodyVectorsMatchNodeLiteralOrderUnicodeAndLowercaseControlEscapes",
        "registrationRejectsWrongPhaseSequenceCaseKindFieldsAndSourceBinding","verificationMustEqualOriginalAuthAndFollowInputPhaseAck",
        "opaqueBadJwtOriginalsAreRegisteredAndAckedBeforeSemanticActionRejects","duplicateRotationOriginalsGetProtocolCountsTwoBeforeNominalActionDenial",
        "actionFieldsOpCaseSourceSequenceAndArgumentsAreClosed","incompleteRegistrationPrefixCannotAdvanceOrCallOracleAux",
        "expectedEofRejectsEveryEarlyCheckpointNonNullAndPostEofReplay","ackCloneWrongObjectOrUnflushedAckNeverOpensNextTurn",
        "originalAckFrameIsActuallyWrittenAndFlushedNotReplacedByMetadata","writeFailureKeepsRegisteredOriginalAndDeniesRetryWithoutRollback",
        "flushFailureDoesNotClearPendingOriginalOrAcceptNextDispatch","stopAfterFirstUnderlyingBytePreventsEveryFollowingWriteAndFlush",
        "deadlineExpiryAfterUnderlyingBytePreventsNewOutputOrOracleIo","swallowedActivityReentryFailsBeforeFurtherClockReadsOrOutput",
        "swallowedClockSupplierReentryCannotReachActivityOrWrite","oracleSemanticFailureRemainsTerminalAndNeverProducesSuccessAck",
        "nativeActivityClockAndOutputErrorsNeverExposeOriginalMessagesOrCauses","frameTypesUnicodeAndOversizeAreRejectedBeforeRegistrationEffects",
        "nanoTimeNegativeOriginAndLegitimateWrapUseOneBoundedRemainingBudget","stopBeforeActionDoesNotAdvanceClockOrEmitAux",
        "sourceFixedFactoryRemainsUncalledAndNoReadersOrClosersAreMinted","swallowedBridgeReentryInsideOriginalOracleMustStopItsFollowingDataIo",
        "originalBlockedWriteIsAwaitedUntilItSettlesThenNoFurtherOutputStarts");
    /** Existing JUnit boundary, exact MethodSource identities; no raw Throwable/XML/native report escapes. */
    public static void main(String[] args){
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false,identities=false,privateCode=false;
        var results=new LinkedHashMap<String,String>();var seen=new HashSet<String>();boolean[] unique={true};
        try{capture.installSystemStreams();need(args.length==0);var own=PrivacySessionBridgeTest.class.getProtectionDomain().getCodeSource().getLocation();
            privateCode=own.equals(PrivacySessionBridge.class.getProtectionDomain().getCodeSource().getLocation())&&own.equals(PrivacySessionOracle.class.getProtectionDomain().getCodeSource().getLocation());need(privateCode);
            var actual=Arrays.stream(PrivacySessionBridgeTest.class.getDeclaredMethods()).filter(m->m.isAnnotationPresent(Test.class)).map(Method::getName).toList();need(actual.size()==METHODS.size()&&Set.copyOf(actual).equals(Set.copyOf(METHODS)));
            var tracker=new LauncherSessionListener(){public void launcherSessionOpened(LauncherSession session){session.getLauncher().registerTestExecutionListeners(new TestExecutionListener(){
                public void executionFinished(TestIdentifier id,TestExecutionResult result){if(!id.isTest())return;
                    if(!(id.getSource().orElse(null) instanceof MethodSource source)||!source.getClassName().equals(PrivacySessionBridgeTest.class.getName())||!METHODS.contains(source.getMethodName())||!seen.add(source.getMethodName())){unique[0]=false;return;}
                    results.put(source.getMethodName(),result.getStatus()==TestExecutionResult.Status.SUCCESSFUL?"PASS":"FAIL");}
            });}};
            outcome=PrivacyTestLauncher.execute(PrivacySessionBridgeTest.class,METHODS,tracker);identities=outcome.complete()&&unique[0]&&seen.equals(Set.copyOf(METHODS))&&results.size()==METHODS.size();
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=privateCode&&identities&&safe&&!outcome.rejected()&&!outcome.secondaryFailure();
        for(String name:METHODS)output.println("SESSION_BRIDGE_CASE name="+name+" status="+results.getOrDefault(name,"MISSING"));
        output.println("SESSION_BRIDGE_PURE tests="+outcome.tests()+" expected="+METHODS.size()+" failed="+outcome.failed()+" skipped="+outcome.skipped()+" complete="+outcome.complete()+" captureSafe="+safe+" privateCode="+privateCode+" identities="+identities+" passed="+passed);if(!passed)System.exit(1);
    }
}
