package com.Guimero.GestionTotal;

import com.fasterxml.jackson.core.json.JsonWriteFeature;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.OutputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.LongSupplier;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.JSON;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyFlow;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyPhase;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyRegistration;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.privacyOperation;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.write;

/** Inactive SESSION dispatcher only. Caller owns strict original reader, transport, resources and final source gate. */
final class PrivacySessionBridge {
    @FunctionalInterface interface Activity {void check() throws Exception;}
    @FunctionalInterface private interface Work<T>{T run() throws Exception;}
    private static final String CODE="PRIVACY_SESSION_BRIDGE_REJECTED";
    private static final long BUDGET=600_000_000_000L;
    private static final Set<String> AUTH=Set.of("run","resource","operation","session","nonce");
    private static final Set<String> ACTION=Set.of("run","resource","operation","session","nonce","op","caseId","source","seq","action");
    private static final List<String> ACTIONS=List.of("inputs-complete","advance-access-expiry","old-refresh-rejected-unchanged","logout-refresh-rejected-unchanged");
    private final Binding binding;
    private final PrivacyRegistration registration;
    private final Map<String,Object> account;
    private final String invalidPassword,verification,expectedBody,apiOrigin;
    private final PrivacySessionOracle oracle;
    private final Activity activity;
    private final LongSupplier clock;
    private final long deadline;
    private boolean authenticated,invalid,eof,busy;
    private int inputs,verified,authTokens,step,dispatched;
    private Map<String,Object> pendingAck;

