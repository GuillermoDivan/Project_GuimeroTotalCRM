package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.util.function.LongSupplier;

/** Prepared ADMIN18 reader/bridge wrapper. Borrowed streams/socket only; no listener, ownership or Native admission. */
final class PrivacyAdminAuthMailExchange {
    private static final int EXPECTED_DISPATCHES=18;
    private static final String CODE="PRIVACY_ADMIN_READ_REJECTED";
    private final PrivacyAdminAuthMailBridge bridge;
    private final long deadline;
    private final LongSupplier clock;
    private final PrivacyAdminAuthMailBridge.Activity activity;
    private boolean authenticated,authFlushed,authRead,nextRead,eofRead,firstRegistration=true,invalid,ended,busy;
    private JsonNode authNode,nextNode;
    private int dispatched;

    /** Explicit FAKE-capable clock/activity seam; no count/profile/metadata can choose another protocol. */
    PrivacyAdminAuthMailExchange(PrivacyAdminAuthMailBridge bridge,long deadline,LongSupplier clock,PrivacyAdminAuthMailBridge.Activity activity){
        try{
            require(bridge!=null&&clock!=null&&activity!=null);this.bridge=bridge;this.deadline=deadline;this.clock=clock;this.activity=activity;
            long remaining=deadline-clock.getAsLong();require(remaining>0&&remaining<=600_000_000_000L);
        }catch(Exception failure){throw new IllegalStateException(CODE);}
    }
    private static void require(boolean value){if(!value)throw new IllegalStateException(CODE);}
    private IllegalStateException rejected(){invalid=true;return new IllegalStateException(CODE);}
    private void gate() throws Exception {
        require(!invalid&&!ended);long left=deadline-clock.getAsLong();require(left>0&&left<=600_000_000_000L);
        activity.check();left=deadline-clock.getAsLong();require(!invalid&&!ended&&left>0&&left<=600_000_000_000L);
    }
    synchronized JsonNode readAuth(InputStream input,Socket socket){
        boolean admitted=false;
        try{
            gate();require(!busy&&!authenticated&&!authFlushed&&!authRead);busy=admitted=true;
            var node=BusinessBrowserProtocol.readPublic(input,socket,false,false,deadline,clock);gate();require(node!=null);
            authNode=node;authRead=true;return node;
        }catch(Exception failure){throw rejected();}finally{if(admitted)busy=false;}
    }
    synchronized void authenticateAndWrite(JsonNode node,OutputStream output){
        boolean admitted=false;
        try{
            gate();require(!busy&&!authenticated&&!authFlushed&&authRead&&node==authNode);busy=admitted=true;
            var ack=bridge.authenticate(node);authenticated=true;gate();bridge.writeAck(output,ack);gate();
            authFlushed=true;authRead=false;authNode=null;
        }catch(Exception failure){throw rejected();}finally{if(admitted)busy=false;}
    }
    synchronized JsonNode readNext(InputStream input,Socket socket){
        boolean admitted=false;
        try{
            gate();require(!busy&&authenticated&&authFlushed&&!nextRead);busy=admitted=true;
            // Existing source-fixed framing: AUTH/partial5s, first BUILD remaining, subsequent idle180s; no renewed deadline.
            var node=BusinessBrowserProtocol.readPublic(input,socket,true,firstRegistration,deadline,clock);gate();
            firstRegistration=false;nextRead=true;nextNode=node;eofRead=node==null;return node;
        }catch(Exception failure){throw rejected();}finally{if(admitted)busy=false;}
    }
    synchronized void dispatchAndWrite(JsonNode node,OutputStream output){
        boolean admitted=false;
        try{
            gate();require(!busy&&authFlushed&&nextRead&&!eofRead&&node==nextNode&&dispatched<EXPECTED_DISPATCHES);busy=admitted=true;
            var ack=bridge.dispatch(node);gate();bridge.writeAck(output,ack);gate();
            dispatched++;nextRead=false;nextNode=null;
        }catch(Exception failure){throw rejected();}finally{if(admitted)busy=false;}
    }
    synchronized void expectedEof(JsonNode node){
        boolean admitted=false;
        try{
            gate();require(!busy&&authFlushed&&dispatched==EXPECTED_DISPATCHES&&nextRead&&eofRead&&node==null&&node==nextNode);busy=admitted=true;
            bridge.expectedEof(node);gate();ended=true;nextRead=false;nextNode=null;
        }catch(Exception failure){throw rejected();}finally{if(admitted)busy=false;}
    }
    // No resource closer, registry seal/evaluate, source acceptance, selector, bootstrap or executable loop.
}
