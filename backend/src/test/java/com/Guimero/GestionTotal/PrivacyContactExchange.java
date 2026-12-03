package com.Guimero.GestionTotal;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.util.function.LongSupplier;

/** Borrowed CONTACT AUTH+17+original EOF. Reuses strict framing; owns no socket/profile or resource closure proof. */
final class PrivacyContactExchange {
    private final PrivacyContactBridge bridge;private final long deadline;private final LongSupplier clock;private final PrivacyContactBridge.Activity active;
    private InputStream originalInput;private OutputStream originalOutput;private Socket originalPeer;private boolean attempted,completed;
    PrivacyContactExchange(PrivacyContactBridge bridge,long deadline,LongSupplier clock,PrivacyContactBridge.Activity active){this.bridge=bridge;this.deadline=deadline;this.clock=clock;this.active=active;}
    void serve(InputStream input,Socket peer,OutputStream output)throws Exception{
        if(attempted||input==null||output==null)throw new IllegalStateException("PRIVACY_CONTACT_EXCHANGE_REJECTED");attempted=true;originalInput=input;originalPeer=peer;originalOutput=output;
        try{active.check();var auth=BusinessBrowserProtocol.readPublic(originalInput,originalPeer,false,false,deadline,clock);active.check();var ack=bridge.authenticate(auth);bridge.writeAck(originalOutput,ack);active.check();
            for(int i=0;i<17;i++){var node=BusinessBrowserProtocol.readPublic(originalInput,originalPeer,true,i==0,deadline,clock);active.check();var original=bridge.dispatch(node);bridge.writeAck(originalOutput,original);active.check();}
            var eof=BusinessBrowserProtocol.readPublic(originalInput,originalPeer,true,false,deadline,clock);active.check();bridge.expectedEof(eof);active.check();completed=true;
        }finally{bridge.restoreAfterTransportFailure();}
    }
    boolean observed(){return completed;}
}
