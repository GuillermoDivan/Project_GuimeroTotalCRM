package com.Guimero.GestionTotal;

import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/** Private, finite ADMIN SQL6/SMTP2 oracle. Not IPC, fixture admission, or a privacy acceptance result. */
final class PrivacyAdminAuthMailOracle {
    /** Explicit FAKE-capable seam. Constructing this interface confers no fixture/SQL/SMTP ownership. */
    interface Data {
        void active() throws Exception;
        String adminState() throws Exception;
        String createdState() throws Exception;
        String adminId() throws Exception;
        String createdId() throws Exception;
        String tokenId() throws Exception;
        String tokenCount(boolean consumed) throws Exception;
        String confirmation() throws Exception;
        void assignedToken(String token, boolean consumed) throws Exception;
        void absentToken(String token) throws Exception;
        Map<String,Map<String,List<String>>> graph() throws Exception;
        LoopbackSmtpFixture.Observation mailObservation() throws Exception;
        void noPendingMail() throws Exception;
        void advanceResendCooldown() throws Exception;
    }
    private static final String REJECTED="PRIVACY_ADMIN_ORACLE_REJECTED";
    private static final String USERS="usuarios", TOKENS="email_verification_tokens";
    private static final Set<String> TABLES=Set.of(USERS,TOKENS,"empresas","clientes","tareas","mensajes_contacto");
    // Closed read-only queries. Values only enter JDBC parameters, never identifiers or SQL fragments.
    static final String STATE="SELECT CASE WHEN COUNT(*)=0 THEN 'ABSENT' WHEN COUNT(*)=1 THEN MAX(CONCAT(role,':',CAST(enabled AS UNSIGNED),':',CAST(emailVerified AS UNSIGNED))) ELSE 'MULTIPLE' END FROM usuarios WHERE email=?";
    static final String USER_ID="SELECT LOWER(HEX(id)) FROM usuarios WHERE email=?";
    static final String TOKEN_ID="SELECT LOWER(HEX(t.id)) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=?";
    static final String TOKEN_TOTAL="SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=?";
    static final String TOKEN_PENDING="SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=? AND t.consumedAt IS NULL";
    static final String TOKEN_CONSUMED="SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=? AND t.consumedAt IS NOT NULL";
    static final String HASH_PENDING="SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=? AND t.tokenHash=? AND t.consumedAt IS NULL";
    static final String HASH_CONSUMED="SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=? AND t.tokenHash=? AND t.consumedAt IS NOT NULL";
    static final String HASH_ABSENT="SELECT COUNT(*) FROM email_verification_tokens WHERE tokenHash=?";
    static final List<String> QUERIES=List.of(STATE,USER_ID,TOKEN_ID,TOKEN_TOTAL,TOKEN_PENDING,TOKEN_CONSUMED,HASH_PENDING,HASH_CONSUMED,HASH_ABSENT);

