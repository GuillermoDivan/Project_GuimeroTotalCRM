package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.util.List;
import java.util.Set;

/** Prepared SESSION DATA only: no selector, factory, profile admission or resource capability. */
final class PrivacySessionBootstrap {
    private static final String CODE="PRIVACY_SESSION_BOOTSTRAP_REJECTED";
    private static final String UUID="[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}";
    private static final long MAX_SAFE_INTEGER=9_007_199_254_740_991L,BUDGET_NANOS=600_000_000_000L;
    private static final Set<String> FIELDS=Set.of("schema","run","operation","nodeResource","jvmResource","caseId","stage","nonce","origin","deadlineEpoch");

    record Base(String run,String operation,String nodeResource,String jvmResource,String nonce,String origin) {
        @Override public String toString(){return "SESSION_BOOTSTRAP_BASE_PRIVATE";}
    }
    record Data(Base base,long deadlineEpoch,long deadlineNanos) {
        @Override public String toString(){return "SESSION_BOOTSTRAP_PRIVATE";}
    }
    private static void require(boolean value){if(!value)throw new IllegalStateException(CODE);}
    /**
     * Caller supplies the ORIGINAL strictly read JSON, owner .ids(), Node control identity and original preparation clock.
     * Equality here is DATA validation, not proof those arguments came from an owner. The future caller must separately
     * authorize its source-fixed profile, original owner references, nonce/origin binding and live deadline at every gate.
     * Framing/UTF-8/duplicates/trailing integrity belong to BusinessBrowserProtocol, never JSON reserialization here.
     */
    static Data parse(JsonNode node,BusinessFixtureOutput.Ids ids,String expectedNodeResource,long nowEpoch,long nowNanos,long preparationNanos){
        return parseNamed(node,ids,expectedNodeResource,nowEpoch,nowNanos,preparationNanos,"SESSION","USER_SESSION",BUDGET_NANOS);
    }
    /** Closed CONTACT entry, never selected by a caller-supplied case/flag and never rewritten as SESSION DATA. */
    static Data parseContact(JsonNode node,BusinessFixtureOutput.Ids ids,String expectedNodeResource,long nowEpoch,long nowNanos,long preparationNanos){
        return parseNamed(node,ids,expectedNodeResource,nowEpoch,nowNanos,preparationNanos,"CONTACT","CONTACT",PrivacyContactBootstrap.BUDGET_NANOS);
    }
    private static Data parseNamed(JsonNode node,BusinessFixtureOutput.Ids ids,String expectedNodeResource,long nowEpoch,long nowNanos,long preparationNanos,String caseId,String stage,long budgetNanos){
        try{
            require(ids!=null&&expectedNodeResource!=null);BusinessBrowserProtocol.fields(node,FIELDS);
            require(node.path("schema").isIntegralNumber()&&node.path("schema").canConvertToInt()&&node.path("schema").intValue()==1
                    &&node.path("caseId").isTextual()&&node.path("caseId").textValue().equals(caseId)
                    &&node.path("stage").isTextual()&&node.path("stage").textValue().equals(stage));
            for(String key:List.of("run","operation","nodeResource","jvmResource","nonce","origin"))require(node.path(key).isTextual());
            String run=node.path("run").textValue(),operation=node.path("operation").textValue(),nodeId=node.path("nodeResource").textValue(),
                    jvmId=node.path("jvmResource").textValue(),nonce=node.path("nonce").textValue(),origin=node.path("origin").textValue();
            require(run.matches("[0-9]{17}-"+UUID)&&run.equals(ids.run())&&operation.matches(UUID)&&operation.equals(ids.operation().toString())
                    &&jvmId.matches(UUID)&&jvmId.equals(ids.resource().toString())&&nodeId.matches(UUID)&&nodeId.equals(expectedNodeResource)&&!nodeId.equals(jvmId)
                    &&nonce.matches("[A-Za-z0-9_-]{43}"));
            require(origin.length()<=64);var uri=URI.create(origin);int port=uri.getPort();
            require(port>=1024&&port<=65535&&port!=8080&&port!=4200&&origin.equals("http://127.0.0.1:"+port));
            var endNode=node.path("deadlineEpoch");require(endNode.isIntegralNumber()&&endNode.canConvertToLong());long end=endNode.longValue();
            require(nowEpoch>=0&&nowEpoch<=MAX_SAFE_INTEGER&&end>nowEpoch&&end<=MAX_SAFE_INTEGER);
            long epochRemaining=end-nowEpoch;require(epochRemaining<=budgetNanos/1_000_000L);
            // Arbitrary signed nanoTime origins and legitimate MAX -> MIN wrap are valid bounded differences.
            long elapsed=nowNanos-preparationNanos;require(elapsed>=0&&elapsed<budgetNanos);
            long remaining=Math.min(epochRemaining*1_000_000L,budgetNanos-elapsed);require(remaining>0);
            long deadline=nowNanos+remaining;require(deadline-nowNanos==remaining);
            return new Data(new Base(run,operation,nodeId,jvmId,nonce,origin),end,deadline);
        }catch(Exception failure){throw new IllegalStateException(CODE);}
    }
    // No I/O, clock acquisition, JSON retention, registry, owner admission, source proof or Native wiring.
}
