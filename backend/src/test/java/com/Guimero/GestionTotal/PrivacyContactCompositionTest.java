package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.mail.Message;
import jakarta.mail.internet.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.*;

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
            var m=new MimeMessage(jakarta.mail.Session.getInstance(new Properties()));m.setFrom(new InternetAddress(badFrom?"other@example.invalid":"fixture@example.invalid"));m.setRecipient(Message.RecipientType.TO,new InternetAddress("recipient@example.invalid"));m.setReplyTo(new InternetAddress[]{new InternetAddress(CONTACT.get("email"))});m.setSubject("Nuevo mensaje de contacto: "+CONTACT.get("subject"),"UTF-8");
            String text="Se recibió un nuevo mensaje desde el formulario de contacto.\n\nNombre: "+CONTACT.get("name")+"\nEmail: "+CONTACT.get("email")+"\nEmpresa: "+CONTACT.get("company")+"\nAsunto: "+CONTACT.get("subject")+"\n\nMensaje:\n"+CONTACT.get("message")+"\n";m.setText(badText?text+"extra":text,"UTF-8");var out=new ByteArrayOutputStream();m.writeTo(out);var attempt=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,out.toString(StandardCharsets.UTF_8));mail=new LoopbackSmtpFixture.Observation(2,attempt,attempt,0,false,false,false,false);
        }
        public PrivacyContactOracle.Row row(){return row;}
        JsonNode denial(){return JSON.valueToTree(Map.of("status",badDenial?200:403,"code","ACCESS_DENIED","message","No tenés permisos para realizar esta operación","errors",Map.of()));}
        public JsonNode getId(String access,String id,int status){need(ID.equals(id)&&access.equals(status==200?A1:A2));aux++;if(status==403)return denial();var body=new LinkedHashMap<String,Object>();body.put("id",ID);body.putAll(CONTACT);body.put("createdAt",row.createdAt().toString());return JSON.valueToTree(body);}
        public JsonNode userList(String access){need(access.equals(A2));aux++;return denial();}public JsonNode userSearch(String access){need(access.equals(A2));aux++;return denial();}
        public void arm(){arms++;afterArm.run();}public CompletionStage<Void> restore(){restores++;return CompletableFuture.completedFuture(null);}
    }
    static PrivacyContactOracle start(Fake f){var o=new PrivacyContactOracle(f,CONTACT,V);o.inputsComplete();o.rememberAuth(PrivacyCanaries.Kind.ACCESS,A1);o.rememberAuth(PrivacyCanaries.Kind.REFRESH,R1);f.created();return o;}
    @Test void fixedSql6MimeAuxAndTwoCleanupViewsStaySourceBoundButDoNotGrantRoot()throws Exception{
        var f=new Fake();var o=start(f);o.createdExact();o.adminReadsUnchanged();o.armSearchFailure();var original=o.restoreAndAssertUnchanged();need(original==o.restoreAndAssertUnchanged());original.toCompletableFuture().get();o.restoredForSequence();o.rememberAuth(PrivacyCanaries.Kind.ACCESS,A2);o.rememberAuth(PrivacyCanaries.Kind.REFRESH,R2);o.userDeniedUnchanged();need(f.aux==4&&f.arms==1&&f.restores==1);
    }
    @Test void mimeFullTextForeignRowsSqlDeltaAndUserEnvelopeAreNeverSubstitutedByCounts()throws Exception{
        for(String kind:List.of("from","text","row","sql","denial")){var f=new Fake();var o=start(f);if(kind.equals("from"))f.badFrom=true;if(kind.equals("text"))f.badText=true;if(kind.equals("row"))f.row=new PrivacyContactOracle.Row(ID,CONTACT.get("name"),"foreign@example.invalid",CONTACT.get("company"),CONTACT.get("subject"),CONTACT.get("message"),f.row.createdAt());if(kind.equals("sql"))f.graph.get("clientes").put("a".repeat(32),List.of("foreign"));
            if(!kind.equals("denial")){rejected(o::createdExact);need(f.aux==0);}else{o.createdExact();o.adminReadsUnchanged();o.armSearchFailure();o.restoredForSequence();o.rememberAuth(PrivacyCanaries.Kind.ACCESS,A2);o.rememberAuth(PrivacyCanaries.Kind.REFRESH,R2);f.badDenial=true;rejected(o::userDeniedUnchanged);}}
    }
    private static Map<String,Object> binding(){return new LinkedHashMap<>(Map.of("run","20261103000000000-11111111-1111-4111-8111-111111111111","resource","22222222-2222-4222-8222-222222222222","operation","33333333-3333-4333-8333-333333333333","session","44444444-4444-4444-8444-444444444444","nonce","Q".repeat(43)));}
    private static JsonNode register(int seq,String kind,String value){var m=binding();m.putAll(Map.of("op","register-known","caseId","CONTACT_LIMIT","phase",seq<=6?"INPUTS":"TOKENS","seq",seq,"kind",kind,"value",value));return JSON.valueToTree(m);}
    private static JsonNode action(int seq,String name){var m=binding();m.putAll(Map.of("op","contact","caseId","CONTACT","source","PUBLIC_ADMIN_USER","seq",seq,"action",name));return JSON.valueToTree(m);}
    @Test void originalRegistryAckOrderAndFailedArmStillRestoreWithoutFunctionalActivity()throws Exception{
        var f=new Fake();var oracle=new PrivacyContactOracle(f,CONTACT,V);var b=binding();var binding=new Binding((String)b.get("run"),(String)b.get("resource"),(String)b.get("operation"),(String)b.get("session"),(String)b.get("nonce"));
        var admin=Map.of("email","admin@example.invalid","password","original-admin-password");var user=Map.of("email","user@example.invalid","password","original-user-password");
        var bundle=new PrivacyContactOracle.Bundle(oracle,CONTACT,admin,user,V,"http://127.0.0.1:45125");var bridge=new PrivacyContactBridge(binding,new PrivacyCanaries(),bundle,f::active,()->1L,100_000_000_000L);var out=new ByteArrayOutputStream();bridge.writeAck(out,bridge.authenticate(JSON.valueToTree(b)));
        var values=List.of(CONTACT.get("email"),admin.get("email"),admin.get("password"),user.get("email"),user.get("password"),JSON.writeValueAsString(CONTACT));for(int i=0;i<6;i++)bridge.writeAck(out,bridge.dispatch(register(i+1,i==2||i==4?"PASSWORD":i==5?"BODY":"EMAIL",values.get(i))));
        bridge.writeAck(out,bridge.dispatch(action(1,"inputs-complete")));for(var v:List.of(register(7,"VERIFICATION",V),register(8,"ACCESS",A1),register(9,"REFRESH",R1)))bridge.writeAck(out,bridge.dispatch(v));f.created();
        bridge.writeAck(out,bridge.dispatch(action(2,"created-exact")));bridge.writeAck(out,bridge.dispatch(action(3,"admin-reads-unchanged")));f.afterArm=()->f.alive=false;rejected(()->bridge.dispatch(action(4,"arm-search-failure")));
        bridge.writeAck(out,bridge.dispatch(action(5,"restore-and-assert-unchanged")));bridge.restoreAfterTransportFailure();need(f.arms==1&&f.restores==1);rejected(()->bridge.expectedEof(null));rejected(()->bridge.dispatch(action(5,"restore-and-assert-unchanged")));
    }
}
