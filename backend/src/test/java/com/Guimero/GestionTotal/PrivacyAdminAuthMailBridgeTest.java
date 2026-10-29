package com.Guimero.GestionTotal;

import java.io.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.*;

/** Real bridge/Oracle/registration/registry, explicit inherited Data/SQL/SMTP fakes. No fixture/network bootstrap. */
class PrivacyAdminAuthMailBridgeTest {
    private static final String EMAIL="created@example.invalid",PASSWORD="Created-pass!",ADMIN_EMAIL="admin@example.invalid",ADMIN_PASSWORD="Admin-pass!";
    private static final String ACCESS="original-ui-access-private",REFRESH="original-ui-refresh-private",OLD="v".repeat(43),NEW="w".repeat(43);
    private static final String ORIGIN="http://127.0.0.1:14567",API="http://127.0.0.1:14568";
    private static final Map<String,Object> ADMIN=Map.of("email",ADMIN_EMAIL,"password",ADMIN_PASSWORD);
    private static final Map<String,Object> ACCOUNT=Map.of("username","created","password",PASSWORD,"name","Prueba","lastname","Usuario","email",EMAIL);
    private static final List<String> ACTIONS=List.of("inputs-complete","pending","mail","cooldown-unchanged","advance-resend-cooldown","replacement-mail","old-token-unchanged","confirmed","idempotent");
    private static Binding binding(){return new Binding("20261029210055000-12345678-1234-1234-1234-123456789abc","12345678-1234-1234-1234-123456789abd",
            "12345678-1234-1234-1234-123456789abe","12345678-1234-1234-1234-123456789abf","n".repeat(43));}
    private static Map<String,Object> base(){var b=binding();return new LinkedHashMap<>(Map.of("run",b.run(),"resource",b.resource(),"operation",b.operation(),"session",b.session(),"nonce",b.nonce()));}
    private static Map<String,Object> action(int seq){var frame=base();frame.putAll(Map.of("op","admin-auth-mail","caseId","AUTH_MAIL","source","ADMIN","seq",seq,"action",ACTIONS.get(seq-1)));return frame;}
    private static Map<String,Object> register(int seq,String kind,String value,String phase){var frame=base();frame.putAll(Map.of("op","register-known","caseId","AUTH_MAIL","seq",seq,"kind",kind,"value",value,"phase",phase));return frame;}
    private static void need(boolean value){if(!value)throw new AssertionError("ADMIN_BRIDGE_CONTROL_FAILED");}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    private static void reject(Work work) throws Exception {boolean rejected=false;try{work.run();}catch(IllegalStateException failure){
        rejected="PRIVACY_ADMIN_BRIDGE_REJECTED".equals(failure.getMessage())&&failure.getCause()==null&&failure.getSuppressed().length==0;}need(rejected);}
    private static final class Session {
        final PrivacyAdminAuthMailOracleTest.FakeData data=new PrivacyAdminAuthMailOracleTest.FakeData();
        final PrivacyCanaries registry=new PrivacyCanaries();
        final PrivacyAdminAuthMailOracle oracle=new PrivacyAdminAuthMailOracle(data);
        boolean active=true;long now;int flushed;final List<Map<String,Object>> acks=new ArrayList<>();
        final PrivacyAdminAuthMailBridge bridge;
        Session(){this(ADMIN,ACCOUNT,ORIGIN,API,600_000_000_000L);}
        Session(Map<String,Object> admin,Map<String,Object> account,String origin,String api,long deadline){
            bridge=new PrivacyAdminAuthMailBridge(binding(),registry,admin,account,origin,api,oracle,()->{if(!active)throw new IllegalStateException("PRIVATE_STOP"+(Object)OLD);},()->now,deadline);
        }
        void auth(){var ack=bridge.authenticate(JSON.valueToTree(base()));need(ack.keySet().equals(Set.of("schema","ok","caseId","source","admin","account","apiOrigin")));
            need(ack.get("schema").equals(1)&&ack.get("ok").equals(true)&&ack.get("caseId").equals("AUTH_MAIL")&&ack.get("source").equals("ADMIN"));
            need(ack.get("admin").equals(ADMIN)&&ack.get("account").equals(ACCOUNT)&&ack.get("apiOrigin").equals(API));flush(ack);}
        void flush(Map<String,Object> ack){var bytes=new ByteArrayOutputStream();bridge.writeAck(bytes,ack);
            try{var read=new DataInputStream(new ByteArrayInputStream(bytes.toByteArray()));int size=read.readInt();need(size>0&&size<=4096);
                byte[] body=read.readNBytes(size);need(body.length==size&&read.read()==-1&&JSON.readTree(body).equals(JSON.valueToTree(ack)));}
            catch(Exception failure){throw new AssertionError("ADMIN_BRIDGE_CONTROL_FAILED");}}
        Map<String,Object> send(Map<String,Object> frame){var ack=bridge.dispatch(JSON.valueToTree(frame));flush(ack);flushed++;acks.add(ack);return ack;}
        void prepare(int index){if(index==7)data.create();if(index==12)data.replace();if(index==15)data.confirm();}
        Map<String,Object> frame(int index){return switch(index){
            case 0->register(1,"EMAIL",ADMIN_EMAIL,"INPUTS");case 1->register(2,"PASSWORD",ADMIN_PASSWORD,"INPUTS");
            case 2->register(3,"EMAIL",EMAIL,"INPUTS");case 3->register(4,"PASSWORD",PASSWORD,"INPUTS");
            case 4->action(1);case 5->register(5,"ACCESS",ACCESS,"TOKENS");case 6->register(6,"REFRESH",REFRESH,"TOKENS");
            case 7->action(2);case 8->action(3);case 9->register(7,"VERIFICATION",OLD,"TOKENS");case 10->action(4);case 11->action(5);
            case 12->action(6);case 13->register(8,"VERIFICATION",NEW,"TOKENS");case 14->action(7);case 15->action(8);case 16->action(9);
            default->throw new AssertionError("CLOSED_CONTROL");};}
        void before(int index){auth();for(int i=0;i<index;i++){prepare(i);send(frame(i));}}
        void at(int index){before(index);prepare(index);}
        void full(){before(17);}
    }
    @Test void exactAuthAndSeventeenFlushedDispatchesHaveIndependentEightAndNineSequences(){
        var s=new Session();s.full();need(s.flushed==17&&s.acks.size()==17&&s.data.mails==2&&s.data.advances==1);
        int regs=0,actions=0;for(var ack:s.acks)if(ack.containsKey("kind")){
            regs++;need(ack.keySet().equals(Set.of("schema","ok","seq","kind","counts"))&&ack.get("seq").equals(regs));
            var counts=(Map<?,?>)ack.get("counts");need(counts.keySet().equals(Set.of("EMAIL","PASSWORD","BODY","ACCESS","REFRESH","VERIFICATION")));
            need(counts.values().stream().allMatch(value->value instanceof Integer)&&counts.get("BODY").equals(0));
            if(regs==8)need(counts.equals(Map.of("EMAIL",2,"PASSWORD",2,"BODY",0,"ACCESS",1,"REFRESH",1,"VERIFICATION",2)));
        }else{actions++;boolean mail=actions==3||actions==6;need(ack.get("seq").equals(actions)&&ack.get("action").equals(ACTIONS.get(actions-1)));
            need(ack.keySet().equals(mail?Set.of("schema","ok","seq","action","mail"):Set.of("schema","ok","seq","action")));
            if(mail)need(ack.get("mail").equals(Map.of("to",EMAIL,"url",ORIGIN+"/verificar-email?token="+(actions==3?OLD:NEW))));}
        need(regs==8&&actions==9);s.bridge.expectedEof(null);
    }
    @Test void inputsCompleteChangesJavaPhaseBeforeAckButUnflushedAckCannotEnableTokens() throws Exception {
        var s=new Session();s.at(4);var ack=s.bridge.dispatch(JSON.valueToTree(action(1)));
        need(s.data.graphs==2&&!ack.containsKey("phase"));int calls=s.data.calls;
        reject(()->s.bridge.dispatch(JSON.valueToTree(register(5,"ACCESS",ACCESS,"TOKENS"))));need(s.data.calls==calls);reject(()->s.flush(ack));
        var good=new Session();good.at(5);good.send(good.frame(5));good.send(good.frame(6));need(good.data.mails==0);
    }
    @Test void authRequiresOnlyExactFiveBindingFieldsAndPrimitiveAssignedIdentity() throws Exception {
        for(String key:List.of("run","resource","operation","session","nonce")){
            var s=new Session();var auth=base();auth.put(key,"foreign");reject(()->s.bridge.authenticate(JSON.valueToTree(auth)));need(s.data.calls==0);
            reject(()->s.bridge.authenticate(JSON.valueToTree(base())));}
        for(String key:List.of("source","op","seq","admin")){var s=new Session();var auth=base();auth.put(key,"extra");reject(()->s.bridge.authenticate(JSON.valueToTree(auth)));}
        var typed=new Session();var auth=base();auth.put("run",1);reject(()->typed.bridge.authenticate(JSON.valueToTree(auth)));
    }
    @Test void authAckCredentialsAreCopiedImmutableAndNoJsonInputSuppliesThem() throws Exception {
        var admin=new LinkedHashMap<>(ADMIN);var account=new LinkedHashMap<>(ACCOUNT);var s=new Session(admin,account,ORIGIN,API,600_000_000_000L);
        admin.put("email","foreign@example.invalid");account.put("password","changed-private-password");var ack=s.bridge.authenticate(JSON.valueToTree(base()));
        need(ack.get("admin").equals(ADMIN)&&ack.get("account").equals(ACCOUNT));boolean immutable=false;
        try{((Map<?,?>)ack.get("admin")).clear();}catch(UnsupportedOperationException expected){immutable=true;}need(immutable);s.flush(ack);
    }
    @Test void credentialsRejectUnknownFieldsWrongTypesLengthsLineBreaksAndMalformedUnicode() throws Exception {
        for(Object value:List.of(3,"short","p".repeat(51),"secret\npassword","\ud800".repeat(10))){var bad=new LinkedHashMap<>(ADMIN);bad.put("password",value);
            reject(()->new Session(bad,ACCOUNT,ORIGIN,API,600_000_000_000L));}
        for(String key:List.of("role","apiOrigin")){var bad=new LinkedHashMap<>(ACCOUNT);bad.put(key,"foreign");reject(()->new Session(ADMIN,bad,ORIGIN,API,600_000_000_000L));}
        var bad=new LinkedHashMap<>(ACCOUNT);bad.put("email",ADMIN_EMAIL);reject(()->new Session(ADMIN,bad,ORIGIN,API,600_000_000_000L));
        var shortName=new LinkedHashMap<>(ACCOUNT);shortName.put("name","ab");reject(()->new Session(ADMIN,shortName,ORIGIN,API,600_000_000_000L));
    }
    @Test void originsAndAbsoluteDeadlineAreCanonicalDistinctPositiveAndAtMostSixHundredSeconds() throws Exception {
        for(String api:List.of(ORIGIN,"http://localhost:14568","https://127.0.0.1:14568",API+"/",API+"/api","http://127.0.0.1:8080","http://127.0.0.1:4200"))
            reject(()->new Session(ADMIN,ACCOUNT,ORIGIN,api,600_000_000_000L));
        for(long deadline:List.of(0L,-1L,600_000_000_001L))reject(()->new Session(ADMIN,ACCOUNT,ORIGIN,API,deadline));
        var rollback=new Session();rollback.now=-1;reject(()->rollback.bridge.authenticate(JSON.valueToTree(base())));
    }
    @Test void dispatchNeedsAuthFlushedAndAuthCannotBeReplayed() throws Exception {
        var absent=new Session();reject(()->absent.bridge.dispatch(JSON.valueToTree(absent.frame(0))));need(absent.data.calls==0);
        var unflushed=new Session();var ack=unflushed.bridge.authenticate(JSON.valueToTree(base()));reject(()->unflushed.bridge.dispatch(JSON.valueToTree(unflushed.frame(0))));reject(()->unflushed.flush(ack));
        var repeat=new Session();repeat.auth();reject(()->repeat.bridge.authenticate(JSON.valueToTree(base())));
    }
    @Test void inputRegistrationsRequireAssignedAdminThenCreatedValuesKindsPhaseAndOwnSequence() throws Exception {
        for(String fault:List.of("kind","value","phase","seq","extra")){
            var s=new Session();s.at(0);var frame=s.frame(0);switch(fault){case "kind"->frame.put("kind","PASSWORD");case "value"->frame.put("value",EMAIL);
                case "phase"->frame.put("phase","TOKENS");case "seq"->frame.put("seq",2);case "extra"->frame.put("source","ADMIN");}
            reject(()->s.send(frame));need(s.data.calls==0);}
        var swapped=new Session();swapped.at(2);reject(()->swapped.send(register(3,"EMAIL",ADMIN_EMAIL,"INPUTS")));
        var early=new Session();early.at(3);reject(()->early.send(action(1)));need(early.data.calls==0);
    }
    @Test void authTokenRegistrationsAreOnlyOneAccessThenOneRefreshAfterInputsAck() throws Exception {
        for(String fault:List.of("kind","phase","seq","caseId")){
            var s=new Session();s.at(5);var frame=s.frame(5);switch(fault){case "kind"->frame.put("kind","REFRESH");case "phase"->frame.put("phase","INPUTS");
                case "seq"->frame.put("seq",1);case "caseId"->frame.put("caseId","SESSION");}reject(()->s.send(frame));}
        var duplicate=new Session();duplicate.at(6);reject(()->duplicate.send(register(6,"ACCESS",ACCESS,"TOKENS")));
        var third=new Session();third.at(7);reject(()->third.send(register(7,"ACCESS",ACCESS,"TOKENS")));
    }
    @Test void actionNamespaceBindingTypesUnknownFieldsAndIndependentSeqRejectBeforeOracle() throws Exception {
        for(String field:List.of("run","resource","operation","session","nonce","source","caseId","op","action")){
            var s=new Session();s.at(4);var frame=action(1);frame.put(field,"foreign");reject(()->s.send(frame));need(s.data.calls==0);}
        for(Object seq:List.of(0,2,1.0,"1")){var s=new Session();s.at(4);var frame=action(1);frame.put("seq",seq);reject(()->s.send(frame));need(s.data.calls==0);}
        var extra=new Session();extra.at(4);var frame=action(1);frame.put("duration",61);reject(()->extra.send(frame));need(extra.data.calls==0);
    }
    @Test void actionsCannotSkipReplayOrTurnLabelsIntoProgress() throws Exception {
        var skip=new Session();skip.at(4);reject(()->skip.send(action(2)));need(skip.data.calls==0);
        var repeat=new Session();repeat.at(5);int calls=repeat.data.calls;reject(()->repeat.send(action(1)));need(repeat.data.calls==calls);
        var authMissing=new Session();authMissing.at(6);reject(()->authMissing.send(action(2)));
    }
    @Test void oldVerificationRegistrationMustBeExactAssignedAndBeforeCooldown() throws Exception {
        for(String fault:List.of("new-first","phase","kind","seq")){
            var s=new Session();s.at(9);var frame=s.frame(9);switch(fault){case "new-first"->frame.put("value",NEW);case "phase"->frame.put("phase","INPUTS");
                case "kind"->frame.put("kind","ACCESS");case "seq"->frame.put("seq",8);}reject(()->s.send(frame));}
        var skipped=new Session();skipped.at(9);reject(()->skipped.send(action(4)));
    }
    @Test void replacementVerificationRegistrationRequiresNewAssignedTokenAndBothBeforeOldCheck() throws Exception {
        var old=new Session();old.at(13);reject(()->old.send(register(8,"VERIFICATION",OLD,"TOKENS")));
        var foreign=new Session();foreign.at(13);reject(()->foreign.send(register(8,"VERIFICATION","x".repeat(43),"TOKENS")));
        var missing=new Session();missing.at(13);reject(()->missing.send(action(7)));
    }
    @Test void mailReplayThirdVerificationAndAdditionalAuthCanNeverExpandEightRegistrations() throws Exception {
        var mail=new Session();mail.at(10);reject(()->mail.send(action(3)));
        var extra=new Session();extra.full();reject(()->extra.send(register(9,"VERIFICATION",NEW,"TOKENS")));need(extra.flushed==17);
        var access=new Session();access.at(10);reject(()->access.send(register(8,"ACCESS",ACCESS,"TOKENS")));
    }
    @Test void oldCheckpointAndConfirmedAckCannotBeSkippedForFinalIdempotence() throws Exception {
        var old=new Session();old.at(14);reject(()->old.send(action(8)));
        var confirmed=new Session();confirmed.at(15);reject(()->confirmed.send(action(9)));
    }
    @Test void genuineOracleFailureIsSanitizedAndBridgeRemainsInvalidAfterFakeRestoration() throws Exception {
        var s=new Session();s.at(10);var row=s.data.graph.get("empresas").values().iterator().next();String original=row.get(0);row.set(0,"changed");
        reject(()->s.send(s.frame(10)));row.set(0,original);int calls=s.data.calls;reject(()->s.send(s.frame(10)));need(s.data.calls==calls&&s.data.advances==0);
    }
    @Test void stopOrExpiryAfterCallerReadPreventsAnyNewOracleWork() throws Exception {
        for(boolean expiry:List.of(false,true)){
            var s=new Session();s.at(7);var node=JSON.valueToTree(s.frame(7));if(expiry)s.now=600_000_000_000L;else s.active=false;int calls=s.data.calls;
            reject(()->s.bridge.dispatch(node));need(s.data.calls==calls);s.active=true;s.now=0;reject(()->s.bridge.dispatch(node));need(s.data.calls==calls);}
    }
    @Test void stopOrExpiryAfterOracleCallbackForbidsReturningAckAndFurtherEffects() throws Exception {
        for(boolean expiry:List.of(false,true)){
            var s=new Session();s.at(4);s.data.after=()->{if(expiry)s.now=600_000_000_000L;else s.active=false;};
            reject(()->s.send(action(1)));need(s.data.calls>0&&s.flushed==4);int calls=s.data.calls;s.active=true;s.now=0;s.data.after=()->{};
            reject(()->s.send(action(1)));need(s.data.calls==calls);}
    }
    @Test void onlyIdenticalRetainedAckMayWriteAndFailureDoesNotReleasePendingSlot() throws Exception {
        var s=new Session();var ack=s.bridge.authenticate(JSON.valueToTree(base()));var output=new ByteArrayOutputStream();
        reject(()->s.bridge.writeAck(output,new LinkedHashMap<>(ack)));need(output.size()==0);reject(()->s.bridge.writeAck(output,ack));need(output.size()==0);
        var absent=new Session();reject(()->absent.bridge.writeAck(new ByteArrayOutputStream(),Map.of("schema",1,"ok",true)));
    }
    @Test void partialAckAndFlushFailuresAreStickyAndCannotEnableAnyDispatchOrEof() throws Exception {
        for(int limit:List.of(0,2,10,Integer.MAX_VALUE)){
            var s=new Session();var ack=s.bridge.authenticate(JSON.valueToTree(base()));int[] bytes={0};
            var output=new OutputStream(){public void write(int value) throws IOException {if(bytes[0]>=limit)throw new IOException(OLD);bytes[0]++;}
                @Override public void flush() throws IOException {throw new IOException(REFRESH);}};
            reject(()->s.bridge.writeAck(output,ack));need(bytes[0]<=limit);reject(()->s.flush(ack));reject(()->s.bridge.dispatch(JSON.valueToTree(s.frame(0))));reject(()->s.bridge.expectedEof(null));
        }
    }
    @Test void ackStopExpiryBeforeWriteAfterBytesAndAfterFlushCannotClearOrResume() throws Exception {
        for(String when:List.of("before","bytes","flush"))for(boolean expiry:List.of(false,true)){
            var s=new Session();var ack=s.bridge.authenticate(JSON.valueToTree(base()));var bytes=new ByteArrayOutputStream();
            Runnable stop=()->{if(expiry)s.now=600_000_000_000L;else s.active=false;};
            var output=new OutputStream(){public void write(int value){bytes.write(value);if(when.equals("bytes"))stop.run();}
                @Override public void write(byte[] b,int off,int len){bytes.write(b,off,len);if(when.equals("bytes"))stop.run();}
                @Override public void flush(){if(when.equals("flush"))stop.run();}};
            if(when.equals("before"))stop.run();reject(()->s.bridge.writeAck(output,ack));if(when.equals("before"))need(bytes.size()==0);
            s.active=true;s.now=0;reject(()->s.flush(ack));reject(()->s.bridge.dispatch(JSON.valueToTree(s.frame(0))));
        }
    }
    @Test void actionAckStopAfterSuccessfulFlushStillCannotAdvanceToNextFrame() throws Exception {
        var s=new Session();s.at(8);var ack=s.bridge.dispatch(JSON.valueToTree(s.frame(8)));var bytes=new ByteArrayOutputStream();
        var output=new OutputStream(){public void write(int value){bytes.write(value);}@Override public void flush(){s.active=false;}};
        reject(()->s.bridge.writeAck(output,ack));need(bytes.size()>4&&s.flushed==8);s.active=true;int calls=s.data.calls;
        reject(()->s.bridge.dispatch(JSON.valueToTree(s.frame(9))));need(s.data.calls==calls);
    }
    @Test void reentrantOracleOrOutputCallbackCannotAcquireBusyBridgeOrContinueWrites() throws Exception {
        var s=new Session();s.at(4);boolean[] denied={false};s.data.after=()->{if(!denied[0]){denied[0]=true;try{s.bridge.dispatch(JSON.valueToTree(action(1)));need(false);}catch(IllegalStateException expected){need(expected.getMessage().equals("PRIVACY_ADMIN_BRIDGE_REJECTED"));}}};
        reject(()->s.send(action(1)));need(denied[0]);
        var writing=new Session();var ack=writing.bridge.authenticate(JSON.valueToTree(base()));int[] writes={0};
        var output=new OutputStream(){public void write(int value){writes[0]++;try{writing.bridge.authenticate(JSON.valueToTree(base()));need(false);}catch(IllegalStateException expected){need(expected.getMessage().equals("PRIVACY_ADMIN_BRIDGE_REJECTED"));}}
            @Override public void write(byte[] b,int off,int len){write(b[off]);}};
        reject(()->writing.bridge.writeAck(output,ack));need(writes[0]==1);
    }
    @Test void eofRejectsEveryIncompletePrefixAndAcceptsOnlySeventeenFlushedDispatches() throws Exception {
        for(int prefix=0;prefix<17;prefix++){var s=new Session();s.before(prefix);reject(()->s.bridge.expectedEof(null));need(s.flushed==prefix);}
        var complete=new Session();complete.full();complete.bridge.expectedEof(null);reject(()->complete.bridge.expectedEof(null));
    }
    @Test void finalAckMustActuallyFlushAndExtraFrameOrMetadataSeventeenCannotReplaceEof() throws Exception {
        var pending=new Session();pending.at(16);var ack=pending.bridge.dispatch(JSON.valueToTree(pending.frame(16)));need(pending.flushed==16);
        reject(()->pending.bridge.expectedEof(null));reject(()->pending.flush(ack));
        var extra=new Session();extra.full();reject(()->extra.bridge.expectedEof(JSON.valueToTree(Map.of("dispatches",17,"actions",9,"registrations",8))));
    }
    @Test void eofAfterReadAndAfterFinalFlushStillNeedsCurrentActivityAndDeadline() throws Exception {
        for(boolean expiry:List.of(false,true)){var s=new Session();s.full();if(expiry)s.now=600_000_000_000L;else s.active=false;
            reject(()->s.bridge.expectedEof(null));s.active=true;s.now=0;reject(()->s.bridge.expectedEof(null));}
    }
    @Test void utf8ValueAndEscapedFrameBoundsRejectBeforeRegistrationAndAllowActualBoundedStrings() throws Exception {
        for(String value:List.of("short","\ud800".repeat(8),"x".repeat(4097),"é".repeat(2050),"\n".repeat(2100))){
            var s=new Session();s.at(5);reject(()->s.send(register(5,"ACCESS",value,"TOKENS")));need(s.flushed==5);}
        var large=new Session();large.at(5);var ack=large.send(register(5,"ACCESS","a".repeat(3400),"TOKENS"));need(ack.get("kind").equals("ACCESS"));
    }
    @Test void assignedEqualPasswordsPreserveTwoRegistrationCountsWithoutInventingKinds(){
        var account=new LinkedHashMap<>(ACCOUNT);account.put("password",ADMIN_PASSWORD);var s=new Session(ADMIN,account,ORIGIN,API,600_000_000_000L);
        var auth=s.bridge.authenticate(JSON.valueToTree(base()));s.flush(auth);s.send(s.frame(0));s.send(s.frame(1));s.send(s.frame(2));
        var ack=s.send(register(4,"PASSWORD",ADMIN_PASSWORD,"INPUTS"));need(((Map<?,?>)ack.get("counts")).get("PASSWORD").equals(2));
    }
    @Test void oraclePendingRoleAndFinalSnapshotRemainRealChecksNotCannedProtocolTrue() throws Exception {
        var role=new Session();role.at(7);role.data.userOverride="ADMIN:1:0";reject(()->role.send(action(2)));need(role.data.mails==0);
        var snapshot=new Session();snapshot.at(16);snapshot.data.graph.get("tareas").values().iterator().next().set(0,"drift");reject(()->snapshot.send(action(9)));need(snapshot.flushed==16);
    }
    @Test void fixtureFactoryCannotBeGrantedByNullOrJsonMetadata() throws Exception {
        reject(()->PrivacyAdminAuthMailBridge.forFixture(null,binding(),ORIGIN,600_000_000_000L));
        var s=new Session();var frame=base();frame.put("owner",Map.of("accepted",true));reject(()->s.bridge.authenticate(JSON.valueToTree(frame)));need(s.data.calls==0);
    }
    private static final List<String> METHODS=List.of(
        "exactAuthAndSeventeenFlushedDispatchesHaveIndependentEightAndNineSequences","inputsCompleteChangesJavaPhaseBeforeAckButUnflushedAckCannotEnableTokens",
        "authRequiresOnlyExactFiveBindingFieldsAndPrimitiveAssignedIdentity","authAckCredentialsAreCopiedImmutableAndNoJsonInputSuppliesThem",
        "credentialsRejectUnknownFieldsWrongTypesLengthsLineBreaksAndMalformedUnicode","originsAndAbsoluteDeadlineAreCanonicalDistinctPositiveAndAtMostSixHundredSeconds",
        "dispatchNeedsAuthFlushedAndAuthCannotBeReplayed","inputRegistrationsRequireAssignedAdminThenCreatedValuesKindsPhaseAndOwnSequence",
        "authTokenRegistrationsAreOnlyOneAccessThenOneRefreshAfterInputsAck","actionNamespaceBindingTypesUnknownFieldsAndIndependentSeqRejectBeforeOracle",
        "actionsCannotSkipReplayOrTurnLabelsIntoProgress","oldVerificationRegistrationMustBeExactAssignedAndBeforeCooldown",
        "replacementVerificationRegistrationRequiresNewAssignedTokenAndBothBeforeOldCheck","mailReplayThirdVerificationAndAdditionalAuthCanNeverExpandEightRegistrations",
        "oldCheckpointAndConfirmedAckCannotBeSkippedForFinalIdempotence","genuineOracleFailureIsSanitizedAndBridgeRemainsInvalidAfterFakeRestoration",
        "stopOrExpiryAfterCallerReadPreventsAnyNewOracleWork","stopOrExpiryAfterOracleCallbackForbidsReturningAckAndFurtherEffects",
        "onlyIdenticalRetainedAckMayWriteAndFailureDoesNotReleasePendingSlot","partialAckAndFlushFailuresAreStickyAndCannotEnableAnyDispatchOrEof",
        "ackStopExpiryBeforeWriteAfterBytesAndAfterFlushCannotClearOrResume","actionAckStopAfterSuccessfulFlushStillCannotAdvanceToNextFrame",
        "reentrantOracleOrOutputCallbackCannotAcquireBusyBridgeOrContinueWrites","eofRejectsEveryIncompletePrefixAndAcceptsOnlySeventeenFlushedDispatches",
        "finalAckMustActuallyFlushAndExtraFrameOrMetadataSeventeenCannotReplaceEof","eofAfterReadAndAfterFinalFlushStillNeedsCurrentActivityAndDeadline",
        "utf8ValueAndEscapedFrameBoundsRejectBeforeRegistrationAndAllowActualBoundedStrings","assignedEqualPasswordsPreserveTwoRegistrationCountsWithoutInventingKinds",
        "oraclePendingRoleAndFinalSnapshotRemainRealChecksNotCannedProtocolTrue","fixtureFactoryCannotBeGrantedByNullOrJsonMetadata");
    /** Closed new-class-only selector; no fixture test or predecessor Oracle suite is selected. */
    public static void main(String[] args){
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());var results=new LinkedHashMap<String,String>();
        var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false,identities=false,privateCode=false;
        try{
            capture.installSystemStreams();need(args.length==0);var own=PrivacyAdminAuthMailBridgeTest.class.getProtectionDomain().getCodeSource().getLocation();
            privateCode=own.equals(PrivacyAdminAuthMailBridge.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(PrivacyAdminAuthMailOracle.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(PrivacyAdminAuthMailOracleTest.FakeData.class.getProtectionDomain().getCodeSource().getLocation());need(privateCode);
            var actual=Arrays.stream(PrivacyAdminAuthMailBridgeTest.class.getDeclaredMethods()).filter(method->method.isAnnotationPresent(Test.class))
                    .map(java.lang.reflect.Method::getName).toList();need(actual.size()==METHODS.size()&&Set.copyOf(actual).equals(Set.copyOf(METHODS)));
            var selections=METHODS.stream().map(name->new PrivacyTestLauncher.Selection(name,PrivacyAdminAuthMailBridgeTest.class.getName(),name)).toList();
            var execute=PrivacyTestLauncher.class.getDeclaredMethod("executeSelections",List.class,org.junit.platform.launcher.LauncherSessionListener.class,boolean.class,Map.class);
            execute.setAccessible(true);outcome=(PrivacyTestLauncher.Outcome)execute.invoke(null,selections,null,false,results);
            identities=results.size()==METHODS.size()&&METHODS.stream().allMatch(results::containsKey);
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}
        finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=privateCode&&identities&&safe&&!outcome.rejected()&&!outcome.secondaryFailure()&&outcome.tests()==METHODS.size();
        for(String method:METHODS)if(!"PASS".equals(results.get(method)))output.println("ADMIN_BRIDGE_CASE name="+method+" status=FAIL");
        output.println("ADMIN_BRIDGE_PURE tests="+outcome.tests()+" expected="+METHODS.size()+" failed="+outcome.failed()+" skipped="+outcome.skipped()
                +" complete="+outcome.complete()+" captureSafe="+safe+" privateCode="+privateCode+" identities="+identities+" passed="+passed);
        if(!passed)System.exit(1);
    }
}
