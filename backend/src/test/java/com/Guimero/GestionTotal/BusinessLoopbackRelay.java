package com.Guimero.GestionTotal;

import java.io.IOException;
import java.net.ConnectException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

import static com.Guimero.GestionTotal.BusinessAcceptanceFixture.check;

/** Own TCP transport only: keep the product's migrated JDBC loopback gate unchanged in Linux bridge. */
final class BusinessLoopbackRelay implements AutoCloseable {
    private final ServerSocket listener;
    private final Thread acceptor;
    private final ExecutorService workers=Executors.newVirtualThreadPerTaskExecutor();
    private final Set<Socket> sockets=ConcurrentHashMap.newKeySet();
    private final Semaphore slots=new Semaphore(16);
    private volatile boolean closed, failed;
    BusinessLoopbackRelay(String host,int port) throws IOException {
        listener=new ServerSocket(0,16,InetAddress.getByName("127.0.0.1"));
        acceptor=Thread.ofVirtual().name("crm054-jdbc-relay").start(()->{
            while(!closed) {
                try {
                    Socket source=listener.accept();if(!register(source))return;
                    if(!slots.tryAcquire()) { source.close();sockets.remove(source);failed=true;continue; }
                    workers.submit(()->{
                        Socket target=new Socket();
                        try(source;target) {
                            if(!register(target))return;
                            var destination=new InetSocketAddress(host,port);
                            check(destination.getAddress()!=null && (destination.getAddress().isLoopbackAddress() || destination.getAddress().isSiteLocalAddress()));
                            target.connect(destination,5000);
                            var back=workers.submit(()->copy(target,source));
                            copy(source,target);
                            target.close();source.close();back.get(5,TimeUnit.SECONDS);
                        } catch(Exception failure) { if(!closed && !(failure instanceof SocketException)) failed=true; }
                        finally { sockets.remove(source);sockets.remove(target);slots.release(); }
                    });
                } catch(IOException failure) { if(!closed)failed=true;return; }
            }
        });
    }
    private void copy(Socket source,Socket target) {
        try { source.getInputStream().transferTo(target.getOutputStream()); target.shutdownOutput(); }
        catch(IOException failure) { if(!closed && !source.isClosed() && !target.isClosed())failed=true; }
    }
    private boolean register(Socket socket) throws IOException {
        synchronized(sockets){if(closed){socket.close();return false;}sockets.add(socket);return true;}
    }
    int port(){check(!closed && !failed);return listener.getLocalPort();}
    @Override public void close() throws Exception {
        int port=listener.getLocalPort();
        synchronized(sockets){if(closed)return;closed=true;listener.close();for(var socket:sockets)socket.close();}
        acceptor.join(5000);workers.shutdown();check(workers.awaitTermination(5,TimeUnit.SECONDS) && !acceptor.isAlive() && !failed && slots.availablePermits()==16);
        try(var probe=new Socket()){probe.connect(new InetSocketAddress("127.0.0.1",port),1000);check(false);}
        catch(ConnectException expected){/* Own relay listener physically gone. */}
    }
}
