package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.util.Map;
import java.util.Objects;
import java.util.function.LongSupplier;

/** Inactive SESSION13 reader/ACK adapter. Borrowed originals only; no factory, close, selector or source verdict. */
final class PrivacySessionExchange {
    private static final int EXPECTED_DISPATCHES=13;
    private static final String CODE="PRIVACY_SESSION_READ_REJECTED";
    private final PrivacySessionBridge bridge;
    private final long deadline;
    private final LongSupplier clock;
    private final PrivacySessionBridge.Activity activity;
    private boolean invalid,ended,busy,authenticated,authFlushed,authRead,nextRead,eofRead,firstRegistration=true;
    private JsonNode authNode,nextNode;
    private Map<String,Object> pendingAck;
    private InputStream originalInput,guardedInput;
    private OutputStream originalOutput,guardedOutput;
    private Socket originalSocket;
    private int dispatched;
    @FunctionalInterface private interface Work<T>{T run() throws Exception;}

    /** Explicit FAKE-capable activity/clock seam, never a configurable frame count or resource authority. */
    PrivacySessionExchange(PrivacySessionBridge bridge,long deadline,LongSupplier clock,PrivacySessionBridge.Activity activity){
        try{require(bridge!=null&&clock!=null&&activity!=null);this.bridge=bridge;this.deadline=deadline;this.clock=clock;this.activity=activity;
            long remaining=deadline-clock.getAsLong();require(remaining>0&&remaining<=600_000_000_000L);
        }catch(Exception failure){throw new IllegalStateException(CODE);}
    }
    private static void require(boolean value){if(!value)throw new IllegalStateException(CODE);}
    private IllegalStateException rejected(){invalid=true;return new IllegalStateException(CODE);}
    private void local(){require(!invalid&&!ended);}
    private void gate() throws Exception {
        local();require(busy);long left=deadline-clock.getAsLong();local();require(left>0&&left<=600_000_000_000L);
        activity.check();local();left=deadline-clock.getAsLong();local();require(left>0&&left<=600_000_000_000L);
    }
    private <T>T turn(Work<T> work){
        boolean admitted=false;
        try{local();require(!busy);busy=admitted=true;gate();T value=work.run();gate();return value;}
        catch(Exception failure){throw rejected();}finally{if(admitted)busy=false;}
    }
    private <T>T io(Work<T> work)throws IOException {
        try{gate();T value=work.run();gate();return value;}catch(Exception failure){throw new IOException(CODE);}
    }
    private long readerClock(){try{gate();long value=clock.getAsLong();gate();return value;}catch(Exception failure){throw rejected();}}
    private void retainInput(InputStream input,Socket socket){
        require(input!=null&&originalInput==null);originalInput=input;originalSocket=socket;
        guardedInput=new InputStream(){
            @Override public int read()throws IOException {return io(()->{int value=originalInput.read();require(value>=-1&&value<=255);return value;});}
            @Override public int read(byte[] bytes,int offset,int length)throws IOException {
                Objects.checkFromIndexSize(offset,length,bytes.length);
                return io(()->{int count=originalInput.read(bytes,offset,length);require(count>=-1&&count<=length&&(count!=0||length==0));return count;});
            }
        };
    }
    private void retainOutput(OutputStream output){
        require(output!=null&&originalOutput==null);originalOutput=output;
        guardedOutput=new OutputStream(){
            @Override public void write(int value)throws IOException {io(()->{originalOutput.write(value);return null;});}
            @Override public void write(byte[] bytes,int offset,int length)throws IOException {Objects.checkFromIndexSize(offset,length,bytes.length);for(int i=0;i<length;i++)write(bytes[offset+i]);}
            @Override public void flush()throws IOException {io(()->{originalOutput.flush();return null;});}
        };
    }
    synchronized JsonNode readAuth(InputStream input,Socket socket){return turn(()->{
        require(!authenticated&&!authFlushed&&!authRead&&originalInput==null);retainInput(input,socket);
        var node=BusinessBrowserProtocol.readPublic(guardedInput,originalSocket,false,false,deadline,this::readerClock);gate();require(node!=null);
        authNode=node;authRead=true;return node;
    });}
    synchronized void authenticateAndWrite(JsonNode node,OutputStream output){turn(()->{
        require(!authenticated&&!authFlushed&&authRead&&node==authNode&&pendingAck==null);retainOutput(output);
        gate();pendingAck=bridge.authenticate(node);authenticated=true;gate();bridge.writeAck(guardedOutput,pendingAck);gate();
        pendingAck=null;authFlushed=true;authRead=false;authNode=null;return null;
    });}
    synchronized JsonNode readNext(InputStream input,Socket socket){return turn(()->{
        require(authenticated&&authFlushed&&!nextRead&&pendingAck==null&&input==originalInput&&socket==originalSocket);
        // Original reader: AUTH/partial5s, first remaining BUILD budget, later idle180s; no renewed absolute deadline.
        var node=BusinessBrowserProtocol.readPublic(guardedInput,originalSocket,true,firstRegistration,deadline,this::readerClock);gate();
        require(node==null?dispatched==EXPECTED_DISPATCHES:dispatched<EXPECTED_DISPATCHES);
        firstRegistration=false;nextRead=true;nextNode=node;eofRead=node==null;return node;
    });}
    synchronized void dispatchAndWrite(JsonNode node,OutputStream output){turn(()->{
        require(authenticated&&authFlushed&&nextRead&&!eofRead&&node==nextNode&&dispatched<EXPECTED_DISPATCHES&&pendingAck==null&&output==originalOutput);
        gate();pendingAck=bridge.dispatch(node);gate();bridge.writeAck(guardedOutput,pendingAck);gate();
        pendingAck=null;dispatched++;nextRead=false;nextNode=null;return null;
    });}
    /** True means this local AUTH+13+original EOF sequence only; caller still owns lifetimes/post-return source gate. */
    synchronized boolean expectedEof(JsonNode node){
        turn(()->{require(authenticated&&authFlushed&&dispatched==EXPECTED_DISPATCHES&&nextRead&&eofRead&&node==null&&node==nextNode&&pendingAck==null);
            gate();bridge.expectedEof(node);gate();return null;});
        ended=true;nextRead=false;nextNode=null;return true;
    }
}
