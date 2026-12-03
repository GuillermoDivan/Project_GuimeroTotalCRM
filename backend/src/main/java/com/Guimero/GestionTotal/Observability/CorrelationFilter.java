package com.Guimero.GestionTotal.Observability;

import jakarta.servlet.AsyncContext;
import jakarta.servlet.AsyncEvent;
import jakarta.servlet.AsyncListener;
import jakarta.servlet.Filter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletRequestEvent;
import jakarta.servlet.ServletRequestListener;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Enumeration;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.MDC;
import org.springframework.security.web.util.OnCommittedResponseWrapper;

/** Outermost observation only: no URI/body/principal/IP/exception serialization and no admission changes. */
public final class CorrelationFilter implements Filter,ServletRequestListener {
    public static final String HEADER="X-Correlation-ID";
    private static final String ATTRIBUTE=CorrelationFilter.class.getName()+".state",MDC_KEY="crmCorrelationId";
    private final OperationalEventLog events;
    public CorrelationFilter(OperationalEventLog events){this.events=events;}
    private static final class State {
        final String id,method;final long started=System.nanoTime();final AtomicBoolean recorded=new AtomicBoolean();
        volatile HttpServletResponse response;volatile boolean failure,committed;final AtomicBoolean asyncTracked=new AtomicBoolean();
        State(String id,String method,HttpServletResponse response){this.id=id;this.method=method;this.response=response;}
    }
    private static String identifier(HttpServletRequest request){
        var values=request.getHeaders(HEADER);String candidate=values!=null&&values.hasMoreElements()?values.nextElement():null;
        if(candidate==null||candidate.length()!=36||values.hasMoreElements()||!candidate.matches("[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}"))return UUID.randomUUID().toString();
        return candidate;
    }
    @Override public void doFilter(ServletRequest input,ServletResponse output,FilterChain chain)throws IOException,ServletException {
        var request=(HttpServletRequest)input;var response=(HttpServletResponse)output;
        State state=request.getAttribute(ATTRIBUTE)instanceof State existing?existing:null;
        if(state==null){String method=request.getMethod();if(!Set.of("GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS","TRACE").contains(method))method="OTHER";
            state=new State(identifier(request),method,response);request.setAttribute(ATTRIBUTE,state);}
        final State current=state;current.response=response;response.setHeader(HEADER,current.id);
        var guarded=guard(response,current);
        var observedRequest=new HttpServletRequestWrapper(request){
            @Override public AsyncContext startAsync(){return super.startAsync(this,guarded);}
            @Override public AsyncContext startAsync(ServletRequest suppliedRequest,ServletResponse suppliedResponse){
                // Keep application/perimeter request and response wrappers, then protect their
                // outward HTTP-header interface as well. No body or admission is replaced.
                return super.startAsync(suppliedRequest,suppliedResponse instanceof HttpServletResponse http?guard(http,current):suppliedResponse);
            }
        };
        String previous=MDC.get(MDC_KEY);MDC.put(MDC_KEY,current.id);
        try{chain.doFilter(observedRequest,guarded);}catch(IOException|ServletException|RuntimeException failure){current.failure=true;throw failure;}
        finally{
            try{
                if(request.isAsyncStarted()&&current.asyncTracked.compareAndSet(false,true))request.getAsyncContext().addListener(new AsyncListener(){
                    public void onComplete(AsyncEvent event){complete(current);}
                    public void onError(AsyncEvent event){current.failure=true;}
                    public void onTimeout(AsyncEvent event){current.failure=true;}
                    public void onStartAsync(AsyncEvent event){event.getAsyncContext().addListener(this);}
                });
            }catch(IllegalStateException completedDuringRegistration){/* requestDestroyed remains the completion fallback. */}
            finally{if(previous==null)MDC.remove(MDC_KEY);else MDC.put(MDC_KEY,previous);}
        }
    }
    private HttpServletResponse guard(HttpServletResponse response,State current){
        response.setHeader(HEADER,current.id);
        return new OnCommittedResponseWrapper(response){
            @Override protected void onResponseCommitted(){current.committed=true;super.setHeader(HEADER,current.id);}
            @Override public void reset(){super.reset();super.setHeader(HEADER,current.id);}
            @Override public void setHeader(String name,String value){super.setHeader(name,HEADER.equalsIgnoreCase(name)?current.id:value);}
            @Override public void addHeader(String name,String value){if(HEADER.equalsIgnoreCase(name))super.setHeader(HEADER,current.id);else super.addHeader(name,value);}
            @Override public void setIntHeader(String name,int value){if(HEADER.equalsIgnoreCase(name))super.setHeader(HEADER,current.id);else super.setIntHeader(name,value);}
            @Override public void addIntHeader(String name,int value){if(HEADER.equalsIgnoreCase(name))super.setHeader(HEADER,current.id);else super.addIntHeader(name,value);}
            @Override public void setDateHeader(String name,long value){if(HEADER.equalsIgnoreCase(name))super.setHeader(HEADER,current.id);else super.setDateHeader(name,value);}
            @Override public void addDateHeader(String name,long value){if(HEADER.equalsIgnoreCase(name))super.setHeader(HEADER,current.id);else super.addDateHeader(name,value);}
        };
    }
    @Override public void requestDestroyed(ServletRequestEvent event){
        if(event.getServletRequest().getAttribute(ATTRIBUTE)instanceof State state)complete(state);
    }
    private void complete(State state){
        if(!state.recorded.compareAndSet(false,true))return;
        int status=state.response.getStatus();if(status<100||status>599)status=500;
        if(state.failure&&!state.committed&&!state.response.isCommitted()&&status<400)status=500;
        long duration=Math.min(86400000L,Math.max(0,(System.nanoTime()-state.started)/1_000_000));
        String previous=MDC.get(MDC_KEY);MDC.put(MDC_KEY,state.id);
        try{events.completed(state.id,state.method,status,duration,state.failure);}finally{if(previous==null)MDC.remove(MDC_KEY);else MDC.put(MDC_KEY,previous);}
    }
}
