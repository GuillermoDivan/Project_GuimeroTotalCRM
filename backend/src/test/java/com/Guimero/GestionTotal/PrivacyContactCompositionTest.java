package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.mail.Session;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;
import java.util.function.LongSupplier;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.mail.Message;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.Collections;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import org.junit.jupiter.api.Test;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.JSON;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.fields;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.read;

/** New CONTACT contracts only. Data/SQL/SMTP/activity are FAKE; no fixture bootstrap, JDBC, Docker or browser. */
class PrivacyContactCompositionTest {
    static final String A1="original-admin-access",R1="original-admin-refresh",A2="original-user-access",R2="original-user-refresh",V="v".repeat(48),ID="55555555-5555-4555-8555-555555555555";
    static final Map<String,String> CONTACT=contact();
    private static Map<String,String> contact(){var m=new LinkedHashMap<String,String>();m.put("name","Contact visitor");m.put("email","Contact.Case@example.invalid");m.put("company","Company own");m.put("subject","ContactSource-own");m.put("message","Private contact message");return Collections.unmodifiableMap(m);}
    static void need(boolean v){if(!v)throw new AssertionError("CONTACT_COMPOSITION_MODEL_FAILED");}
    interface Action{void run()throws Exception;}
    static void rejected(Action a)throws Exception{boolean failed=false;try{a.run();}catch(IllegalStateException own){failed=true;need(own.getCause()==null&&own.getMessage().startsWith("PRIVACY_CONTACT_"));}need(failed);}
    static final class Fake implements PrivacyContactOracle.Data {
        final Map<String,Map<String,List<String>>> graph=new LinkedHashMap<>();
        final LoopbackSmtpFixture.Attempt verification=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,"private-original-verification");
        LoopbackSmtpFixture.Observation mail=new LoopbackSmtpFixture.Observation(1,verification,verification,0,false,false,false,false);
        PrivacyContactOracle.Row row=new PrivacyContactOracle.Row(ID,CONTACT.get("name"),CONTACT.get("email"),CONTACT.get("company"),CONTACT.get("subject"),CONTACT.get("message"),LocalDateTime.parse("2026-11-03T12:00:00.123456"));
        boolean alive=true,badFrom,badText,badDenial;int aux,arms,restores;Runnable afterArm=()->{};
        Fake(){for(String t:List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto"))graph.put(t,new LinkedHashMap<>());}
        void created(){graph.get("mensajes_contacto").put(ID.replace("-",""),List.of("2026-11-03 12:00:00.123456",ID.replace("-",""),CONTACT.get("company"),CONTACT.get("email"),CONTACT.get("name"),CONTACT.get("subject"),CONTACT.get("message")));}
        public void active(){if(!alive)throw new IllegalStateException();}public Map<String,Map<String,List<String>>> graph(){return graph;}public LoopbackSmtpFixture.Observation mail(){return mail;}
        public void consumeContactMail()throws Exception{
            var m=new MimeMessage(Session.getInstance(new Properties()));m.setFrom(new InternetAddress(badFrom?"other@example.invalid":"fixture@example.invalid"));m.setRecipient(Message.RecipientType.TO,new InternetAddress("recipient@example.invalid"));m.setReplyTo(new InternetAddress[]{new InternetAddress(CONTACT.get("email"))});m.setSubject("Nuevo mensaje de contacto: "+CONTACT.get("subject"),"UTF-8");
            String text="Se recibió un nuevo mensaje desde el formulario de contacto.\n\nNombre: "+CONTACT.get("name")+"\nEmail: "+CONTACT.get("email")+"\nEmpresa: "+CONTACT.get("company")+"\nAsunto: "+CONTACT.get("subject")+"\n\nMensaje:\n"+CONTACT.get("message")+"\n";m.setText(badText?text+"extra":text,"UTF-8");var out=new ByteArrayOutputStream();m.writeTo(out);var attempt=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,out.toString(StandardCharsets.UTF_8));mail=new LoopbackSmtpFixture.Observation(2,attempt,attempt,0,false,false,false,false);
        }
        public PrivacyContactOracle.Row row(){return row;}
        JsonNode denial(){return JSON.valueToTree(Map.of("status",badDenial?200:403,"code","ACCESS_DENIED","message","No tenés permisos para realizar esta operación","errors",Map.of()));}
        public JsonNode getId(String access,String id,int status){need(ID.equals(id)&&access.equals(status==200?A1:A2));aux++;if(status==403)return denial();var body=new LinkedHashMap<String,Object>();body.put("id",ID);body.putAll(CONTACT);body.put("createdAt",row.createdAt().toString());return JSON.valueToTree(body);}
        public JsonNode userList(String access){need(access.equals(A2));aux++;return denial();}public JsonNode userSearch(String access){need(access.equals(A2));aux++;return denial();}
        public void arm(){arms++;afterArm.run();}public CompletionStage<Void> restore(){restores++;return CompletableFuture.completedFuture(null);}
    }
    static PrivacyContactOracle start(Fake f){var o=new PrivacyContactOracle(f,CONTACT,V);o.inputsComplete();f.created();return o;}
    static void admin(PrivacyContactOracle o){o.rememberAuth(PrivacyCanaries.Kind.ACCESS,A1);o.rememberAuth(PrivacyCanaries.Kind.REFRESH,R1);}
    @Test void fixedSql6MimeAuxAndTwoCleanupViewsStaySourceBoundButDoNotGrantRoot()throws Exception{
        var f=new Fake();var o=start(f);o.createdExact();admin(o);o.adminReadsUnchanged();o.armSearchFailure();var original=o.restoreAndAssertUnchanged();need(original==o.restoreAndAssertUnchanged());original.toCompletableFuture().get();o.restoredForSequence();o.rememberAuth(PrivacyCanaries.Kind.ACCESS,A2);o.rememberAuth(PrivacyCanaries.Kind.REFRESH,R2);o.userDeniedUnchanged();need(f.aux==4&&f.arms==1&&f.restores==1);
    }
    @Test void mimeFullTextForeignRowsSqlDeltaAndUserEnvelopeAreNeverSubstitutedByCounts()throws Exception{
        for(String kind:List.of("from","text","row","sql","denial")){var f=new Fake();var o=start(f);if(kind.equals("from"))f.badFrom=true;if(kind.equals("text"))f.badText=true;if(kind.equals("row"))f.row=new PrivacyContactOracle.Row(ID,CONTACT.get("name"),"foreign@example.invalid",CONTACT.get("company"),CONTACT.get("subject"),CONTACT.get("message"),f.row.createdAt());if(kind.equals("sql"))f.graph.get("clientes").put("a".repeat(32),List.of("foreign"));
            if(!kind.equals("denial")){rejected(o::createdExact);need(f.aux==0);}else{o.createdExact();admin(o);o.adminReadsUnchanged();o.armSearchFailure();o.restoredForSequence();o.rememberAuth(PrivacyCanaries.Kind.ACCESS,A2);o.rememberAuth(PrivacyCanaries.Kind.REFRESH,R2);f.badDenial=true;rejected(o::userDeniedUnchanged);}}
    }
    private static Map<String,Object> binding(){return new LinkedHashMap<>(Map.of("run","20261103000000000-11111111-1111-4111-8111-111111111111","resource","22222222-2222-4222-8222-222222222222","operation","33333333-3333-4333-8333-333333333333","session","44444444-4444-4444-8444-444444444444","nonce","Q".repeat(43)));}
    private static JsonNode register(int seq,String kind,String value){var m=binding();m.putAll(Map.of("op","register-known","caseId","CONTACT_LIMIT","phase",seq<=6?"INPUTS":"TOKENS","seq",seq,"kind",kind,"value",value));return JSON.valueToTree(m);}
    private static JsonNode action(int seq,String name){var m=binding();m.putAll(Map.of("op","contact","caseId","CONTACT","source","PUBLIC_ADMIN_USER","seq",seq,"action",name));return JSON.valueToTree(m);}
    @Test void originalRegistryAckOrderAndFailedArmStillRestoreWithoutFunctionalActivity()throws Exception{
        var f=new Fake();var oracle=new PrivacyContactOracle(f,CONTACT,V);var b=binding();var binding=new Binding((String)b.get("run"),(String)b.get("resource"),(String)b.get("operation"),(String)b.get("session"),(String)b.get("nonce"));
        var admin=Map.of("email","admin@example.invalid","password","original-admin-password");var user=Map.of("email","user@example.invalid","password","original-user-password");
        var bundle=new PrivacyContactOracle.Bundle(oracle,CONTACT,admin,user,V,"http://127.0.0.1:45125");var bridge=new PrivacyContactBridge(binding,new PrivacyCanaries(),bundle,f::active,()->1L,100_000_000_000L);var out=new ByteArrayOutputStream();bridge.writeAck(out,bridge.authenticate(JSON.valueToTree(b)));
        var values=List.of(CONTACT.get("email"),admin.get("email"),admin.get("password"),user.get("email"),user.get("password"),JSON.writeValueAsString(CONTACT));for(int i=0;i<6;i++)bridge.writeAck(out,bridge.dispatch(register(i+1,i==2||i==4?"PASSWORD":i==5?"BODY":"EMAIL",values.get(i))));
        bridge.writeAck(out,bridge.dispatch(action(1,"inputs-complete")));bridge.writeAck(out,bridge.dispatch(register(7,"VERIFICATION",V)));f.created();
        bridge.writeAck(out,bridge.dispatch(action(2,"created-exact")));for(var v:List.of(register(8,"ACCESS",A1),register(9,"REFRESH",R1)))bridge.writeAck(out,bridge.dispatch(v));bridge.writeAck(out,bridge.dispatch(action(3,"admin-reads-unchanged")));f.afterArm=()->f.alive=false;rejected(()->bridge.dispatch(action(4,"arm-search-failure")));
        bridge.writeAck(out,bridge.dispatch(action(5,"restore-and-assert-unchanged")));bridge.restoreAfterTransportFailure();need(f.arms==1&&f.restores==1);rejected(()->bridge.expectedEof(null));rejected(()->bridge.dispatch(action(5,"restore-and-assert-unchanged")));
    }
    // Same AUTH/registry/action implementation, only Data and output stream are FAKE/in-memory.
    private static final class OrderedBridge {
        final Fake f=new Fake();final PrivacyContactOracle oracle=new PrivacyContactOracle(f,CONTACT,V);
        final ByteArrayOutputStream out=new ByteArrayOutputStream();final PrivacyContactBridge bridge;
        OrderedBridge()throws Exception{this(()->1L,100_000_000_000L);}
        OrderedBridge(LongSupplier clock,long deadline)throws Exception{
            var b=binding();var own=new Binding((String)b.get("run"),(String)b.get("resource"),(String)b.get("operation"),(String)b.get("session"),(String)b.get("nonce"));
            var admin=Map.of("email","admin@example.invalid","password","original-admin-password");var user=Map.of("email","user@example.invalid","password","original-user-password");
            bridge=new PrivacyContactBridge(own,new PrivacyCanaries(),new PrivacyContactOracle.Bundle(oracle,CONTACT,admin,user,V,"http://127.0.0.1:45125"),f::active,clock,deadline);
            bridge.writeAck(out,bridge.authenticate(JSON.valueToTree(b)));
            var values=List.of(CONTACT.get("email"),admin.get("email"),admin.get("password"),user.get("email"),user.get("password"),JSON.writeValueAsString(CONTACT));
            for(int i=0;i<6;i++)ack(register(i+1,i==2||i==4?"PASSWORD":i==5?"BODY":"EMAIL",values.get(i)));
            ack(action(1,"inputs-complete"));ack(register(7,"VERIFICATION",V));f.created(); // observed POST201 modeled, no ADMIN login yet
        }
        void ack(JsonNode frame){bridge.writeAck(out,bridge.dispatch(frame));}
    }
    @Test void qa293CoreCreationBeforeAdminAuthHasExactPhasesAckBarrierAndUnchangedTerminalCounts()throws Exception{
        for(String mode:List.of("nominal","premature-admin","created-twice","early-user","admin-without-auth","creation-ack-pending")){
            var m=new OrderedBridge();
            if(mode.equals("premature-admin")){rejected(()->m.bridge.dispatch(register(8,"ACCESS",A1)));need(m.f.aux==0);continue;}
            if(mode.equals("creation-ack-pending")){m.bridge.dispatch(action(2,"created-exact"));rejected(()->m.bridge.dispatch(register(8,"ACCESS",A1)));need(m.f.aux==0);continue;}
            m.ack(action(2,"created-exact"));need(m.f.aux==0); // SQL/MIME original, not ADMIN-access dependent
            if(mode.equals("created-twice")){rejected(()->m.bridge.dispatch(action(2,"created-exact")));continue;}
            if(mode.equals("early-user")){rejected(()->m.bridge.dispatch(action(6,"user-denied-unchanged")));continue;}
            if(mode.equals("admin-without-auth")){rejected(()->m.bridge.dispatch(action(3,"admin-reads-unchanged")));continue;}
            m.ack(register(8,"ACCESS",A1));m.ack(register(9,"REFRESH",R1));m.ack(action(3,"admin-reads-unchanged"));m.ack(action(4,"arm-search-failure"));m.ack(action(5,"restore-and-assert-unchanged"));
            m.ack(register(10,"ACCESS",A2));m.ack(register(11,"REFRESH",R2));m.ack(action(6,"user-denied-unchanged"));m.bridge.expectedEof(null);
            if(m.f.aux!=4)throw new AssertionError("QA293_AUX4");
            if(m.f.arms!=1)throw new AssertionError("QA293_ARM1");
            if(m.f.restores!=1)throw new AssertionError("QA293_RESTORE1");
            // Original ACK bytes: writeInt(length BE) + UTF-8 JSON, not newline-delimited text.
            // Existing read enforces length1..4096, complete payload, fatal UTF-8 and strict JSON.
            try(var ackInput=new ByteArrayInputStream(m.out.toByteArray())){
                var expected=List.of("AUTH","EMAIL","EMAIL","PASSWORD","EMAIL","PASSWORD","BODY","inputs-complete","VERIFICATION","created-exact","ACCESS","REFRESH","admin-reads-unchanged","arm-search-failure","restore-and-assert-unchanged","ACCESS","REFRESH","user-denied-unchanged");
                var counts=new EnumMap<PrivacyCanaries.Kind,Integer>(PrivacyCanaries.Kind.class);
                for(var kind:PrivacyCanaries.Kind.values())counts.put(kind,0);
                int frames=0,registrations=0,actions=0;
                for(String type:expected){
                    var ack=read(ackInput,null);need(ack!=null&&ack.isObject()&&ack.path("schema").isIntegralNumber()&&ack.path("schema").canConvertToInt()&&ack.path("schema").intValue()==1&&ack.path("ok").isBoolean()&&ack.path("ok").booleanValue());
                    if(type.equals("AUTH")){
                        fields(ack,Set.of("schema","ok","caseId","source","contact","admin","user","verification","apiOrigin"));
                        need(ack.path("caseId").asText().equals("CONTACT")&&ack.path("source").asText().equals("PUBLIC_ADMIN_USER"));
                    }else if(Set.of("EMAIL","PASSWORD","BODY","VERIFICATION","ACCESS","REFRESH").contains(type)){
                        fields(ack,Set.of("schema","ok","seq","kind","counts"));
                        need(ack.path("seq").isIntegralNumber()&&ack.path("seq").canConvertToInt()&&ack.path("seq").intValue()==++registrations&&ack.path("kind").asText().equals(type));
                        counts.merge(PrivacyCanaries.Kind.valueOf(type),1,Integer::sum);
                        fields(ack.path("counts"),Set.of("EMAIL","PASSWORD","BODY","VERIFICATION","ACCESS","REFRESH"));
                        for(var entry:counts.entrySet()){var count=ack.path("counts").path(entry.getKey().name());need(count.isIntegralNumber()&&count.canConvertToInt()&&count.intValue()==entry.getValue());}
                    }else{
                        fields(ack,Set.of("schema","ok","seq","action"));
                        need(ack.path("seq").isIntegralNumber()&&ack.path("seq").canConvertToInt()&&ack.path("seq").intValue()==++actions&&ack.path("action").asText().equals(type));
                    }
                    frames++;
                }
                if(frames!=18||registrations!=11||actions!=6)throw new AssertionError("QA293_ACK18");
                if(read(ackInput,null)!=null||ackInput.available()!=0)throw new AssertionError("QA293_ACK_EOF");
            }
        }
        for(String mode:List.of("premature-admin","created-twice","early-user","admin-without-auth")){
            var f=new Fake();var o=start(f);
            if(mode.equals("premature-admin"))rejected(()->admin(o));
            else{o.createdExact();if(mode.equals("created-twice"))rejected(o::createdExact);if(mode.equals("early-user"))rejected(o::userDeniedUnchanged);if(mode.equals("admin-without-auth"))rejected(o::adminReadsUnchanged);}
            need(f.aux==0);
        }
    }
    @Test void qa337ContactTwentyMinuteBudgetIsFixedBoundedAndSharedWhileSessionAndRestoreRemainStrict()throws Exception{
        Consumer<Action> rejectSession=work->{boolean denied=false;try{work.run();}catch(IllegalStateException own){denied=own.getCause()==null&&"PRIVACY_SESSION_BOOTSTRAP_REJECTED".equals(own.getMessage());}catch(Exception unexpected){throw new AssertionError("CONTACT_COMPOSITION_MODEL_FAILED");}need(denied);};
        var b=binding();String node="44444444-4444-4444-8444-444444444444";var ids=new BusinessFixtureOutput.Ids((String)b.get("run"),UUID.fromString((String)b.get("operation")),UUID.fromString((String)b.get("resource")));
        ObjectNode boot=JSON.valueToTree(Map.of("schema",1,"run",ids.run(),"operation",ids.operation().toString(),"nodeResource",node,"jvmResource",ids.resource().toString(),"caseId","CONTACT","stage","CONTACT","nonce","Q".repeat(43),"origin","http://127.0.0.1:45123","deadlineEpoch",2_200_000L));
        long cap=PrivacyContactBootstrap.BUDGET_NANOS;need(cap==1_200_000_000_000L);
        need(PrivacyContactBootstrap.parse(boot,ids,node,1_000_000,0,0).deadlineNanos()==cap);
        var later=PrivacyContactBootstrap.parse(boot,ids,node,1_100_000,200_000_000_000L,0);need(later.deadlineEpoch()==2_200_000L&&later.deadlineNanos()==cap); // min(wall1100s, originalMono1000s), not new20min
        var wall=PrivacyContactBootstrap.parse(boot,ids,node,2_100_000,200_000_000_000L,0);need(wall.deadlineNanos()==300_000_000_000L);
        rejectSession.accept(()->PrivacySessionBootstrap.parse(boot,ids,node,1_000_000,0,0));
        var session=boot.deepCopy();session.put("caseId","SESSION");session.put("stage","USER_SESSION");rejectSession.accept(()->PrivacySessionBootstrap.parse(session,ids,node,1_000_000,0,0));session.put("deadlineEpoch",1_600_000L);need(PrivacySessionBootstrap.parse(session,ids,node,1_000_000,0,0).deadlineNanos()==600_000_000_000L);rejected(()->PrivacyContactBootstrap.parse(session,ids,node,1_000_000,0,0));
        var over=boot.deepCopy();over.put("deadlineEpoch",2_200_001L);rejected(()->PrivacyContactBootstrap.parse(over,ids,node,1_000_000,0,0));
        for(long now:List.of(-1L,cap,cap+1))rejected(()->PrivacyContactBootstrap.parse(boot,ids,node,1_000_000,now,0));
        rejected(()->PrivacyContactBootstrap.parse(boot,ids,node,2_200_000,0,0));var foreign=boot.deepCopy();foreign.put("profile","CONTACT");rejected(()->PrivacyContactBootstrap.parse(foreign,ids,node,1_000_000,0,0));
        var time=new AtomicLong();var m=new OrderedBridge(time::get,cap);time.set(700_000_000_000L);
        m.ack(action(2,"created-exact"));m.ack(register(8,"ACCESS",A1));m.ack(register(9,"REFRESH",R1));m.ack(action(3,"admin-reads-unchanged"));m.ack(action(4,"arm-search-failure"));
        time.set(cap);rejected(()->m.bridge.dispatch(action(6,"user-denied-unchanged")));time.set(700_000_000_000L);rejected(()->m.bridge.dispatch(action(3,"admin-reads-unchanged")));
        m.f.alive=false;m.ack(action(5,"restore-and-assert-unchanged"));m.bridge.restoreAfterTransportFailure();need(m.f.restores==1);need(m.oracle.restoreAndAssertUnchanged()==m.oracle.restoreAndAssertUnchanged());
        rejected(()->new OrderedBridge(()->0L,cap+1));rejected(()->new OrderedBridge(()->-1L,cap));
    }
}
