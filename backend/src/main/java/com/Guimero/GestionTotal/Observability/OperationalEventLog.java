package com.Guimero.GestionTotal.Observability;

import java.nio.file.Path;
import java.time.Clock;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.slf4j.LoggerFactory;

/** Fixed-schema sink. No forwarding of logger events, exceptions, MDC maps or user strings. */
public final class OperationalEventLog implements AutoCloseable {
    private final PrivateLogFiles files;
    private final ScheduledExecutorService sweeper;
    private volatile boolean failed;
    public OperationalEventLog(boolean enabled,Path directory,Clock clock){
        if(!enabled){files=null;sweeper=null;return;}
        try{files=new PrivateLogFiles(directory,clock,true);}catch(Exception failure){throw new IllegalStateException("PRIVATE_OPERATIONAL_LOG_STARTUP_UNSAFE");}
        sweeper=Executors.newSingleThreadScheduledExecutor(r->{var thread=new Thread(r,"crm-operational-retention");thread.setDaemon(true);return thread;});
        sweeper.scheduleAtFixedRate(()->{try{files.purgeExpired();}catch(Exception failure){reportFailure();}},60,60,TimeUnit.SECONDS);
    }
    public void completed(String correlation,String method,int status,long duration,boolean failedRequest){
        if(files==null)return;
        if(failed){reportFailure();return;}
        try{files.appendHttp(correlation,method,status,duration,failedRequest);}catch(Exception failure){reportFailure();}
    }
    private synchronized void reportFailure(){if(!failed){failed=true;LoggerFactory.getLogger(OperationalEventLog.class).error("PRIVATE_OPERATIONAL_LOG_UNAVAILABLE; no event payload or fallback persisted");}}
    @Override public void close() throws Exception {try{if(sweeper!=null){sweeper.shutdown();if(!sweeper.awaitTermination(5,TimeUnit.SECONDS))throw new IllegalStateException("OPERATIONAL_RETENTION_CLOSE_INCOMPLETE");}}finally{if(files!=null)files.close();}}
}
