package com.Guimero.GestionTotal;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.LongSupplier;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyFlow;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyPhase;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.PrivacyRegistration;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.privacyOperation;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.write;

/** Finite private PUBLIC exchange, not a listener/selector or a privacy PASS. Caller retains reads/socket. */
final class PrivacyPublicAuthMailBridge {
    @FunctionalInterface interface Activity { void check() throws Exception; }
    // Test seam is explicitly FAKE-capable, never an owner/admission factory.
    interface Data {
        void active() throws Exception;
        String userState() throws Exception;
        String tokenCount(boolean consumed) throws Exception;
        String confirmation() throws Exception;
        Map<String,Map<String,List<String>>> graph() throws Exception;
        void noPendingMail() throws Exception;
        default LoopbackSmtpFixture.Observation mailObservation() throws Exception { throw new IllegalStateException("PRIVACY_PUBLIC_BRIDGE_REJECTED"); }
        default void validTokenUnconsumed() throws Exception { throw new IllegalStateException("PRIVACY_PUBLIC_BRIDGE_REJECTED"); }
        default String mintNegativeVerification() throws Exception { throw new IllegalStateException("PRIVACY_PUBLIC_BRIDGE_REJECTED"); }
        default void requireNegativeAbsent(String token) throws Exception { throw new IllegalStateException("PRIVACY_PUBLIC_BRIDGE_REJECTED"); }
    }
    static final class Oracle {
        private final Data data;
        private Map<String,Map<String,List<String>>> retained;
        private Map<String,Map<String,List<String>>> beforeInvalidGraph;
        private LoopbackSmtpFixture.Observation beforeInvalidMail;
        private boolean mailConsumed,invalidAttempted,invalidChecked,invalidFailed;
        Oracle(Data data) { this.data=Objects.requireNonNull(data); }
        private void state(boolean confirmed) throws Exception {
            require(!invalidFailed);
            data.active(); require((confirmed?"USER:1:1":"USER:1:0").equals(data.userState())); data.active();
            require("1".equals(data.tokenCount(confirmed))); data.active();
        }
        void pending() throws Exception { state(false); }
        String mail() throws Exception { require(!invalidFailed&&!mailConsumed);data.active();String token=data.confirmation();data.active();
            require(token!=null&&token.matches("[A-Za-z0-9_-]{32,256}"));mailConsumed=true;return token; }
        private String negativeVerification(String valid) throws Exception {
            require(!invalidFailed&&mailConsumed);data.active();String token=data.mintNegativeVerification();data.active();
            require(token!=null&&token.matches("[A-Za-z0-9_-]{32,256}")&&!token.equals(valid));return token;
        }
        private void requireNegativeAbsent(String token) throws Exception { data.active();data.requireNegativeAbsent(token);data.active(); }
        private static void completeMail(LoopbackSmtpFixture.Observation mail) {
            require(mail!=null&&mail.dataAttempts()==1&&mail.queued()==0&&!mail.failed()&&!mail.closed()
                    &&!mail.dataPending()&&!mail.framingPending()&&mail.last()!=null&&mail.last()==mail.consumed()
                    &&mail.last().status()==LoopbackSmtpFixture.Status.ACCEPTED&&mail.last().payload()!=null&&!mail.last().payload().isEmpty());
        }
        private LoopbackSmtpFixture.Observation observeMail() throws Exception {
            data.active();var mail=data.mailObservation();data.active();completeMail(mail);return mail;
        }
        private static boolean sameMail(LoopbackSmtpFixture.Observation a,LoopbackSmtpFixture.Observation b) {
            return a.equals(b)&&a.last()==b.last()&&a.consumed()==b.consumed();
        }
        private void pendingValidToken() throws Exception {
            state(false);data.active();data.validTokenUnconsumed();data.active();
        }
        /** Future UI seam only: no dispatch/frame invokes this checkpoint in the current positive contract. */
        void beforeInvalid() throws Exception {
            try {
                require(!invalidFailed&&!invalidAttempted&&mailConsumed&&retained==null);invalidAttempted=true;
                pendingValidToken();var first=observeMail();data.active();var graph=freeze(data.graph());data.active();
                var last=observeMail();require(sameMail(first,last));pendingValidToken();
                beforeInvalidGraph=graph;beforeInvalidMail=last;data.active();
            }catch(Exception failure){invalidFailed=true;throw new IllegalStateException("PRIVACY_PUBLIC_BRIDGE_REJECTED");}
        }
        /** Net invariance of six tables and the published SMTP source; not a claim of zero transient DML. */
        void invalidUnchanged() throws Exception {
            try {
                require(!invalidFailed&&beforeInvalidGraph!=null&&!invalidChecked&&retained==null);
                pendingValidToken();var first=observeMail();require(sameMail(beforeInvalidMail,first));
                data.active();var graph=freeze(data.graph());data.active();require(beforeInvalidGraph.equals(graph));
                var last=observeMail();require(sameMail(beforeInvalidMail,last));pendingValidToken();data.active();invalidChecked=true;
            }catch(Exception failure){invalidFailed=true;throw new IllegalStateException("PRIVACY_PUBLIC_BRIDGE_REJECTED");}
        }
        void confirmed() throws Exception {
            require(!invalidAttempted||invalidChecked);state(true);data.active();var graph=data.graph();data.active();retained=freeze(graph);data.active();
        }
        void idempotent() throws Exception {
            require(retained!=null);state(true);data.active();var fresh=data.graph();data.active();
            require(retained.equals(fresh));data.active();data.noPendingMail();data.active();
        }
        private static Map<String,Map<String,List<String>>> freeze(Map<String,Map<String,List<String>>> graph) {
            require(graph.keySet().equals(Set.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto")));
            var copy=new LinkedHashMap<String,Map<String,List<String>>>();
            graph.forEach((table,rows)->{var result=new LinkedHashMap<String,List<String>>();rows.forEach((id,values)->
                    result.put(id,Collections.unmodifiableList(new ArrayList<>(values))));copy.put(table,Map.copyOf(result));});return Map.copyOf(copy);
        }
    }
    /** Genuine source-fixed fixture oracle. All SQL/table names are source constants; no frame becomes SQL. */
    static PrivacyPublicAuthMailBridge forFixture(BusinessAcceptanceFixture f,Binding binding,String origin,long deadline) throws Exception {
        return forFixture(f,binding,origin,deadline,false);
    }
    /** Source-fixed B1 variant selected by the PUBLIC PF03 fixture. */
    static PrivacyPublicAuthMailBridge forFixtureWithInvalid(BusinessAcceptanceFixture f,Binding binding,String origin,long deadline) throws Exception {
        return forFixture(f,binding,origin,deadline,true);
    }
    private static String tokenHash(String token) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.UTF_8)));
    }
    private static PrivacyPublicAuthMailBridge forFixture(BusinessAcceptanceFixture f,Binding binding,String origin,long deadline,boolean withInvalid) throws Exception {
        Objects.requireNonNull(f);Objects.requireNonNull(binding);var owner=f.owner;
        Activity active=()->{f.active();require(deadline-System.nanoTime()>0&&owner==BusinessFixtureSession.current()&&f.owner==owner
                &&binding.run().equals(owner.ids.run())&&binding.resource().equals(owner.ids.resource().toString())
                &&binding.operation().equals(owner.ids.operation().toString()));};
        active.check();require(f.privacyFrontendMatches(origin));active.check();var account=f.account();active.check();
        var data=new Data() {
            private String assignedHash;
            public void active() throws Exception { active.check(); }
            public String userState() throws Exception {active();return f.scalar("SELECT CONCAT(role,':',CAST(enabled AS UNSIGNED),':',CAST(emailVerified AS UNSIGNED)) FROM usuarios WHERE email=?",account.email());}
            public String tokenCount(boolean consumed) throws Exception {
                active();require("1".equals(f.scalar("SELECT COUNT(*) FROM usuarios WHERE email=?",account.email())));active();
                require("1".equals(f.scalar("SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=?",account.email())));active();
                return consumed?f.scalar("SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=? AND t.consumedAt IS NOT NULL",account.email())
                        :f.scalar("SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=? AND t.consumedAt IS NULL",account.email());
            }
            public String confirmation() throws Exception {active();String token=f.confirmation(account);active();
                assignedHash=tokenHash(token);active();return token;}
            public Map<String,Map<String,List<String>>> graph() throws Exception {active();return f.graph();}
            public void noPendingMail() throws Exception {active();f.noPendingMail();}
            public LoopbackSmtpFixture.Observation mailObservation() throws Exception {active();return f.privacyMailObservation();}
            public void validTokenUnconsumed() throws Exception {active();require(assignedHash!=null);
                require("1".equals(f.scalar("SELECT COUNT(*) FROM email_verification_tokens t JOIN usuarios u ON u.id=t.user_id WHERE u.email=? AND t.tokenHash=? AND t.consumedAt IS NULL",
                        account.email(),assignedHash)));active();}
            public String mintNegativeVerification() throws Exception {
                active();byte[] bytes=new byte[32];new SecureRandom().nextBytes(bytes);active();
                return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
            }
            public void requireNegativeAbsent(String token) throws Exception {
                active();String hash=tokenHash(token);active();
                require("0".equals(f.scalar("SELECT COUNT(*) FROM email_verification_tokens WHERE tokenHash=?",hash)));active();
            }
        };
        active.check();String apiOrigin=f.apiOrigin();active.check();
        return new PrivacyPublicAuthMailBridge(binding,owner.registry,f.registration(account),origin,apiOrigin,new Oracle(data),active,System::nanoTime,deadline,withInvalid);
    }
    private final Binding binding;
    private final PrivacyRegistration registration;
    private final PrivacyCanaries registry;
    private final boolean withInvalid;
    private final List<String> actions;
    private final Map<String,Object> account;
    private final String origin;
    private final String apiOrigin;
    private final Oracle oracle;
    private final Activity activity;
    private final LongSupplier clock;
    private final long deadline;
    private boolean authenticated,invalid,eof;
    private int inputs,step;
    private String verification,negativeVerification;
    private int verificationRegistrations;
    private Map<String,Object> pendingAck;
    // Package-private protocol/Oracle control constructor; no ownership inferred from its arguments.
    PrivacyPublicAuthMailBridge(Binding binding,PrivacyCanaries registry,Map<String,Object> account,String origin,String apiOrigin,Oracle oracle,
                                Activity activity,LongSupplier clock,long deadline) {
        this(binding,registry,account,origin,apiOrigin,oracle,activity,clock,deadline,false);
    }
    /** Explicit FAKE-capable pure protocol control, never fixture/socket ownership. */
    static PrivacyPublicAuthMailBridge forControlWithInvalid(Binding binding,PrivacyCanaries registry,Map<String,Object> account,String origin,String apiOrigin,Oracle oracle,
                                                            Activity activity,LongSupplier clock,long deadline) {
        return new PrivacyPublicAuthMailBridge(binding,registry,account,origin,apiOrigin,oracle,activity,clock,deadline,true);
    }
    private PrivacyPublicAuthMailBridge(Binding binding,PrivacyCanaries registry,Map<String,Object> account,String origin,String apiOrigin,Oracle oracle,
                                       Activity activity,LongSupplier clock,long deadline,boolean withInvalid) {
        this.binding=Objects.requireNonNull(binding);this.account=Map.copyOf(account);
        this.registry=Objects.requireNonNull(registry);this.withInvalid=withInvalid;
        actions=withInvalid?List.of("pending","mail","invalid-unchanged","confirmed","idempotent"):List.of("pending","mail","confirmed","idempotent");
        require(this.account.keySet().equals(Set.of("username","email","name","lastname","password")));
        this.origin=canonicalOrigin(origin);this.apiOrigin=canonicalOrigin(apiOrigin);require(!this.origin.equals(this.apiOrigin));
        this.oracle=Objects.requireNonNull(oracle);
        this.activity=Objects.requireNonNull(activity);this.clock=Objects.requireNonNull(clock);this.deadline=deadline;
        long remaining=deadline-clock.getAsLong();require(remaining>0&&remaining<=600_000_000_000L);
        registration=privacyOperation(binding,registry,PrivacyFlow.AUTH_MAIL,PrivacyPhase.INPUTS);
    }
    private static String canonicalOrigin(String origin) {
        try{return PrivacyBrowserFixtureIT.loopbackOrigin(origin);}
        catch(Exception failure){throw new IllegalStateException("PRIVACY_PUBLIC_BRIDGE_REJECTED");}
    }
    private static void require(boolean value) {if(!value)throw new IllegalStateException("PRIVACY_PUBLIC_BRIDGE_REJECTED");}
    private IllegalStateException rejected(){invalid=true;return new IllegalStateException("PRIVACY_PUBLIC_BRIDGE_REJECTED");}
    private void gate() throws Exception {require(!invalid&&!eof);activity.check();require(deadline-clock.getAsLong()>0);}
    synchronized Map<String,Object> authenticate(JsonNode node) {
        try {gate();require(!authenticated&&pendingAck==null);binding.authenticate(node,Set.of("run","resource","operation","session","nonce"));gate();
            authenticated=true;return pendingAck=Map.of("schema",1,"ok",true,"caseId","AUTH_MAIL","source","PUBLIC","account",account,"apiOrigin",apiOrigin);
        }catch(Exception failure){throw rejected();}
    }
    synchronized Map<String,Object> dispatch(JsonNode node) {
        try {
            gate();require(authenticated&&pendingAck==null&&node!=null);
            if(node.path("op").asText().equals("register-known")) {
                if(inputs<2)require(step==0&&node.path("kind").asText().equals(inputs==0?"EMAIL":"PASSWORD")
                        &&node.path("value").asText().equals(account.get(inputs==0?"email":"password")));
                else require(step==2&&verificationRegistrations<(withInvalid?2:1)&&node.path("kind").asText().equals("VERIFICATION")
                        &&node.path("value").asText().equals(verificationRegistrations==0?verification:negativeVerification));
                gate();var ack=registration.acceptRegister(node);gate();if(inputs<2)inputs++;else verificationRegistrations++;
                return pendingAck=ack;
            }
            binding.authenticate(node,Set.of("run","resource","operation","session","nonce","op","caseId","source","seq","action"));
            require(node.path("op").asText().equals("public-auth-mail")&&node.path("caseId").asText().equals("AUTH_MAIL")
                    &&node.path("source").asText().equals("PUBLIC")&&node.path("seq").isIntegralNumber()
                    &&node.path("seq").canConvertToInt()&&node.path("seq").intValue()==step+1&&step<actions.size()&&inputs==2);
            String action=actions.get(step);require(node.path("action").asText().equals(action));
            var ack=new LinkedHashMap<String,Object>();ack.put("schema",1);ack.put("ok",true);ack.put("seq",step+1);ack.put("action",action);
            gate();switch(action) {
                case "pending" -> oracle.pending();
                case "mail" -> {String token=oracle.mail();gate();require(token!=null&&token.matches("[A-Za-z0-9_-]{32,256}"));
                    registration.expectTokens();gate();verification=token;
                    if(withInvalid){
                        negativeVerification=oracle.negativeVerification(token);gate();
                        registry.register(PrivacyCanaries.Kind.VERIFICATION,negativeVerification);gate(); // Assignment knowledge precedes ACK; channel registration is still mandatory.
                        oracle.requireNegativeAbsent(negativeVerification);gate();oracle.beforeInvalid();gate();
                        ack.put("mail",Map.of("to",account.get("email"),"url",origin+"/verificar-email?token="+token,
                                "invalidUrl",origin+"/verificar-email?token="+negativeVerification));
                    }else ack.put("mail",Map.of("to",account.get("email"),"url",origin+"/verificar-email?token="+token));}
                case "invalid-unchanged" -> {require(withInvalid&&verificationRegistrations==2);oracle.invalidUnchanged();}
                case "confirmed" -> {require(verificationRegistrations==(withInvalid?2:1));oracle.confirmed();}
                case "idempotent" -> {require(verificationRegistrations==(withInvalid?2:1));oracle.idempotent();}
                default -> throw rejected();
            }
            gate();step++;return pendingAck=Collections.unmodifiableMap(ack);
        }catch(Exception failure){throw rejected();}
    }
    /** Flush only the retained exact response, gated AFTER caller read/dispatch and immediately before write. */
    synchronized void writeAck(OutputStream output,Map<String,Object> ack) {
        try {gate();require(pendingAck!=null&&ack==pendingAck);write(output,ack);gate();pendingAck=null;}
        catch(Exception failure){throw rejected();}
    }
    synchronized void expectedEof(JsonNode node) {
        try{gate();require(authenticated&&pendingAck==null&&step==actions.size()&&verificationRegistrations==(withInvalid?2:1)&&node==null);eof=true;}
        catch(Exception failure){throw rejected();}
    }
    // No closeRegistration/seal/CLEAN: PUBLIC uses only three genuine kinds; C3 stays INCOMPLETE.
}
