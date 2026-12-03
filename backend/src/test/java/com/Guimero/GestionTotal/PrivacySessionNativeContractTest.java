package com.Guimero.GestionTotal;

import java.io.InputStream;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Pure controls only. No Main boot, Native PF05, socket/backend, private state mutation or ownership from DATA. */
class PrivacySessionNativeContractTest {
    private static final String NODE="11111111-1111-4111-8111-111111111111",JVM="22222222-2222-4222-8222-222222222222";
    private static void need(boolean value){if(!value)throw new AssertionError("SESSION_NATIVE_CONTRACT_CONTROL_FAILED");}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    private static void reject(Work work) throws Exception {boolean denied=false;try{work.run();}catch(IllegalStateException failure){denied=failure.getCause()==null&&failure.getSuppressed().length==0;}need(denied);}
    private static Map<String,Object> projection(boolean capture,boolean observed,boolean eof,boolean broker,boolean backend,boolean six,int helper){
        return PrivacySessionBrowserFixtureIT.summary(capture,observed,eof,broker,backend,six,helper);
    }
    @Test void selectorIsOneSourceLiteral(){need(BusinessFixtureMain.isPrivacySessionSelector("privacy-browser-user-session"));need(!BusinessFixtureMain.isPrivacySessionSelector(null));}
    @Test void selectorCannotAliasAdminPublicOrFreeProfile(){for(String value:List.of("privacy-browser-admin-auth-mail","privacy-browser-public-auth-mail","privacy-browser-auth-mail","SESSION","PF05","privacy-browser-user-session "))need(!BusinessFixtureMain.isPrivacySessionSelector(value));}
    @Test void sessionVectorIsExactlyTwoArguments(){need(BusinessFixtureMain.isPrivacySessionArguments(new String[]{"privacy-browser-user-session",NODE}));}
    @Test void missingExtraAndLegacyVectorsDoNotSelectSession(){for(String[] args:List.of(new String[]{},new String[]{"privacy-browser-user-session"},new String[]{"privacy-browser-user-session",NODE,"extra"},new String[]{"privacy-browser-admin-auth-mail",NODE}))need(!BusinessFixtureMain.isPrivacySessionArguments(args));need(!BusinessFixtureMain.isPrivacySessionArguments(null));}
    @Test void externalExpectedNodeRequiresCanonicalUuid(){for(String value:List.of("bad",NODE.toUpperCase(Locale.ROOT)+"X",NODE+" ","../node","node\nresource"))need(!BusinessFixtureMain.isPrivacySessionArguments(new String[]{"privacy-browser-user-session",value}));need(!BusinessFixtureMain.isPrivacySessionArguments(new String[]{"privacy-browser-user-session",null}));}
    @Test void validArgumentDataCannotSetActualSourceProfile(){need(BusinessFixtureMain.isPrivacySessionArguments(new String[]{"privacy-browser-user-session",NODE}));need(!BusinessFixtureMain.privacyBrowserSession()&&!BusinessFixtureSession.present());}
    @Test void expectedNodePropertyIsUnavailableOutsideActualMainSession() throws Exception {reject(BusinessFixtureMain::privacySessionNodeResource);}
    @Test void pf05CaseInventoryIsLiteral(){need(BusinessFixtureMain.privacySessionCaseIds().equals(List.of("PF05")));}
    @Test void launcherSelectsOneExactSessionMethod(){need(PrivacyTestLauncher.privacyBrowserSessionSelections().equals(List.of(new PrivacyTestLauncher.Selection("PF05",PrivacySessionBrowserFixtureIT.class.getName(),"userSessionEndsPartialAfterOwnedCleanup"))));}
    @Test void pf00ThroughPf04RemainTheirOriginalSelections(){need(PrivacyTestLauncher.privacyBrowserReadySelections().getFirst().id().equals("PF00"));need(PrivacyTestLauncher.privacyBrowserSetupSelections().getFirst().id().equals("PF01"));need(PrivacyTestLauncher.privacyBrowserBuildSelections().getFirst().id().equals("PF02"));need(PrivacyTestLauncher.privacyBrowserPublicSelections().getFirst().id().equals("PF03"));need(PrivacyTestLauncher.privacyBrowserAdminSelections().equals(List.of(new PrivacyTestLauncher.Selection("PF04",PrivacyAdminBrowserFixtureIT.class.getName(),"adminAuthMailEndsPartialAfterOwnedCleanup"))));}
    @Test void nativeMethodExistsButIsNotAControlInThisClass() throws Exception {var method=PrivacySessionBrowserFixtureIT.class.getDeclaredMethod("userSessionEndsPartialAfterOwnedCleanup");need(method.isAnnotationPresent(Test.class)&&method.getParameterCount()==0&&method.getReturnType()==void.class);need(Arrays.stream(getClass().getDeclaredMethods()).noneMatch(m->m.getName().equals(method.getName())));}
    @Test void pureProcessHasNoNativeProfileOwnerOrReadyAdmission(){need(!BusinessFixtureMain.privacyBrowserSession()&&!BusinessFixtureMain.privacyBrowserAdmin()&&!BusinessFixtureMain.privacyBrowserReady()&&!BusinessFixtureSession.present());}
    @Test void prepareRejectsFakeInputBeforeAnyRead() throws Exception {int[] reads={0};var input=new InputStream(){public int read(){reads[0]++;throw new AssertionError("NO_SOURCE_READ_ALLOWED");}};reject(()->PrivacySessionBrowserFixtureIT.prepare(input));need(reads[0]==0&&!BusinessFixtureSession.present());}
    @Test void originalSystemInputIsNotAProfileOrOwnerProof() throws Exception {reject(()->PrivacySessionBrowserFixtureIT.prepare(System.in));need(!BusinessFixtureMain.privacyBrowserSession()&&!BusinessFixtureSession.present());}
    @Test void nullInputDoesNotCreatePreparedState() throws Exception {reject(()->PrivacySessionBrowserFixtureIT.prepare(null));need(!PrivacySessionBrowserFixtureIT.sessionSequenceObserved(true));}
    @Test void canonicalAndForeignOriginsCannotAdmitUnpreparedState() throws Exception {for(String origin:List.of("http://127.0.0.1:14567","http://127.0.0.1:14568","http://localhost:4200","USER_SESSION"))reject(()->PrivacySessionBrowserFixtureIT.admitPreparedOrigin(origin));reject(()->PrivacySessionBrowserFixtureIT.admitPreparedOrigin(null));}
    @Test void activeRequiresActualCurrentPreparedOwnerWithoutRecursion() throws Exception {reject(()->PrivacySessionBrowserFixtureIT.sessionActive(null));need(!BusinessFixtureSession.present());}
    @Test void applicationFactoryDeniesBeforeBackendWithoutProfile() throws Exception {reject(()->BusinessAcceptanceFixture.openPrivacyBrowser("http://127.0.0.1:14567"));need(!BusinessFixtureSession.present());}
    @Test void sessionLauncherDeniesWithoutOriginalBusinessSession() throws Exception {reject(()->PrivacyTestLauncher.executePrivacyBrowserSession(new LinkedHashMap<>()));}
    @Test void unpreparedSummaryDoesNotInferSourceFromFinalTrue(){need(!PrivacySessionBrowserFixtureIT.sessionSequenceObserved(false)&&!PrivacySessionBrowserFixtureIT.sessionSequenceObserved(true));var s=PrivacySessionBrowserFixtureIT.sessionSummary(true);need(s.get("helperHttp").equals(0)&&Boolean.FALSE.equals(s.get("peerEof"))&&Boolean.FALSE.equals(s.get("backendClosed")));}
    @Test void summaryHasExactlyFourteenFixedPrivateSafeFields(){var s=PrivacySessionBrowserFixtureIT.sessionSummary(false);need(s.keySet().equals(Set.of("schema","scope","caseId","stage","result","c3","passed","controlPassed","sessionSequenceObserved","peerEof","brokerClosed","backendClosed","registrySixKindsObserved","helperHttp")));need(s.get("scope").equals("OWNED_USER_SESSION_PARTIAL")&&s.get("caseId").equals("SESSION")&&s.get("stage").equals("USER_SESSION"));}
    @Test void summaryIsImmutableAndSerializationContainsNoPreparedValues() throws Exception {boolean immutable=false;try{PrivacySessionBrowserFixtureIT.sessionSummary(false).clear();}catch(UnsupportedOperationException expected){immutable=true;}need(immutable);var s=BusinessBrowserProtocol.JSON.readTree(PrivacySessionBrowserFixtureIT.sessionSummaryJson(true));need(s.size()==14);for(String key:List.of("nonce","origin","apiOrigin","account","token","body","graph","port","session","expectedNodeResource"))need(!s.has(key));}
    @Test void everyIndependentClosureAndFinalCaptureFactIsRequiredInFakeProjection(){for(int mask=0;mask<64;mask++){var s=projection((mask&1)!=0,(mask&2)!=0,(mask&4)!=0,(mask&8)!=0,(mask&16)!=0,(mask&32)!=0,4);need(s.get("sessionSequenceObserved").equals(mask==63)&&s.get("passed").equals(false)&&s.get("controlPassed").equals(false)&&s.get("c3").equals("INCOMPLETE"));}}
    @Test void helperFourCannotBeReplacedByAdminZeroOrArbitraryCounts(){need(projection(true,true,true,true,true,true,4).get("sessionSequenceObserved").equals(true));for(int count:List.of(-1,0,1,2,3,5,9,Integer.MAX_VALUE))need(projection(true,true,true,true,true,true,count).get("sessionSequenceObserved").equals(false));}
    @Test void bootstrapUsesExternalNodeIdentityAndDataStillDoesNotAdmitProfile() throws Exception {
        var ids=new BusinessFixtureOutput.Ids("20261031000000000-33333333-3333-4333-8333-333333333333",UUID.fromString("44444444-4444-4444-8444-444444444444"),UUID.fromString(JVM));
        var node=BusinessBrowserProtocol.JSON.valueToTree(Map.of("schema",1,"run",ids.run(),"operation",ids.operation().toString(),"nodeResource",NODE,"jvmResource",JVM,"caseId","SESSION","stage","USER_SESSION","nonce","n".repeat(43),"origin","http://127.0.0.1:14567","deadlineEpoch",1_600_000L));
        need(PrivacySessionBootstrap.parse(node,ids,NODE,1_000_000L,0,0).base().nodeResource().equals(NODE));reject(()->PrivacySessionBootstrap.parse(node,ids,JVM,1_000_000L,0,0));
        reject(()->PrivacySessionBootstrap.parse(node,ids,"55555555-5555-4555-8555-555555555555",1_000_000L,0,0));reject(()->PrivacySessionBrowserFixtureIT.prepare(System.in));need(!BusinessFixtureSession.present());
    }
}
