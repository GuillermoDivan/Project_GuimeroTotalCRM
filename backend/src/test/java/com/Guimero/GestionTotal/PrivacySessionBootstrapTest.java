package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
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

/** Pure DATA with FAKE caller identities/clocks; never admits an application/source owner or creates resources. */
class PrivacySessionBootstrapTest {
    private static final long BUDGET=600_000_000_000L,SAFE=9_007_199_254_740_991L;
    private static final String RUN="20261030000000000-12345678-1234-1234-1234-123456789abc",NONCE="n".repeat(43),ORIGIN="http://127.0.0.1:14567";
    private static final UUID OP=UUID.fromString("12345678-1234-1234-1234-123456789abd"),JVM=UUID.fromString("12345678-1234-1234-1234-123456789abe");
    private static final String NODE="12345678-1234-1234-1234-123456789abf",OTHER="12345678-1234-1234-1234-123456789ac0";
    private static BusinessFixtureOutput.Ids ids(){return new BusinessFixtureOutput.Ids(RUN,OP,JVM);}
    private static ObjectNode node(){return JSON.valueToTree(Map.of("schema",1,"run",RUN,"operation",OP.toString(),"nodeResource",NODE,
            "jvmResource",JVM.toString(),"caseId","SESSION","stage","USER_SESSION","nonce",NONCE,"origin",ORIGIN,"deadlineEpoch",1_600_000L));}
    private static PrivacySessionBootstrap.Data parse(JsonNode node){return PrivacySessionBootstrap.parse(node,ids(),NODE,1_000_000L,1_000_000_000L,0);}
    private static void need(boolean value){if(!value)throw new AssertionError("SESSION_BOOTSTRAP_CONTROL_FAILED");}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    private static void reject(Work work) throws Exception {boolean rejected=false;try{work.run();}catch(IllegalStateException failure){
        rejected="PRIVACY_SESSION_BOOTSTRAP_REJECTED".equals(failure.getMessage())&&failure.getCause()==null&&failure.getSuppressed().length==0;}need(rejected);}
    @Test void nominalTenFieldsRetainTypedDataAndOriginalPreparationBudget(){
        var data=parse(node());need(data.deadlineEpoch()==1_600_000L&&data.deadlineNanos()==BUDGET);
        need(data.base().run().equals(RUN)&&data.base().operation().equals(OP.toString())&&data.base().nodeResource().equals(NODE)
                &&data.base().jvmResource().equals(JVM.toString())&&data.base().nonce().equals(NONCE)&&data.base().origin().equals(ORIGIN));
        need(data.deadlineNanos()-1_000_000_000L==599_000_000_000L);
    }
    @Test void everyMissingFieldAndExtraAliasRejects() throws Exception {
        var fields=new ArrayList<String>();node().fieldNames().forEachRemaining(fields::add);need(fields.size()==10);
        for(String key:fields){var root=node();root.remove(key);reject(()->parse(root));}
        for(String key:List.of("source","profile","owner","apiOrigin","deadlineNanos","preparationNanos","session","port")){
            var root=node();root.put(key,"not-authority");reject(()->parse(root));}
    }
    @Test void nullNonObjectsAndAbsentCallerIdentitiesReject() throws Exception {
        for(JsonNode value:List.of(JSON.nullNode(),JSON.createArrayNode(),JSON.valueToTree("private"),JSON.valueToTree(1),JSON.valueToTree(true)))reject(()->parse(value));
        reject(()->parse(null));reject(()->PrivacySessionBootstrap.parse(node(),null,NODE,1_000_000L,0,0));
        reject(()->PrivacySessionBootstrap.parse(node(),ids(),null,1_000_000L,0,0));
    }
    @Test void schemaRequiresIntegralOneWithoutCoercion() throws Exception {
        for(Object value:List.of(0,2,1.0,"1",true,new BigInteger("18446744073709551616"),Double.NaN)){
            var root=node();root.set("schema",JSON.valueToTree(value));reject(()->parse(root));}
        var root=node();root.putNull("schema");reject(()->parse(root));
    }
    @Test void fixedSessionTagsRejectAuthMailPf04PublicAndFreeStages() throws Exception {
        for(String value:List.of("AUTH_MAIL","ADMIN_AUTH_MAIL","PF04","CONTACT_LIMIT","SESSION ")){var root=node();root.put("caseId",value);reject(()->parse(root));}
        for(String value:List.of("ADMIN_AUTH_MAIL","PUBLIC_AUTH_MAIL","BOOTSTRAP_ONLY","USER","SESSION","USER_SESSION ")){
            var root=node();root.put("stage",value);reject(()->parse(root));}
        for(String key:List.of("caseId","stage")){var root=node();root.put(key,1);reject(()->parse(root));}
    }
    @Test void allSixBaseFieldsRequirePrimitiveText() throws Exception {
        for(String key:List.of("run","operation","nodeResource","jvmResource","nonce","origin"))
            for(JsonNode value:List.of(JSON.nullNode(),JSON.createArrayNode(),JSON.createObjectNode(),JSON.valueToTree(1),JSON.valueToTree(true))){
                var root=node();root.set(key,value);reject(()->parse(root));}
    }
    @Test void runRequiresSeventeenDigitsAndCanonicalUuidBoundToCaller() throws Exception {
        need(RUN.length()==54);
        for(String value:List.of(RUN.toUpperCase(Locale.ROOT),RUN.substring(1),"x"+RUN.substring(1),RUN+" ",RUN.replace("abc","abd"))){
            var root=node();root.put("run",value);reject(()->parse(root));}
        reject(()->PrivacySessionBootstrap.parse(node(),new BusinessFixtureOutput.Ids(RUN.replace("abc","abd"),OP,JVM),NODE,1_000_000L,0,0));
    }
    @Test void operationJvmAndNodeRequireDistinctCanonicalBindings() throws Exception {
        for(String key:List.of("operation","jvmResource","nodeResource"))for(String value:List.of("bad",NODE.toUpperCase(Locale.ROOT),NODE+" ","0".repeat(36))){
            var root=node();root.put(key,value);reject(()->parse(root));}
        for(String key:List.of("operation","jvmResource")){var root=node();root.put(key,OTHER);reject(()->parse(root));}
        var same=node();same.put("nodeResource",JVM.toString());reject(()->PrivacySessionBootstrap.parse(same,ids(),JVM.toString(),1_000_000L,0,0));
    }
    @Test void arbitraryPastedNodeUuidCannotReplaceControlIdentity() throws Exception {
        var root=node();root.put("nodeResource",OTHER);reject(()->parse(root));
        for(String expected:List.of(OTHER,"bad",NODE.toUpperCase(Locale.ROOT),NODE+" "))
            reject(()->PrivacySessionBootstrap.parse(node(),ids(),expected,1_000_000L,0,0));
    }
    @Test void equalMetadataIsDataNotOriginalReferenceAuthority(){
        var clone=new BusinessFixtureOutput.Ids(new String(RUN),UUID.fromString(OP.toString()),UUID.fromString(JVM.toString()));
        need(PrivacySessionBootstrap.parse(node(),clone,new String(NODE),1_000_000L,0,0).base().run().equals(RUN));
        // Acceptance of equal values intentionally does not claim original owner/control reference admission.
    }
    @Test void nonceIsExactlyFortyThreeBase64urlCharacters() throws Exception {
        for(String value:List.of("n".repeat(42),"n".repeat(44),"n".repeat(42)+"+","n".repeat(42)+"/","n".repeat(42)+"=","n".repeat(42)+"\n","n".repeat(42)+"\0")){
            var root=node();root.put("nonce",value);reject(()->parse(root));}
        var root=node();root.put("nonce","A".repeat(41)+"_-");need(parse(root).base().nonce().length()==43);
    }
    @Test void canonicalLoopbackAcceptsOnlyExplicitEphemeralPorts() throws Exception {
        for(int port:List.of(1024,14567,65535)){var root=node();root.put("origin","http://127.0.0.1:"+port);need(parse(root).base().origin().equals(root.path("origin").textValue()));}
        for(String origin:List.of("http://127.0.0.1:1023","http://127.0.0.1:65536","http://127.0.0.1:8080","http://127.0.0.1:4200",
                "http://127.0.0.1:014567","http://127.0.0.1:+14567","http://127.0.0.1","http://localhost:14567","http://[::1]:14567","https://127.0.0.1:14567")){
            var root=node();root.put("origin",origin);reject(()->parse(root));}
    }
    @Test void originUserinfoPathQueryFragmentAndMalformedUriRejectPrivately() throws Exception {
        for(String origin:List.of(ORIGIN+"/",ORIGIN+"/../",ORIGIN+"?private="+NONCE,ORIGIN+"#"+NONCE,"http://private:secret@127.0.0.1:14567",
                ORIGIN+"%2f",ORIGIN+"\\private"," "+ORIGIN,ORIGIN+"\n","x".repeat(65),"http://[private")){
            var root=node();root.put("origin",origin);reject(()->parse(root));}
    }
    @Test void deadlineRequiresIntegralSafeNumberWithoutStringOrOverflow() throws Exception {
        for(Object value:List.of("1600000",1_600_000.0,1_600_000.5,true,Double.NaN,Double.POSITIVE_INFINITY,Double.NEGATIVE_INFINITY,
                new BigInteger("18446744073709551616"),SAFE+1)){
            var root=node();root.set("deadlineEpoch",JSON.valueToTree(value));reject(()->parse(root));}
        var root=node();root.putNull("deadlineEpoch");reject(()->parse(root));
    }
    @Test void expiryZeroAndOverSixHundredSecondsRejectWhileExactMaxAndOneMsPass() throws Exception {
        for(long end:List.of(-1L,0L,999_999L,1_000_000L,1_600_001L)){var root=node();root.put("deadlineEpoch",end);reject(()->parse(root));}
        var root=node();root.put("deadlineEpoch",1_000_001L);need(PrivacySessionBootstrap.parse(root,ids(),NODE,1_000_000L,0,0).deadlineNanos()==1_000_000L);
        need(PrivacySessionBootstrap.parse(node(),ids(),NODE,1_000_000L,0,0).deadlineNanos()==BUDGET);
    }
    @Test void wallClockSkewAndUnsafeCallerEpochRejectWithoutLongOverflow() throws Exception {
        for(long now:List.of(-1L,SAFE+1,Long.MAX_VALUE,0L,1_600_000L,1_600_001L))
            reject(()->PrivacySessionBootstrap.parse(node(),ids(),NODE,now,0,0));
        var root=node();root.put("deadlineEpoch",SAFE);var data=PrivacySessionBootstrap.parse(root,ids(),NODE,SAFE-600_000L,0,0);
        need(data.deadlineEpoch()==SAFE&&data.deadlineNanos()==BUDGET);
    }
    @Test void preparationElapsedSubtractsOriginalBudgetWithoutRenewal() throws Exception {
        for(long now:List.of(0L,1L,100_000_000_000L,599_999_999_999L))
            need(PrivacySessionBootstrap.parse(node(),ids(),NODE,1_000_000L,now,0).deadlineNanos()==BUDGET);
        for(long now:List.of(BUDGET,BUDGET+1))reject(()->PrivacySessionBootstrap.parse(node(),ids(),NODE,1_000_000L,now,0));
    }
    @Test void effectiveRemainingIsMinimumOfEpochAndOriginalMonotonicBudget(){
        var root=node();root.put("deadlineEpoch",1_100_000L);
        need(PrivacySessionBootstrap.parse(root,ids(),NODE,1_000_000L,20_000_000_000L,0).deadlineNanos()==120_000_000_000L);
        need(PrivacySessionBootstrap.parse(root,ids(),NODE,1_000_000L,550_000_000_000L,0).deadlineNanos()==BUDGET);
        need(PrivacySessionBootstrap.parse(root,ids(),NODE,1_000_000L,500_000_000_000L,0).deadlineNanos()==BUDGET);
    }
    @Test void negativeNanoOriginsAndLegitimateElapsedWrapPass() throws Exception {
        need(PrivacySessionBootstrap.parse(node(),ids(),NODE,1_000_000L,-1_000_000_000L,-2_000_000_000L).deadlineNanos()==598_000_000_000L);
        long now=Long.MIN_VALUE+1000,preparation=Long.MAX_VALUE-999;
        need(now-preparation==2000&&PrivacySessionBootstrap.parse(node(),ids(),NODE,1_000_000L,now,preparation).deadlineNanos()-now==BUDGET-2000);
        need(PrivacySessionBootstrap.parse(node(),ids(),NODE,1_000_000L,Long.MIN_VALUE,Long.MAX_VALUE).deadlineNanos()-Long.MIN_VALUE==BUDGET-1);
        reject(()->PrivacySessionBootstrap.parse(node(),ids(),NODE,1_000_000L,1999,2000));
        reject(()->PrivacySessionBootstrap.parse(node(),ids(),NODE,1_000_000L,Long.MAX_VALUE,-1));
        reject(()->PrivacySessionBootstrap.parse(node(),ids(),NODE,1_000_000L,Long.MIN_VALUE+BUDGET-1,Long.MAX_VALUE));
    }
    @Test void wrappedDeadlineRetainsBoundedDifferenceAtSubsequentGates(){
        var root=node();root.put("deadlineEpoch",1_000_001L);long now=Long.MAX_VALUE-1;
        var data=PrivacySessionBootstrap.parse(root,ids(),NODE,1_000_000L,now,now);need(data.deadlineNanos()<0);
        need(data.deadlineNanos()-now==1_000_000L&&data.deadlineNanos()-(now+999_999L)==1);
        need(data.deadlineNanos()-(now+1_000_000L)==0&&data.deadlineNanos()-(now+1_000_001L)<0);
        need(PrivacySessionBootstrap.parse(node(),ids(),NODE,1_000_000L,Long.MIN_VALUE,Long.MIN_VALUE).deadlineNanos()-Long.MIN_VALUE==BUDGET);
    }
    @Test void mutationCannotChangeParsedRecordsOrExposePrivateValues(){
        var root=node();var data=parse(root);root.put("nonce","changed-private");root.put("origin","http://private.invalid");root.remove("run");root.put("deadlineEpoch",0);
        need(data.base().nonce().equals(NONCE)&&data.base().origin().equals(ORIGIN)&&data.base().run().equals(RUN)&&data.deadlineEpoch()==1_600_000L);
        need(data.toString().equals("SESSION_BOOTSTRAP_PRIVATE")&&data.base().toString().equals("SESSION_BOOTSTRAP_BASE_PRIVATE"));
    }
    @Test void recordsAndSignatureHaveNoProfileStageFactoryOrResourceCreator(){
        need(PrivacySessionBootstrap.Data.class.isRecord()&&PrivacySessionBootstrap.Base.class.isRecord());
        need(Arrays.stream(PrivacySessionBootstrap.Base.class.getRecordComponents()).allMatch(c->c.getType()==String.class));
        need(Arrays.stream(PrivacySessionBootstrap.Data.class.getRecordComponents()).map(RecordComponent::getType).toList()
                .equals(List.of(PrivacySessionBootstrap.Base.class,long.class,long.class)));
        var methods=Arrays.stream(PrivacySessionBootstrap.class.getDeclaredMethods()).filter(m->m.getName().equals("parse")).toList();
        need(methods.size()==1&&List.of(methods.getFirst().getParameterTypes()).equals(List.of(JsonNode.class,BusinessFixtureOutput.Ids.class,String.class,long.class,long.class,long.class)));
    }
    @Test void detectorPositiveAndNegativeControlsInspectOriginalRamBeforeProjection() throws Exception {
        var registry=new PrivacyCanaries();registry.register(PrivacyCanaries.Kind.BODY,"fictitious-bootstrap-control-private");
        try(var positive=new PrivacyCanaries.Capture(Set.of(PrivacyCanaries.Sink.DIAGNOSTIC))){
            positive.stream(PrivacyCanaries.Sink.DIAGNOSTIC).write("fictitious-bootstrap-control-private".getBytes(StandardCharsets.UTF_8));
            positive.close();need(positive.evaluate(registry).state()==PrivacyCanaries.State.LEAK);}
        try(var negative=new PrivacyCanaries.Capture(Set.of(PrivacyCanaries.Sink.DIAGNOSTIC))){
            negative.stream(PrivacyCanaries.Sink.DIAGNOSTIC).write("SAFE_CONTROL".getBytes(StandardCharsets.UTF_8));
            negative.close();need(negative.evaluate(registry).state()==PrivacyCanaries.State.CLEAN);}
    }
    private static final List<String> METHODS=List.of(
        "nominalTenFieldsRetainTypedDataAndOriginalPreparationBudget","everyMissingFieldAndExtraAliasRejects","nullNonObjectsAndAbsentCallerIdentitiesReject",
        "schemaRequiresIntegralOneWithoutCoercion","fixedSessionTagsRejectAuthMailPf04PublicAndFreeStages","allSixBaseFieldsRequirePrimitiveText",
        "runRequiresSeventeenDigitsAndCanonicalUuidBoundToCaller","operationJvmAndNodeRequireDistinctCanonicalBindings","arbitraryPastedNodeUuidCannotReplaceControlIdentity",
        "equalMetadataIsDataNotOriginalReferenceAuthority","nonceIsExactlyFortyThreeBase64urlCharacters","canonicalLoopbackAcceptsOnlyExplicitEphemeralPorts",
        "originUserinfoPathQueryFragmentAndMalformedUriRejectPrivately","deadlineRequiresIntegralSafeNumberWithoutStringOrOverflow",
        "expiryZeroAndOverSixHundredSecondsRejectWhileExactMaxAndOneMsPass","wallClockSkewAndUnsafeCallerEpochRejectWithoutLongOverflow",
        "preparationElapsedSubtractsOriginalBudgetWithoutRenewal","effectiveRemainingIsMinimumOfEpochAndOriginalMonotonicBudget",
        "negativeNanoOriginsAndLegitimateElapsedWrapPass","wrappedDeadlineRetainsBoundedDifferenceAtSubsequentGates","mutationCannotChangeParsedRecordsOrExposePrivateValues",
        "recordsAndSignatureHaveNoProfileStageFactoryOrResourceCreator","detectorPositiveAndNegativeControlsInspectOriginalRamBeforeProjection");
    /** Exact JUnit MethodSource identities; original exceptions/messages never cross this boundary. */
    public static void main(String[] args){
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());var results=new LinkedHashMap<String,String>();
        var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false,identities=false,privateCode=false;
        try{
            capture.installSystemStreams();need(args.length==0);var own=PrivacySessionBootstrapTest.class.getProtectionDomain().getCodeSource().getLocation();
            privateCode=own.equals(PrivacySessionBootstrap.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(BusinessFixtureOutput.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(BusinessBrowserProtocol.class.getProtectionDomain().getCodeSource().getLocation());need(privateCode);
            var actual=Arrays.stream(PrivacySessionBootstrapTest.class.getDeclaredMethods()).filter(m->m.isAnnotationPresent(Test.class)).map(Method::getName).toList();
            need(actual.size()==METHODS.size()&&Set.copyOf(actual).equals(Set.copyOf(METHODS)));
            var selections=METHODS.stream().map(name->new PrivacyTestLauncher.Selection(name,PrivacySessionBootstrapTest.class.getName(),name)).toList();
            var execute=PrivacyTestLauncher.class.getDeclaredMethod("executeSelections",List.class,LauncherSessionListener.class,boolean.class,Map.class);
            execute.setAccessible(true);outcome=(PrivacyTestLauncher.Outcome)execute.invoke(null,selections,null,false,results);
            identities=results.size()==METHODS.size()&&METHODS.stream().allMatch(results::containsKey);
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}
        finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=privateCode&&identities&&safe&&outcome.complete()&&outcome.failed()==0&&outcome.skipped()==0
                &&!outcome.rejected()&&!outcome.secondaryFailure()&&outcome.tests()==METHODS.size();
        for(String name:METHODS)output.println("SESSION_BOOTSTRAP_CASE name="+name+" status="+results.getOrDefault(name,"MISSING"));
        output.println("SESSION_BOOTSTRAP_PURE tests="+outcome.tests()+" expected="+METHODS.size()+" failed="+outcome.failed()+" skipped="+outcome.skipped()
                +" complete="+outcome.complete()+" captureSafe="+safe+" privateCode="+privateCode+" identities="+identities+" passed="+passed);
        if(!passed)System.exit(1);
    }
}
