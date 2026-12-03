package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

import static com.Guimero.GestionTotal.BusinessAcceptanceFixture.check;

/** Remaining finite matrix families; real HTTP, independent migrated DB and fresh SQL per method. */
class BusinessConstraintsMySqlIT {
    @FunctionalInterface interface Flow { void run(BusinessAcceptanceFixture fixture) throws Exception; }
    private void flow(Flow action) throws Exception {
        try (var f = BusinessAcceptanceFixture.open()) {
            try { action.run(f); }
            catch (Throwable failure) { f.diagnostic(failure); throw new IllegalStateException("BUSINESS_CASE_FAILED"); }
        }
    }
    private String register(BusinessAcceptanceFixture f, BusinessAcceptanceFixture.Account a) throws Exception {
        f.request("POST", "/auth/register", f.registration(a), null, 201);
        f.request("POST", "/auth/verify-email", Map.of("token", f.confirmation(a)), null, 200);
        String id = f.scalar("SELECT BIN_TO_UUID(id) FROM usuarios WHERE email=?", a.email());
        check(!id.isBlank()); return id;
    }
    private Map<String,Object> company(String name, String cuit, String email) { return Map.of("name",name,"cuit",cuit,"email",email,"phone","1234567890"); }
    private Map<String,Object> client(String name, String dni, String email, String user) { return Map.of("name",name,"lastname","Cliente","dni",dni,"email",email,"phone","1234567890","dateOfBirth","1990-01-01","responsibleUserId",user); }
    private Map<String,Object> task(String title, String client, String user) { return Map.of("title",title,"description","Prueba real","dueDate",LocalDate.now().plusDays(2).toString(),"clientId",client,"assignedUserId",user); }
    private Map<String,Object> update(Map<String,Object> data, Object... changes) {
        var result = new HashMap<>(data); for (int i=0;i<changes.length;i+=2) result.put(changes[i].toString(),changes[i+1]); return result;
    }
    private void reject(BusinessAcceptanceFixture f, String method, String path, Object data, String token, int status, String code) throws Exception {
        var before = f.graph();
        try {check(f.request(method,path,data,token,status).path("code").asText().equals(code));}
        catch(Exception failure){boolean unchanged=f.graph().equals(before);BusinessFixtureMain.negativeDatabase(unchanged);check(unchanged);throw failure;}
        check(f.graph().equals(before));
    }
    private int count(BusinessAcceptanceFixture f, String sql, String... values) throws Exception { return Integer.parseInt(f.scalar(sql,values)); }
    @Test void companyUniquenessValidationAndDisabledWritesPreserveRows() throws Exception { flow(f -> {
        var admin=f.login(f.admin()); var a=f.account(); register(f,a); var user=f.login(a);
        var first=company("Primera","20111111111","first@example.invalid");
        var second=company("Segunda","20222222222","second@example.invalid");
        String one=f.request("POST","/companies",first,user.access(),201).path("id").asText();
        String two=f.request("POST","/companies",second,user.access(),201).path("id").asText();
        for (String field:List.of("cuit","email")) {
            Object duplicate=first.get(field);
            if(field.equals("email")) duplicate=duplicate.toString().toUpperCase(Locale.ROOT);
            reject(f,"POST","/companies",update(second,field,duplicate),user.access(),409,"BUSINESS_CONFLICT");
            reject(f,"PUT","/companies/"+two,update(second,field,duplicate,"enabled",true),user.access(),409,"BUSINESS_CONFLICT");
        }
        reject(f,"POST","/companies",update(second,"cuit","bad"),user.access(),400,"VALIDATION_ERROR");
        reject(f,"POST","/companies",first,null,401,"AUTHENTICATION_FAILED");
        reject(f,"GET","/companies/"+UUID.randomUUID(),null,user.access(),404,"RESOURCE_NOT_FOUND");
        reject(f,"DELETE","/companies/"+one+"?hardDelete=true",null,user.access(),403,"ACCESS_DENIED");
        f.request("DELETE","/companies/"+one,null,user.access(),204);
        check(f.scalar("SELECT CAST(enabled AS UNSIGNED) FROM empresas WHERE HEX(id)=REPLACE(UPPER(?),'-','')",one).equals("0"));
        for(String method:List.of("GET","PUT","DELETE")) reject(f,method,"/companies/"+one,method.equals("PUT")?update(first,"enabled",true):null,user.access(),404,"RESOURCE_NOT_FOUND");
        f.request("GET","/companies/"+one,null,admin.access(),200);
        f.request("DELETE","/companies/"+one+"?hardDelete=true",null,admin.access(),204);
        check(count(f,"SELECT COUNT(*) FROM empresas WHERE HEX(id)=REPLACE(UPPER(?),'-','')",one)==0);
        check(count(f,"SELECT COUNT(*) FROM empresas WHERE HEX(id)=REPLACE(UPPER(?),'-','')",two)==1);
    }); }
    @Test void clientUniquenessOptionalAndMissingDisabledRelationsAreReal() throws Exception { flow(f -> {
        var admin=f.login(f.admin()); var a=f.account(); String own=register(f,a); var user=f.login(a);
        var b=f.account(); String disabled=register(f,b);
        f.request("PUT","/users/"+disabled,update(f.registration(b),"enabled",false),admin.access(),200);
        String company=f.request("POST","/companies",company("Oculta","20333333333","hidden@example.invalid"),user.access(),201).path("id").asText();
        f.request("DELETE","/companies/"+company,null,user.access(),204);
        var first=client("Primero","12345678","firstcl@example.invalid",own);
        var second=client("Segundo","23456789","secondcl@example.invalid",own);
        String one=f.request("POST","/clients",first,user.access(),201).path("id").asText();
        String two=f.request("POST","/clients",second,user.access(),201).path("id").asText();
        check(f.scalar("SELECT COUNT(*) FROM clientes WHERE HEX(id)=REPLACE(UPPER(?),'-','') AND company_id IS NULL",one).equals("1"));
        for (String field:List.of("dni","email")) {
            reject(f,"POST","/clients",update(second,field,first.get(field)),user.access(),409,"BUSINESS_CONFLICT");
            reject(f,"PUT","/clients/"+two,update(second,field,first.get(field),"status","ACTIVE","enabled",true),user.access(),409,"BUSINESS_CONFLICT");
        }
        for(var relation:List.of(Map.entry("companyId",company),Map.entry("companyId",UUID.randomUUID().toString()),Map.entry("responsibleUserId",disabled),Map.entry("responsibleUserId",UUID.randomUUID().toString()))) {
            reject(f,"POST","/clients",update(client("Tercero","34567890","third@example.invalid",own),relation.getKey(),relation.getValue()),user.access(),404,"RESOURCE_NOT_FOUND");
            reject(f,"PUT","/clients/"+two,update(second,relation.getKey(),relation.getValue(),"status","ACTIVE","enabled",true),user.access(),404,"RESOURCE_NOT_FOUND");
        }
        reject(f,"POST","/clients",update(second,"dni","bad"),user.access(),400,"VALIDATION_ERROR");
        reject(f,"DELETE","/clients/"+one+"?hardDelete=true",null,user.access(),403,"ACCESS_DENIED");
        f.request("DELETE","/clients/"+one,null,user.access(),204);
        reject(f,"PUT","/clients/"+one,update(first,"status","ACTIVE","enabled",true),user.access(),404,"RESOURCE_NOT_FOUND");
        f.request("DELETE","/clients/"+one+"?hardDelete=true",null,admin.access(),204);
        check(count(f,"SELECT COUNT(*) FROM clientes WHERE HEX(id)=REPLACE(UPPER(?),'-','')",one)==0);
    }); }
    @Test void taskValidationMissingDisabledRelationsAndDeleteRemainConsistent() throws Exception { flow(f -> {
        var admin=f.login(f.admin()); var a=f.account(); String own=register(f,a); var user=f.login(a);
        var b=f.account(); String disabled=register(f,b);
        f.request("PUT","/users/"+disabled,update(f.registration(b),"enabled",false),admin.access(),200);
        String active=f.request("POST","/clients",client("Activo","12345678","active@example.invalid",own),user.access(),201).path("id").asText();
        String hidden=f.request("POST","/clients",client("Oculto","23456789","hiddencl@example.invalid",own),user.access(),201).path("id").asText();
        f.request("DELETE","/clients/"+hidden,null,user.access(),204);
        var data=task("Tarea",active,own);
        String id=f.request("POST","/tasks",data,user.access(),201).path("id").asText();
        for(var relation:List.of(Map.entry("clientId",hidden),Map.entry("clientId",UUID.randomUUID().toString()),Map.entry("assignedUserId",disabled),Map.entry("assignedUserId",UUID.randomUUID().toString()))) {
            reject(f,"POST","/tasks",update(data,relation.getKey(),relation.getValue()),user.access(),404,"RESOURCE_NOT_FOUND");
            reject(f,"PUT","/tasks/"+id,update(data,relation.getKey(),relation.getValue(),"status","PENDING","enabled",true),user.access(),404,"RESOURCE_NOT_FOUND");
        }
        reject(f,"POST","/tasks",update(data,"dueDate",LocalDate.now().minusDays(1).toString()),user.access(),400,"TASK_VALIDATION_ERROR");
        reject(f,"PUT","/tasks/"+id,update(data,"dueDate",LocalDate.now().minusDays(1).toString(),"status","IN_PROGRESS","enabled",true),user.access(),400,"TASK_VALIDATION_ERROR");
        reject(f,"POST","/tasks",update(data,"title",""),user.access(),400,"VALIDATION_ERROR");
        f.request("PUT","/tasks/"+id,update(data,"dueDate",LocalDate.now().minusDays(1).toString(),"status","DONE","enabled",true),user.access(),200);
        check(f.scalar("SELECT status FROM tareas WHERE HEX(id)=REPLACE(UPPER(?),'-','')",id).equals("DONE"));
        f.request("DELETE","/tasks/"+id,null,user.access(),204);
        reject(f,"GET","/tasks/"+id,null,user.access(),404,"RESOURCE_NOT_FOUND");
        reject(f,"DELETE","/tasks/"+id+"?hardDelete=true",null,user.access(),403,"ACCESS_DENIED");
        f.request("DELETE","/tasks/"+id+"?hardDelete=true",null,admin.access(),204);
        check(count(f,"SELECT COUNT(*) FROM tareas WHERE HEX(id)=REPLACE(UPPER(?),'-','')",id)==0);
    }); }
    @Test void userDeletesPreserveActiveAndHiddenRelationsAndRemoveConfirmation() throws Exception { flow(f -> {
        var seed=f.admin(); var admin=f.login(seed); var a=f.account(); String user=register(f,a);
        String client=f.request("POST","/clients",client("Asociado","12345678","related@example.invalid",user),admin.access(),201).path("id").asText();
        String task=f.request("POST","/tasks",task("Relacionada",client,user),admin.access(),201).path("id").asText();
        for(String suffix:List.of("","?hardDelete=true")) reject(f,"DELETE","/users/"+user+suffix,null,admin.access(),409,"BUSINESS_CONFLICT");
        f.request("DELETE","/tasks/"+task,null,admin.access(),204); f.request("DELETE","/clients/"+client,null,admin.access(),204);
        f.request("DELETE","/users/"+user,null,admin.access(),204);
        reject(f,"DELETE","/users/"+user+"?hardDelete=true",null,admin.access(),409,"BUSINESS_CONFLICT");
        f.request("DELETE","/tasks/"+task+"?hardDelete=true",null,admin.access(),204);
        f.request("DELETE","/clients/"+client+"?hardDelete=true",null,admin.access(),204);
        // A confirmed account retains a token until the administrator removes the account.
        check(count(f,"SELECT COUNT(*) FROM email_verification_tokens WHERE user_id=UUID_TO_BIN(?)",user)==1);
        f.request("DELETE","/users/"+user+"?hardDelete=true",null,admin.access(),204);
        check(count(f,"SELECT COUNT(*) FROM email_verification_tokens WHERE user_id=UUID_TO_BIN(?)",user)==0);
        String seedId=f.scalar("SELECT BIN_TO_UUID(id) FROM usuarios WHERE email=?",seed.email());
        f.request("DELETE","/users/"+seedId+"?hardDelete=true",null,admin.access(),204);
        check(count(f,"SELECT COUNT(*) FROM usuarios WHERE email=?",seed.email())==0);
        check(count(f,"SELECT COUNT(*) FROM usuarios WHERE email=?",a.email())==0);
    }); }
    @Test void pageCapsSearchAndResponsibleFilterUseFreshRows() throws Exception { flow(f -> {
        var admin=f.login(f.admin()); var a=f.account(); String own=register(f,a); var user=f.login(a); var b=f.account(); String other=register(f,b);
        String one=f.request("POST","/clients",client("Primero","12345678","one@example.invalid",other),user.access(),201).path("id").asText();
        String two=f.request("POST","/clients",client("Segundo","23456789","two@example.invalid",own),user.access(),201).path("id").asText();
        String hidden=f.request("POST","/clients",client("Oculto","34567890","hidden@example.invalid",other),user.access(),201).path("id").asText();
        f.request("DELETE","/clients/"+hidden,null,user.access(),204);
        ids(f.request("GET","/clients?responsibleUserId="+other,null,user.access(),200),Set.of(one));
        ids(f.request("GET","/clients?responsibleUserId="+other,null,admin.access(),200),Set.of(one,hidden));
        check(f.scalar("SELECT BIN_TO_UUID(responsible_user_id) FROM clientes WHERE HEX(id)=REPLACE(UPPER(?),'-','')",two).equals(own));
        for(String resource:List.of("users","companies","clients","tasks","contact-message")) {
            var page=f.request("GET","/"+resource+"?page=0&size=1001",null,admin.access(),200);
            var fields=new HashSet<String>();page.fieldNames().forEachRemaining(fields::add);
            check(fields.equals(Set.of("content","page","size","totalElements","totalPages")) && page.path("size").asInt()==1000 && page.path("page").asInt()==0);
            ids(f.request("GET","/"+resource+"/search?query=%20&page=0&size=1",null,admin.access(),200),Set.of());
            ids(f.request("GET","/"+resource+"?page=100&size=1",null,admin.access(),200),Set.of());
        }
    }); }
    private void ids(JsonNode page, Set<String> expected) {
        var actual=new HashSet<String>();page.path("content").forEach(row->check(actual.add(row.path("id").asText())));check(actual.equals(expected));
    }
    @Test void concurrentEmailUniquenessPreservesSingleAccountAndToken() throws Exception { uniqueness("CA01"); }
    @Test void concurrentCuitUniquenessPreservesSingleCompany() throws Exception { uniqueness("CA02"); }
    @Test void concurrentDniUniquenessPreservesSingleClient() throws Exception { uniqueness("CA03"); }
    private void uniqueness(String id) throws Exception { flow(f -> {
        var a=f.account(); String own=register(f,a); var user=f.login(a); var b=f.account(); register(f,b); var other=f.login(b);
        Map<String,Object> left,right; String route,sql; String[] args;
        if(id.equals("CA01")) {
            var target=f.account(); left=f.registration(target);right=update(left,"username",f.account().username());route="/auth/register";
            sql="SELECT COUNT(*) FROM usuarios WHERE email=?";args=new String[]{target.email()};
        } else if(id.equals("CA02")) {
            left=company("Izquierda","20444444444","left@example.invalid");right=company("Derecha","20444444444","right@example.invalid");route="/companies";
            sql="SELECT COUNT(*) FROM empresas WHERE cuit=?";args=new String[]{"20444444444"};
        } else {
            left=client("Izquierda","45678901","left@example.invalid",own);right=client("Derecha","45678901","right@example.invalid",own);route="/clients";
            sql="SELECT COUNT(*) FROM clientes WHERE dni=?";args=new String[]{"45678901"};
        }
        var results=f.concurrently(new BusinessAcceptanceFixture.ConcurrentCall("POST",route,left,user.access()),new BusinessAcceptanceFixture.ConcurrentCall("POST",route,right,other.access()));
        int rows=count(f,sql,args);
        int orphans=count(f,"SELECT COUNT(*) FROM email_verification_tokens t LEFT JOIN usuarios u ON u.id=t.user_id WHERE u.id IS NULL");
        BusinessFixtureMain.race(id,results,rows,orphans,0);
        check(rows==1 && orphans==0);
        check(results.stream().filter(r->r.status()==201).count()==1 && results.stream().filter(r->r.status()==409 && r.code().equals("BUSINESS_CONFLICT")).count()==1);
        if(id.equals("CA01")) check(count(f,"SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=?",args[0])==1);
    }); }
    @Test void concurrentAuthorizedUpdateAndDeniedHardDeletePreserveWitnessGraph() throws Exception { flow(f -> {
        var admin=f.login(f.admin()); var a=f.account();String own=register(f,a);var user=f.login(a);
        String client=f.request("POST","/clients",client("Testigo","12345678","witness@example.invalid",own),admin.access(),201).path("id").asText();
        String task=f.request("POST","/tasks",task("Testigo",client,own),admin.access(),201).path("id").asText();
        var data=company("Original","20555555555","company@example.invalid");String company=f.request("POST","/companies",data,admin.access(),201).path("id").asText();
        var before=f.graph();
        var results=f.concurrently(new BusinessAcceptanceFixture.ConcurrentCall("PUT","/companies/"+company,update(data,"name","Autorizada","enabled",true),admin.access()),
                new BusinessAcceptanceFixture.ConcurrentCall("DELETE","/tasks/"+task+"?hardDelete=true",null,user.access()));
        var after=f.graph();for(String table:List.of("usuarios","email_verification_tokens","clientes","tareas","mensajes_contacto"))check(after.get(table).equals(before.get(table)));
        check(f.scalar("SELECT name FROM empresas WHERE HEX(id)=REPLACE(UPPER(?),'-','')",company).equals("Autorizada"));
        BusinessFixtureMain.race("CA04",results,1,0,1);check(results.getFirst().status()==200 && results.get(1).status()==403 && results.get(1).code().equals("ACCESS_DENIED"));
    }); }
    @Test void concurrentUpdatesRecordFinalRowWithoutInventingWinnerPolicy() throws Exception { flow(f -> {
        var a=f.account();String own=register(f,a);var user=f.login(a);var b=f.account();String otherId=register(f,b);var other=f.login(b);
        String first=f.request("POST","/clients",client("Primero","12345678","first@example.invalid",own),user.access(),201).path("id").asText();
        String second=f.request("POST","/clients",client("Segundo","23456789","second@example.invalid",otherId),user.access(),201).path("id").asText();
        var data=task("Original",first,own);String task=f.request("POST","/tasks",data,user.access(),201).path("id").asText();var before=f.graph();
        var results=f.concurrently(new BusinessAcceptanceFixture.ConcurrentCall("PUT","/tasks/"+task,update(data,"title","Izquierda","status","IN_PROGRESS","enabled",true),user.access()),
                new BusinessAcceptanceFixture.ConcurrentCall("PUT","/tasks/"+task,update(data,"title","Derecha","clientId",second,"assignedUserId",otherId,"status","DONE","enabled",true),other.access()));
        String persisted=f.scalar("SELECT CONCAT(title,':',status,':',BIN_TO_UUID(client_id),':',BIN_TO_UUID(assigned_user_id)) FROM tareas WHERE HEX(id)=REPLACE(UPPER(?),'-','')",task);
        boolean left=persisted.equals("Izquierda:IN_PROGRESS:"+first+":"+own),right=persisted.equals("Derecha:DONE:"+second+":"+otherId);
        int rows=count(f,"SELECT COUNT(*) FROM tareas WHERE HEX(id)=REPLACE(UPPER(?),'-','')",task);
        int orphans=count(f,"SELECT COUNT(*) FROM tareas t LEFT JOIN clientes c ON c.id=t.client_id LEFT JOIN usuarios u ON u.id=t.assigned_user_id WHERE c.id IS NULL OR u.id IS NULL");
        for(String table:List.of("usuarios","email_verification_tokens","clientes","empresas","mensajes_contacto"))check(f.graph().get(table).equals(before.get(table)));
        BusinessFixtureMain.race("CA05",results,rows,orphans,left?1:right?2:3);
        String[] values=persisted.split(":",-1);
        check(results.stream().allMatch(r->r.status()==200) && rows==1 && orphans==0 && values.length==4
                && Set.of("Izquierda","Derecha").contains(values[0]) && Set.of("IN_PROGRESS","DONE").contains(values[1])
                && Set.of(first,second).contains(values[2]) && Set.of(own,otherId).contains(values[3]));
    }); }
}
