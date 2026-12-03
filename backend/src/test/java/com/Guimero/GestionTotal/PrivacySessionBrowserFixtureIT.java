package com.Guimero.GestionTotal;

import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

/** Prepared PF05 source profile. No current Root/runtime route produces its original launch/Node binding. */
class PrivacySessionBrowserFixtureIT {
    private static final String CODE="PRIVACY_SESSION_PROFILE_REJECTED";
    private static boolean prepareAttempted;
    private static volatile State state;
    private static final class State {
        final PrivacySessionBootstrap.Data data;final BusinessFixtureSession owner;
        volatile boolean observed,peerEof,brokerClosed,backendClosed,registrySixKindsObserved;
        volatile int helperHttp;
        State(PrivacySessionBootstrap.Data data,BusinessFixtureSession owner){this.data=data;this.owner=owner;}
        @Override public String toString(){return "SESSION_PREPARED_STATE_PRIVATE";}
    }
    private static void require(boolean value){if(!value)throw new IllegalStateException(CODE);}
    static synchronized void prepare(InputStream input){
        try{
            require(BusinessFixtureMain.privacyBrowserSession()&&input==System.in&&!prepareAttempted&&state==null);prepareAttempted=true;
            long preparation=System.nanoTime();var owner=BusinessFixtureSession.current();owner.active(false);
            String expected=BusinessFixtureMain.privacySessionNodeResource();require(!expected.equals(owner.ids.resource().toString()));
            var node=BusinessBrowserProtocol.readPublic(input,null,false,false,preparation+600_000_000_000L,System::nanoTime);owner.active(false);
            var parsed=PrivacySessionBootstrap.parse(node,owner.ids,expected,System.currentTimeMillis(),System.nanoTime(),preparation);
            owner.registry.register(PrivacyCanaries.Kind.PASSWORD,parsed.base().nonce());owner.active(false);state=new State(parsed,owner);sessionActive(owner);
        }catch(Exception failure){throw new IllegalStateException(CODE);}
    }
    static void sessionActive(BusinessFixtureSession owner) throws Exception {
        var current=state;require(BusinessFixtureMain.privacyBrowserSession()&&current!=null&&owner!=null&&current.owner==owner
                &&owner==BusinessFixtureSession.current()&&current.data.base().nodeResource().equals(BusinessFixtureMain.privacySessionNodeResource()));
        long left=current.data.deadlineNanos()-System.nanoTime();require(left>0&&left<=600_000_000_000L);
        owner.active(false); // Not f.active(): the fixture delegates here; no recursive admission.
    }
    static void admitPreparedOrigin(String origin) throws Exception {
        var current=state;require(BusinessFixtureMain.privacyBrowserSession()&&current!=null&&current.data.base().origin().equals(origin));sessionActive(current.owner);
    }
    /** Pure typed projection only. Fake booleans never admit a profile or owner. */
    static Map<String,Object> summary(boolean finalCapture,boolean observed,boolean eof,boolean broker,boolean backend,boolean sixKinds,int helperHttp){
        var result=new LinkedHashMap<String,Object>();result.put("schema",1);result.put("scope","OWNED_USER_SESSION_PARTIAL");
        result.put("caseId","SESSION");result.put("stage","USER_SESSION");result.put("result","INCOMPLETE_PRIVACY");result.put("c3","INCOMPLETE");
        result.put("passed",false);result.put("controlPassed",false);
        result.put("sessionSequenceObserved",finalCapture&&observed&&eof&&broker&&backend&&sixKinds&&helperHttp==4);
        result.put("peerEof",eof);result.put("brokerClosed",broker);result.put("backendClosed",backend);result.put("registrySixKindsObserved",sixKinds);result.put("helperHttp",helperHttp);
        return Collections.unmodifiableMap(result);
    }
    static Map<String,Object> sessionSummary(boolean finalCaptureAndCleanup){
        var current=state;return current==null?summary(finalCaptureAndCleanup,false,false,false,false,false,0)
                :summary(finalCaptureAndCleanup,current.observed,current.peerEof,current.brokerClosed,current.backendClosed,current.registrySixKindsObserved,current.helperHttp);
    }
    static boolean sessionSequenceObserved(boolean finalCaptureAndCleanup){return Boolean.TRUE.equals(sessionSummary(finalCaptureAndCleanup).get("sessionSequenceObserved"));}
    static String sessionSummaryJson(boolean finalCaptureAndCleanup){
        try{return BusinessBrowserProtocol.JSON.writeValueAsString(sessionSummary(finalCaptureAndCleanup));}catch(Exception failure){return "{}";}
    }
    @Test void userSessionEndsPartialAfterOwnedCleanup() throws Exception {
        require(BusinessFixtureMain.privacyBrowserSession());var current=state;require(current!=null);sessionActive(current.owner);admitPreparedOrigin(current.data.base().origin());
        var f=BusinessAcceptanceFixture.openPrivacyBrowser(current.data.base().origin());
        try(f){try{
            f.active();require(f.owner==current.owner&&f.privacyFrontendMatches(current.data.base().origin())&&f.requestCount()==0);
            var broker=new NodeSessionBroker(f,current);
            try(broker){broker.serve();}
            finally{current.observed=broker.observed;current.peerEof=broker.eof;current.registrySixKindsObserved=broker.eof;current.brokerClosed=broker.closureVerified();}
            f.active();f.noPendingMail();f.active();require(f.mailAttempts()==1);
        }catch(Throwable failure){f.diagnostic();throw new IllegalStateException(CODE);}
        finally{current.helperHttp=f.requestCount();}}
        current.backendClosed=f.physicallyClosedApplications(1);require(current.observed&&current.peerEof&&current.brokerClosed&&current.backendClosed&&current.registrySixKindsObserved&&current.helperHttp==4);
    }
    private static final class NodeSessionBroker implements AutoCloseable {
        private final BusinessAcceptanceFixture f;private final State prepared;private final BusinessBrowserProtocol.Binding binding;private final long deadline;
        private ServerSocket listener;private Socket accepted;private ExecutorService worker;private Future<?> task;private Thread workerThread;
        private boolean listenerAttempt,acceptAttempt,workerAttempt,threadAttempt,taskAttempt,closing;
        private volatile boolean closed,observed,eof;
        NodeSessionBroker(BusinessAcceptanceFixture f,State prepared) throws Exception {
            this.f=f;this.prepared=prepared;sessionActive(f.owner);require(prepared==state&&prepared.owner==f.owner);deadline=prepared.data.deadlineNanos();
            binding=new BusinessBrowserProtocol.Binding(f.owner.ids.run(),f.owner.ids.resource().toString(),f.owner.ids.operation().toString(),UUID.randomUUID().toString(),prepared.data.base().nonce());
            synchronized(f){f.registerBrowserBroker(this);f.active();listenerAttempt=true;listener=new ServerSocket();f.active();
                listener.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),0));f.active();listener.setSoTimeout(timeout());f.active();
                workerAttempt=true;worker=Executors.newSingleThreadExecutor(r->{synchronized(this){threadAttempt=true;require(workerThread==null);workerThread=new Thread(r,"privacy-session-broker");return workerThread;}});f.active();}
        }
        private int timeout(){long left=deadline-System.nanoTime();require(left>0);return (int)Math.min(5000,Math.max(1,left/1_000_000L));}
        void serve() throws Exception {
            f.active();synchronized(this){require(!closing&&!taskAttempt);taskAttempt=true;task=worker.submit(()->{try{exchange();}catch(Exception failure){throw new IllegalStateException(CODE);}});}
            f.active();BusinessFixtureMain.brokerReady(listener.getLocalPort(),binding.session());f.active();long left=deadline-System.nanoTime();require(left>0);
            try{task.get(left,TimeUnit.NANOSECONDS);}catch(Exception failure){throw new IllegalStateException(CODE);}f.active();require(observed&&eof);
        }
        private void exchange() throws Exception {
            f.active();synchronized(this){require(!closing);acceptAttempt=true;}
            var peer=listener.accept();synchronized(this){accepted=peer;if(closing)peer.close();require(!closing);}listener.close();f.active();peer.setSoTimeout(timeout());f.active();
            var input=peer.getInputStream();var output=peer.getOutputStream();
            var bridge=PrivacySessionBridge.forFixture(f,binding,prepared.data.base().origin(),deadline);f.active();
            var exchange=new PrivacySessionExchange(bridge,deadline,System::nanoTime,f::active);
            var auth=exchange.readAuth(input,peer);f.active();exchange.authenticateAndWrite(auth,output);f.active();
            for(int i=0;i<13;i++){var node=exchange.readNext(input,peer);f.active();exchange.dispatchAndWrite(node,output);f.active();}
            var end=exchange.readNext(input,peer);f.active();exchange.expectedEof(end);f.active();eof=true;
            peer.shutdownOutput();peer.close();require(peer.isClosed());f.active();observed=true;
        }
        boolean closureVerified(){return closed;}
        @Override public void close() throws Exception {
            ServerSocket server;Socket peer;ExecutorService executor;Future<?> future;
            synchronized(this){if(closed)return;closing=true;server=listener;peer=accepted;executor=worker;future=task;}
            boolean complete=true;
            if(peer!=null)try{peer.close();complete&=peer.isClosed();}catch(Exception failure){complete=false;}
            if(server!=null)try{server.close();complete&=server.isClosed();}catch(Exception failure){complete=false;}
            long closeDeadline=System.nanoTime()+5_000_000_000L;
            if(executor!=null)try{executor.shutdown();long left=closeDeadline-System.nanoTime();complete&=left>0&&executor.awaitTermination(left,TimeUnit.NANOSECONDS)&&executor.isTerminated();}catch(Exception failure){complete=false;}
            Thread original;Socket latest;
            synchronized(this){original=workerThread;latest=accepted;complete&=(!listenerAttempt||listener!=null)&&(!workerAttempt||worker!=null)
                    &&(!taskAttempt||task!=null)&&(!threadAttempt||workerThread!=null)&&(!acceptAttempt||accepted!=null);}
            if(latest!=null)try{latest.close();complete&=latest.isClosed();}catch(Exception failure){complete=false;}
            if(original!=null)try{long left=closeDeadline-System.nanoTime();if(original.isAlive()&&left>0)original.join(Math.max(1,left/1_000_000L));complete&=!original.isAlive();}catch(Exception failure){complete=false;}
            complete&=future==null||future.isDone();require(complete);closed=true;
        }
    }
}
