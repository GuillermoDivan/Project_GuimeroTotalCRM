package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Security.JwtService;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.lang.reflect.Method;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.UnaryOperator;
import org.junit.jupiter.api.Test;
import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.engine.support.descriptor.MethodSource;
import org.junit.platform.launcher.LauncherSession;
import org.junit.platform.launcher.LauncherSessionListener;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestIdentifier;
import org.springframework.security.oauth2.jwt.JwtValidationException;

import static com.Guimero.GestionTotal.PrivacySessionOracle.ACCESS_TTL;
import static com.Guimero.GestionTotal.PrivacySessionOracle.REFRESH_TTL;

/** Oracle/retention are genuine; Data/HTTP/SQL/SMTP/claims/Clock adapters are explicit FAKE, no app or network. */
class PrivacySessionOracleTest {
    private static final String USER="b".repeat(32),TOKEN="c".repeat(32),OTHER="d".repeat(32),EMAIL="session-oracle@example.invalid",VERIFY="v".repeat(48);
    private static final String A1="original-session-access-one",R1="original-session-refresh-one",A2="original-session-access-two",R2="original-session-refresh-two";
    private static final String VERSION="2026-10-30T11:00";
    private static final List<String> TABLES=List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto");
    private static void need(boolean value){if(!value)throw new AssertionError("SESSION_ORACLE_CONTROL_FAILED");}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    private static void reject(Work work) throws Exception {boolean rejected=false;try{work.run();}catch(IllegalStateException failure){rejected="PRIVACY_SESSION_ORACLE_REJECTED".equals(failure.getMessage())&&failure.getCause()==null&&failure.getSuppressed().length==0;}need(rejected);}
    private static List<String> row(String... values){return new ArrayList<>(Arrays.asList(values));}
    private static String uuid(String hex){return hex.substring(0,8)+"-"+hex.substring(8,12)+"-"+hex.substring(12,16)+"-"+hex.substring(16,20)+"-"+hex.substring(20);}
    private static final class FakeClock extends Clock {
        Instant now=Instant.parse("2026-10-30T12:00:00Z");
        Runnable onInstant=()->{};int reads;
        public ZoneId getZone(){return ZoneOffset.UTC;}public Clock withZone(ZoneId zone){return this;}public Instant instant(){reads++;onInstant.run();return now;}
    }
    private static final class FakeData implements PrivacySessionOracle.Data {
        final FakeClock clock=new FakeClock();Clock tokenClock=clock;
        final Map<String,Map<String,List<String>>> graph=new LinkedHashMap<>();
        final LoopbackSmtpFixture.Attempt original=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,"To: session-oracle@example.invalid\n\nprivate-confirmation-MIME");
        LoopbackSmtpFixture.Observation smtp=new LoopbackSmtpFixture.Observation(1,original,original,0,false,false,false,false);
        boolean alive=true,hashValid=true,accessFailure,refreshFailure,expired=true;long accessTtl=ACCESS_TTL,refreshTtl=REFRESH_TTL,advanceSeconds=7261;
        String state="USER:1:1",userId=USER,tokenId=TOKEN,consumed="1",pending="0",lastCall;int calls,activeCalls,advances,expiryChecks;
        Runnable after=()->{},onActive=()->{};UnaryOperator<PrivacySessionOracle.Token> accessEdit=t->t,refreshEdit=t->t;
        final List<String> aux=new ArrayList<>();PrivacySessionOracle.Rejection denial;
        FakeData(){for(String t:TABLES)graph.put(t,new LinkedHashMap<>());
            graph.get("usuarios").put(USER,row("1","1","2026-10-30 10:00:00","2026-10-30 11:00:00",USER,EMAIL,"Usuario","Prueba","fixture-user","private-password-hash","USER"));
            graph.get("email_verification_tokens").put(TOKEN,row("2026-10-30 10:01:00","2026-10-30 10:00:00","2026-10-31 10:00:00",TOKEN,USER,"private-consumed-hash"));
            for(String t:TABLES)if(!Set.of("usuarios","email_verification_tokens").contains(t))graph.get(t).put(OTHER,row("retained",null,"00ff"));
            denial=new PrivacySessionOracle.Rejection(401,BusinessBrowserProtocol.JSON.valueToTree(Map.of("status",401,"code","AUTHENTICATION_FAILED","message","Autenticación inválida","errors",Map.of())));
        }
        private void touch(String name){calls++;lastCall=name;after.run();}
        public void active(){activeCalls++;onActive.run();if(!alive)throw new IllegalStateException("PRIVATE_STOP_"+VERIFY);}
        public String userState(){touch("state");return state;}public String userId(){touch("userId");return userId;}public String tokenId(){touch("tokenId");return tokenId;}
        public String tokenCount(boolean isConsumed){touch("tokenCount");return isConsumed?consumed:pending;}
        public void verificationConsumed(String value){touch("hash");if(!hashValid||!VERIFY.equals(value))throw new IllegalStateException("PRIVATE_HASH_"+VERIFY);}
        public Map<String,Map<String,List<String>>> graph(){touch("graph");return graph;}
        public LoopbackSmtpFixture.Observation mailObservation(){touch("smtp");return smtp;}public void noPendingMail(){touch("noMail");}
        public Clock clock(){touch("clock");return clock;}public Clock tokenClock(){touch("tokenClock");return tokenClock;}
        public long accessTtlMillis(){touch("accessTtl");return accessTtl;}public long refreshTtlMillis(){touch("refreshTtl");return refreshTtl;}
        private PrivacySessionOracle.Token token(boolean second,boolean refresh){var issued=Instant.parse("2026-10-30T12:00:00Z").plusSeconds(second?7261:0);
            return new PrivacySessionOracle.Token(uuid((second?(refresh?"4":"3"):(refresh?"2":"1")).repeat(32)),EMAIL,uuid(USER),"USER",VERSION,refresh?"refresh":"access",issued,issued.plusMillis(refresh?REFRESH_TTL:ACCESS_TTL));}
        public PrivacySessionOracle.Token access(String value){touch("access");if(accessFailure||!Set.of(A1,A2).contains(value))throw new IllegalStateException("PRIVATE_JWT_"+value);return accessEdit.apply(token(A2.equals(value),false));}
        public PrivacySessionOracle.Token refresh(String value){touch("refresh");if(refreshFailure||!Set.of(R1,R2).contains(value))throw new IllegalStateException("PRIVATE_JWT_"+value);return refreshEdit.apply(token(R2.equals(value),true));}
        public void expiredAccess(String value){touch("expired");expiryChecks++;if(!expired||!A1.equals(value))throw new IllegalStateException("PRIVATE_NOT_EXPIRED_"+value);}
        public void advanceAccessExpiry(){touch("advance");advances++;clock.now=clock.now.plusSeconds(advanceSeconds);}
        public PrivacySessionOracle.Rejection rejectRefresh(String original){touch("http");aux.add(original);return denial;}
    }
    private static final class Session {
        final FakeData data=new FakeData();final PrivacySessionOracle oracle=new PrivacySessionOracle(data,EMAIL,VERIFY);
        void inputs(){oracle.inputsComplete();}
        void first(){inputs();oracle.rememberAuth(PrivacyCanaries.Kind.ACCESS,A1);oracle.rememberAuth(PrivacyCanaries.Kind.REFRESH,R1);}
        void advanced(){first();oracle.advanceAccessExpiry();}
        void rotated(){advanced();oracle.rememberAuth(PrivacyCanaries.Kind.ACCESS,A2);oracle.rememberAuth(PrivacyCanaries.Kind.REFRESH,R2);}
        void old(){rotated();oracle.oldRefreshRejectedUnchanged();}
    }
    private static PrivacySessionOracle.Token change(PrivacySessionOracle.Token t,String field){return new PrivacySessionOracle.Token(field.equals("id")?"bad":t.id(),field.equals("subject")?"other@example.invalid":t.subject(),field.equals("userId")?uuid(OTHER):t.userId(),field.equals("role")?"ADMIN":t.role(),field.equals("version")?"other":t.version(),field.equals("type")?"other":t.type(),field.equals("issued")?t.issued().minusSeconds(1):t.issued(),field.equals("expires")?t.expires().minusSeconds(1):t.expires());}
    @Test void nominalFourHooksUseOnlyOneFixedClockAdvanceAndTwoExactOriginalAuxRefreshes(){
        var s=new Session();s.old();s.oracle.logoutRefreshRejectedUnchanged();need(s.data.advances==1&&s.data.expiryChecks==1&&s.data.aux.equals(List.of(R1,R2))&&s.data.clock.instant().equals(Instant.parse("2026-10-30T14:01:01Z")));
    }
    @Test void opaqueAndDuplicateOriginalStringsAreRetainedUntilNominalValidationNotPrefiltered() throws Exception {
        var s=new Session();s.inputs();s.oracle.rememberAuth(PrivacyCanaries.Kind.ACCESS,"opaque-original-private");s.oracle.rememberAuth(PrivacyCanaries.Kind.REFRESH,"opaque-original-private");int calls=s.data.calls;
        need(calls>0);reject(s.oracle::advanceAccessExpiry);need(s.data.advances==0);
        var r=new Session();r.advanced();r.oracle.rememberAuth(PrivacyCanaries.Kind.ACCESS,A1);r.oracle.rememberAuth(PrivacyCanaries.Kind.REFRESH,R1);reject(r.oracle::oldRefreshRejectedUnchanged);need(r.data.aux.isEmpty());
    }
    @Test void authRetentionIsClosedOrderedAndInvalidValuesCannotBeUsedAsSourceAuthority() throws Exception {
        var s=new Session();reject(()->s.oracle.rememberAuth(PrivacyCanaries.Kind.ACCESS,A1));
        for(var kind:List.of(PrivacyCanaries.Kind.PASSWORD,PrivacyCanaries.Kind.BODY,PrivacyCanaries.Kind.REFRESH)){var t=new Session();t.inputs();reject(()->t.oracle.rememberAuth(kind,A1));}
        for(String value:List.of("short","\ud800".repeat(8),"😀".repeat(1100))){var t=new Session();t.inputs();reject(()->t.oracle.rememberAuth(PrivacyCanaries.Kind.ACCESS,value));}
        var t=new Session();t.inputs();t.oracle.rememberAuth(PrivacyCanaries.Kind.ACCESS,"x".repeat(4096)); // Value bound only; complete frame is future Bridge responsibility.
    }
    @Test void partialPairAndUnexpectedFifthAuthNeverAdvanceOrCallAux() throws Exception {
        var s=new Session();s.inputs();s.oracle.rememberAuth(PrivacyCanaries.Kind.ACCESS,A1);reject(s.oracle::advanceAccessExpiry);need(s.data.advances==0);
        var r=new Session();r.rotated();reject(()->r.oracle.rememberAuth(PrivacyCanaries.Kind.ACCESS,A2));need(r.data.aux.isEmpty());
    }
    @Test void baselineRequiresSingleConfirmedEnabledUserAndExactIds() throws Exception {
        for(String state:List.of("ABSENT","MULTIPLE","ADMIN:1:1","USER:0:1","USER:1:0")){var s=new Session();s.data.state=state;reject(s.oracle::inputsComplete);}
        var s=new Session();s.data.userId="bad";reject(s.oracle::inputsComplete);var r=new Session();r.data.tokenId=OTHER;reject(r.oracle::inputsComplete);
    }
    @Test void baselineRequiresConsumedAssignedVerificationAndNoPendingToken() throws Exception {
        for(String failure:List.of("hash","consumed","pending")){var s=new Session();switch(failure){case "hash"->s.data.hashValid=false;case "consumed"->s.data.consumed="0";case "pending"->s.data.pending="1";}reject(s.oracle::inputsComplete);}
        var s=new Session();s.data.graph.get("email_verification_tokens").get(TOKEN).set(0,null);reject(s.oracle::inputsComplete);
    }
    @Test void graphShapeIdsMissingTablesNullRowsAndMoreThanTwentyRowsAreRejected() throws Exception {
        for(String failure:List.of("missing","id","null","limit")){var s=new Session();switch(failure){case "missing"->s.data.graph.remove("tareas");case "id"->s.data.graph.get("tareas").put("bad",row("value"));case "null"->s.data.graph.get("tareas").put(TOKEN,null);case "limit"->{for(int i=0;i<21;i++)s.data.graph.get("tareas").put("%032x".formatted(i),row("value"));}}reject(s.oracle::inputsComplete);}
    }
    @Test void snapshotsAreCopiedAndAliasMutationCannotRebaseTheOriginalUserOrOtherRows() throws Exception {
        var s=new Session();s.first();s.data.graph.get("usuarios").get(USER).set(9,"new-private-hash");reject(s.oracle::advanceAccessExpiry);
        var r=new Session();r.rotated();r.data.graph.get("tareas").get(OTHER).set(1,"was-null");reject(r.oracle::oldRefreshRejectedUnchanged);
    }
    @Test void allSixTableNetMutationsAreRejectedBeforeEachBusinessHook() throws Exception {
        for(String table:TABLES)for(int stage:List.of(1,2,3)){var s=new Session();if(stage==1)s.first();else if(stage==2)s.rotated();else s.old();s.data.graph.get(table).put("e".repeat(32),row("extra"));reject(()->run(s,stage));}
    }
    private static void run(Session s,int stage){switch(stage){case 0->s.oracle.inputsComplete();case 1->s.oracle.advanceAccessExpiry();case 2->s.oracle.oldRefreshRejectedUnchanged();case 3->s.oracle.logoutRefreshRejectedUnchanged();default->throw new AssertionError("CLOSED_STAGE");}}
    @Test void smtpMustBeHealthyConsumedAndPreserveExactOriginalAttemptIdentity() throws Exception {
        for(String failure:List.of("queue","failed","closed","data","frame","clone")){var s=new Session();s.first();var m=s.data.smtp;var clone=new LoopbackSmtpFixture.Attempt(m.last().status(),m.last().payload());
            s.data.smtp=new LoopbackSmtpFixture.Observation(1,failure.equals("clone")?clone:m.last(),failure.equals("clone")?clone:m.consumed(),failure.equals("queue")?1:0,failure.equals("failed"),failure.equals("closed"),failure.equals("data"),failure.equals("frame"));reject(s.oracle::advanceAccessExpiry);}
    }
    @Test void smtpChangesDuringGraphReadCannotPassBracketedSnapshot() throws Exception {
        var s=new Session();s.first();s.data.after=()->{if("graph".equals(s.data.lastCall)){var m=s.data.smtp;s.data.smtp=new LoopbackSmtpFixture.Observation(2,m.last(),m.consumed(),0,false,false,false,false);}};reject(s.oracle::advanceAccessExpiry);
    }
    @Test void exactClockIdentityAndEffectiveTtlsAreCheckedAgainBeforeActions() throws Exception {
        for(String failure:List.of("clock","access","refresh")){var s=new Session();s.first();switch(failure){case "clock"->s.data.tokenClock=new FakeClock();case "access"->s.data.accessTtl=1;case "refresh"->s.data.refreshTtl=1;}reject(s.oracle::advanceAccessExpiry);need(s.data.advances==0);}
    }
    @Test void firstPairClaimsBindUuidTypeSubjectUserRoleVersionAndIssuedLifetime() throws Exception {
        for(String field:List.of("id","subject","userId","role","version","type","issued","expires"))for(boolean refresh:List.of(false,true)){var s=new Session();s.first();if(refresh)s.data.refreshEdit=t->change(t,field);else s.data.accessEdit=t->change(t,field);reject(s.oracle::advanceAccessExpiry);need(s.data.advances==0);}
    }
    @Test void nullOrAlreadyExpiredClaimsCannotExplainSuccessfulExpiryPreparation() throws Exception {
        var s=new Session();s.first();s.data.accessEdit=t->null;reject(s.oracle::advanceAccessExpiry);
        var r=new Session();r.first();r.data.clock.now=r.data.clock.now.plus(Duration.ofDays(3));reject(r.oracle::advanceAccessExpiry);need(r.data.advances==0);
    }
    @Test void invalidSignatureOrParserFailureIsSanitizedOnlyAtNominalAction() throws Exception {
        for(boolean refresh:List.of(false,true)){var s=new Session();s.first();if(refresh)s.data.refreshFailure=true;else s.data.accessFailure=true;reject(s.oracle::advanceAccessExpiry);need(s.data.advances==0);}
    }
    @Test void clockAdvanceMustBeExactlyTwoHoursSixtyOneSecondsOnceAndOrderCannotBeReplayed() throws Exception {
        for(long seconds:new long[]{0,7200,7260,7262}){var s=new Session();s.first();s.data.advanceSeconds=seconds;reject(s.oracle::advanceAccessExpiry);need(s.data.advances==1);reject(s.oracle::advanceAccessExpiry);need(s.data.advances==1);}
        var s=new Session();s.advanced();reject(s.oracle::advanceAccessExpiry);var r=new Session();reject(r.oracle::oldRefreshRejectedUnchanged);
    }
    @Test void suppliedDecoderMustRejectOriginalAccessAfterAdvanceWhileOldRefreshRemainsValid() throws Exception {
        var s=new Session();s.first();s.data.expired=false;reject(s.oracle::advanceAccessExpiry);need(s.data.expiryChecks==1&&s.data.aux.isEmpty());
    }
    @Test void refreshExpiryAfterAdvanceOrChangedSignedClaimsAreNotAcceptedAsConsumedReplay() throws Exception {
        var s=new Session();s.first();s.data.after=()->{if("advance".equals(s.data.lastCall))s.data.refreshFailure=true;};reject(s.oracle::advanceAccessExpiry);need(s.data.aux.isEmpty());
    }
    @Test void rotatedOriginalValuesAndJtisMustDifferButAreRetainedBeforeValidation() throws Exception {
        var s=new Session();s.advanced();s.oracle.rememberAuth(PrivacyCanaries.Kind.ACCESS,A1);s.oracle.rememberAuth(PrivacyCanaries.Kind.REFRESH,R1);reject(s.oracle::oldRefreshRejectedUnchanged);
        var r=new Session();r.rotated();r.data.refreshEdit=t->new PrivacySessionOracle.Token(uuid("2".repeat(32)),t.subject(),t.userId(),t.role(),t.version(),t.type(),t.issued(),t.expires());reject(r.oracle::oldRefreshRejectedUnchanged);need(r.data.aux.isEmpty());
    }
    @Test void rotatedClaimsMustMatchAdvancedClockAndStableOriginalUser() throws Exception {
        for(String field:List.of("subject","userId","version","type","issued","expires")){var s=new Session();s.rotated();s.data.accessEdit=t->change(t,field);reject(s.oracle::oldRefreshRejectedUnchanged);need(s.data.aux.isEmpty());}
    }
    @Test void auxResponseRequiresActualStatusAndExactAuthenticationEnvelope() throws Exception {
        for(String failure:List.of("status","bodyStatus","code","message","errors","extra")){var s=new Session();s.rotated();var b=s.data.denial.body().deepCopy();switch(failure){case "bodyStatus"->((ObjectNode)b).put("status",200);case "code"->((ObjectNode)b).put("code","OTHER");case "message"->((ObjectNode)b).put("message","other");case "errors"->((ObjectNode)b).putObject("errors").put("email","bad");case "extra"->((ObjectNode)b).put("extra",true);default->{}}
            s.data.denial=new PrivacySessionOracle.Rejection(failure.equals("status")?200:401,b);reject(s.oracle::oldRefreshRejectedUnchanged);}
    }
    @Test void twoAuxHooksUseExactlyOldThenRotatedOriginalAndDoNotObserveUiLogoutThemselves() throws Exception {
        var s=new Session();s.old();need(s.data.aux.equals(List.of(R1)));s.oracle.logoutRefreshRejectedUnchanged();need(s.data.aux.equals(List.of(R1,R2)));
        reject(s.oracle::logoutRefreshRejectedUnchanged);need(s.data.aux.size()==2);
    }
    @Test void auxCannotMutateClockUserSqlSmtpOrExpireTheOriginalWithoutDetection() throws Exception {
        for(String failure:List.of("clock","user","smtp","expire")){var s=new Session();s.rotated();s.data.after=()->{if("http".equals(s.data.lastCall))switch(failure){case "clock"->s.data.clock.now=s.data.clock.now.plusSeconds(1);case "user"->s.data.state="USER:0:1";case "smtp"->{var m=s.data.smtp;s.data.smtp=new LoopbackSmtpFixture.Observation(2,m.last(),m.consumed(),0,false,false,false,false);}case "expire"->s.data.refreshFailure=true;}};reject(s.oracle::oldRefreshRejectedUnchanged);need(s.data.aux.size()<=1);}
    }
    @Test void everyIoPostGateStopAndNativeFailureAreStickyAndBusyCallbacksCannotResume() throws Exception {
        for(int stage:List.of(0,1,2,3)){var nominal=new Session();reach(nominal,stage);int before=nominal.data.calls;run(nominal,stage);int count=nominal.data.calls-before;
            for(int index=1;index<=count;index++){var s=new Session();reach(s,stage);int target=s.data.calls+index;s.data.after=()->{if(s.data.calls==target)s.data.alive=false;};reject(()->run(s,stage));need(s.data.calls==target);s.data.alive=true;s.data.after=()->{};reject(()->run(s,stage));need(s.data.calls==target);}}
        var s=new Session();s.first();s.data.after=()->{throw new IllegalStateException(EMAIL+VERIFY);};reject(s.oracle::advanceAccessExpiry);
        var r=new Session();r.data.after=()->{try{r.oracle.inputsComplete();}catch(IllegalStateException ignored){}};reject(r.oracle::inputsComplete);
    }
    private static void reach(Session s,int stage){if(stage==1)s.first();else if(stage==2)s.rotated();else if(stage==3)s.old();}
    @Test void realJwtCodecWithRamClockConfirmsExistingSkewAndRefreshLifetimeWithoutSpringOrUi(){
        var clock=new FakeClock();var jwt=new JwtService("01234567890123456789012345678901",ACCESS_TTL,REFRESH_TTL,clock);var user=new User();user.setId(UUID.fromString(uuid(USER)));user.setEmail(EMAIL);user.setRole(RoleEnum.USER);user.setUpdatedAt(LocalDateTime.parse(VERSION));
        var issued=jwt.issueTokens(user);var decoder=new SecurityConfig().jwtDecoder(jwt);need(decoder.decode(issued.access()).getSubject().equals(EMAIL));clock.now=clock.now.plusSeconds(7261);
        boolean expired=false;try{decoder.decode(issued.access());}catch(JwtValidationException expected){expired=true;}need(expired&&jwt.extractRefreshClaims(issued.refresh()).getExpiration().toInstant().isAfter(clock.instant()));
    }
    @Test void factoryAndFixedFixtureSecuritySeamStayInactiveAndPrivateRecordsNeverDumpPayload() throws Exception {
        reject(()->PrivacySessionOracle.forFixture(null,null,"http://127.0.0.1:12345",0));need(BusinessAcceptanceFixture.class.getDeclaredMethod("privacySessionSecurity").getParameterCount()==0);
        var t=new FakeData().token(false,true);need(t.toString().equals("SESSION_CLAIMS_PRIVATE")&&new PrivacySessionOracle.Rejection(401,null).toString().equals("SESSION_REJECTION_PRIVATE")
                &&new PrivacySessionOracle.Security(null,null,0,0).toString().equals("SESSION_SECURITY_PRIVATE"));
    }
    private static void swallowedReentry(Session s){
        boolean rejected=false;try{s.oracle.inputsComplete();}catch(IllegalStateException failure){rejected="PRIVACY_SESSION_ORACLE_REJECTED".equals(failure.getMessage())&&failure.getCause()==null&&failure.getSuppressed().length==0;}need(rejected);
    }
    private static void terminalWithoutData(Session s) throws Exception {
        s.data.onActive=()->{};s.data.after=()->{};s.data.clock.onInstant=()->{};
        int calls=s.data.calls,active=s.data.activeCalls,advances=s.data.advances,aux=s.data.aux.size();
        reject(s.oracle::inputsComplete);reject(s.oracle::advanceAccessExpiry);reject(s.oracle::oldRefreshRejectedUnchanged);reject(s.oracle::logoutRefreshRejectedUnchanged);
        reject(()->s.oracle.rememberAuth(PrivacyCanaries.Kind.ACCESS,A1));
        need(s.data.calls==calls&&s.data.activeCalls==active&&s.data.advances==advances&&s.data.aux.size()==aux);
    }
    @Test void f1SwallowedReentryInsideActivePreventsAnyReaderOrEffectAndRemainsTerminal() throws Exception {
        for(int stage:List.of(0,1,2,3)){
            var s=new Session();reach(s,stage);int before=s.data.calls,advances=s.data.advances,aux=s.data.aux.size();int[] at={-1};
            s.data.onActive=()->{if(at[0]<0){at[0]=s.data.activeCalls;swallowedReentry(s);}};
            reject(()->run(s,stage));need(at[0]>0&&s.data.calls==before&&s.data.activeCalls==at[0]&&s.data.advances==advances&&s.data.aux.size()==aux);
            terminalWithoutData(s);
        }
    }
    @Test void f1EverySwallowedReaderReentryStopsNextIoWhileAlreadyStartedEffectMayFinish() throws Exception {
        for(int stage:List.of(0,1,2,3)){
            var nominal=new Session();reach(nominal,stage);int before=nominal.data.calls;run(nominal,stage);int count=nominal.data.calls-before;
            for(int index=1;index<=count;index++){
                var s=new Session();reach(s,stage);int target=s.data.calls+index;int[] at={-1,-1,-1};String[] original={null};
                s.data.after=()->{if(s.data.calls==target){original[0]=s.data.lastCall;at[0]=s.data.activeCalls;at[1]=s.data.advances;at[2]=s.data.aux.size();swallowedReentry(s);}};
                reject(()->run(s,stage));need(s.data.calls==target&&s.data.activeCalls==at[0]);
                need(s.data.advances==at[1]+("advance".equals(original[0])?1:0)&&s.data.aux.size()==at[2]+("http".equals(original[0])?1:0));
                terminalWithoutData(s);
            }
        }
    }
    @Test void f1ClockReaderAndStartedAdvanceReentryDoNotPermitFurtherValidationOrAux() throws Exception {
        var read=new Session();read.first();int calls=read.data.calls,advances=read.data.advances;int[] at={-1};
        read.data.clock.onInstant=()->{if(at[0]<0){at[0]=read.data.activeCalls;swallowedReentry(read);}};
        reject(read.oracle::advanceAccessExpiry);need(read.data.activeCalls==at[0]&&read.data.advances==advances&&read.data.aux.isEmpty()&&read.data.lastCall.equals("noMail")&&read.data.calls>calls);
        terminalWithoutData(read);
        var effect=new Session();effect.first();var before=effect.data.clock.now;int[] started={-1,-1};
        effect.data.after=()->{if("advance".equals(effect.data.lastCall)){started[0]=effect.data.calls;started[1]=effect.data.activeCalls;swallowedReentry(effect);}};
        reject(effect.oracle::advanceAccessExpiry);need(effect.data.advances==1&&effect.data.clock.now.equals(before.plusSeconds(7261))&&effect.data.expiryChecks==0
                &&effect.data.calls==started[0]&&effect.data.activeCalls==started[1]&&effect.data.aux.isEmpty());
        terminalWithoutData(effect);
    }
    @Test void f1SwallowedReentryInsideOriginalAuxAllowsItsCompletionButNoLaterIoOrSecondAux() throws Exception {
        for(int stage:List.of(2,3)){
            var s=new Session();reach(s,stage);int before=s.data.aux.size(),advances=s.data.advances;int[] at={-1,-1};
            s.data.after=()->{if("http".equals(s.data.lastCall)){at[0]=s.data.calls;at[1]=s.data.activeCalls;swallowedReentry(s);}};
            reject(()->run(s,stage));need(s.data.aux.size()==before+1&&s.data.aux.get(before).equals(stage==2?R1:R2)&&s.data.advances==advances
                    &&s.data.calls==at[0]&&s.data.activeCalls==at[1]);
            terminalWithoutData(s);
        }
    }
    @Test void invalidationIsIdempotentBeforeFirstIoAndCannotGrantAuthority() throws Exception {
        var s=new Session();s.oracle.invalidate();s.oracle.invalidate();
        need(s.data.calls==0&&s.data.activeCalls==0&&s.data.advances==0&&s.data.aux.isEmpty());
        terminalWithoutData(s);s.oracle.invalidate();terminalWithoutData(s);
    }
    @Test void invalidationBetweenAdmittedDataCallsCutsEveryFollowingCallback() throws Exception {
        for(int stage:List.of(0,1,2,3)){
            var nominal=new Session();reach(nominal,stage);int before=nominal.data.calls;run(nominal,stage);int count=nominal.data.calls-before;
            for(int index=1;index<=count;index++){
                var s=new Session();reach(s,stage);int target=s.data.calls+index;int[] at={-1,-1,-1};String[] original={null};
                s.data.after=()->{if(s.data.calls==target){original[0]=s.data.lastCall;at[0]=s.data.activeCalls;at[1]=s.data.advances;at[2]=s.data.aux.size();s.oracle.invalidate();s.oracle.invalidate();}};
                reject(()->run(s,stage));need(s.data.calls==target&&s.data.activeCalls==at[0]
                        &&s.data.advances==at[1]+("advance".equals(original[0])?1:0)&&s.data.aux.size()==at[2]+("http".equals(original[0])?1:0));
                terminalWithoutData(s);
            }
        }
    }
    @Test void invalidationDuringOriginalClockReadLetsItSettleWithoutStartingAnEffect() throws Exception {
        var s=new Session();s.first();int reads=s.data.clock.reads;boolean[] settled={false};int[] active={-1};
        s.data.clock.onInstant=()->{active[0]=s.data.activeCalls;s.oracle.invalidate();settled[0]=true;};
        reject(s.oracle::advanceAccessExpiry);need(settled[0]&&s.data.clock.reads==reads+1&&s.data.activeCalls==active[0]&&s.data.advances==0&&s.data.aux.isEmpty());
        terminalWithoutData(s);
    }
    @Test void invalidationInsideStartedAdvanceOrAuxPreservesOnlyOriginalCompletion() throws Exception {
        for(int stage:List.of(1,2,3)){
            var s=new Session();reach(s,stage);int advances=s.data.advances,aux=s.data.aux.size();int[] at={-1,-1};
            s.data.after=()->{if((stage==1?"advance":"http").equals(s.data.lastCall)){at[0]=s.data.calls;at[1]=s.data.activeCalls;s.oracle.invalidate();}};
            reject(()->run(s,stage));need(at[0]>0&&s.data.calls==at[0]&&s.data.activeCalls==at[1]
                    &&s.data.advances==advances+(stage==1?1:0)&&s.data.aux.size()==aux+(stage==1?0:1));
            terminalWithoutData(s);
        }
    }
    private static final List<String> METHODS=List.of(
        "nominalFourHooksUseOnlyOneFixedClockAdvanceAndTwoExactOriginalAuxRefreshes","opaqueAndDuplicateOriginalStringsAreRetainedUntilNominalValidationNotPrefiltered",
        "authRetentionIsClosedOrderedAndInvalidValuesCannotBeUsedAsSourceAuthority","partialPairAndUnexpectedFifthAuthNeverAdvanceOrCallAux",
        "baselineRequiresSingleConfirmedEnabledUserAndExactIds","baselineRequiresConsumedAssignedVerificationAndNoPendingToken",
        "graphShapeIdsMissingTablesNullRowsAndMoreThanTwentyRowsAreRejected","snapshotsAreCopiedAndAliasMutationCannotRebaseTheOriginalUserOrOtherRows",
        "allSixTableNetMutationsAreRejectedBeforeEachBusinessHook","smtpMustBeHealthyConsumedAndPreserveExactOriginalAttemptIdentity",
        "smtpChangesDuringGraphReadCannotPassBracketedSnapshot","exactClockIdentityAndEffectiveTtlsAreCheckedAgainBeforeActions",
        "firstPairClaimsBindUuidTypeSubjectUserRoleVersionAndIssuedLifetime","nullOrAlreadyExpiredClaimsCannotExplainSuccessfulExpiryPreparation",
        "invalidSignatureOrParserFailureIsSanitizedOnlyAtNominalAction","clockAdvanceMustBeExactlyTwoHoursSixtyOneSecondsOnceAndOrderCannotBeReplayed",
        "suppliedDecoderMustRejectOriginalAccessAfterAdvanceWhileOldRefreshRemainsValid","refreshExpiryAfterAdvanceOrChangedSignedClaimsAreNotAcceptedAsConsumedReplay",
        "rotatedOriginalValuesAndJtisMustDifferButAreRetainedBeforeValidation","rotatedClaimsMustMatchAdvancedClockAndStableOriginalUser",
        "auxResponseRequiresActualStatusAndExactAuthenticationEnvelope","twoAuxHooksUseExactlyOldThenRotatedOriginalAndDoNotObserveUiLogoutThemselves",
        "auxCannotMutateClockUserSqlSmtpOrExpireTheOriginalWithoutDetection","everyIoPostGateStopAndNativeFailureAreStickyAndBusyCallbacksCannotResume",
        "realJwtCodecWithRamClockConfirmsExistingSkewAndRefreshLifetimeWithoutSpringOrUi","factoryAndFixedFixtureSecuritySeamStayInactiveAndPrivateRecordsNeverDumpPayload",
        "f1SwallowedReentryInsideActivePreventsAnyReaderOrEffectAndRemainsTerminal","f1EverySwallowedReaderReentryStopsNextIoWhileAlreadyStartedEffectMayFinish",
        "f1ClockReaderAndStartedAdvanceReentryDoNotPermitFurtherValidationOrAux","f1SwallowedReentryInsideOriginalAuxAllowsItsCompletionButNoLaterIoOrSecondAux",
        "invalidationIsIdempotentBeforeFirstIoAndCannotGrantAuthority","invalidationBetweenAdmittedDataCallsCutsEveryFollowingCallback",
        "invalidationDuringOriginalClockReadLetsItSettleWithoutStartingAnEffect","invalidationInsideStartedAdvanceOrAuxPreservesOnlyOriginalCompletion");
    /** Existing package-private launcher API; no reflection into private application or launcher state. */
    public static void main(String[] args){
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false,identities=false,privateCode=false;
        var results=new LinkedHashMap<String,String>();var seen=new HashSet<String>();boolean[] unique={true};
        try{capture.installSystemStreams();need(args.length==0);var own=PrivacySessionOracleTest.class.getProtectionDomain().getCodeSource().getLocation();
            privateCode=own.equals(PrivacySessionOracle.class.getProtectionDomain().getCodeSource().getLocation())&&own.equals(BusinessAcceptanceFixture.class.getProtectionDomain().getCodeSource().getLocation());need(privateCode);
            var actual=Arrays.stream(PrivacySessionOracleTest.class.getDeclaredMethods()).filter(m->m.isAnnotationPresent(Test.class)).map(Method::getName).toList();need(actual.size()==METHODS.size()&&Set.copyOf(actual).equals(Set.copyOf(METHODS)));
            var tracker=new LauncherSessionListener(){
                @Override public void launcherSessionOpened(LauncherSession session){session.getLauncher().registerTestExecutionListeners(new TestExecutionListener(){
                    @Override public void executionFinished(TestIdentifier id,TestExecutionResult result){if(!id.isTest())return;
                        if(!(id.getSource().orElse(null) instanceof MethodSource source)||!source.getClassName().equals(PrivacySessionOracleTest.class.getName())||!METHODS.contains(source.getMethodName())||!seen.add(source.getMethodName())){unique[0]=false;return;}
                        results.put(source.getMethodName(),result.getStatus()==TestExecutionResult.Status.SUCCESSFUL?"PASS":"FAIL");
                    }
                });}
            };
            outcome=PrivacyTestLauncher.execute(PrivacySessionOracleTest.class,METHODS,tracker);identities=outcome.complete()&&outcome.tests()==METHODS.size()&&unique[0]&&seen.equals(Set.copyOf(METHODS))&&results.size()==METHODS.size();
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=privateCode&&identities&&safe&&!outcome.rejected()&&!outcome.secondaryFailure();
        for(String name:METHODS)output.println("SESSION_ORACLE_CASE name="+name+" status="+results.getOrDefault(name,"MISSING"));
        output.println("SESSION_ORACLE_PURE tests="+outcome.tests()+" expected="+METHODS.size()+" failed="+outcome.failed()+" skipped="+outcome.skipped()+" complete="+outcome.complete()+" captureSafe="+safe+" privateCode="+privateCode+" identities="+identities+" passed="+passed);
        if(!passed)System.exit(1);
    }
}