    private final Data data;
    private int step;
    private boolean failed, busy;
    private String adminId,createdId,tokenId,oldToken,newToken;
    private Map<String,Map<String,List<String>>> initial,pendingGraph;
    private Snapshot original,replacement,verified;
    private record Snapshot(Map<String,Map<String,List<String>>> graph,LoopbackSmtpFixture.Observation smtp) {
        @Override public String toString(){return "ADMIN_SNAPSHOT_PRIVATE";}
    }
    @FunctionalInterface private interface Read<T>{T get() throws Exception;}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    PrivacyAdminAuthMailOracle(Data data){if(data==null)throw rejected();this.data=data;}
    private static void require(boolean value){if(!value)throw rejected();}
    private static IllegalStateException rejected(){return new IllegalStateException(REJECTED);}
    private <T>T io(Read<T> read) throws Exception {data.active();T value=read.get();data.active();return value;}
    private void effect(Work work) throws Exception {io(()->{work.run();return null;});}
    private <T>T action(int expected,Read<T> work){
        try{require(!failed&&!busy&&step==expected);busy=true;data.active();T result=work.get();data.active();require(!failed&&busy);step++;return result;}
        catch(Exception failure){failed=true;throw rejected();}
        finally{busy=false;}
    }
    private void admin() throws Exception {require("ADMIN:1:1".equals(io(data::adminState)));require(adminId.equals(io(data::adminId)));}
    private void state(boolean consumed) throws Exception {
        admin();require((consumed?"USER:1:1":"USER:1:0").equals(io(data::createdState)));
        require(createdId.equals(io(data::createdId))&&tokenId.equals(io(data::tokenId)));
        require("1".equals(io(()->data.tokenCount(consumed)))&&"0".equals(io(()->data.tokenCount(!consumed))));
    }
    private void assigned(boolean consumed) throws Exception {
        state(consumed);String token=newToken==null?oldToken:newToken;require(token!=null);
        effect(()->data.assignedToken(token,consumed));if(newToken!=null)effect(()->data.absentToken(oldToken));
    }
    private Map<String,Map<String,List<String>>> graph() throws Exception {return io(()->freeze(data.graph()));}
    private static String id(String value){require(value!=null&&value.matches("[0-9a-f]{32}"));return value;}
    private static Map<String,Map<String,List<String>>> freeze(Map<String,Map<String,List<String>>> graph){
        require(graph!=null&&graph.keySet().equals(TABLES));var copy=new LinkedHashMap<String,Map<String,List<String>>>();
        for(String table:TABLES){var rows=graph.get(table);require(rows!=null&&rows.size()<=20);var values=new LinkedHashMap<String,List<String>>();
            for(var row:rows.entrySet()){id(row.getKey());require(row.getValue()!=null);values.put(row.getKey(),Collections.unmodifiableList(new ArrayList<>(row.getValue())));}
            copy.put(table,Map.copyOf(values));}
        return Map.copyOf(copy);
    }
    private static Map<String,List<String>> without(Map<String,List<String>> rows,String id){
        require(rows.containsKey(id));var copy=new LinkedHashMap<>(rows);copy.remove(id);return copy;
    }
    private void protectedInitial(Map<String,Map<String,List<String>>> graph) {
        require(graph.get(USERS).get(adminId)!=null&&graph.get(USERS).get(adminId).equals(initial.get(USERS).get(adminId)));
        for(String table:TABLES)require(initial.get(table).equals(table.equals(USERS)?without(graph.get(table),createdId)
                :table.equals(TOKENS)?without(graph.get(table),tokenId):graph.get(table)));
    }
    private static boolean sameMail(LoopbackSmtpFixture.Observation a,LoopbackSmtpFixture.Observation b){
        return a.equals(b)&&a.last()==b.last()&&a.consumed()==b.consumed();
    }
    private LoopbackSmtpFixture.Observation mailObservation(int count) throws Exception {
        var mail=io(data::mailObservation);
        require(mail!=null&&mail.dataAttempts()==count&&mail.queued()==0&&!mail.failed()&&!mail.closed()
                &&!mail.dataPending()&&!mail.framingPending()&&mail.last()!=null&&mail.last()==mail.consumed()
                &&mail.last().status()==LoopbackSmtpFixture.Status.ACCEPTED&&mail.last().payload()!=null&&!mail.last().payload().isEmpty());
        return mail;
    }
    /** Bracket fresh copied SQL6 reads with the exact consumed SMTP references and repeated state/hash reads.
     * This proves net invariance, not a simultaneous transaction or absence of transient DML/rollback. */
    private Snapshot snapshot(int count,boolean consumed) throws Exception {
        assigned(consumed);var before=mailObservation(count);var graph=graph();protectedInitial(graph);
        require(graph.equals(graph()));var after=mailObservation(count);require(sameMail(before,after));assigned(consumed);
        return new Snapshot(graph,after);
    }
    private void unchanged(Snapshot retained,int count,boolean consumed) throws Exception {
        var current=snapshot(count,consumed);require(retained.graph.equals(current.graph)&&sameMail(retained.smtp,current.smtp));
        effect(data::noPendingMail);
    }
    synchronized void inputsComplete(){action(0,()->{
        require("ADMIN:1:1".equals(io(data::adminState)));adminId=id(io(data::adminId));
        require("ABSENT".equals(io(data::createdState))&&"0".equals(io(()->data.tokenCount(false)))&&"0".equals(io(()->data.tokenCount(true))));
        initial=graph();require(initial.get(USERS).containsKey(adminId));require(initial.equals(graph()));admin();
        require("ABSENT".equals(io(data::createdState)));return null;
    });}
    synchronized void pending(){action(1,()->{
        createdId=id(io(data::createdId));tokenId=id(io(data::tokenId));require(!createdId.equals(adminId)
                &&!initial.get(USERS).containsKey(createdId)&&!initial.get(TOKENS).containsKey(tokenId));
        state(false);pendingGraph=graph();protectedInitial(pendingGraph);require(pendingGraph.equals(graph()));state(false);return null;
    });}
    synchronized String mail(){return action(2,()->{
        state(false);oldToken=io(data::confirmation);require(validToken(oldToken));original=snapshot(1,false);
        require(pendingGraph.equals(original.graph));return oldToken;
    });}
    synchronized void cooldownUnchanged(){action(3,()->{unchanged(original,1,false);return null;});}
    synchronized void advanceResendCooldown(){action(4,()->{
        unchanged(original,1,false);effect(data::advanceResendCooldown);unchanged(original,1,false);return null;
    });}
    synchronized String replacementMail(){return action(5,()->{
        newToken=io(data::confirmation);require(validToken(newToken)&&!newToken.equals(oldToken));
        String previousId=tokenId;tokenId=id(io(data::tokenId));replacement=snapshot(2,false);
        require(replacement.smtp.last()!=original.smtp.last());
        for(String table:TABLES)require(table.equals(TOKENS)
                ?without(original.graph.get(table),previousId).equals(without(replacement.graph.get(table),tokenId))
                :original.graph.get(table).equals(replacement.graph.get(table)));
        return newToken;
    });}
    synchronized void oldTokenUnchanged(){action(6,()->{unchanged(replacement,2,false);return null;});}
    synchronized void confirmed(){action(7,()->{
        verified=snapshot(2,true);require(sameMail(replacement.smtp,verified.smtp));
        for(String table:TABLES)if(table.equals(USERS)){
            require(without(replacement.graph.get(table),createdId).equals(without(verified.graph.get(table),createdId)));
            // V1__create_crm_tables.sql: emailVerified[0], updatedAt[3] are the only user confirmation deltas.
            sameExcept(replacement.graph.get(table).get(createdId),verified.graph.get(table).get(createdId),11,Set.of(0,3));
        }else if(table.equals(TOKENS)){
            require(without(replacement.graph.get(table),tokenId).equals(without(verified.graph.get(table),tokenId)));
            // Same V1 contract: consumedAt[0], other five token fields must remain identical.
            sameExcept(replacement.graph.get(table).get(tokenId),verified.graph.get(table).get(tokenId),6,Set.of(0));
        }else require(replacement.graph.get(table).equals(verified.graph.get(table)));
        effect(data::noPendingMail);return null;
    });}
    synchronized void idempotent(){action(8,()->{unchanged(verified,2,true);return null;});}
    private static void sameExcept(List<String> before,List<String> after,int size,Set<Integer> allowed){
        require(before!=null&&after!=null&&before.size()==size&&after.size()==size);
        for(int i=0;i<size;i++)if(!allowed.contains(i))require(Objects.equals(before.get(i),after.get(i)));
    }
    private static boolean validToken(String token){return token!=null&&token.matches("[A-Za-z0-9_-]{32,256}");}

