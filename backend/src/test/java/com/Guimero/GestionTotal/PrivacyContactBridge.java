package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.OutputStream;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.LongSupplier;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.JSON;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyFlow;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyPhase;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyRegistration;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.privacyOperation;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.write;

/** CONTACT17 dispatcher on the existing framing/registration. No profile, socket factory or Root proof. */
final class PrivacyContactBridge {
    @FunctionalInterface interface Activity {void check() throws Exception;}
    private static final String CODE="PRIVACY_CONTACT_BRIDGE_REJECTED";
    private static final Set<String> AUTH=Set.of("run","resource","operation","session","nonce"),ACTION=Set.of("run","resource","operation","session","nonce","op","caseId","source","seq","action");
    private static final List<String> ACTIONS=List.of("inputs-complete","created-exact","admin-reads-unchanged","arm-search-failure","restore-and-assert-unchanged","user-denied-unchanged");
    private final Binding binding;private final PrivacyRegistration registration;private final PrivacyContactOracle.Bundle bundle;
    private final Activity activity;private final LongSupplier clock;private final long deadline;
    private final List<String> inputKinds=List.of("EMAIL","EMAIL","PASSWORD","EMAIL","PASSWORD","BODY");
    private final List<String> inputValues;
    private boolean authenticated,invalid,eof,cleanupAcknowledged;
    private volatile boolean armIntent;
    private int inputs,verified,tokens,step,dispatches;
    private Map<String,Object> pendingAck,cleanupAck;
    PrivacyContactBridge(Binding binding,PrivacyCanaries registry,PrivacyContactOracle.Bundle bundle,Activity activity,LongSupplier clock,long deadline){try{
        require(binding!=null&&registry!=null&&bundle!=null&&activity!=null&&clock!=null);this.binding=binding;this.bundle=bundle;this.activity=activity;this.clock=clock;this.deadline=deadline;
        var body=new LinkedHashMap<String,String>();for(String k:List.of("name","email","company","subject","message")){require(bundle.contact.get(k)!=null);body.put(k,bundle.contact.get(k));}
        String exactBody=JSON.writeValueAsString(body);require(PrivacyCanaries.validValue(exactBody));
        inputValues=List.of(bundle.contact.get("email"),bundle.admin.get("email"),bundle.admin.get("password"),bundle.user.get("email"),bundle.user.get("password"),exactBody);
        registration=privacyOperation(binding,registry,PrivacyFlow.CONTACT_LIMIT,PrivacyPhase.INPUTS);gate();
    }catch(Exception original){throw new IllegalStateException(CODE);}}
    private static void require(boolean value){if(!value)throw new IllegalStateException(CODE);}
    private IllegalStateException rejected(){invalid=true;bundle.oracle.invalidate();return new IllegalStateException(CODE);}
    private void gate()throws Exception{require(!invalid&&!eof);long left=deadline-clock.getAsLong();require(left>0&&left<=PrivacyContactBootstrap.BUDGET_NANOS);activity.check();require(!invalid&&!eof);}
    private static void bounded(JsonNode node)throws Exception{require(node!=null&&node.isObject()&&JSON.writeValueAsBytes(node).length<=4096);}
    synchronized Map<String,Object> authenticate(JsonNode node){try{gate();require(!authenticated&&pendingAck==null);bounded(node);binding.authenticate(node,AUTH);authenticated=true;
        var ack=new LinkedHashMap<String,Object>();ack.put("schema",1);ack.put("ok",true);ack.put("caseId","CONTACT");ack.put("source","PUBLIC_ADMIN_USER");ack.put("contact",bundle.contact);ack.put("admin",bundle.admin);ack.put("user",bundle.user);ack.put("verification",bundle.verification);ack.put("apiOrigin",bundle.apiOrigin);
        require(JSON.writeValueAsBytes(ack).length<=4096);gate();pendingAck=Collections.unmodifiableMap(ack);return pendingAck;
    }catch(Exception original){throw rejected();}}
    private void actionFields(JsonNode node,int index){binding.authenticate(node,ACTION);require(node.path("op").isTextual()&&node.path("op").textValue().equals("contact")
            &&node.path("caseId").isTextual()&&node.path("caseId").textValue().equals("CONTACT")&&node.path("source").isTextual()&&node.path("source").textValue().equals("PUBLIC_ADMIN_USER")
            &&node.path("seq").isIntegralNumber()&&node.path("seq").canConvertToInt()&&node.path("seq").intValue()==index+1&&node.path("action").isTextual()&&node.path("action").textValue().equals(ACTIONS.get(index)));}
    synchronized Map<String,Object> dispatch(JsonNode node){
        // Cleanup has an independently bound, fixed action. Failed activity/ACK never excuses the owned Java restore.
        if(node!=null&&node.path("action").isTextual()&&node.path("action").textValue().equals(ACTIONS.get(4)))return restoreDispatch(node);
        try{gate();require(authenticated&&pendingAck==null&&cleanupAck==null&&dispatches<17);bounded(node);
            if(node.path("op").isTextual()&&node.path("op").textValue().equals("register-known")){
                require(node.path("kind").isTextual()&&node.path("value").isTextual());String kind=node.path("kind").textValue(),value=node.path("value").textValue();boolean auth=false;
                if(inputs<6)require(step==0&&kind.equals(inputKinds.get(inputs))&&value.equals(inputValues.get(inputs)));
                else if(verified==0)require(step==1&&kind.equals("VERIFICATION")&&value.equals(bundle.verification));
                else{require(tokens<4&&(tokens<2?step==2:step==5)&&kind.equals(tokens%2==0?"ACCESS":"REFRESH"));auth=true;}
                var ack=registration.acceptRegister(node);pendingAck=ack; // Commit ORIGINAL before oracle interpretation.
                if(auth)bundle.oracle.rememberAuth(PrivacyCanaries.Kind.valueOf(kind),value);
                if(inputs<6)inputs++;else if(verified==0)verified++;else tokens++;dispatches++;gate();return ack;
            }
            require(step<6&&step!=4&&inputs==6&&(step==0?verified==0&&tokens==0:verified==1&&tokens==(step==1?0:step==5?4:2)));actionFields(node,step);
            switch(step){case 0->bundle.oracle.inputsComplete();case 1->bundle.oracle.createdExact();case 2->bundle.oracle.adminReadsUnchanged();case 3->{armIntent=true;bundle.oracle.armSearchFailure();}case 5->bundle.oracle.userDeniedUnchanged();default->throw rejected();}
            if(step==0)registration.expectTokens();gate();step++;dispatches++;pendingAck=Map.of("schema",1,"ok",true,"seq",step,"action",ACTIONS.get(step-1));return pendingAck;
        }catch(Exception original){throw rejected();}
    }
    private Map<String,Object> restoreDispatch(JsonNode node){try{
        require(authenticated&&armIntent&&!cleanupAcknowledged&&cleanupAck==null);bounded(node);actionFields(node,4);
        bundle.oracle.restoreAndAssertUnchanged().toCompletableFuture().get();
        if(!invalid&&step==4){try{gate();bundle.oracle.restoredForSequence();gate();step=5;dispatches++;}catch(Exception stopped){invalid=true;bundle.oracle.invalidate();}}
        cleanupAck=Map.of("schema",1,"ok",true,"seq",5,"action",ACTIONS.get(4));return cleanupAck;
    }catch(Exception original){throw rejected();}}
    synchronized void writeAck(OutputStream output,Map<String,Object> original){try{
        require(output!=null&&original!=null);if(original==cleanupAck){write(output,original);cleanupAcknowledged=true;cleanupAck=null;return;}
        gate();require(original==pendingAck);write(output,original);gate();pendingAck=null;
    }catch(Exception failure){throw rejected();}}
    synchronized void expectedEof(JsonNode node){try{gate();require(authenticated&&step==6&&dispatches==17&&inputs==6&&verified==1&&tokens==4&&pendingAck==null&&cleanupAck==null&&cleanupAcknowledged&&node==null);registration.closeRegistration();eof=true;}
        catch(Exception failure){throw rejected();}}
    void restoreAfterTransportFailure()throws Exception{if(armIntent)bundle.oracle.restoreAndAssertUnchanged().toCompletableFuture().get();}
    static PrivacyContactBridge forFixture(BusinessAcceptanceFixture f,Binding binding,String origin,long deadline){try{
        var owner=f.owner;Activity active=()->{f.active();long left=deadline-System.nanoTime();require(left>0&&left<=PrivacyContactBootstrap.BUDGET_NANOS&&owner==BusinessFixtureSession.current()&&f.owner==owner
                &&binding.run().equals(owner.ids.run())&&binding.resource().equals(owner.ids.resource().toString())&&binding.operation().equals(owner.ids.operation().toString())&&f.privacyFrontendMatches(origin));};
        active.check();var bundle=PrivacyContactOracle.forFixture(f,binding,origin,deadline);active.check();return new PrivacyContactBridge(binding,owner.registry,bundle,active,System::nanoTime,deadline);
    }catch(Exception original){throw new IllegalStateException(CODE);}}
}
