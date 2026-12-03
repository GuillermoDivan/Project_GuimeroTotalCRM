package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.platform.launcher.LauncherSessionListener;

import static com.Guimero.GestionTotal.BusinessBrowserProtocol.JSON;

/** Pure typed data/clock controls. No fixture/session/admission, sockets, browser, SQL/SMTP or clock mutation. */
class PrivacyAdminBootstrapTest {
    private static final long BUDGET=600_000_000_000L,SAFE=9_007_199_254_740_991L;
    private static final String RUN="20261029210055000-12345678-1234-1234-1234-123456789abc",NONCE="n".repeat(43),ORIGIN="http://127.0.0.1:14567";
    private static final UUID OP=UUID.fromString("12345678-1234-1234-1234-123456789abd"),JVM=UUID.fromString("12345678-1234-1234-1234-123456789abe");
    private static final String NODE="12345678-1234-1234-1234-123456789abf";
    private static BusinessFixtureOutput.Ids ids(){return new BusinessFixtureOutput.Ids(RUN,OP,JVM);}
    private static ObjectNode node(){return JSON.valueToTree(Map.of("schema",1,"caseId","AUTH_MAIL","stage","ADMIN_AUTH_MAIL","run",RUN,
            "operation",OP.toString(),"nodeResource",NODE,"jvmResource",JVM.toString(),"nonce",NONCE,"origin",ORIGIN,"deadlineEpoch",1_600_000L));}
    private static PrivacyAdminBootstrap.Data parse(JsonNode node){return PrivacyAdminBootstrap.parse(node,ids(),1_000_000L,1_000_000_000L,0);}
    private static void need(boolean value){if(!value)throw new AssertionError("ADMIN_BOOTSTRAP_CONTROL_FAILED");}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    private static void reject(Work work) throws Exception {boolean rejected=false;try{work.run();}catch(IllegalStateException failure){
        rejected="PRIVACY_ADMIN_BOOTSTRAP_REJECTED".equals(failure.getMessage())&&failure.getCause()==null&&failure.getSuppressed().length==0;}need(rejected);}
    @Test void nominalExactTenFieldsRetainBaseEpochAndOriginalPreparationDeadline(){
        var data=parse(node());need(data.deadlineEpoch()==1_600_000L&&data.deadlineNanos()==BUDGET);
        need(data.base().run().equals(RUN)&&data.base().operation().equals(OP.toString())&&data.base().nodeResource().equals(NODE)
                &&data.base().jvmResource().equals(JVM.toString())&&data.base().nonce().equals(NONCE)&&data.base().origin().equals(ORIGIN));
        need(data.deadlineNanos()-1_000_000_000L==599_000_000_000L);
    }
    @Test void everyMissingFieldAndAnyExtraAliasAreRejected() throws Exception {
        var fields=new ArrayList<String>();node().fieldNames().forEachRemaining(fields::add);need(fields.size()==10);
        for(String key:fields){var value=node();value.remove(key);reject(()->parse(value));}
        for(String key:List.of("source","profile","deadlineStage","expectedDispatches","owner","admin")){var value=node();value.put(key,"not-authority");reject(()->parse(value));}
    }
    @Test void nullNonObjectAndMissingIdsNeverCoerceToBootstrapData() throws Exception {
        for(JsonNode value:List.of(JSON.nullNode(),JSON.createArrayNode(),JSON.valueToTree("private"),JSON.valueToTree(1),JSON.valueToTree(true)))reject(()->parse(value));
        reject(()->parse(null));reject(()->PrivacyAdminBootstrap.parse(node(),null,1_000_000L,0,0));
    }
    @Test void schemaRequiresIntegralOneNotStringFractionBooleanOrOversizedNumber() throws Exception {
        for(Object value:List.of(0,2,1.0,"1",true,new BigInteger("18446744073709551616"),Double.NaN)){
            var root=node();root.set("schema",JSON.valueToTree(value));reject(()->parse(root));}
        var root=node();root.putNull("schema");reject(()->parse(root));
    }
    @Test void sourceFixedAdminStageAndAuthMailCaseRejectPublicBuildAndOtherAliases() throws Exception {
        for(String stage:List.of("PUBLIC_AUTH_MAIL","BOOTSTRAP_ONLY","BUILD_REGISTER_INPUTS","ADMIN","AUTH_MAIL","ADMIN_AUTH_MAIL ")){
            var root=node();root.put("stage",stage);reject(()->parse(root));}
        for(String caseId:List.of("ADMIN","ADMIN_AUTH_MAIL","SESSION","CONTACT_LIMIT","AUTH_MAIL ")){var root=node();root.put("caseId",caseId);reject(()->parse(root));}
        for(String key:List.of("caseId","stage")){var root=node();root.put(key,1);reject(()->parse(root));}
    }
    @Test void allSixBaseFieldsRequirePrimitiveTextNotObjectsArraysNullOrNumbers() throws Exception {
        for(String key:List.of("run","operation","nodeResource","jvmResource","nonce","origin"))
            for(JsonNode value:List.of(JSON.nullNode(),JSON.createArrayNode(),JSON.createObjectNode(),JSON.valueToTree(1),JSON.valueToTree(true))){
                var root=node();root.set(key,value);reject(()->parse(root));}
    }
    @Test void runIsExactFiftyFourCharacterDateAndLowercaseUuidBoundToIds() throws Exception {
        for(String value:List.of(RUN.toUpperCase(Locale.ROOT),RUN.substring(1),"x"+RUN.substring(1),RUN+" ",RUN.replace("abc","abd"))){
            var root=node();root.put("run",value);reject(()->parse(root));}
        need(RUN.length()==54);var other=new BusinessFixtureOutput.Ids(RUN.replace("abc","abd"),OP,JVM);
        reject(()->PrivacyAdminBootstrap.parse(node(),other,1_000_000L,0,0));
    }
    @Test void operationAndJvmIdsMustMatchCallerValuesAndNodeIdMustBeDistinctCanonicalUuid() throws Exception {
        for(String key:List.of("operation","jvmResource","nodeResource"))for(String value:List.of("bad",NODE.toUpperCase(Locale.ROOT),NODE+" ","0".repeat(36))){
            var root=node();root.put(key,value);reject(()->parse(root));}
        var mismatch=node();mismatch.put("operation",NODE);reject(()->parse(mismatch));
        var resource=node();resource.put("jvmResource",NODE);reject(()->parse(resource));
        var same=node();same.put("nodeResource",JVM.toString());reject(()->parse(same));
    }
    @Test void idsValueEqualityIsDataValidationNotOriginalReferenceOwnership() throws Exception {
        var copy=new BusinessFixtureOutput.Ids(new String(RUN),UUID.fromString(OP.toString()),UUID.fromString(JVM.toString()));
        need(PrivacyAdminBootstrap.parse(node(),copy,1_000_000L,0,0).base().run().equals(RUN));
        reject(()->PrivacyAdminBootstrap.parse(node(),new BusinessFixtureOutput.Ids(RUN,UUID.fromString(NODE),JVM),1_000_000L,0,0));
        reject(()->PrivacyAdminBootstrap.parse(node(),new BusinessFixtureOutput.Ids(RUN,OP,UUID.fromString(NODE)),1_000_000L,0,0));
    }
    @Test void nonceIsExactlyFortyThreeBase64urlCharactersWithoutCoercion() throws Exception {
        for(String value:List.of("n".repeat(42),"n".repeat(44),"n".repeat(42)+"+","n".repeat(42)+"/","n".repeat(42)+"=","n".repeat(42)+"\n","n".repeat(42)+"\0")){
            var root=node();root.put("nonce",value);reject(()->parse(root));}
        var valid=node();valid.put("nonce","A".repeat(41)+"_-");need(parse(valid).base().nonce().length()==43);
    }
    @Test void canonicalLoopbackOriginsAcceptOnlyValidExplicitEphemeralPorts() throws Exception {
        for(int port:List.of(1024,14567,65535)){var root=node();root.put("origin","http://127.0.0.1:"+port);need(parse(root).base().origin().equals(root.path("origin").textValue()));}
        for(String origin:List.of("http://127.0.0.1:1023","http://127.0.0.1:65536","http://127.0.0.1:8080","http://127.0.0.1:4200",
                "http://127.0.0.1:014567","http://127.0.0.1:+14567","http://127.0.0.1","http://localhost:14567","http://[::1]:14567","https://127.0.0.1:14567")){
            var root=node();root.put("origin",origin);reject(()->parse(root));}
    }
    @Test void originTraversalUserinfoQueryFragmentEscapingAndMalformedUriArePrivateRejections() throws Exception {
        for(String origin:List.of(ORIGIN+"/",ORIGIN+"/../",ORIGIN+"?secret="+NONCE,ORIGIN+"#"+NONCE,"http://private:secret@127.0.0.1:14567",
                "http://127.0.0.1:14567%2f","http://127.0.0.1:14567\\private"," "+ORIGIN,ORIGIN+"\n","x".repeat(65),"http://[private")){
            var root=node();root.put("origin",origin);reject(()->parse(root));}
    }
    @Test void deadlineRequiresIntegralSafeJsNumberWithoutStringFloatNaNOrOverflow() throws Exception {
        for(Object value:List.of("1600000",1_600_000.0,1_600_000.5,true,Double.NaN,Double.POSITIVE_INFINITY,Double.NEGATIVE_INFINITY,
                new BigInteger("18446744073709551616"),SAFE+1)){
            var root=node();root.set("deadlineEpoch",JSON.valueToTree(value));reject(()->parse(root));}
        var nullEnd=node();nullEnd.putNull("deadlineEpoch");reject(()->parse(nullEnd));
    }
    @Test void epochExpirySixHundredSecondWindowAndSafeCallerBoundsAreExact() throws Exception {
        for(long end:List.of(-1L,0L,999_999L,1_000_000L,1_600_001L)){var root=node();root.put("deadlineEpoch",end);reject(()->parse(root));}
        for(long now:List.of(-1L,SAFE+1,Long.MAX_VALUE))reject(()->PrivacyAdminBootstrap.parse(node(),ids(),now,0,0));
        var minimum=node();minimum.put("deadlineEpoch",1_000_001L);need(PrivacyAdminBootstrap.parse(minimum,ids(),1_000_000L,0,0).deadlineNanos()==1_000_000L);
        need(PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,0,0).deadlineNanos()==BUDGET);
    }
    @Test void maximumSafeJsDeadlineCanBeRetainedWithoutWallArithmeticOverflow(){
        var root=node();root.put("deadlineEpoch",SAFE);var parsed=PrivacyAdminBootstrap.parse(root,ids(),SAFE-600_000L,0,0);
        need(parsed.deadlineEpoch()==SAFE&&parsed.deadlineNanos()==BUDGET);
    }
    @Test void preparationElapsedIsSubtractedRatherThanRenewingNowPlusSixHundredSeconds() throws Exception {
        for(long now:List.of(1L,100_000_000_000L,599_999_999_999L)){
            var parsed=PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,now,0);need(parsed.deadlineNanos()==BUDGET&&parsed.deadlineNanos()-now==BUDGET-now);}
        for(long now:List.of(BUDGET,BUDGET+1))reject(()->PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,now,0));
    }
    @Test void remainingIsMinimumOfEpochWindowAndOriginalMonotonicBudget(){
        var root=node();root.put("deadlineEpoch",1_100_000L);
        var wall=PrivacyAdminBootstrap.parse(root,ids(),1_000_000L,20_000_000_000L,0);need(wall.deadlineNanos()==120_000_000_000L);
        var mono=PrivacyAdminBootstrap.parse(root,ids(),1_000_000L,550_000_000_000L,0);need(mono.deadlineNanos()==BUDGET);
        var equal=PrivacyAdminBootstrap.parse(root,ids(),1_000_000L,500_000_000_000L,0);need(equal.deadlineNanos()==BUDGET);
    }
    @Test void negativeNanoTimeAndLegitimateWrapAreValidButBackwardOrUnboundedElapsedRejects() throws Exception {
        var parsed=PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,-1_000_000_000L,-2_000_000_000L);need(parsed.deadlineNanos()==598_000_000_000L);
        reject(()->PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,1999,2000));
        reject(()->PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,Long.MAX_VALUE,-1));
        long now=Long.MIN_VALUE+1000,preparation=Long.MAX_VALUE-999;
        var wrapped=PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,now,preparation);
        need(now-preparation==2000&&wrapped.deadlineNanos()-now==BUDGET-2000);
        need(PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,Long.MIN_VALUE,Long.MAX_VALUE).deadlineNanos()-Long.MIN_VALUE==BUDGET-1);
        reject(()->PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,Long.MIN_VALUE+1000,Long.MIN_VALUE+1001));
        reject(()->PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,Long.MAX_VALUE-1001,Long.MAX_VALUE-1000));
        reject(()->PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,Long.MIN_VALUE+BUDGET-1,Long.MAX_VALUE));
    }
    @Test void absoluteDeadlineAdditionMayWrapWhileRetainingTheSameBoundedRemainingWindow() throws Exception {
        var root=node();root.put("deadlineEpoch",1_000_001L);
        long nearMax=Long.MAX_VALUE-1;var wrapped=PrivacyAdminBootstrap.parse(root,ids(),1_000_000L,nearMax,nearMax);
        need(wrapped.deadlineNanos()<0&&wrapped.deadlineNanos()-nearMax==1_000_000L);
        long now=Long.MAX_VALUE-1_000_000L;need(PrivacyAdminBootstrap.parse(root,ids(),1_000_000L,now,now).deadlineNanos()==Long.MAX_VALUE);
        need(PrivacyAdminBootstrap.parse(root,ids(),1_000_000L,Long.MIN_VALUE,Long.MIN_VALUE).deadlineNanos()==Long.MIN_VALUE+1_000_000L);
        for(long preparation:List.of(Long.MAX_VALUE-1000,Long.MIN_VALUE+1000,-1L,0L)){
            long current=preparation+2000;var data=PrivacyAdminBootstrap.parse(node(),ids(),1_000_000L,current,preparation);
            need(data.deadlineNanos()-current==BUDGET-2000&&data.deadlineNanos()-preparation==BUDGET);
        }
    }
    @Test void repeatedPureParseWithFrozenEpochCannotRenewOriginalPreparationCap(){
        var root=node();for(long now:List.of(0L,1L,50_000_000_000L,599_000_000_000L))need(PrivacyAdminBootstrap.parse(root,ids(),1_000_000L,now,0).deadlineNanos()==BUDGET);
        var before=PrivacyAdminBootstrap.parse(root,ids(),1_000_000L,0,0);root.put("deadlineEpoch",1_000_001L);
        need(before.deadlineNanos()==BUDGET&&before.deadlineEpoch()==1_600_000L);
    }
    @Test void parsedDataRetainsNoMutableJsonAliasAndToStringsExposeOnlyPrivateLiterals(){
        var root=node();var parsed=parse(root);root.put("nonce","changed-private");root.put("origin","http://private.invalid");root.remove("run");root.put("deadlineEpoch",0);
        need(parsed.base().nonce().equals(NONCE)&&parsed.base().origin().equals(ORIGIN)&&parsed.base().run().equals(RUN)&&parsed.deadlineEpoch()==1_600_000L);
        need(parsed.toString().equals("ADMIN_BOOTSTRAP_PRIVATE")&&parsed.base().toString().equals("ADMIN_BOOTSTRAP_BASE_PRIVATE"));
    }
    @Test void recordsAreOnlyImmutableDataAndParserHasNoFreeStageOrAdmissionArgument(){
        need(PrivacyAdminBootstrap.Data.class.isRecord()&&PrivacyAdminBootstrap.Base.class.isRecord());
        need(Arrays.stream(PrivacyAdminBootstrap.Base.class.getRecordComponents()).allMatch(c->c.getType()==String.class));
        need(Arrays.stream(PrivacyAdminBootstrap.Data.class.getRecordComponents()).map(RecordComponent::getType).toList()
                .equals(List.of(PrivacyAdminBootstrap.Base.class,long.class,long.class)));
        var methods=Arrays.stream(PrivacyAdminBootstrap.class.getDeclaredMethods()).filter(m->m.getName().equals("parse")).toList();
        need(methods.size()==1&&List.of(methods.getFirst().getParameterTypes()).equals(List.of(JsonNode.class,BusinessFixtureOutput.Ids.class,long.class,long.class,long.class)));
    }
    private static final List<String> METHODS=List.of(
        "nominalExactTenFieldsRetainBaseEpochAndOriginalPreparationDeadline","everyMissingFieldAndAnyExtraAliasAreRejected",
        "nullNonObjectAndMissingIdsNeverCoerceToBootstrapData","schemaRequiresIntegralOneNotStringFractionBooleanOrOversizedNumber",
        "sourceFixedAdminStageAndAuthMailCaseRejectPublicBuildAndOtherAliases","allSixBaseFieldsRequirePrimitiveTextNotObjectsArraysNullOrNumbers",
        "runIsExactFiftyFourCharacterDateAndLowercaseUuidBoundToIds","operationAndJvmIdsMustMatchCallerValuesAndNodeIdMustBeDistinctCanonicalUuid",
        "idsValueEqualityIsDataValidationNotOriginalReferenceOwnership","nonceIsExactlyFortyThreeBase64urlCharactersWithoutCoercion",
        "canonicalLoopbackOriginsAcceptOnlyValidExplicitEphemeralPorts","originTraversalUserinfoQueryFragmentEscapingAndMalformedUriArePrivateRejections",
        "deadlineRequiresIntegralSafeJsNumberWithoutStringFloatNaNOrOverflow","epochExpirySixHundredSecondWindowAndSafeCallerBoundsAreExact",
        "maximumSafeJsDeadlineCanBeRetainedWithoutWallArithmeticOverflow","preparationElapsedIsSubtractedRatherThanRenewingNowPlusSixHundredSeconds",
        "remainingIsMinimumOfEpochWindowAndOriginalMonotonicBudget","negativeNanoTimeAndLegitimateWrapAreValidButBackwardOrUnboundedElapsedRejects",
        "absoluteDeadlineAdditionMayWrapWhileRetainingTheSameBoundedRemainingWindow","repeatedPureParseWithFrozenEpochCannotRenewOriginalPreparationCap",
        "parsedDataRetainsNoMutableJsonAliasAndToStringsExposeOnlyPrivateLiterals","recordsAreOnlyImmutableDataAndParserHasNoFreeStageOrAdmissionArgument");
    /** Exact class/method allowlist; original exception/functional content never crosses this boundary. */
    public static void main(String[] args){
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());var results=new LinkedHashMap<String,String>();
        var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false,identities=false,privateCode=false;
        try{
            capture.installSystemStreams();need(args.length==0);var own=PrivacyAdminBootstrapTest.class.getProtectionDomain().getCodeSource().getLocation();
            privateCode=own.equals(PrivacyAdminBootstrap.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(BusinessFixtureOutput.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(com.Guimero.GestionTotal.BusinessBrowserProtocol.class.getProtectionDomain().getCodeSource().getLocation());need(privateCode);
            var actual=Arrays.stream(PrivacyAdminBootstrapTest.class.getDeclaredMethods()).filter(m->m.isAnnotationPresent(Test.class)).map(Method::getName).toList();
            need(actual.size()==METHODS.size()&&Set.copyOf(actual).equals(Set.copyOf(METHODS)));
            var selections=METHODS.stream().map(name->new PrivacyTestLauncher.Selection(name,PrivacyAdminBootstrapTest.class.getName(),name)).toList();
            var execute=PrivacyTestLauncher.class.getDeclaredMethod("executeSelections",List.class,LauncherSessionListener.class,boolean.class,Map.class);
            execute.setAccessible(true);outcome=(PrivacyTestLauncher.Outcome)execute.invoke(null,selections,null,false,results);
            identities=results.size()==METHODS.size()&&METHODS.stream().allMatch(results::containsKey);
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}
        finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=privateCode&&identities&&safe&&!outcome.rejected()&&!outcome.secondaryFailure()&&outcome.tests()==METHODS.size();
        for(String name:METHODS)if(!"PASS".equals(results.get(name)))output.println("ADMIN_BOOTSTRAP_CASE name="+name+" status=FAIL");
        output.println("ADMIN_BOOTSTRAP_PURE tests="+outcome.tests()+" expected="+METHODS.size()+" failed="+outcome.failed()+" skipped="+outcome.skipped()
                +" complete="+outcome.complete()+" captureSafe="+safe+" privateCode="+privateCode+" identities="+identities+" passed="+passed);
        if(!passed)System.exit(1);
    }
}
