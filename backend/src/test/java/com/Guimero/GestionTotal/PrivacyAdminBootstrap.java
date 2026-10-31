package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.util.List;
import java.util.Set;

/** Prepared ADMIN bootstrap DATA only. Parsing never admits a selector, session, fixture, or resource owner. */
final class PrivacyAdminBootstrap {
    private static final String CODE="PRIVACY_ADMIN_BOOTSTRAP_REJECTED";
    private static final String UUID="[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}";
    private static final long MAX_SAFE_INTEGER=9_007_199_254_740_991L,BUDGET_NANOS=600_000_000_000L;
    private static final Set<String> FIELDS=Set.of("schema","caseId","stage","run","operation","nodeResource","jvmResource","nonce","origin","deadlineEpoch");

    record Base(String run,String operation,String nodeResource,String jvmResource,String nonce,String origin) {
        @Override public String toString(){return "ADMIN_BOOTSTRAP_BASE_PRIVATE";}
    }
    record Data(Base base,long deadlineEpoch,long deadlineNanos) {
        @Override public String toString(){return "ADMIN_BOOTSTRAP_PRIVATE";}
    }
    private static void require(boolean value){if(!value)throw new IllegalStateException(CODE);}
    /** Caller owns the original bounded/duplicate-strict reader and must separately authorize ADMIN and owner identity. */
    static Data parse(JsonNode node,BusinessFixtureOutput.Ids ids,long nowEpoch,long nowNanos,long preparationNanos){
        try{
            require(ids!=null);BusinessBrowserProtocol.fields(node,FIELDS);
            require(node.path("schema").isIntegralNumber()&&node.path("schema").canConvertToInt()&&node.path("schema").intValue()==1
                    &&node.path("caseId").isTextual()&&node.path("caseId").textValue().equals("AUTH_MAIL")
                    &&node.path("stage").isTextual()&&node.path("stage").textValue().equals("ADMIN_AUTH_MAIL"));
            for(String key:List.of("run","operation","nodeResource","jvmResource","nonce","origin"))require(node.path(key).isTextual());
            String run=node.path("run").textValue(),operation=node.path("operation").textValue(),nodeId=node.path("nodeResource").textValue(),
                    jvmId=node.path("jvmResource").textValue(),nonce=node.path("nonce").textValue(),origin=node.path("origin").textValue();
            require(run.matches("[0-9]{17}-"+UUID)&&run.equals(ids.run())&&operation.matches(UUID)&&operation.equals(ids.operation().toString())
                    &&jvmId.matches(UUID)&&jvmId.equals(ids.resource().toString())&&nodeId.matches(UUID)&&!nodeId.equals(jvmId)
                    &&nonce.matches("[A-Za-z0-9_-]{43}"));
            require(origin.length()<=64);var uri=URI.create(origin);int port=uri.getPort();
            require(port>=1024&&port<=65535&&port!=8080&&port!=4200&&origin.equals("http://127.0.0.1:"+port));
            var endNode=node.path("deadlineEpoch");require(endNode.isIntegralNumber()&&endNode.canConvertToLong());long end=endNode.longValue();
            require(nowEpoch>=0&&nowEpoch<=MAX_SAFE_INTEGER&&end>nowEpoch&&end<=MAX_SAFE_INTEGER);
            long epochRemaining=end-nowEpoch;require(epochRemaining<=600_000L);
            // nanoTime has an arbitrary signed origin: bounded differences/additions must survive legitimate MAX -> MIN wrap.
            long elapsed=nowNanos-preparationNanos;require(elapsed>=0&&elapsed<BUDGET_NANOS);
            long remaining=Math.min(epochRemaining*1_000_000L,BUDGET_NANOS-elapsed);require(remaining>0);
            long deadline=nowNanos+remaining;require(deadline-nowNanos==remaining);
            return new Data(new Base(run,operation,nodeId,jvmId,nonce,origin),end,deadline);
        }catch(Exception failure){throw new IllegalStateException(CODE);}
    }
    // No JSON node retained, clock acquisition, once/ownership token, selector, registry, I/O, or Native wiring.
}
