package com.Guimero.GestionTotal;

import java.lang.reflect.Method;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.platform.launcher.LauncherSessionListener;

/** Pure controls: Data/SQL/SMTP are explicit fakes, BusinessClock is RAM-only. No socket/application/fixture boot. */
class PrivacyAdminAuthMailOracleTest {
    private static final String ADMIN="a".repeat(32),USER="b".repeat(32),FIRST="c".repeat(32),SECOND="d".repeat(32),OTHER="e".repeat(32);
    private static final String OLD="v".repeat(43),NEW="w".repeat(43);
    private static final List<String> TABLES=List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto");
    private static void need(boolean value){if(!value)throw new AssertionError("ADMIN_ORACLE_CONTROL_FAILED");}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    private static void reject(Work work) throws Exception {
        boolean rejected=false;try{work.run();}catch(IllegalStateException failure){rejected="PRIVACY_ADMIN_ORACLE_REJECTED".equals(failure.getMessage())
                &&failure.getCause()==null&&failure.getSuppressed().length==0;}need(rejected);
    }
    private static List<String> row(String... values){return new ArrayList<>(Arrays.asList(values));}
    static final class FakeData implements PrivacyAdminAuthMailOracle.Data {
        boolean alive=true,created,confirmed,oldPresent;long now;int calls,mails,graphs,smtpReads,advances,noMail,activeCalls;
        String adminState="ADMIN:1:1",userOverride,countOverride,assignedOverride,confirmationOverride,tokenId=FIRST;
        Runnable after=()->{};String lastCall;
        final BusinessClock clock=new BusinessClock();
        final Map<String,Map<String,List<String>>> graph=new LinkedHashMap<>();
        final LoopbackSmtpFixture.Attempt first=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,"To: created@example.invalid\n\nprivate-first-MIME");
        final LoopbackSmtpFixture.Attempt second=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,"To: created@example.invalid\n\nprivate-second-MIME");
        LoopbackSmtpFixture.Observation smtp;
        FakeData(){for(String table:TABLES)graph.put(table,new LinkedHashMap<>());
            graph.get("usuarios").put(ADMIN,row("1","1","created","updated",ADMIN,"admin@example.invalid","Fixture","Admin","admin","private-hash","ADMIN"));
            for(String table:TABLES)if(!table.equals("usuarios"))graph.get(table).put(OTHER,row("retained",null,"00ff"));
        }
        private void touch(String name){calls++;lastCall=name;after.run();}
        public void active(){activeCalls++;if(!alive||now>=600_000_000_000L)throw new IllegalStateException("PRIVATE_STOP");}
        public String adminState(){touch("adminState");return adminState;}
        public String createdState(){touch("createdState");return userOverride!=null?userOverride:!created?"ABSENT":confirmed?"USER:1:1":"USER:1:0";}
        public String adminId(){touch("adminId");return ADMIN;}
        public String createdId(){touch("createdId");return created?USER:null;}
        public String tokenId(){touch("tokenId");return created?tokenId:null;}
        public String tokenCount(boolean consumed){touch("tokenCount");return countOverride!=null?countOverride:created&&consumed==confirmed?"1":"0";}
        public String confirmation(){mails++;smtp=new LoopbackSmtpFixture.Observation(mails,mails==1?first:second,mails==1?first:second,0,false,false,false,false);
            touch("confirmation");return confirmationOverride!=null?confirmationOverride:mails==1?OLD:NEW;}
        public void assignedToken(String token,boolean consumed){touch("assignedToken");
            if(!Objects.equals(assignedOverride!=null?assignedOverride:mails==1?OLD:NEW,token)||consumed!=confirmed)throw new IllegalStateException("PRIVATE_HASH_MISMATCH");}
        public void absentToken(String token){touch("absentToken");if(oldPresent||!OLD.equals(token))throw new IllegalStateException("PRIVATE_OLD_HASH_PRESENT");}
        public Map<String,Map<String,List<String>>> graph(){graphs++;touch("graph");return graph;}
        public LoopbackSmtpFixture.Observation mailObservation(){smtpReads++;touch("smtp");return smtp;}
        public void noPendingMail(){noMail++;touch("noPendingMail");if(smtp==null||smtp.queued()!=0)throw new IllegalStateException("PRIVATE_MAIL_PENDING");}
        public void advanceResendCooldown(){advances++;clock.advance(Duration.ofSeconds(61));touch("advance");}
        void create(){created=true;graph.get("usuarios").put(USER,row("0","1","created","updated",USER,"created@example.invalid","Usuario","Prueba","created","private-hash","USER"));
            graph.get("email_verification_tokens").put(FIRST,row(null,"created","expires",FIRST,USER,"old-private-hash"));}
        void replace(){graph.get("email_verification_tokens").remove(FIRST);tokenId=SECOND;
            graph.get("email_verification_tokens").put(SECOND,row(null,"replacement-created","replacement-expires",SECOND,USER,"new-private-hash"));}
        void confirm(){confirmed=true;graph.get("usuarios").get(USER).set(0,"1");graph.get("usuarios").get(USER).set(3,"confirmation-updated");
            graph.get("email_verification_tokens").get(SECOND).set(0,"consumed");}
    }
    private static final class Session {
        final FakeData data=new FakeData();final PrivacyAdminAuthMailOracle oracle=new PrivacyAdminAuthMailOracle(data);
        void pending(){oracle.inputsComplete();data.create();oracle.pending();}
        void mail(){pending();need(OLD.equals(oracle.mail()));}
        void cooldown(){mail();oracle.cooldownUnchanged();}
        void advance(){cooldown();oracle.advanceResendCooldown();}
        void replacement(){advance();data.replace();need(NEW.equals(oracle.replacementMail()));}
        void oldUnchanged(){replacement();oracle.oldTokenUnchanged();}
        void confirmed(){oldUnchanged();data.confirm();oracle.confirmed();}
    }
    @Test void nominalNineActionsUseTwoOriginalAttemptsAndExactlySixtyOneClockSeconds(){
        var s=new Session();var start=s.data.clock.instant();s.confirmed();s.oracle.idempotent();
        need(s.data.mails==2&&s.data.advances==1&&s.data.clock.instant().equals(start.plusSeconds(61))&&s.data.noMail==6);
        need(s.data.smtp.last()==s.data.second&&s.data.smtp.consumed()==s.data.second&&s.data.graphs>=16&&s.data.smtpReads>=14);
    }
    @Test void everyActionIsOnceOnlyAndOutOfOrderIsSticky() throws Exception {
        for(int stage:List.of(0,1,2,3,4,5,6,7,8)){
            var s=new Session();reach(s,stage);int calls=s.data.calls;
            Work next=switch(stage){case 0->s.oracle::pending;case 1->s.oracle::mail;case 2->s.oracle::cooldownUnchanged;
                case 3->s.oracle::advanceResendCooldown;case 4->s.oracle::replacementMail;case 5->s.oracle::oldTokenUnchanged;
                case 6->s.oracle::confirmed;case 7->s.oracle::idempotent;default->s.oracle::inputsComplete;};
            reject(next);need(s.data.calls==calls);reject(s.oracle::inputsComplete);need(s.data.calls==calls);
        }
        var done=new Session();done.confirmed();done.oracle.idempotent();int calls=done.data.calls;reject(done.oracle::idempotent);need(done.data.calls==calls);
    }
    private static void reach(Session s,int stage){
        if(stage==0)return;s.oracle.inputsComplete();if(stage==1)return;s.data.create();s.oracle.pending();if(stage==2)return;
        s.oracle.mail();if(stage==3)return;s.oracle.cooldownUnchanged();if(stage==4)return;s.oracle.advanceResendCooldown();if(stage==5)return;
        s.data.replace();s.oracle.replacementMail();if(stage==6)return;s.oracle.oldTokenUnchanged();if(stage==7)return;s.data.confirm();s.oracle.confirmed();
    }
    @Test void absentCreatedAndUniqueEnabledConfirmedAdminAreMandatory() throws Exception {
        for(String state:List.of("ABSENT","MULTIPLE","USER:1:1","ADMIN:0:1","ADMIN:1:0")){
            var s=new Session();s.data.adminState=state;reject(s.oracle::inputsComplete);need(s.data.mails==0);}
        var existing=new Session();existing.data.create();reject(existing.oracle::inputsComplete);
        var missing=new Session();missing.data.graph.get("usuarios").remove(ADMIN);reject(missing.oracle::inputsComplete);
    }
    @Test void pendingRequiresUserOnlySingleUnconsumedTokenAndOnlyTwoAddedRows() throws Exception {
        for(String state:List.of("ADMIN:1:0","USER:0:0","USER:1:1","MULTIPLE","ABSENT")){
            var s=new Session();s.oracle.inputsComplete();s.data.create();s.data.userOverride=state;reject(s.oracle::pending);}
        for(String count:List.of("0","2")){var s=new Session();s.oracle.inputsComplete();s.data.create();s.data.countOverride=count;reject(s.oracle::pending);}
        for(String table:TABLES){var s=new Session();s.oracle.inputsComplete();s.data.create();s.data.graph.get(table).put("f".repeat(32),row("foreign"));reject(s.oracle::pending);}
    }
    @Test void adminAndOtherRowsAreProtectedThroughEveryCheckpoint() throws Exception {
        for(int stage:List.of(2,3,4,5,6,7,8))for(String table:TABLES){
            var s=new Session();reach(s,stage);if(stage==5)s.data.replace();if(stage==7)s.data.confirm();
            String key=table.equals("usuarios")?ADMIN:OTHER;s.data.graph.get(table).get(key).set(0,"drift");
            reject(()->runNext(s,stage));}
    }
    private static void runNext(Session s,int stage){switch(stage){case 0->s.oracle.inputsComplete();case 1->s.oracle.pending();case 2->s.oracle.mail();
        case 3->s.oracle.cooldownUnchanged();case 4->s.oracle.advanceResendCooldown();case 5->s.oracle.replacementMail();
        case 6->s.oracle.oldTokenUnchanged();case 7->s.oracle.confirmed();case 8->s.oracle.idempotent();default->throw new AssertionError("CLOSED_CONTROL");}}
    @Test void cooldownDetectsAllSixTableValueNullBinaryIdAddAndDeleteMutations() throws Exception {
        for(String table:TABLES)for(String change:List.of("value","null","binary","id","add","delete")){
            var s=new Session();s.mail();String key=table.equals("usuarios")?ADMIN:OTHER;var rows=s.data.graph.get(table);
            switch(change){case "value"->rows.get(key).set(0,"changed");case "null"->rows.get(key).set(0,null);
                case "binary"->rows.get(key).set(0,"ff00");case "id"->rows.put("f".repeat(32),rows.remove(key));
                case "add"->rows.put("f".repeat(32),row("added"));case "delete"->rows.remove(key);}
            reject(s.oracle::cooldownUnchanged);need(s.data.advances==0);
        }
    }
    private static LoopbackSmtpFixture.Observation changed(FakeData data,String change){
        var old=data.smtp;var copy=new LoopbackSmtpFixture.Attempt(change.equals("status")?LoopbackSmtpFixture.Status.REJECTED:LoopbackSmtpFixture.Status.ACCEPTED,
                change.equals("mime")?"private-changed-MIME":old.last().payload());
        return new LoopbackSmtpFixture.Observation(change.equals("extra")?old.dataAttempts()+1:old.dataAttempts(),
                Set.of("identity","mime","status").contains(change)?copy:old.last(),change.equals("identity")?copy:old.consumed(),
                change.equals("queue")?1:0,change.equals("failed"),change.equals("closed"),change.equals("pending"),change.equals("framing"));
    }
    @Test void smtpEqualityRequiresOriginalIdentityAndRejectsExtraConsumedDataAndSourceHealthDrift() throws Exception {
        for(int stage:List.of(3,4,6,7,8))for(String change:List.of("extra","identity","mime","status","queue","failed","closed","pending","framing")){
            var s=new Session();reach(s,stage);if(stage==7)s.data.confirm();s.data.smtp=changed(s.data,change);reject(()->runNext(s,stage));}
    }
    @Test void mailAndReplacementRejectMissingMalformedSameOrUnassignedTokens() throws Exception {
        for(boolean replacement:List.of(false,true))for(String token:List.of("","short","x".repeat(257),OLD+"\n",replacement?OLD:"foreign".repeat(7))){
            var s=new Session();if(replacement){s.advance();s.data.replace();}else s.pending();s.data.confirmationOverride=token;
            reject(replacement?s.oracle::replacementMail:s.oracle::mail);need(s.data.mails==(replacement?2:1));}
        var hash=new Session();hash.pending();hash.data.assignedOverride=NEW;reject(hash.oracle::mail);
    }
    @Test void originalMailCannotRebasePendingSqlOrAcceptExtraData() throws Exception {
        var s=new Session();s.pending();s.data.graph.get("usuarios").get(USER).set(7,"changed");reject(s.oracle::mail);
        var extra=new Session();extra.pending();extra.data.mails=1;reject(extra.oracle::mail);
        var missing=new Session();missing.pending();missing.data.after=()->{if("smtp".equals(missing.data.lastCall))missing.data.smtp=null;};reject(missing.oracle::mail);
    }
    @Test void cooldownMustPrecedeSingleClockAdvanceAndAdvanceCannotMaskDrift() throws Exception {
        var early=new Session();early.mail();reject(early.oracle::advanceResendCooldown);need(early.data.advances==0);
        var twice=new Session();twice.advance();reject(twice.oracle::advanceResendCooldown);need(twice.data.advances==1);
        var drift=new Session();drift.cooldown();drift.data.after=()->{if("advance".equals(drift.data.lastCall))drift.data.graph.get("usuarios").get(USER).set(8,"drift");};
        reject(drift.oracle::advanceResendCooldown);need(drift.data.advances==1);
    }
    @Test void replacementRequiresOldHashAbsentAndNewHashOnlyUnconsumed() throws Exception {
        var old=new Session();old.advance();old.data.replace();old.data.oldPresent=true;reject(old.oracle::replacementMail);
        var hash=new Session();hash.advance();hash.data.replace();hash.data.assignedOverride=OLD;reject(hash.oracle::replacementMail);
        var consumed=new Session();consumed.advance();consumed.data.replace();consumed.data.confirmed=true;reject(consumed.oracle::replacementMail);
        var extra=new Session();extra.advance();extra.data.replace();extra.data.graph.get("email_verification_tokens").put(FIRST,row("old-row"));reject(extra.oracle::replacementMail);
    }
    @Test void replacementAllowsOnlyTokenRowReplacementNotFiveProtectedTables() throws Exception {
        for(String table:TABLES)if(!table.equals("email_verification_tokens")){
            var s=new Session();s.advance();s.data.replace();if(table.equals("usuarios"))s.data.graph.get(table).get(USER).set(9,"changed-hash");
            else s.data.graph.get(table).get(OTHER).set(0,"changed");reject(s.oracle::replacementMail);}
    }
    @Test void oldTokenCheckpointMustPrecedeConfirmationAndCannotBeRepeated() throws Exception {
        var skip=new Session();skip.replacement();skip.data.confirm();reject(skip.oracle::confirmed);
        var repeat=new Session();repeat.oldUnchanged();reject(repeat.oracle::oldTokenUnchanged);repeat.data.confirm();reject(repeat.oracle::confirmed);
        var changed=new Session();changed.replacement();changed.data.graph.get("email_verification_tokens").get(SECOND).set(2,"changed-expiration");reject(changed.oracle::oldTokenUnchanged);
    }
    @Test void confirmationPermitsOnlyVerifiedUpdatedAndConsumedColumns() throws Exception {
        for(String table:List.of("usuarios","email_verification_tokens"))for(int column=0;column<(table.equals("usuarios")?11:6);column++){
            if(table.equals("usuarios")?Set.of(0,3).contains(column):column==0)continue;
            var s=new Session();s.oldUnchanged();s.data.confirm();s.data.graph.get(table).get(table.equals("usuarios")?USER:SECOND).set(column,"drift");reject(s.oracle::confirmed);}
        var pending=new Session();pending.oldUnchanged();reject(pending.oracle::confirmed);
    }
    @Test void idempotencyRetainsIndependentGraphAndSmtpAndCannotBePoisonedByAliases() throws Exception {
        for(String table:TABLES){var s=new Session();s.confirmed();var values=s.data.graph.get(table).get(table.equals("usuarios")?USER:OTHER);
            String old=values.get(0);values.set(0,"drift");reject(s.oracle::idempotent);values.set(0,old);reject(s.oracle::idempotent);}
        var nulls=new Session();nulls.confirmed();need(nulls.data.graph.get("empresas").get(OTHER).get(1)==null);nulls.oracle.idempotent();
    }
    @Test void snapshotsRejectMissingTablesBadIdsTooManyRowsAndPreserveNullLists() throws Exception {
        for(String defect:List.of("table","id","rows","null-list")){
            var s=new Session();switch(defect){case "table"->s.data.graph.remove("tareas");case "id"->s.data.graph.get("tareas").put("UPPER-FOREIGN",row("x"));
                case "rows"->{for(int i=0;i<21;i++)s.data.graph.get("tareas").put("%032x".formatted(i),row("x"));}
                case "null-list"->s.data.graph.get("tareas").put(FIRST,null);}
            reject(s.oracle::inputsComplete);}
    }
    @Test void stopExpiryAndThrowBeforeOrAfterEveryActionCallbackAreSanitizedAndSticky() throws Exception {
        for(int stage:List.of(0,1,2,3,4,5,6,7,8))for(String fault:List.of("stop","expiry","throw"))for(boolean after:List.of(false,true)){
            var s=new Session();reach(s,stage);if(stage==1)s.data.create();if(stage==5)s.data.replace();if(stage==7)s.data.confirm();
            Runnable fail=()->{switch(fault){case "stop"->s.data.alive=false;case "expiry"->s.data.now=600_000_000_000L;
                case "throw"->throw new IllegalStateException("private@example.invalid"+OLD);}};
            if(after)s.data.after=fail;else if(fault.equals("throw"))s.data.after=fail;else fail.run();
            int before=s.data.calls;reject(()->runNext(s,stage));if(!after&&!fault.equals("throw"))need(s.data.calls==before);
            s.data.alive=true;s.data.now=0;s.data.after=()->{};int calls=s.data.calls;reject(()->runNext(s,stage));need(s.data.calls==calls);
        }
    }
    @Test void smtpMutationDuringGraphReadIsCaughtByBracketedObservations() throws Exception {
        for(int stage:List.of(2,3,5,6,7,8)){
            var s=new Session();reach(s,stage);if(stage==5)s.data.replace();if(stage==7)s.data.confirm();
            s.data.after=()->{if("graph".equals(s.data.lastCall))s.data.smtp=changed(s.data,"extra");};reject(()->runNext(s,stage));}
    }
    @Test void everyCallbackPostGateRejectsStopExpiryAndRawFailureWithoutFurtherIo() throws Exception {
        for(int stage:List.of(0,1,2,3,4,5,6,7,8)){
            var nominal=new Session();reach(nominal,stage);prepare(nominal,stage);int before=nominal.data.calls;runNext(nominal,stage);
            int count=nominal.data.calls-before;need(count>0);
            for(int index=1;index<=count;index++)for(String fault:List.of("stop","expiry","throw")){
                var s=new Session();reach(s,stage);prepare(s,stage);int target=s.data.calls+index;
                s.data.after=()->{if(s.data.calls==target)switch(fault){case "stop"->s.data.alive=false;case "expiry"->s.data.now=600_000_000_000L;
                    case "throw"->throw new IllegalStateException(OLD+"private@example.invalid");}};
                reject(()->runNext(s,stage));need(s.data.calls==target);s.data.alive=true;s.data.now=0;s.data.after=()->{};
                reject(()->runNext(s,stage));need(s.data.calls==target);
            }
        }
    }
    private static void prepare(Session s,int stage){if(stage==1)s.data.create();if(stage==5)s.data.replace();if(stage==7)s.data.confirm();}
    @Test void factoryQueriesAreClosedReadOnlyParameterizedAndIdsUseLowerHex() throws Exception {
        need(PrivacyAdminAuthMailOracle.QUERIES.size()==9&&new HashSet<>(PrivacyAdminAuthMailOracle.QUERIES).size()==9);
        for(String query:PrivacyAdminAuthMailOracle.QUERIES)need(query.startsWith("SELECT ")&&query.contains("?")&&!query.contains(";")
                &&!query.matches("(?is).*\\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CALL|INTO|UNION)\\b.*"));
        need(PrivacyAdminAuthMailOracle.USER_ID.contains("LOWER(HEX(id))")&&PrivacyAdminAuthMailOracle.TOKEN_ID.contains("LOWER(HEX(t.id))"));
        need(PrivacyAdminAuthMailOracle.class.getDeclaredMethod("advanceResendCooldown").getParameterCount()==0);
        reject(()->PrivacyAdminAuthMailOracle.forFixture(null,null,"http://127.0.0.1:12345",0));
    }
    private static final List<String> METHODS=List.of(
        "nominalNineActionsUseTwoOriginalAttemptsAndExactlySixtyOneClockSeconds","everyActionIsOnceOnlyAndOutOfOrderIsSticky",
        "absentCreatedAndUniqueEnabledConfirmedAdminAreMandatory","pendingRequiresUserOnlySingleUnconsumedTokenAndOnlyTwoAddedRows",
        "adminAndOtherRowsAreProtectedThroughEveryCheckpoint","cooldownDetectsAllSixTableValueNullBinaryIdAddAndDeleteMutations",
        "smtpEqualityRequiresOriginalIdentityAndRejectsExtraConsumedDataAndSourceHealthDrift","mailAndReplacementRejectMissingMalformedSameOrUnassignedTokens",
        "originalMailCannotRebasePendingSqlOrAcceptExtraData","cooldownMustPrecedeSingleClockAdvanceAndAdvanceCannotMaskDrift",
        "replacementRequiresOldHashAbsentAndNewHashOnlyUnconsumed","replacementAllowsOnlyTokenRowReplacementNotFiveProtectedTables",
        "oldTokenCheckpointMustPrecedeConfirmationAndCannotBeRepeated","confirmationPermitsOnlyVerifiedUpdatedAndConsumedColumns",
        "idempotencyRetainsIndependentGraphAndSmtpAndCannotBePoisonedByAliases","snapshotsRejectMissingTablesBadIdsTooManyRowsAndPreserveNullLists",
        "stopExpiryAndThrowBeforeOrAfterEveryActionCallbackAreSanitizedAndSticky","smtpMutationDuringGraphReadIsCaughtByBracketedObservations",
        "everyCallbackPostGateRejectsStopExpiryAndRawFailureWithoutFurtherIo",
        "factoryQueriesAreClosedReadOnlyParameterizedAndIdsUseLowerHex");
    /** Exact class/method allowlist, existing safety launcher; only known non-secret metadata may leave RAM. */
    public static void main(String[] args){
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());var results=new LinkedHashMap<String,String>();
        var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false,identities=false,privateCode=false;
        try{
            capture.installSystemStreams();need(args.length==0);
            var own=PrivacyAdminAuthMailOracleTest.class.getProtectionDomain().getCodeSource().getLocation();
            privateCode=own.equals(PrivacyAdminAuthMailOracle.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(BusinessClock.class.getProtectionDomain().getCodeSource().getLocation());need(privateCode);
            var actual=Arrays.stream(PrivacyAdminAuthMailOracleTest.class.getDeclaredMethods()).filter(method->method.isAnnotationPresent(Test.class))
                    .map(Method::getName).toList();need(actual.size()==METHODS.size()&&Set.copyOf(actual).equals(Set.copyOf(METHODS)));
            var selections=METHODS.stream().map(name->new PrivacyTestLauncher.Selection(name,PrivacyAdminAuthMailOracleTest.class.getName(),name)).toList();
            var execute=PrivacyTestLauncher.class.getDeclaredMethod("executeSelections",List.class,LauncherSessionListener.class,boolean.class,Map.class);
            execute.setAccessible(true);outcome=(PrivacyTestLauncher.Outcome)execute.invoke(null,selections,null,false,results);
            identities=results.size()==METHODS.size()&&METHODS.stream().allMatch(results::containsKey);
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}
        finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=privateCode&&identities&&safe&&!outcome.rejected()&&!outcome.secondaryFailure()&&outcome.tests()==METHODS.size();
        for(String method:METHODS)if(!"PASS".equals(results.get(method)))output.println("ADMIN_ORACLE_CASE name="+method+" status=FAIL");
        output.println("ADMIN_ORACLE_PURE tests="+outcome.tests()+" expected="+METHODS.size()+" failed="+outcome.failed()+" skipped="+outcome.skipped()
                +" complete="+outcome.complete()+" captureSafe="+safe+" privateCode="+privateCode+" identities="+identities+" passed="+passed);
        if(!passed)System.exit(1);
    }
}
