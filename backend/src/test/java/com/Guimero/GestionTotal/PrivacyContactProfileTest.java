package com.Guimero.GestionTotal;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Pure selector/BOOT/summary only. No Main, fixture factory, listener, SQL, SMTP or app execution. */
class PrivacyContactProfileTest {
    private static void need(boolean v){if(!v)throw new AssertionError("CONTACT_PROFILE_MODEL_FAILED");}
    @Test void fixedContactArgumentsOriginalBootAndPartialSummaryNeverAdmitSessionOrMissingHelper()throws Exception{
        String node="33333333-3333-4333-8333-333333333333",jvm="44444444-4444-4444-8444-444444444444",operation="22222222-2222-4222-8222-222222222222",run="20261103000000000-11111111-1111-4111-8111-111111111111";
        need(BusinessFixtureMain.isPrivacyContactArguments(new String[]{"privacy-browser-contact",node}));need(!BusinessFixtureMain.isPrivacyContactArguments(new String[]{"privacy-browser-contact"}));need(!BusinessFixtureMain.isPrivacyContactArguments(new String[]{"privacy-browser-user-session",node}));
        var owner=new BusinessFixtureOutput.Ids(run,UUID.fromString(operation),UUID.fromString(jvm));var frame=BusinessBrowserProtocol.JSON.valueToTree(Map.of("schema",1,"run",run,"operation",operation,"nodeResource",node,"jvmResource",jvm,"caseId","CONTACT","stage","CONTACT","nonce","Q".repeat(43),"origin","http://127.0.0.1:45123","deadlineEpoch",1600000L));
        var parsed=PrivacyContactBootstrap.parse(frame,owner,node,1000000,0,0);need(parsed.base().nodeResource().equals(node)&&parsed.deadlineNanos()==600_000_000_000L);boolean rejected=false;try{PrivacySessionBootstrap.parse(frame,owner,node,1000000,0,0);}catch(IllegalStateException expected){rejected=true;}need(rejected);
        need(Boolean.FALSE.equals(PrivacyContactBrowserFixtureIT.summary(true,true,true,true,true,true,4).get("contactSequenceObserved")));var partial=PrivacyContactBrowserFixtureIT.summary(true,true,true,true,true,true,6);need(Boolean.TRUE.equals(partial.get("contactSequenceObserved"))&&Boolean.FALSE.equals(partial.get("passed"))&&Boolean.FALSE.equals(partial.get("controlPassed"))&&partial.get("caseId").equals("CONTACT"));
        need(PrivacyTestLauncher.privacyBrowserContactSelections().size()==1&&PrivacyTestLauncher.privacyBrowserContactSelections().getFirst().id().equals("PF06"));
    }
}
