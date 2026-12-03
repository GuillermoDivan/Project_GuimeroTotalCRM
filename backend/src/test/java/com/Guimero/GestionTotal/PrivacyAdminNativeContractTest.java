package com.Guimero.GestionTotal;

import java.io.InputStream;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.platform.launcher.LauncherSessionListener;

/** Pure contract/denial/projection controls. Never invokes PF04, Main, real owner setup, broker, or application effects. */
class PrivacyAdminNativeContractTest {
    private static void need(boolean value){if(!value)throw new AssertionError("ADMIN_NATIVE_CONTRACT_CONTROL_FAILED");}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    private static void rejected(Work work) throws Exception {boolean denied=false;try{work.run();}catch(IllegalStateException failure){denied=failure.getCause()==null&&failure.getSuppressed().length==0;}need(denied);}
    private static Map<?,?> projection(boolean capture,boolean sequence,boolean eof,boolean broker,boolean backend,boolean six,int helper) throws Exception {
        var method=PrivacyAdminBrowserFixtureIT.class.getDeclaredMethod("summary",boolean.class,boolean.class,boolean.class,boolean.class,boolean.class,boolean.class,int.class);
        method.setAccessible(true);Object result=method.invoke(null,capture,sequence,eof,broker,backend,six,helper);need(result instanceof Map<?,?>);return (Map<?,?>)result;
    }
    @Test void adminSelectorIsOneSourceLiteralNotAPublicBuildOrReadyAlias(){
        need(BusinessFixtureMain.isPrivacyAdminSelector("privacy-browser-admin-auth-mail"));
        for(String selector:List.of("privacy-browser-public-auth-mail","privacy-browser-auth-mail","privacy-browser-build-register-control","privacy-browser-ready-control",
                "ADMIN_AUTH_MAIL","privacy-browser-admin-auth-mail ","business-api"))need(!BusinessFixtureMain.isPrivacyAdminSelector(selector));
        need(!BusinessFixtureMain.isPrivacyAdminSelector(null));
    }
    @Test void pf04InventoryIsLiteralAndCannotIncludeOtherCases(){
        need(BusinessFixtureMain.privacyAdminCaseIds().equals(List.of("PF04")));
        var selection=PrivacyTestLauncher.privacyBrowserAdminSelections();need(selection.equals(List.of(new PrivacyTestLauncher.Selection("PF04",
                "com.Guimero.GestionTotal.PrivacyAdminBrowserFixtureIT","adminAuthMailEndsPartialAfterOwnedCleanup"))));
    }
    @Test void pf00ThroughPf03SelectionsRemainTheirExistingMethods(){
        need(PrivacyTestLauncher.privacyBrowserReadySelections().equals(List.of(new PrivacyTestLauncher.Selection("PF00",PrivacyBrowserFixtureIT.class.getName(),"backendReadinessAndBoundRegistrationBridge"))));
        need(PrivacyTestLauncher.privacyBrowserSetupSelections().getFirst().id().equals("PF01")&&PrivacyTestLauncher.privacyBrowserSetupSelections().getFirst().method().equals("nodeBootstrapOnlyEndsIncompleteWithoutBrowserTerminal"));
        need(PrivacyTestLauncher.privacyBrowserBuildSelections().getFirst().id().equals("PF02")&&PrivacyTestLauncher.privacyBrowserBuildSelections().getFirst().method().equals("ownedBuildAndInputRegistrationEndIncomplete"));
        need(PrivacyTestLauncher.privacyBrowserPublicSelections().getFirst().id().equals("PF03")&&PrivacyTestLauncher.privacyBrowserPublicSelections().getFirst().method().equals("publicAuthMailEndsPartialAfterOwnedCleanup"));
    }
    @Test void literalPf04MethodExistsButIsNotSelectedByThisPureLauncher() throws Exception {
        var method=PrivacyAdminBrowserFixtureIT.class.getDeclaredMethod("adminAuthMailEndsPartialAfterOwnedCleanup");
        need(method.isAnnotationPresent(Test.class)&&method.getParameterCount()==0&&method.getReturnType()==void.class);
        need(METHODS.stream().noneMatch(name->name.equals(method.getName())));
    }
    @Test void pureProcessDoesNotHaveNativeProfileSessionOrReadyAdmission(){
        need(!BusinessFixtureMain.privacyBrowserAdmin()&&!BusinessFixtureMain.privacyBrowserReady()&&!BusinessFixtureSession.present());
        need(!BusinessFixtureMain.privacyBrowserPublic()&&!BusinessFixtureMain.privacyBrowserBuild()&&!BusinessFixtureMain.privacyBrowserSetup());
    }
    @Test void prepareRejectsBeforeReadingFakeInputWithoutSourceProfile() throws Exception {
        int[] reads={0};var input=new InputStream(){public int read(){reads[0]++;throw new AssertionError("INPUT_MUST_NOT_BE_READ");}};
        rejected(()->PrivacyAdminBrowserFixtureIT.prepare(input));need(reads[0]==0&&!BusinessFixtureSession.present());
    }
    @Test void evenOriginalStdinDoesNotGrantProfileOrOwnerAuthority() throws Exception {
        rejected(()->PrivacyAdminBrowserFixtureIT.prepare(System.in));need(!BusinessFixtureMain.privacyBrowserAdmin()&&!BusinessFixtureSession.present());
        rejected(()->PrivacyTestLauncher.executePrivacyBrowserAdmin(new LinkedHashMap<>()));
    }
    @Test void canonicalOrWrongOriginsCannotAdmitAnUnpreparedFixture() throws Exception {
        for(String origin:List.of("http://127.0.0.1:14567","http://127.0.0.1:14568","http://localhost:4200","ADMIN_AUTH_MAIL"))
            rejected(()->PrivacyAdminBrowserFixtureIT.admitPreparedOrigin(origin));
        rejected(()->PrivacyAdminBrowserFixtureIT.admitPreparedOrigin(null));need(!BusinessFixtureSession.present());
    }
    @Test void activeNeedsOriginalPreparedOwnerAndDoesNotRecursivelyOpenFixture() throws Exception {
        rejected(()->PrivacyAdminBrowserFixtureIT.adminActive(null));need(!BusinessFixtureSession.present());
        rejected(()->BusinessAcceptanceFixture.openPrivacyBrowser("http://127.0.0.1:14567"));need(!BusinessFixtureSession.present());
    }
    @Test void unpreparedSummaryNeverInfersObservationFromFinalTrue(){
        need(!PrivacyAdminBrowserFixtureIT.adminSequenceObserved(false)&&!PrivacyAdminBrowserFixtureIT.adminSequenceObserved(true));
        var summary=PrivacyAdminBrowserFixtureIT.adminSummary(true);need(Boolean.FALSE.equals(summary.get("adminSequenceObserved"))&&summary.get("helperHttp").equals(0));
        need(Boolean.FALSE.equals(summary.get("peerEof"))&&Boolean.FALSE.equals(summary.get("brokerClosed"))&&Boolean.FALSE.equals(summary.get("backendClosed")));
    }
    @Test void closedSummaryHasOnlyFixedTypedNonSecretFields(){
        var summary=PrivacyAdminBrowserFixtureIT.adminSummary(false);
        need(summary.keySet().equals(Set.of("schema","scope","caseId","stage","result","c3","passed","controlPassed","adminSequenceObserved",
                "peerEof","brokerClosed","backendClosed","registrySixKindsObserved","helperHttp")));
        need(summary.get("schema").equals(1)&&summary.get("scope").equals("OWNED_ADMIN_AUTH_MAIL_PARTIAL")&&summary.get("caseId").equals("AUTH_MAIL")
                &&summary.get("stage").equals("ADMIN_AUTH_MAIL")&&summary.get("c3").equals("INCOMPLETE"));
        need(summary.values().stream().allMatch(value->value instanceof String||value instanceof Integer||value instanceof Boolean));
    }
    @Test void fakeProjectionRequiresEverySourceFactAndFinalCaptureWithoutGrantingGlobalPass() throws Exception {
        for(int mask=0;mask<64;mask++){
            var summary=projection((mask&1)!=0,(mask&2)!=0,(mask&4)!=0,(mask&8)!=0,(mask&16)!=0,(mask&32)!=0,0);
            need(summary.get("adminSequenceObserved").equals(mask==63));need(summary.get("passed").equals(false)&&summary.get("controlPassed").equals(false)
                    &&summary.get("result").equals("INCOMPLETE_PRIVACY")&&summary.get("c3").equals("INCOMPLETE"));
        } // Explicit fake booleans exercise projection only, never owner/session admission or native execution.
    }
    @Test void helperHttpMustBeZeroEvenIfAllFakeSourceFactsAreTrue() throws Exception {
        need(projection(true,true,true,true,true,true,0).get("adminSequenceObserved").equals(true));
        for(int count:List.of(-1,1,9,Integer.MAX_VALUE))need(projection(true,true,true,true,true,true,count).get("adminSequenceObserved").equals(false));
    }
    @Test void summaryIsImmutableAndSerializationDoesNotExposePreparedData() throws Exception {
        boolean immutable=false;try{PrivacyAdminBrowserFixtureIT.adminSummary(false).clear();}catch(UnsupportedOperationException expected){immutable=true;}need(immutable);
        var node=BusinessBrowserProtocol.JSON.readTree(PrivacyAdminBrowserFixtureIT.adminSummaryJson(true));need(node.size()==14&&node.path("passed").isBoolean()&&!node.path("passed").booleanValue());
        for(String key:List.of("nonce","origin","apiOrigin","admin","account","token","body","graph","port","session"))need(!node.has(key));
    }
    @Test void preparedStateAndBrokerArePrivateNotPublicMetadataCapabilities(){
        var nested=Arrays.stream(PrivacyAdminBrowserFixtureIT.class.getDeclaredClasses()).toList();
        need(nested.size()==2&&nested.stream().allMatch(c->Modifier.isPrivate(c.getModifiers())));
        need(Arrays.stream(PrivacyAdminBrowserFixtureIT.class.getDeclaredFields()).filter(f->f.getName().equals("state")).allMatch(f->Modifier.isPrivate(f.getModifiers())));
    }
    @Test void outputExitGuardStillRequiresAllThreeIndependentClosureFacts(){
        for(int mask=0;mask<8;mask++)need(BusinessFixtureMain.privacyMayExit((mask&1)!=0,(mask&2)!=0,(mask&4)!=0)==(mask==7));
    }
    @Test void oldPublicSummaryCannotBeRelabeledByAdminProjection(){
        var old=PrivacyBrowserFixtureIT.publicSummary(true);var admin=PrivacyAdminBrowserFixtureIT.adminSummary(true);
        need(old.get("stage").equals("PUBLIC_AUTH_MAIL")&&old.get("scope").equals("OWNED_PUBLIC_AUTH_MAIL_PARTIAL")&&!old.containsKey("adminSequenceObserved"));
        need(admin.get("stage").equals("ADMIN_AUTH_MAIL")&&!admin.containsKey("publicSequenceObserved")&&old.get("passed").equals(false));
    }
    @Test void existingBusinessManifestRemainsSeparateFromLiteralNativePf04() throws Exception {
        try(var input=PrivacyAdminNativeContractTest.class.getResourceAsStream("/business-selectors.json")){
            var selections=BusinessApiContract.manifest(input);need(selections.size()==20&&selections.stream().noneMatch(row->row.id().equals("PF04")));
        }
    }
    private static final List<String> METHODS=List.of(
        "adminSelectorIsOneSourceLiteralNotAPublicBuildOrReadyAlias","pf04InventoryIsLiteralAndCannotIncludeOtherCases",
        "pf00ThroughPf03SelectionsRemainTheirExistingMethods","literalPf04MethodExistsButIsNotSelectedByThisPureLauncher",
        "pureProcessDoesNotHaveNativeProfileSessionOrReadyAdmission","prepareRejectsBeforeReadingFakeInputWithoutSourceProfile",
        "evenOriginalStdinDoesNotGrantProfileOrOwnerAuthority","canonicalOrWrongOriginsCannotAdmitAnUnpreparedFixture",
        "activeNeedsOriginalPreparedOwnerAndDoesNotRecursivelyOpenFixture","unpreparedSummaryNeverInfersObservationFromFinalTrue",
        "closedSummaryHasOnlyFixedTypedNonSecretFields","fakeProjectionRequiresEverySourceFactAndFinalCaptureWithoutGrantingGlobalPass",
        "helperHttpMustBeZeroEvenIfAllFakeSourceFactsAreTrue","summaryIsImmutableAndSerializationDoesNotExposePreparedData",
        "preparedStateAndBrokerArePrivateNotPublicMetadataCapabilities","outputExitGuardStillRequiresAllThreeIndependentClosureFacts",
        "oldPublicSummaryCannotBeRelabeledByAdminProjection","existingBusinessManifestRemainsSeparateFromLiteralNativePf04");
    /** Exact pure-only selector. Does not call Main or the Native PF04 test method. */
    public static void main(String[] args){
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());var results=new LinkedHashMap<String,String>();
        var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false,identities=false,privateCode=false;
        try{
            capture.installSystemStreams();need(args.length==0);var own=PrivacyAdminNativeContractTest.class.getProtectionDomain().getCodeSource().getLocation();
            privateCode=own.equals(PrivacyAdminBrowserFixtureIT.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(BusinessFixtureMain.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(BusinessAcceptanceFixture.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(PrivacyTestLauncher.class.getProtectionDomain().getCodeSource().getLocation());need(privateCode);
            var actual=Arrays.stream(PrivacyAdminNativeContractTest.class.getDeclaredMethods()).filter(m->m.isAnnotationPresent(Test.class)).map(Method::getName).toList();
            need(actual.size()==METHODS.size()&&Set.copyOf(actual).equals(Set.copyOf(METHODS)));
            var selections=METHODS.stream().map(name->new PrivacyTestLauncher.Selection(name,PrivacyAdminNativeContractTest.class.getName(),name)).toList();
            var execute=PrivacyTestLauncher.class.getDeclaredMethod("executeSelections",List.class,LauncherSessionListener.class,boolean.class,Map.class);
            execute.setAccessible(true);outcome=(PrivacyTestLauncher.Outcome)execute.invoke(null,selections,null,false,results);
            identities=results.size()==METHODS.size()&&METHODS.stream().allMatch(results::containsKey);
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}
        finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=privateCode&&identities&&safe&&!outcome.rejected()&&!outcome.secondaryFailure()&&outcome.tests()==METHODS.size();
        for(String name:METHODS)if(!"PASS".equals(results.get(name)))output.println("ADMIN_NATIVE_CONTRACT_CASE name="+name+" status=FAIL");
        output.println("ADMIN_NATIVE_CONTRACT_PURE tests="+outcome.tests()+" expected="+METHODS.size()+" failed="+outcome.failed()+" skipped="+outcome.skipped()
                +" complete="+outcome.complete()+" captureSafe="+safe+" privateCode="+privateCode+" identities="+identities+" passed="+passed);
        if(!passed)System.exit(1);
    }
}
