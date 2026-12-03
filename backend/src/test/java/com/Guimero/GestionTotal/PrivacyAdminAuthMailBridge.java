package com.Guimero.GestionTotal;

import com.fasterxml.jackson.core.json.JsonWriteFeature;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.OutputStream;
import java.util.Collections;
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

/** Prepared ADMIN-only finite dispatcher. No reader, listener, runtime selector, or privacy acceptance. */
final class PrivacyAdminAuthMailBridge {
    @FunctionalInterface interface Activity {void check() throws Exception;}
    private static final String CODE="PRIVACY_ADMIN_BRIDGE_REJECTED";
    private static final Set<String> AUTH=Set.of("run","resource","operation","session","nonce");
    private static final Set<String> ACTION=Set.of("run","resource","operation","session","nonce","op","caseId","source","seq","action");
    private static final List<String> ACTIONS=List.of("inputs-complete","pending","mail","cooldown-unchanged","advance-resend-cooldown",
            "replacement-mail","old-token-unchanged","confirmed","idempotent");
    private final Binding binding;
    private final PrivacyRegistration registration;
    private final Map<String,Object> admin,account;
    private final String expectedBody;
    private final String origin,apiOrigin;
    private final PrivacyAdminAuthMailOracle oracle;
    private final Activity activity;
    private final LongSupplier clock;
    private final long deadline;
    private boolean authenticated,invalid,eof,busy;
    private int inputs,authTokens,verifications,step;
    private String oldToken,newToken;
    private Map<String,Object> pendingAck;

