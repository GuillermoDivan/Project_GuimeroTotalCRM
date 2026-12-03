package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Security.JwtService;
import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidationException;

import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;

/** Prepared SESSION oracle only. No dispatcher, selector, socket, UI observation, ownership or privacy verdict. */
final class PrivacySessionOracle {
    static final long ACCESS_TTL=7_200_000L, REFRESH_TTL=172_800_000L;
    private static final Duration EXPIRY=Duration.ofSeconds(7261);
    private static final String CODE="PRIVACY_SESSION_ORACLE_REJECTED";
    private static final Set<String> TABLES=Set.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto");
    /** Closed FAKE-capable seam; implementing Data confers no SQL/SMTP/JWT/fixture authority. */
    interface Data {
        void active() throws Exception;
        String userState() throws Exception;
        String userId() throws Exception;
        String tokenId() throws Exception;
        String tokenCount(boolean consumed) throws Exception;
        void verificationConsumed(String original) throws Exception;
        Map<String,Map<String,List<String>>> graph() throws Exception;
        LoopbackSmtpFixture.Observation mailObservation() throws Exception;
        void noPendingMail() throws Exception;
        Clock clock() throws Exception;
        Clock tokenClock() throws Exception;
        long accessTtlMillis() throws Exception;
        long refreshTtlMillis() throws Exception;
        Token access(String original) throws Exception;
        Token refresh(String original) throws Exception;
        void expiredAccess(String original) throws Exception;
        void advanceAccessExpiry() throws Exception;
        Rejection rejectRefresh(String original) throws Exception;
    }
    record Token(String id,String subject,String userId,String role,String version,String type,Instant issued,Instant expires) {
        @Override public String toString(){return "SESSION_CLAIMS_PRIVATE";}
    }
    record Rejection(int status,JsonNode body) { @Override public String toString(){return "SESSION_REJECTION_PRIVATE";} }
    /** Fixed source access from the test fixture, never a generic bean/secret/config selector. */
    record Security(JwtService jwt,JwtDecoder decoder,long accessTtl,long refreshTtl) {
        @Override public String toString(){return "SESSION_SECURITY_PRIVATE";}
    }
    private record Snapshot(Map<String,Map<String,List<String>>> graph,LoopbackSmtpFixture.Observation mail) {
        @Override public String toString(){return "SESSION_SNAPSHOT_PRIVATE";}
    }
    @FunctionalInterface private interface Read<T>{T get() throws Exception;}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    private final Data data;
    private final String email,verification;
    private boolean failed,busy;
    private int step,auth;
    private Clock clock;
    private String userId,tokenId,version,access1,refresh1,access2,refresh2;
    private Snapshot baseline;
    private Token firstAccess,firstRefresh;
    private Instant beforeExpiry,afterExpiry;
    PrivacySessionOracle(Data data,String email,String verification){
        require(data!=null&&email!=null&&email.matches("(?U)[^\\s@]+@[^\\s@]+\\.[^\\s@]+")
                &&verification!=null&&verification.matches("[A-Za-z0-9_-]{32,256}"));this.data=data;this.email=email;this.verification=verification;
    }
    private static IllegalStateException rejected(){return new IllegalStateException(CODE);}
    private static void require(boolean value){if(!value)throw rejected();}
    /** Revocation only: no IO, callback, reset or release of an admitted outer operation. */
    synchronized void invalidate(){failed=true;}
    /** Source activity cannot revive a locally failed/reentrant operation. busy=true is the admitted outer scope. */
    private void gate(){require(!failed&&busy);}
    private void active() throws Exception {gate();data.active();gate();}
    private <T>T io(Read<T> read) throws Exception {active();T result=read.get();active();return result;}
    private void effect(Work work) throws Exception {io(()->{work.run();return null;});}
    private <T>T exclusive(Read<T> work){
        boolean admitted=false;
        try{require(!failed&&!busy);busy=admitted=true;active();T result=work.get();active();return result;}
        catch(Exception failure){failed=true;throw rejected();}finally{if(admitted)busy=false;}
    }
    private void action(int expected,Work work){exclusive(()->{gate();require(step==expected);work.run();gate();step++;gate();return null;});}
    /** Future Bridge calls AFTER genuine registry registration; no JWT/role/pair filter before ACK of originals. */
    synchronized void rememberAuth(PrivacyCanaries.Kind kind,String original){exclusive(()->{
        require((step==1&&auth<2||step==2&&auth>=2&&auth<4)&&kind==(auth%2==0?PrivacyCanaries.Kind.ACCESS:PrivacyCanaries.Kind.REFRESH)
                &&PrivacyCanaries.validValue(original));
        switch(auth){case 0->access1=original;case 1->refresh1=original;case 2->access2=original;case 3->refresh2=original;default->throw rejected();}
        gate();auth++;gate();return null;
    });}
    private static String id(String value){require(value!=null&&value.matches("[0-9a-f]{32}"));return value;}
    private void state() throws Exception {
        require("USER:1:1".equals(io(data::userState))&&userId.equals(io(data::userId))&&tokenId.equals(io(data::tokenId))
                &&"1".equals(io(()->data.tokenCount(true)))&&"0".equals(io(()->data.tokenCount(false))));
        effect(()->data.verificationConsumed(verification));
    }
    private Map<String,Map<String,List<String>>> graph() throws Exception {
        return io(()->{var original=data.graph();require(original!=null&&original.keySet().equals(TABLES));var copy=new LinkedHashMap<String,Map<String,List<String>>>();
            for(String table:TABLES){var rows=original.get(table);require(rows!=null&&rows.size()<=20);var values=new LinkedHashMap<String,List<String>>();
                for(var row:rows.entrySet()){id(row.getKey());require(row.getValue()!=null);values.put(row.getKey(),Collections.unmodifiableList(new ArrayList<>(row.getValue())));}copy.put(table,Map.copyOf(values));}
            return Map.copyOf(copy);});
    }
    private LoopbackSmtpFixture.Observation mail() throws Exception {
        var m=io(data::mailObservation);require(m!=null&&m.dataAttempts()==1&&m.queued()==0&&!m.failed()&&!m.closed()&&!m.dataPending()&&!m.framingPending()
                &&m.last()!=null&&m.last()==m.consumed()&&m.last().status()==LoopbackSmtpFixture.Status.ACCEPTED&&m.last().payload()!=null&&!m.last().payload().isEmpty());return m;
    }
    private static boolean sameMail(LoopbackSmtpFixture.Observation a,LoopbackSmtpFixture.Observation b){return a.equals(b)&&a.last()==b.last()&&a.consumed()==b.consumed();}
    private Snapshot snapshot() throws Exception {
        state();var before=mail();var g=graph();require(g.equals(graph()));var after=mail();require(sameMail(before,after));state();effect(data::noPendingMail);return new Snapshot(g,after);
    }
    private void unchanged() throws Exception {var s=snapshot();require(baseline.graph.equals(s.graph)&&sameMail(baseline.mail,s.mail));}
    private void security() throws Exception {
        require(clock!=null&&clock==io(data::clock)&&clock==io(data::tokenClock)&&io(data::accessTtlMillis)==ACCESS_TTL&&io(data::refreshTtlMillis)==REFRESH_TTL);
    }
    private Instant now() throws Exception {return io(clock::instant);}
    private static boolean uuid(String value){return value!=null&&value.matches("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}");}
    private Token validate(Token t,String type,Instant issued,long ttl) throws Exception {
        require(t!=null&&uuid(t.id)&&uuid(t.userId)&&t.userId.replace("-","").equals(userId)&&email.equals(t.subject)&&"USER".equals(t.role)
                &&version.equals(t.version)&&type.equals(t.type)&&t.issued!=null&&t.expires!=null&&t.issued.equals(issued.truncatedTo(ChronoUnit.SECONDS))
                &&Duration.between(t.issued,t.expires).toMillis()==ttl&&t.expires.isAfter(now()));return t;
    }
    synchronized void inputsComplete(){action(0,()->{
        require(auth==0);clock=io(data::clock);security();userId=id(io(data::userId));tokenId=id(io(data::tokenId));baseline=snapshot();
        var user=baseline.graph.get("usuarios").get(userId);var token=baseline.graph.get("email_verification_tokens").get(tokenId);
        require(user!=null&&user.size()==11&&"1".equals(user.get(0))&&"1".equals(user.get(1))&&userId.equals(user.get(4))&&email.equals(user.get(5))&&"USER".equals(user.get(10))
                &&token!=null&&token.size()==6&&token.get(0)!=null&&tokenId.equals(token.get(3))&&userId.equals(token.get(4)));
        version=LocalDateTime.parse(user.get(3).replace(' ','T')).toString();
    });}
    synchronized void advanceAccessExpiry(){action(1,()->{
        require(auth==2);security();unchanged();beforeExpiry=now();
        firstAccess=validate(io(()->data.access(access1)),"access",beforeExpiry,ACCESS_TTL);firstRefresh=validate(io(()->data.refresh(refresh1)),"refresh",beforeExpiry,REFRESH_TTL);
        require(!firstAccess.id.equals(firstRefresh.id));effect(data::advanceAccessExpiry);afterExpiry=now();require(afterExpiry.equals(beforeExpiry.plus(EXPIRY)));
        security();unchanged();effect(()->data.expiredAccess(access1));
        require(firstRefresh.equals(validate(io(()->data.refresh(refresh1)),"refresh",beforeExpiry,REFRESH_TTL)));
    });}
    private Token rotation() throws Exception {
        require(auth==4&&!access1.equals(access2)&&!refresh1.equals(refresh2));security();require(now().equals(afterExpiry));unchanged();
        var a=validate(io(()->data.access(access2)),"access",afterExpiry,ACCESS_TTL);var r=validate(io(()->data.refresh(refresh2)),"refresh",afterExpiry,REFRESH_TTL);
        require(!a.id.equals(firstAccess.id)&&!r.id.equals(firstRefresh.id)&&!a.id.equals(r.id));return r;
    }
    private void rejectedRefresh(String original,Instant issued,Token retained) throws Exception {
        require(retained.equals(validate(io(()->data.refresh(original)),"refresh",issued,REFRESH_TTL)));
        var rejected=io(()->data.rejectRefresh(original));require(rejected!=null&&rejected.status==401);
        var b=rejected.body;BusinessBrowserProtocol.fields(b,Set.of("status","code","message","errors"));
        require(b.path("status").isIntegralNumber()&&b.path("status").intValue()==401&&b.path("code").isTextual()&&b.path("code").textValue().equals("AUTHENTICATION_FAILED")
                &&b.path("message").isTextual()&&b.path("message").textValue().equals("Autenticación inválida")&&b.path("errors").isObject()&&b.path("errors").isEmpty());
        security();require(now().equals(afterExpiry));unchanged();require(retained.equals(validate(io(()->data.refresh(original)),"refresh",issued,REFRESH_TTL)));
    }
    synchronized void oldRefreshRejectedUnchanged(){action(2,()->{rotation();rejectedRefresh(refresh1,beforeExpiry,firstRefresh);});}
    synchronized void logoutRefreshRejectedUnchanged(){action(3,()->{var r=rotation();rejectedRefresh(refresh2,afterExpiry,r);});}
    private static String hash(String value) throws Exception {return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));}
    static final class Bundle {
        private final PrivacySessionOracle oracle;private final Map<String,Object> account;private final String invalidPassword,verification,apiOrigin;
        private Bundle(PrivacySessionOracle oracle,Map<String,Object> account,String invalidPassword,String verification,String apiOrigin){this.oracle=oracle;this.account=Map.copyOf(account);this.invalidPassword=invalidPassword;this.verification=verification;this.apiOrigin=apiOrigin;}
        PrivacySessionOracle oracle(){return oracle;}Map<String,Object> account(){return account;}String invalidPassword(){return invalidPassword;}String verification(){return verification;}String apiOrigin(){return apiOrigin;}
        @Override public String toString(){return "SESSION_BUNDLE_PRIVATE";}
    }
    /** Genuine source-fixed preparation only when called by a future admitted owner; NOT wired or executed by this change. */
    static Bundle forFixture(BusinessAcceptanceFixture f,Binding binding,String origin,long deadline){
        try{
            require(f!=null&&binding!=null);var owner=f.owner;require(owner!=null);
            Work active=()->{f.active();long left=deadline-System.nanoTime();require(left>0&&left<=600_000_000_000L&&owner==BusinessFixtureSession.current()&&f.owner==owner
                    &&binding.run().equals(owner.ids.run())&&binding.resource().equals(owner.ids.resource().toString())&&binding.operation().equals(owner.ids.operation().toString())&&f.privacyFrontendMatches(origin));f.active();};
            active.run();var account=f.account();active.run();String invalid="Invalid-"+UUID.randomUUID();require(!invalid.equals(account.password())&&invalid.length()<=50);
            owner.registry.register(PrivacyCanaries.Kind.PASSWORD,invalid);active.run();
            f.request("POST","/auth/register",f.registration(account),null,201);active.run();String verification=f.confirmation(account);active.run();
            f.request("POST","/auth/verify-email",Map.of("token",verification),null,200);active.run();var retained=f.privacySessionSecurity();active.run();
            var data=new Data(){
                public void active() throws Exception {active.run();}
                private Security security() throws Exception {active();var s=f.privacySessionSecurity();active();require(s.jwt==retained.jwt&&s.decoder==retained.decoder&&s.accessTtl==retained.accessTtl&&s.refreshTtl==retained.refreshTtl);return s;}
                private String scalar(String sql,String... args) throws Exception {active();var result=f.scalar(sql,args);active();return result;}
                public String userState() throws Exception {return scalar(PrivacyAdminAuthMailOracle.STATE,account.email());}
                public String userId() throws Exception {return scalar(PrivacyAdminAuthMailOracle.USER_ID,account.email());}
                public String tokenId() throws Exception {return scalar(PrivacyAdminAuthMailOracle.TOKEN_ID,account.email());}
                public String tokenCount(boolean consumed) throws Exception {require("1".equals(scalar(PrivacyAdminAuthMailOracle.TOKEN_TOTAL,account.email())));return scalar(consumed?PrivacyAdminAuthMailOracle.TOKEN_CONSUMED:PrivacyAdminAuthMailOracle.TOKEN_PENDING,account.email());}
                public void verificationConsumed(String original) throws Exception {active();require(verification.equals(original)&&"1".equals(scalar(PrivacyAdminAuthMailOracle.HASH_CONSUMED,account.email(),hash(original))));active();}
                public Map<String,Map<String,List<String>>> graph() throws Exception {active();var g=f.graph();active();return g;}
                public LoopbackSmtpFixture.Observation mailObservation() throws Exception {active();var m=f.privacyMailObservation();active();return m;}
                public void noPendingMail() throws Exception {active();f.noPendingMail();active();}
                public Clock clock() throws Exception {active();return f.clock;}public Clock tokenClock() throws Exception {return security().jwt.getClock();}
                public long accessTtlMillis() throws Exception {return security().accessTtl;}public long refreshTtlMillis() throws Exception {return security().refreshTtl;}
                public Token access(String original) throws Exception {var s=security();active();var j=s.decoder.decode(original);active();return new Token(j.getId(),j.getSubject(),j.getClaimAsString("userId"),j.getClaimAsString("role"),j.getClaimAsString("userUpdatedAt"),j.getClaimAsString("type"),j.getIssuedAt(),j.getExpiresAt());}
                public Token refresh(String original) throws Exception {var s=security();active();var j=s.jwt.extractRefreshClaims(original);active();return new Token(j.getId(),j.getSubject(),j.get("userId",String.class),j.get("role",String.class),j.get("userUpdatedAt",String.class),j.get("type",String.class),j.getIssuedAt().toInstant(),j.getExpiration().toInstant());}
                public void expiredAccess(String original) throws Exception {var s=security();boolean expired=false;active();try{s.decoder.decode(original);}catch(JwtValidationException expected){expired=true;}active();require(expired);}
                public void advanceAccessExpiry() throws Exception {active();f.clock.advance(EXPIRY);active();}
                public Rejection rejectRefresh(String original) throws Exception {active();var b=f.request("POST","/auth/refresh",Map.of("refresh",original),null,401);active();return new Rejection(401,b);}
            };
            var oracle=new PrivacySessionOracle(data,account.email(),verification);active.run();String api=f.apiOrigin();active.run();
            return new Bundle(oracle,Map.of("email",account.email(),"password",account.password()),invalid,verification,api);
        }catch(Exception failure){throw rejected();}
    }
}