    /** FAKE-capable test seam: arguments/ACKs never establish fixture, socket or SQL/SMTP ownership. */
    PrivacySessionBridge(Binding binding,PrivacyCanaries registry,Map<String,Object> account,String invalidPassword,String verification,
                         String origin,String apiOrigin,PrivacySessionOracle oracle,Activity activity,LongSupplier clock,long deadline){
        try{
            require(binding!=null&&registry!=null&&oracle!=null&&activity!=null&&clock!=null);
            this.binding=binding;require(account!=null&&account.keySet().equals(Set.of("email","password")));
            var copy=new LinkedHashMap<String,Object>();for(String key:List.of("email","password")){
                require(account.get(key) instanceof String);String value=(String)account.get(key);input(value,key.equals("email")?150:50);copy.put(key,value);
            }
            require(((String)copy.get("email")).matches("(?U)[^\\s@]+@[^\\s@]+\\.[^\\s@]+"));this.account=Map.copyOf(copy);
            input(invalidPassword,50);require(!invalidPassword.equals(copy.get("password")));this.invalidPassword=invalidPassword;
            require(verification!=null&&verification.matches("[A-Za-z0-9_-]{32,256}"));this.verification=verification;
            var body=new LinkedHashMap<String,Object>();body.put("email",copy.get("email"));body.put("password",invalidPassword);
            expectedBody=JSON.writer().without(JsonWriteFeature.WRITE_HEX_UPPER_CASE).writeValueAsString(body);
            require(PrivacyCanaries.validValue(expectedBody));String frontend=PrivacyBrowserFixtureIT.loopbackOrigin(origin);
            this.apiOrigin=PrivacyBrowserFixtureIT.loopbackOrigin(apiOrigin);require(!frontend.equals(this.apiOrigin));
            this.oracle=oracle;this.activity=activity;this.clock=clock;this.deadline=deadline;
            long remaining=deadline-clock.getAsLong();require(remaining>0&&remaining<=BUDGET);
            registration=privacyOperation(binding,registry,PrivacyFlow.SESSION,PrivacyPhase.INPUTS);
        }catch(Exception failure){throw new IllegalStateException(CODE);}
    }
    private static void input(String value,int max){require(value!=null&&value.length()>=8&&value.length()<=max&&!value.isBlank()
            &&StandardCharsets.UTF_8.newEncoder().canEncode(value)&&value.indexOf('\r')<0&&value.indexOf('\n')<0&&value.indexOf('\0')<0);}
    private static void require(boolean value){if(!value)throw new IllegalStateException(CODE);}
    private IllegalStateException rejected(){invalid=true;oracle.invalidate();return new IllegalStateException(CODE);}
    private void local(){require(!invalid&&!eof);}
    private void gate() throws Exception {
        local();require(busy);long left=deadline-clock.getAsLong();local();require(left>0&&left<=BUDGET);
        activity.check();local();left=deadline-clock.getAsLong();local();require(left>0&&left<=BUDGET);
    }
    private <T>T io(Work<T> work) throws Exception {gate();T value=work.run();gate();return value;}
    private <T>T turn(Work<T> work){
        boolean admitted=false;
        try{local();require(!busy);busy=admitted=true;gate();T value=work.run();gate();return value;}
        catch(Exception failure){throw rejected();}finally{if(admitted)busy=false;}
    }
    private void bounded(JsonNode node) throws Exception {
        require(node!=null&&node.isObject());for(var values=node.elements();values.hasNext();){var value=values.next();
            if(value.isTextual())require(StandardCharsets.UTF_8.newEncoder().canEncode(value.textValue()));}
        require(JSON.writeValueAsBytes(node).length<=4096); // Strict raw duplicate/trailing/length reader remains caller responsibility.
    }
    synchronized Map<String,Object> authenticate(JsonNode node){return turn(()->{
        require(!authenticated&&pendingAck==null);bounded(node);binding.authenticate(node,AUTH);gate();authenticated=true;
        pendingAck=Map.of("schema",1,"ok",true,"caseId","SESSION","source","USER","account",account,
                "invalidPassword",invalidPassword,"verification",verification,"apiOrigin",apiOrigin);return pendingAck;
    });}
    synchronized Map<String,Object> dispatch(JsonNode node){return turn(()->{
        require(authenticated&&pendingAck==null&&dispatched<13);bounded(node);
        if(node.path("op").isTextual()&&node.path("op").textValue().equals("register-known")){
            require(node.path("kind").isTextual()&&node.path("value").isTextual());String kind=node.path("kind").textValue(),value=node.path("value").textValue();
            require(PrivacyCanaries.validValue(value));boolean isAuth=false;
            if(inputs<4){require(step==0&&kind.equals(inputs==0?"EMAIL":inputs<3?"PASSWORD":"BODY")
                    &&value.equals(inputs==0?account.get("email"):inputs==1?account.get("password"):inputs==2?invalidPassword:expectedBody));}
            else if(verified==0)require(step==1&&kind.equals("VERIFICATION")&&value.equals(verification));
            else{require((authTokens<2&&step==1||authTokens>=2&&authTokens<4&&step==2)&&kind.equals(authTokens%2==0?"ACCESS":"REFRESH"));isAuth=true;}
            // Preserve registry originals FIRST. No JWT/pair/role/status filter before original ACK registration.
            gate();var ack=registration.acceptRegister(node);pendingAck=ack;gate();
            if(isAuth)io(()->{oracle.rememberAuth(PrivacyCanaries.Kind.valueOf(kind),value);return null;});
            gate();if(inputs<4)inputs++;else if(verified==0)verified++;else authTokens++;
            dispatched++;gate();return ack; // Exact original six-count object, never reshaped.
        }
        binding.authenticate(node,ACTION);
        require(node.path("op").isTextual()&&node.path("op").textValue().equals("session")&&node.path("caseId").isTextual()&&node.path("caseId").textValue().equals("SESSION")
                &&node.path("source").isTextual()&&node.path("source").textValue().equals("USER")&&node.path("seq").isIntegralNumber()&&node.path("seq").canConvertToInt()&&node.path("seq").intValue()==step+1
                &&step<4&&node.path("action").isTextual()&&node.path("action").textValue().equals(ACTIONS.get(step))&&inputs==4
                &&(step==0?verified==0&&authTokens==0:verified==1&&authTokens==(step==1?2:4)));
        String action=ACTIONS.get(step);
        io(()->{switch(action){case "inputs-complete"->oracle.inputsComplete();case "advance-access-expiry"->oracle.advanceAccessExpiry();
            case "old-refresh-rejected-unchanged"->oracle.oldRefreshRejectedUnchanged();case "logout-refresh-rejected-unchanged"->oracle.logoutRefreshRejectedUnchanged();default->throw rejected();}return null;});
        if(step==0)io(()->{registration.expectTokens();return null;});
        gate();step++;dispatched++;pendingAck=Map.of("schema",1,"ok",true,"seq",step,"action",action);return pendingAck;
    });}
    /** Exact pending reference; caller owns output. Invalidation preserves the registered originals and forbids retry. */
    synchronized void writeAck(OutputStream output,Map<String,Object> ack){turn(()->{
        require(output!=null&&pendingAck!=null&&ack==pendingAck);
        var guarded=new OutputStream(){
            @Override public void write(int value) throws IOException {try{io(()->{output.write(value);return null;});}catch(Exception failure){throw new IOException(CODE);}}
            @Override public void write(byte[] values,int offset,int length) throws IOException {Objects.checkFromIndexSize(offset,length,values.length);for(int i=0;i<length;i++)write(values[offset+i]);}
            @Override public void flush() throws IOException {try{io(()->{output.flush();return null;});}catch(Exception failure){throw new IOException(CODE);}}
        };
        gate();write(guarded,ack);gate();pendingAck=null;return null;
    });}
    /** EOF must be the caller's original strict reader result after 13 fully ACK-flushed dispatches, never a claimed bool. */
    synchronized void expectedEof(JsonNode node){turn(()->{require(authenticated&&pendingAck==null&&dispatched==13&&inputs==4&&verified==1&&authTokens==4&&step==4&&node==null);return null;});eof=true;}
    /** Original owner/registry/Oracle bundle only; no creation of resources, selector, clock endpoint or runtime activation. */
    static PrivacySessionBridge forFixture(BusinessAcceptanceFixture f,Binding binding,String origin,long deadline){
        try{require(f!=null&&binding!=null);var owner=f.owner;require(owner!=null);
            Activity active=()->{f.active();long left=deadline-System.nanoTime();require(left>0&&left<=BUDGET&&owner==BusinessFixtureSession.current()&&f.owner==owner
                    &&binding.run().equals(owner.ids.run())&&binding.resource().equals(owner.ids.resource().toString())&&binding.operation().equals(owner.ids.operation().toString())&&f.privacyFrontendMatches(origin));f.active();};
            active.check();var bundle=PrivacySessionOracle.forFixture(f,binding,origin,deadline);active.check();
            var bridge=new PrivacySessionBridge(binding,owner.registry,bundle.account(),bundle.invalidPassword(),bundle.verification(),origin,bundle.apiOrigin(),bundle.oracle(),active,System::nanoTime,deadline);active.check();return bridge;
        }catch(Exception failure){throw new IllegalStateException(CODE);}
    }
}
