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

/** CONTACT PF06 source profile. Main alone admits original stdin/ARGV2 and the current bound owner. */
class PrivacyContactBrowserFixtureIT {
    private static final String CODE="PRIVACY_CONTACT_PROFILE_REJECTED";
    private static boolean attempted;
    private static volatile State state;
    private static final class State {
        final PrivacySessionBootstrap.Data boot;final BusinessFixtureSession owner;
        volatile boolean observed,eof,brokerClosed,backendClosed,six;volatile int helper;
        State(PrivacySessionBootstrap.Data boot,BusinessFixtureSession owner){this.boot=boot;this.owner=owner;}
        @Override public String toString(){return "CONTACT_PROFILE_PRIVATE";}
    }
    private static void require(boolean value){if(!value)throw new IllegalStateException(CODE);}
    static synchronized void prepare(InputStream original){try{
        require(BusinessFixtureMain.privacyBrowserContact()&&original==System.in&&!attempted&&state==null);attempted=true;
        long preparation=System.nanoTime();var owner=BusinessFixtureSession.current();owner.active(false);String expected=BusinessFixtureMain.privacyContactNodeResource();
        var node=BusinessBrowserProtocol.readPublic(original,null,false,false,preparation+PrivacyContactBootstrap.BUDGET_NANOS,System::nanoTime);owner.active(false);
        var boot=PrivacyContactBootstrap.parse(node,owner.ids,expected,System.currentTimeMillis(),System.nanoTime(),preparation);
        owner.registry.register(PrivacyCanaries.Kind.PASSWORD,boot.base().nonce());state=new State(boot,owner);contactActive(owner);
    }catch(Exception originalFailure){throw new IllegalStateException(CODE);}}
    static void contactActive(BusinessFixtureSession owner)throws Exception{var s=state;require(BusinessFixtureMain.privacyBrowserContact()&&s!=null&&owner==s.owner&&owner==BusinessFixtureSession.current()
            &&s.boot.base().nodeResource().equals(BusinessFixtureMain.privacyContactNodeResource()));long left=s.boot.deadlineNanos()-System.nanoTime();require(left>0&&left<=PrivacyContactBootstrap.BUDGET_NANOS);owner.active(false);}
    static void admitPreparedOrigin(String origin)throws Exception{var s=state;require(s!=null&&s.boot.base().origin().equals(origin));contactActive(s.owner);}
    static Map<String,Object> summary(boolean capture,boolean observed,boolean eof,boolean broker,boolean backend,boolean six,int helper){var m=new LinkedHashMap<String,Object>();m.put("schema",1);m.put("scope","OWNED_CONTACT_PARTIAL");m.put("caseId","CONTACT");m.put("stage","CONTACT");m.put("result","INCOMPLETE_PRIVACY");m.put("c3","INCOMPLETE");m.put("passed",false);m.put("controlPassed",false);
        m.put("contactSequenceObserved",capture&&observed&&eof&&broker&&backend&&six&&helper==6);m.put("peerEof",eof);m.put("brokerClosed",broker);m.put("backendClosed",backend);m.put("registrySixKindsObserved",six);m.put("helperHttp",helper);return Collections.unmodifiableMap(m);}
    static Map<String,Object> contactSummary(boolean capture){var s=state;return s==null?summary(capture,false,false,false,false,false,0):summary(capture,s.observed,s.eof,s.brokerClosed,s.backendClosed,s.six,s.helper);}
    static boolean sequenceObserved(boolean capture){return Boolean.TRUE.equals(contactSummary(capture).get("contactSequenceObserved"));}
    static String summaryJson(boolean capture){try{return BusinessBrowserProtocol.JSON.writeValueAsString(contactSummary(capture));}catch(Exception original){return "{}";}}
    @Test void contactEndsPartialAfterOwnedCleanup()throws Exception{
        require(BusinessFixtureMain.privacyBrowserContact());var s=state;require(s!=null);contactActive(s.owner);admitPreparedOrigin(s.boot.base().origin());var f=BusinessAcceptanceFixture.openPrivacyBrowser(s.boot.base().origin());
        try(f){try{require(f.owner==s.owner&&f.requestCount()==0);var broker=new Broker(f,s);try(broker){broker.serve();}finally{s.observed=broker.observed;s.eof=broker.eof;s.six=broker.eof;s.brokerClosed=broker.closed;}
            f.active();f.noPendingMail();require(f.mailAttempts()==2);
        }catch(Throwable original){f.diagnostic();throw new IllegalStateException(CODE);}finally{s.helper=f.requestCount();}}
        s.backendClosed=f.physicallyClosedApplications(1);require(s.observed&&s.eof&&s.six&&s.brokerClosed&&s.backendClosed&&s.helper==6);
    }
    private static final class Broker implements AutoCloseable {
        final BusinessAcceptanceFixture f;final State prepared;final BusinessBrowserProtocol.Binding binding;final long deadline;
        private ServerSocket listener;private Socket accepted;private ExecutorService worker;private Future<?> task;private Thread workerThread;
        private PrivacyContactBridge bridge;
        private boolean listenerAttempt,acceptAttempt,workerAttempt,threadAttempt,taskAttempt,closing;
        private volatile boolean closed,observed,eof;
        Broker(BusinessAcceptanceFixture f,State s)throws Exception{
            this.f=f;prepared=s;contactActive(f.owner);require(s==state&&s.owner==f.owner);deadline=s.boot.deadlineNanos();binding=new BusinessBrowserProtocol.Binding(f.owner.ids.run(),f.owner.ids.resource().toString(),f.owner.ids.operation().toString(),UUID.randomUUID().toString(),s.boot.base().nonce());
            synchronized(f){f.registerBrowserBroker(this);} // Registered BEFORE AUTH setup, socket/worker creation.
            bridge=PrivacyContactBridge.forFixture(f,binding,s.boot.base().origin(),deadline);f.active(); // USER/MIME/SQL BEFORE listener announcement, never inside AUTH5.
            synchronized(f){f.active();require(!closing);listenerAttempt=true;listener=new ServerSocket();f.active();listener.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),0));f.active();listener.setSoTimeout(timeout());
                workerAttempt=true;worker=Executors.newSingleThreadExecutor(r->{synchronized(this){threadAttempt=true;require(workerThread==null);workerThread=new Thread(r,"privacy-contact-broker");return workerThread;}});f.active();}
        }
        private int timeout(){long left=deadline-System.nanoTime();require(left>0);return(int)Math.min(5000,Math.max(1,left/1_000_000L));}
        void serve()throws Exception{f.active();synchronized(this){require(!closing&&!taskAttempt);taskAttempt=true;task=worker.submit(()->{try{exchange();}catch(Exception original){throw new IllegalStateException(CODE);}});}
            f.active();BusinessFixtureMain.brokerReady(listener.getLocalPort(),binding.session());f.active();long left=deadline-System.nanoTime();require(left>0);task.get(left,TimeUnit.NANOSECONDS);f.active();require(observed&&eof);}
        private void exchange()throws Exception{f.active();synchronized(this){require(!closing);acceptAttempt=true;}var original=listener.accept();synchronized(this){accepted=original;if(closing)original.close();require(!closing);}listener.close();f.active();original.setSoTimeout(timeout());
            var exchange=new PrivacyContactExchange(bridge,deadline,System::nanoTime,f::active);exchange.serve(original.getInputStream(),original,original.getOutputStream());f.active();eof=exchange.observed();require(eof);original.shutdownOutput();original.close();require(original.isClosed());f.active();observed=true;}
        @Override public void close()throws Exception{ServerSocket server;Socket peer;ExecutorService executor;Future<?> future;
            synchronized(this){if(closed)return;closing=true;server=listener;peer=accepted;executor=worker;future=task;}boolean complete=true;
            if(peer!=null)try{peer.close();complete&=peer.isClosed();}catch(Exception original){complete=false;}if(server!=null)try{server.close();complete&=server.isClosed();}catch(Exception original){complete=false;}
            long end=System.nanoTime()+5_000_000_000L;if(executor!=null)try{executor.shutdown();long left=end-System.nanoTime();complete&=left>0&&executor.awaitTermination(left,TimeUnit.NANOSECONDS)&&executor.isTerminated();}catch(Exception original){complete=false;}
            Thread original;Socket latest;synchronized(this){original=workerThread;latest=accepted;complete&=(!listenerAttempt||listener!=null)&&(!workerAttempt||worker!=null)&&(!taskAttempt||task!=null)&&(!threadAttempt||workerThread!=null)&&(!acceptAttempt||accepted!=null);}
            if(latest!=null)try{latest.close();complete&=latest.isClosed();}catch(Exception failure){complete=false;}if(original!=null)try{long left=end-System.nanoTime();if(original.isAlive()&&left>0)original.join(Math.max(1,left/1_000_000L));complete&=!original.isAlive();}catch(Exception failure){complete=false;}
            complete&=future==null||future.isDone();require(complete);closed=true;
        }
    }
}