    /** Explicit FAKE-capable seam. None of its arguments proves fixture/socket/SQL/SMTP ownership. */
    PrivacyAdminAuthMailBridge(Binding binding,PrivacyCanaries registry,Map<String,Object> admin,Map<String,Object> account,
                              String origin,String apiOrigin,PrivacyAdminAuthMailOracle oracle,Activity activity,LongSupplier clock,long deadline){
        try{
            require(binding!=null&&registry!=null&&oracle!=null&&activity!=null&&clock!=null);
            this.binding=binding;this.admin=credentials(admin,Set.of("email","password"));
            this.account=credentials(account,Set.of("username","password","name","lastname","email"));
            require(!this.admin.get("email").equals(this.account.get("email")));
            var login=new LinkedHashMap<String,Object>();login.put("email",this.admin.get("email"));login.put("password",this.admin.get("password"));
            // JSON.stringify parity, including lowercase control escapes. Do not mutate the shared protocol mapper.
            expectedBody=JSON.writer().without(JsonWriteFeature.WRITE_HEX_UPPER_CASE).writeValueAsString(login);
            require(PrivacyCanaries.validValue(expectedBody));
            this.origin=PrivacyBrowserFixtureIT.loopbackOrigin(origin);this.apiOrigin=PrivacyBrowserFixtureIT.loopbackOrigin(apiOrigin);
            require(!this.origin.equals(this.apiOrigin));this.oracle=oracle;this.activity=activity;this.clock=clock;this.deadline=deadline;
            long remaining=deadline-clock.getAsLong();require(remaining>0&&remaining<=600_000_000_000L);
            registration=privacyOperation(binding,registry,PrivacyFlow.AUTH_MAIL,PrivacyPhase.INPUTS);
        }catch(Exception failure){throw new IllegalStateException(CODE);}
    }
    private static Map<String,Object> credentials(Map<String,Object> values,Set<String> fields){
        require(values!=null&&values.keySet().equals(fields));var copy=new LinkedHashMap<String,Object>();
        for(String key:fields){require(values.get(key) instanceof String);String value=(String)values.get(key);
            int min=Set.of("email","password").contains(key)?8:3,max=Set.of("email","password").contains(key)?50:20;
            require(value.length()>=min&&value.length()<=max&&StandardCharsets.UTF_8.newEncoder().canEncode(value)
                    &&value.indexOf('\r')<0&&value.indexOf('\n')<0&&value.indexOf('\0')<0);copy.put(key,value);}
        require(((String)copy.get("email")).matches("(?U)[^\\s@]+@[^\\s@]+\\.[^\\s@]+"));return Map.copyOf(copy);
    }
    private static void require(boolean value){if(!value)throw new IllegalStateException(CODE);}
    private IllegalStateException rejected(){invalid=true;return new IllegalStateException(CODE);}
    private void gate() throws Exception {
        require(!invalid&&!eof);activity.check();long remaining=deadline-clock.getAsLong();require(!invalid&&!eof&&remaining>0&&remaining<=600_000_000_000L);
    }
    private void bounded(JsonNode node) throws Exception {
        require(node!=null&&node.isObject());
        // Caller still owns strict raw <=4096 framing/duplicate detection. Also bound direct-control nodes before registry effects.
        for(var values=node.elements();values.hasNext();){var value=values.next();if(value.isTextual())
            require(StandardCharsets.UTF_8.newEncoder().canEncode(value.textValue()));}
        require(JSON.writeValueAsBytes(node).length<=4096);
    }
    synchronized Map<String,Object> authenticate(JsonNode node){
        boolean admitted=false;
        try{gate();require(!busy&&!authenticated&&pendingAck==null);busy=admitted=true;bounded(node);binding.authenticate(node,AUTH);gate();
            authenticated=true;return pendingAck=Map.of("schema",1,"ok",true,"caseId","AUTH_MAIL","source","ADMIN",
                    "admin",admin,"account",account,"apiOrigin",apiOrigin);
        }catch(Exception failure){throw rejected();}finally{if(admitted)busy=false;}
    }
    synchronized Map<String,Object> dispatch(JsonNode node){
        boolean admitted=false;
        try{
            gate();require(!busy&&authenticated&&pendingAck==null);busy=admitted=true;bounded(node);
            if(node.path("op").isTextual()&&node.path("op").textValue().equals("register-known")){
                String kind=node.path("kind").textValue(),value=node.path("value").textValue();require(PrivacyCanaries.validValue(value));
                if(inputs<4)require(step==0&&Objects.equals(kind,inputs%2==0?"EMAIL":"PASSWORD")
                        &&Objects.equals(value,(inputs<2?admin:account).get(inputs%2==0?"email":"password")));
                else if(inputs==4)require(step==0&&Objects.equals(kind,"BODY")&&value.equals(expectedBody));
                else if(authTokens<2)require(step==1&&Objects.equals(kind,authTokens==0?"ACCESS":"REFRESH"));
                else require(verifications<2&&Objects.equals(kind,"VERIFICATION")
                        &&(verifications==0&&step==3&&value.equals(oldToken)||verifications==1&&step==6&&value.equals(newToken)));
                gate();var ack=registration.acceptRegister(node);gate();
                if(inputs<5)inputs++;else if(authTokens<2)authTokens++;else verifications++;
                return pendingAck=ack; // Original six-count registration ACK; never reshaped.
            }
            binding.authenticate(node,ACTION);
            require(node.path("op").isTextual()&&node.path("op").textValue().equals("admin-auth-mail")
                    &&node.path("caseId").isTextual()&&node.path("caseId").textValue().equals("AUTH_MAIL")
                    &&node.path("source").isTextual()&&node.path("source").textValue().equals("ADMIN")
                    &&step<ACTIONS.size()&&node.path("seq").isIntegralNumber()&&node.path("seq").canConvertToInt()&&node.path("seq").intValue()==step+1
                    &&node.path("action").isTextual()&&node.path("action").textValue().equals(ACTIONS.get(step))&&inputs==5
                    &&(step==0?authTokens==0:authTokens==2)&&verifications==(step<3?0:step<6?1:2));
            String action=ACTIONS.get(step);var ack=new LinkedHashMap<String,Object>();
            ack.put("schema",1);ack.put("ok",true);ack.put("seq",step+1);ack.put("action",action);gate();
            switch(action){
                case "inputs-complete"->{oracle.inputsComplete();gate();registration.expectTokens();gate();}
                case "pending"->oracle.pending();
                case "mail"->{oldToken=oracle.mail();gate();require(token(oldToken));ack.put("mail",mail(oldToken));}
                case "cooldown-unchanged"->oracle.cooldownUnchanged();
                case "advance-resend-cooldown"->oracle.advanceResendCooldown();
                case "replacement-mail"->{newToken=oracle.replacementMail();gate();require(token(newToken)&&!newToken.equals(oldToken));ack.put("mail",mail(newToken));}
                case "old-token-unchanged"->oracle.oldTokenUnchanged();
                case "confirmed"->oracle.confirmed();
                case "idempotent"->oracle.idempotent();
                default->throw rejected();
            }
            gate();step++;return pendingAck=Collections.unmodifiableMap(ack);
        }catch(Exception failure){throw rejected();}finally{if(admitted)busy=false;}
    }
    private static boolean token(String value){return value!=null&&value.matches("[A-Za-z0-9_-]{32,256}");}
    private Map<String,Object> mail(String token){return Map.of("to",account.get("email"),"url",origin+"/verificar-email?token="+token);}
    /** Exact retained object only. All underlying writes/flush are gated before/after; caller retains stream ownership. */
    synchronized void writeAck(OutputStream output,Map<String,Object> ack){
        boolean admitted=false;
        try{
            gate();require(!busy&&pendingAck!=null&&ack==pendingAck&&output!=null);busy=admitted=true;
            var guarded=new OutputStream(){
                private void active() throws IOException {try{gate();}catch(Exception failure){throw new IOException(CODE);}}
                @Override public void write(int value) throws IOException {active();output.write(value);active();}
                @Override public void write(byte[] values,int offset,int length) throws IOException {active();output.write(values,offset,length);active();}
                @Override public void flush() throws IOException {active();output.flush();active();}
            };
            gate();write(guarded,ack);gate();pendingAck=null;
        }catch(Exception failure){throw rejected();}finally{if(admitted)busy=false;}
    }
    /** Caller invokes only after its original strict reader returns EOF, then keeps its own post-return gate. */
    synchronized void expectedEof(JsonNode node){
        try{gate();require(!busy&&authenticated&&pendingAck==null&&inputs==5&&authTokens==2&&verifications==2&&step==9&&node==null);gate();eof=true;}
        catch(Exception failure){throw rejected();}
    }
    /** Genuine composition only; no fixture/owner is reconstructed from AUTH or another frame. */
    static PrivacyAdminAuthMailBridge forFixture(BusinessAcceptanceFixture f,Binding binding,String origin,long deadline){
        try{
            require(f!=null&&binding!=null);var owner=f.owner;
            Activity active=()->{f.active();require(owner==BusinessFixtureSession.current()&&f.owner==owner
                    &&binding.run().equals(owner.ids.run())&&binding.resource().equals(owner.ids.resource().toString())
                    &&binding.operation().equals(owner.ids.operation().toString())&&deadline-System.nanoTime()>0);require(f.privacyFrontendMatches(origin));f.active();};
            active.check();var bundle=PrivacyAdminAuthMailOracle.forFixture(f,binding,origin,deadline);active.check();
            var bridge=new PrivacyAdminAuthMailBridge(binding,owner.registry,bundle.adminCredentials(),bundle.accountCreate(),origin,bundle.apiOrigin(),
                    bundle.oracle(),active,System::nanoTime,deadline);active.check();return bridge;
        }catch(Exception failure){throw new IllegalStateException(CODE);}
    }
    // BODY is the assigned functional login candidate, not proof of its UI emission. No seal/evaluate/CLEAN/activation here.
}
