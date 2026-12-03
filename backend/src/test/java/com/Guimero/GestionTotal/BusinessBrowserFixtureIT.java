package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

import static com.Guimero.GestionTotal.BusinessAcceptanceFixture.check;

/** BF01 is fixture orchestration, not six fabricated Java UI tests. Actual B1-B6 run in Node/Chromium. */
class BusinessBrowserFixtureIT {
    private record Bootstrap(String caseId,String nonce,String origin) { }
    private static Bootstrap bootstrap;
    static void prepare(InputStream input) throws Exception {
        BusinessFixtureSession.current().active(false);check(bootstrap==null);
        JsonNode node=BusinessBrowserProtocol.read(input,null);
        BusinessBrowserProtocol.fields(node,Set.of("caseId","nonce","origin"));
        String id=node.path("caseId").asText(),nonce=node.path("nonce").asText(),origin=node.path("origin").asText();
        check(Set.of("B1","B2","B3","B4","B5","B6").contains(id) && nonce.matches("[A-Za-z0-9_-]{43}"));
        bootstrap=new Bootstrap(id,nonce,origin);
        BusinessFixtureSession.current().registry.register(PrivacyCanaries.Kind.PASSWORD,nonce);
    }
    @Test void serveBoundBrokerUntilBrowserResourcesClose() throws Exception {
        check(bootstrap!=null);
        try(var f=BusinessAcceptanceFixture.openBrowser(bootstrap.origin())) {
            try {
                var admin=f.admin();var publicAccount=f.account();var created=f.account();var regular=f.account();
                var readiness=f.login(admin);
                String adminId=f.scalar("SELECT BIN_TO_UUID(id) FROM usuarios WHERE email=?",admin.email());
                check(f.request("GET","/users/"+adminId,null,readiness.access(),200).path("id").asText().equals(adminId));
                if(bootstrap.caseId().equals("B6")) {
                    f.request("POST","/auth/register",f.registration(regular),null,201);
                    f.request("POST","/auth/verify-email",Map.of("token",f.confirmation(regular)),null,200);
                    f.login(regular);
                }
                try(var broker=new Broker(f,admin,publicAccount,created,regular)) { broker.serve(); }
            } catch(Throwable failure){f.diagnostic(failure);throw new IllegalStateException("BUSINESS_BROWSER_FIXTURE_FAILED");}
        }
    }
    private static final class Broker implements AutoCloseable {
        private final BusinessAcceptanceFixture f;
        private final BusinessBrowserProtocol.Binding binding;
        private ServerSocket listener;
        private Socket client;
        private final Map<String,BusinessAcceptanceFixture.Account> accounts;
        private final List<String> expected;
        private int step;
        private boolean closed;
        private Map<String,Map<String,List<String>>> lastGraph;
        Broker(BusinessAcceptanceFixture f,BusinessAcceptanceFixture.Account admin,BusinessAcceptanceFixture.Account publicAccount,
               BusinessAcceptanceFixture.Account created,BusinessAcceptanceFixture.Account regular) throws Exception {
            this.f=f;accounts=Map.of("admin",admin,"public",publicAccount,"created",created,"regular",regular);
            binding=new BusinessBrowserProtocol.Binding(f.owner.ids.run(),f.owner.ids.resource().toString(),f.owner.ids.operation().toString(),UUID.randomUUID().toString(),bootstrap.nonce());
            expected=new ArrayList<>(switch(bootstrap.caseId()) {
                case "B1"->List.of("public/pending","public/mail","public/confirmed");
                case "B2"->List.of("created/pending","created/mail","created/confirmed");
                case "B3"->List.of("company/created","company/updated","company/hidden","company/absent");
                case "B4"->List.of("client/created","client/updated","client/hidden","client/absent");
                case "B5"->List.of("task/created","task/updated","task/hidden","task/absent");
                case "B6"->List.of("contact/created","contact/complete");
                default->throw new IllegalStateException("BUSINESS_BROWSER_CASE_REJECTED");
            });expected.add("channel/closed");
            synchronized(f){f.registerBrowserBroker(this);f.active();listener=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"));listener.setSoTimeout(5000);}
        }
        private Map<String,Object> account(BusinessAcceptanceFixture.Account a) throws Exception {
            var data=new HashMap<String,Object>(f.registration(a));
            String id=f.scalar("SELECT COALESCE(MAX(BIN_TO_UUID(id)),'') FROM usuarios WHERE email=?",a.email());data.put("id",id);return data;
        }
        void serve() throws Exception {
            BusinessFixtureMain.brokerReady(listener.getLocalPort(),binding.session());
            client=listener.accept();listener.close(); // One connection only; no reconnect or second client.
            var auth=BusinessBrowserProtocol.read(client.getInputStream(),client);
            binding.authenticate(auth,Set.of("run","resource","operation","session","nonce"));
            var config=new HashMap<String,Object>();for(var entry:accounts.entrySet())config.put(entry.getKey(),account(entry.getValue()));
            BusinessBrowserProtocol.write(client.getOutputStream(),Map.of("ok",true,"caseId",bootstrap.caseId(),"apiOrigin",f.apiOrigin(),"accounts",config));
            JsonNode node;
            while((node=BusinessBrowserProtocol.read(client.getInputStream(),client))!=null) {
                f.active();String op=binding.operation(node,bootstrap.caseId());
                check(node.path("caseId").asText().equals(bootstrap.caseId()) && step<expected.size());
                String alias=node.path("alias").asText(),assertion=op.equals("await-confirmation")?"mail":node.path("assertion").asText();
                check(expected.get(step).equals(alias+"/"+assertion));
                if(op.equals("await-confirmation")) {
                    check(Set.of("public","created").contains(alias));
                    String token=f.confirmation(accounts.get(alias));
                    BusinessBrowserProtocol.write(client.getOutputStream(),Map.of("ok",true,"url",bootstrap.origin()+"/verificar-email?token="+token));
                } else { assertRow(alias,assertion);lastGraph=f.graph();BusinessBrowserProtocol.write(client.getOutputStream(),Map.of("ok",true,"verified",true)); }
                step++;
            }
            // Node closes pages/browser/builder/frontend before ending this private socket.
            check(step==expected.size());f.noPendingMail();
        }
        private void assertRow(String alias,String assertion) throws Exception {
            if(alias.equals("channel")){check(assertion.equals("closed")&&lastGraph!=null&&f.graph().equals(lastGraph));return;}
            if(Set.of("public","created").contains(alias)) {
                String email=accounts.get(alias).email();
                check(f.scalar("SELECT CONCAT(role,':',CAST(enabled AS UNSIGNED),':',CAST(emailVerified AS UNSIGNED)) FROM usuarios WHERE email=?",email)
                        .equals(assertion.equals("pending")?"USER:1:0":"USER:1:1"));
                if(assertion.equals("confirmed"))check(f.scalar("SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=? AND t.consumedAt IS NOT NULL",email).equals("1"));
                return;
            }
            String table=switch(alias){case "company"->"empresas";case "client"->"clientes";case "task"->"tareas";case "contact"->"mensajes_contacto";default->throw new IllegalStateException("BUSINESS_BROWSER_ALIAS_REJECTED");};
            if(assertion.equals("absent")){check(f.scalar("SELECT COUNT(*) FROM "+table).equals("0"));return;}
            if(assertion.equals("hidden")){check(f.scalar("SELECT COUNT(*) FROM "+table+" WHERE enabled=0").equals("1"));return;}
            if(alias.equals("company"))check(f.scalar("SELECT CONCAT(name,':',cuit,':',email) FROM empresas").equals((assertion.equals("updated")?"BrowserEditada":"BrowserEmpresa")+":20123456789:browserco@example.invalid"));
            if(alias.equals("client"))check(f.scalar("SELECT CONCAT(name,':',lastname,':',dni,':',BIN_TO_UUID(responsible_user_id)) FROM clientes")
                    .equals("Browser:"+(assertion.equals("updated")?"Editado":"Cliente")+":12345678:"+f.scalar("SELECT BIN_TO_UUID(id) FROM usuarios WHERE email=?",accounts.get("admin").email())));
            if(alias.equals("task"))check(f.scalar("SELECT CONCAT(t.title,':',t.status,':',c.dni,':',u.email) FROM tareas t JOIN clientes c ON c.id=t.client_id JOIN usuarios u ON u.id=t.assigned_user_id")
                    .equals((assertion.equals("updated")?"BrowserEditada:DONE":"BrowserTarea:PENDING")+":12345678:"+accounts.get("admin").email()));
            if(alias.equals("contact")) {
                check(f.scalar("SELECT CONCAT(name,':',subject,':',message) FROM mensajes_contacto").equals("Visitante:BrowserConsulta:Mensaje real"));
                if(assertion.equals("created"))f.contactMail();
            }
        }
        @Override public void close() throws Exception { if(closed)return;closed=true;if(client!=null)client.close();if(listener!=null)listener.close();check((listener==null || listener.isClosed()) && (client==null || client.isClosed())); }
    }
}