    /** RAM-only credentials for the future authenticated bridge. No registry phase/seal/evaluation here. */
    static final class Bundle {
        private final PrivacyAdminAuthMailOracle oracle;
        private final Map<String,Object> adminCredentials,accountCreate;
        private final String apiOrigin;
        private Bundle(PrivacyAdminAuthMailOracle oracle,Map<String,Object> admin,Map<String,Object> account,String api){
            this.oracle=oracle;adminCredentials=Map.copyOf(admin);accountCreate=Map.copyOf(account);apiOrigin=api;
        }
        PrivacyAdminAuthMailOracle oracle(){return oracle;}
        Map<String,Object> adminCredentials(){return adminCredentials;}
        Map<String,Object> accountCreate(){return accountCreate;}
        String apiOrigin(){return apiOrigin;}
        @Override public String toString(){return "ADMIN_ORACLE_BUNDLE_PRIVATE";}
    }
    private static String hash(String token) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.UTF_8)));
    }
    /** Genuine, source-fixed fixture callbacks. Never accepts SQL, duration, account, or owner from JSON. */
    static Bundle forFixture(BusinessAcceptanceFixture f,Binding binding,String origin,long deadline){
        try{
            require(f!=null&&binding!=null);var owner=f.owner;require(owner!=null);
            Work active=()->{f.active();long remaining=deadline-System.nanoTime();require(remaining>0&&remaining<=600_000_000_000L
                    &&owner==BusinessFixtureSession.current()&&f.owner==owner&&binding.run().equals(owner.ids.run())
                    &&binding.resource().equals(owner.ids.resource().toString())&&binding.operation().equals(owner.ids.operation().toString()));
                require(f.privacyFrontendMatches(origin));f.active();};
            active.run();var admin=f.admin();active.run();var created=f.account();active.run();
            var data=new Data(){
                public void active() throws Exception {active.run();}
                private String scalar(String sql,String... args) throws Exception {active();String value=f.scalar(sql,args);active();return value;}
                public String adminState() throws Exception {return scalar(STATE,admin.email());}
                public String createdState() throws Exception {return scalar(STATE,created.email());}
                public String adminId() throws Exception {return scalar(USER_ID,admin.email());}
                public String createdId() throws Exception {return scalar(USER_ID,created.email());}
                public String tokenId() throws Exception {return scalar(TOKEN_ID,created.email());}
                public String tokenCount(boolean consumed) throws Exception {
                    String total=scalar(TOKEN_TOTAL,created.email());require(Set.of("0","1").contains(total));
                    return scalar(consumed?TOKEN_CONSUMED:TOKEN_PENDING,created.email());
                }
                public String confirmation() throws Exception {active();String token=f.confirmation(created);active();return token;}
                public void assignedToken(String token,boolean consumed) throws Exception {
                    active();String assigned=hash(token);active();require("1".equals(scalar(consumed?HASH_CONSUMED:HASH_PENDING,created.email(),assigned)));
                }
                public void absentToken(String token) throws Exception {active();String old=hash(token);active();require("0".equals(scalar(HASH_ABSENT,old)));}
                public Map<String,Map<String,List<String>>> graph() throws Exception {active();var graph=f.graph();active();return graph;}
                public LoopbackSmtpFixture.Observation mailObservation() throws Exception {active();var mail=f.privacyMailObservation();active();return mail;}
                public void noPendingMail() throws Exception {active();f.noPendingMail();active();}
                public void advanceResendCooldown() throws Exception {active();f.clock.advance(Duration.ofSeconds(61));active();}
            };
            active.run();var account=f.registration(created);active.run();String api=f.apiOrigin();active.run();
            var bundle=new Bundle(new PrivacyAdminAuthMailOracle(data),Map.of("email",admin.email(),"password",admin.password()),account,api);
            active.run();return bundle;
        }catch(Exception failure){throw rejected();}
    }
}
