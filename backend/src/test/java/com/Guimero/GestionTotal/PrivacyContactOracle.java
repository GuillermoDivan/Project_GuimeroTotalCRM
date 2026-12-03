package com.Guimero.GestionTotal;

import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.mail.Address;
import jakarta.mail.Message;
import jakarta.mail.Session;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;

/** CONTACT-only SQL6/MIME/AUX oracle. Prepared source adapter, not a selector, resource factory or Root verdict. */
final class PrivacyContactOracle {
    private static final String CODE="PRIVACY_CONTACT_ORACLE_REJECTED";
    private static final List<String> TABLES=List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto");
    record Row(String id,String name,String email,String company,String subject,String message,LocalDateTime createdAt) {
        @Override public String toString(){return "CONTACT_ROW_PRIVATE";}
    }
    interface Data { // FAKE-capable only; implementing this interface never registers production ownership.
        void active() throws Exception;
        Map<String,Map<String,List<String>>> graph() throws Exception;
        LoopbackSmtpFixture.Observation mail() throws Exception;
        void consumeContactMail() throws Exception;
        Row row() throws Exception;
        JsonNode getId(String originalAccess,String fixedId,int status) throws Exception;
        JsonNode userList(String originalAccess) throws Exception;
        JsonNode userSearch(String originalAccess) throws Exception;
        void arm() throws Exception;
        CompletionStage<Void> restore() throws Exception;
    }
    private record Snapshot(Map<String,Map<String,List<String>>> graph,LoopbackSmtpFixture.Observation mail) {
        @Override public String toString(){return "CONTACT_SQL_SMTP_PRIVATE";}
    }
    private final Data data;
    private final Map<String,String> contact;
    private final String verification;
    private final String[] auth=new String[4];
    private int step,tokens;
    private volatile boolean failed,stopped;
    private boolean busy,armIntent;
    private Snapshot initial,created;
    private Row row;
    private CompletionStage<Void> restoreOriginal;
    private CompletableFuture<Void> restoreWork;
    private CompletionStage<Void> restoreView;
    PrivacyContactOracle(Data data,Map<String,String> contact,String verification){
        require(data!=null&&contact!=null&&contact.keySet().equals(Set.of("name","email","company","subject","message"))&&verification!=null);
        this.data=data;this.contact=Collections.unmodifiableMap(new LinkedHashMap<>(contact));this.verification=verification;
    }
    private static void require(boolean value){if(!value)throw new IllegalStateException(CODE);}
    @FunctionalInterface private interface Read<T>{T run() throws Exception;}
    private void active() throws Exception {require(!failed&&!stopped);data.active();require(!failed&&!stopped);}
    private <T>T io(Read<T> read) throws Exception {active();T value=read.run();active();return value;}
    private synchronized void action(int expected,Read<Void> work){boolean entered=false;try{require(!busy&&step==expected);busy=entered=true;active();work.run();active();step++;}
        catch(Exception original){failed=true;throw new IllegalStateException(CODE);}finally{if(entered)busy=false;}}
    void invalidate(){failed=true;stopped=true;}
    synchronized void rememberAuth(PrivacyCanaries.Kind kind,String original){try{active();require(!busy&&tokens<4&&kind==(tokens%2==0?PrivacyCanaries.Kind.ACCESS:PrivacyCanaries.Kind.REFRESH)
            &&(tokens<2?step==2:step==5)&&PrivacyCanaries.validValue(original));auth[tokens++]=original;active();}catch(Exception originalFailure){failed=true;throw new IllegalStateException(CODE);}}
    private static Map<String,Map<String,List<String>>> copy(Map<String,Map<String,List<String>>> original){
        require(original!=null&&original.keySet().equals(Set.copyOf(TABLES)));var graph=new LinkedHashMap<String,Map<String,List<String>>>();
        for(String table:TABLES){var rows=original.get(table);require(rows!=null&&rows.size()<=20);var out=new LinkedHashMap<String,List<String>>();
            for(var e:rows.entrySet()){require(e.getKey().matches("[a-f0-9]{32}")&&e.getValue()!=null);out.put(e.getKey(),Collections.unmodifiableList(new ArrayList<>(e.getValue())));}graph.put(table,Map.copyOf(out));}return Map.copyOf(graph);
    }
    private LoopbackSmtpFixture.Observation mail() throws Exception {var m=io(data::mail);require(m!=null&&m.dataAttempts()>0&&m.queued()==0&&!m.failed()&&!m.closed()&&!m.dataPending()&&!m.framingPending()
            &&m.last()!=null&&m.last()==m.consumed()&&m.last().status()==LoopbackSmtpFixture.Status.ACCEPTED);return m;}
    private static boolean same(LoopbackSmtpFixture.Observation a,LoopbackSmtpFixture.Observation b){return a.equals(b)&&a.last()==b.last()&&a.consumed()==b.consumed();}
    private Snapshot snapshot() throws Exception {var before=mail();var g=io(()->copy(data.graph()));require(g.equals(io(()->copy(data.graph()))));var after=mail();require(same(before,after));return new Snapshot(g,after);}
    private void unchanged() throws Exception {var current=snapshot();require(created!=null&&created.graph.equals(current.graph)&&same(created.mail,current.mail));}
    void inputsComplete(){action(0,()->{require(tokens==0);initial=snapshot();return null;});}
    void createdExact(){action(1,()->{
        require(tokens==0);io(()->{data.consumeContactMail();return null;});created=snapshot();row=io(data::row);
        require(row!=null&&row.id.matches("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}")&&row.createdAt!=null&&row.createdAt.getNano()%1000==0
                &&contact.get("name").equals(row.name)&&contact.get("email").equals(row.email)&&contact.get("company").equals(row.company)&&contact.get("subject").equals(row.subject)&&contact.get("message").equals(row.message));
        String id=row.id.replace("-","");var old=initial.graph.get("mensajes_contacto");var now=new LinkedHashMap<>(created.graph.get("mensajes_contacto"));
        var added=now.remove(id);require(!old.containsKey(id)&&added!=null&&added.size()==7&&LocalDateTime.parse(added.get(0).replace(' ','T')).equals(row.createdAt)
                &&id.equals(added.get(1))&&row.company.equals(added.get(2))&&row.email.equals(added.get(3))&&row.name.equals(added.get(4))&&row.subject.equals(added.get(5))&&row.message.equals(added.get(6))&&now.equals(old));
        for(String table:TABLES)if(!table.equals("mensajes_contacto"))require(initial.graph.get(table).equals(created.graph.get(table)));
        require(created.mail.dataAttempts()==initial.mail.dataAttempts()+1&&created.mail.last()!=initial.mail.last());mime(created.mail.last());return null;
    });}
    private void mime(LoopbackSmtpFixture.Attempt original) throws Exception {
        require(original.payload()!=null);var m=new MimeMessage(Session.getInstance(new Properties()),new ByteArrayInputStream(original.payload().getBytes(StandardCharsets.UTF_8)));
        require(m.getAllRecipients()!=null&&m.getAllRecipients().length==1&&m.getRecipients(Message.RecipientType.TO).length==1&&address(m.getRecipients(Message.RecipientType.TO)[0]).equals("recipient@example.invalid")
                &&m.getRecipients(Message.RecipientType.CC)==null&&m.getRecipients(Message.RecipientType.BCC)==null&&m.getFrom()!=null&&m.getFrom().length==1&&address(m.getFrom()[0]).equals("fixture@example.invalid")
                &&m.getReplyTo()!=null&&m.getReplyTo().length==1&&address(m.getReplyTo()[0]).equals(contact.get("email"))&&("Nuevo mensaje de contacto: "+contact.get("subject")).equals(m.getSubject()));
        String expected="Se recibió un nuevo mensaje desde el formulario de contacto.\n\nNombre: "+contact.get("name")+"\nEmail: "+contact.get("email")+"\nEmpresa: "+contact.get("company")+"\nAsunto: "+contact.get("subject")+"\n\nMensaje:\n"+contact.get("message")+"\n";
        require(m.getContent() instanceof String text&&text.replace("\r\n","\n").equals(expected));
    }
    private static String address(Address value){require(value instanceof InternetAddress);return ((InternetAddress)value).getAddress();}
    private void dto(JsonNode node){BusinessBrowserProtocol.fields(node,Set.of("id","name","email","company","subject","message","createdAt"));
        require(node.path("id").isTextual()&&row.id.equals(node.path("id").textValue()));for(var e:contact.entrySet())require(node.path(e.getKey()).isTextual()&&e.getValue().equals(node.path(e.getKey()).textValue()));
        require(node.path("createdAt").isTextual()&&LocalDateTime.parse(node.path("createdAt").textValue()).equals(row.createdAt));}
    void adminReadsUnchanged(){action(2,()->{require(tokens==2);unchanged();dto(io(()->data.getId(auth[0],row.id,200)));unchanged();return null;});}
    void armSearchFailure(){action(3,()->{require(tokens==2);unchanged();armIntent=true;io(()->{data.arm();return null;});return null;});}
    /** Cleanup is Source-owned, single-use and ungated; no reset of failed/stopped after restore. */
    synchronized CompletionStage<Void> restoreAndAssertUnchanged(){
        if(restoreWork!=null)return restoreView;require(armIntent);restoreWork=new CompletableFuture<>();restoreView=restoreWork.minimalCompletionStage();
        try{restoreOriginal=data.restore();require(restoreOriginal!=null);restoreOriginal.whenComplete((value,error)->{if(error==null)restoreWork.complete(null);else{failed=true;restoreWork.completeExceptionally(new IllegalStateException(CODE));}});}
        catch(Exception original){failed=true;restoreWork.completeExceptionally(new IllegalStateException(CODE));}return restoreView;
    }
    void restoredForSequence(){action(4,()->{restoreAndAssertUnchanged().toCompletableFuture().get();unchanged();return null;});}
    private void denial(JsonNode node){BusinessBrowserProtocol.fields(node,Set.of("status","code","message","errors"));require(node.path("status").isIntegralNumber()&&node.path("status").intValue()==403
            &&node.path("code").isTextual()&&node.path("code").textValue().equals("ACCESS_DENIED")&&node.path("message").isTextual()&&node.path("message").textValue().equals("No tenés permisos para realizar esta operación")&&node.path("errors").isObject()&&node.path("errors").isEmpty());}
    void userDeniedUnchanged(){action(5,()->{require(tokens==4);unchanged();denial(io(()->data.getId(auth[2],row.id,403)));denial(io(()->data.userList(auth[2])));denial(io(()->data.userSearch(auth[2])));unchanged();return null;});}
    static final class Bundle {
        final PrivacyContactOracle oracle;final Map<String,String> contact,admin,user;final String verification,apiOrigin;
        Bundle(PrivacyContactOracle oracle,Map<String,String> contact,Map<String,String> admin,Map<String,String> user,String verification,String apiOrigin){this.oracle=oracle;this.contact=contact;this.admin=admin;this.user=user;this.verification=verification;this.apiOrigin=apiOrigin;}
        @Override public String toString(){return "CONTACT_BUNDLE_PRIVATE";}
    }
    /** Fixed future profile factory; DATA/URL/UUID from a frame cannot select a fixture or SQL source. */
    static Bundle forFixture(BusinessAcceptanceFixture f,Binding binding,String origin,long deadline){try{
        require(f!=null&&binding!=null);var owner=f.owner;DataActivity active=()->{f.active();long left=deadline-System.nanoTime();require(left>0&&left<=PrivacyContactBootstrap.BUDGET_NANOS&&owner==BusinessFixtureSession.current()&&f.owner==owner
                &&binding.run().equals(owner.ids.run())&&binding.operation().equals(owner.ids.operation().toString())&&binding.resource().equals(owner.ids.resource().toString())&&f.privacyFrontendMatches(origin));};active.check();
        var admin=f.admin();active.check();var user=f.account();f.request("POST","/auth/register",f.registration(user),null,201);active.check();String verification=f.confirmation(user);active.check();
        f.request("POST","/auth/verify-email",Map.of("token",verification),null,200);active.check();f.noPendingMail();
        String unique=UUID.randomUUID().toString().replace("-","").substring(0,12);var contact=new LinkedHashMap<String,String>();contact.put("name","Visitante contacto");contact.put("email","contact-"+unique+"@example.invalid");contact.put("company","Empresa contacto");contact.put("subject","ContactSource-"+unique);contact.put("message","Mensaje de contacto "+unique);
        owner.registry.register(PrivacyCanaries.Kind.EMAIL,contact.get("email"));
        var data=new Data(){public void active() throws Exception{active.check();}public Map<String,Map<String,List<String>>> graph() throws Exception{active();return f.graph();}
            public LoopbackSmtpFixture.Observation mail() throws Exception{active();return f.privacyContactMailObservation();}public void consumeContactMail() throws Exception{active();f.contactMail();active();}
            public Row row() throws Exception{active();return f.privacyContactRow(contact.get("email"),contact.get("subject"));}
            public JsonNode getId(String access,String id,int status)throws Exception{active();return f.request("GET","/contact-message/"+id,null,access,status);}
            public JsonNode userList(String access)throws Exception{active();return f.request("GET","/contact-message?page=0&size=10",null,access,403);}
            public JsonNode userSearch(String access)throws Exception{active();return f.request("GET","/contact-message/search?query="+contact.get("subject")+"&page=0&size=10",null,access,403);}
            public void arm()throws Exception{active();f.prepareContactErrorOracle().armSearchFailure();}
            public CompletionStage<Void> restore(){return f.restoreContactErrorUnchanged();}
        };
        var oracle=new PrivacyContactOracle(data,contact,verification);active.check();return new Bundle(oracle,Collections.unmodifiableMap(contact),Map.of("email",admin.email(),"password",admin.password()),Map.of("email",user.email(),"password",user.password()),verification,f.apiOrigin());
    }catch(Exception original){throw new IllegalStateException(CODE);}}
    @FunctionalInterface private interface DataActivity{void check()throws Exception;}
}
