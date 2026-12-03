package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Observability.CorrelationFilter;
import com.Guimero.GestionTotal.Observability.OperationalEventLog;
import jakarta.servlet.AsyncContext;
import jakarta.servlet.AsyncEvent;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequestEvent;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpServletResponseWrapper;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockAsyncContext;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.anyBoolean;
import static org.mockito.Mockito.anyInt;
import static org.mockito.Mockito.anyLong;
import static org.mockito.Mockito.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;

/** Servlet mocks, not a wire-parser or native HTTP/DB acceptance test. */
class ObservabilityCorrelationTest {
    private static final String ID="12345678-1234-4234-8234-123456789abc";
    private record Event(String id,String method,int status,long duration,boolean failed,String mdc) {}
    private final List<Event> events=new ArrayList<>();
    private OperationalEventLog sink;
    private CorrelationFilter filter;

    @BeforeEach void setup(){
        sink=mock(OperationalEventLog.class);filter=new CorrelationFilter(sink);
        doAnswer(call->{events.add(new Event(call.getArgument(0),call.getArgument(1),call.getArgument(2),call.getArgument(3),call.getArgument(4),MDC.get("crmCorrelationId")));return null;})
                .when(sink).completed(anyString(),anyString(),anyInt(),anyLong(),anyBoolean());
    }
    @AfterEach void clearMdc(){MDC.clear();}
    private void destroyed(MockHttpServletRequest request){filter.requestDestroyed(new ServletRequestEvent(request.getServletContext(),request));}
    private static boolean safeId(String id){return id!=null&&id.matches("[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}");}

    @Test void acceptsOnlyOneCanonicalV4AndRestoresCallerMdc() throws Exception {
        var request=new MockHttpServletRequest("GET","/private-path");request.addHeader(CorrelationFilter.HEADER,ID);
        var response=new MockHttpServletResponse();MDC.put("crmCorrelationId","caller-context");MDC.put("unrelated","preserved");
        filter.doFilter(request,response,(in,out)->{assertEquals(ID,MDC.get("crmCorrelationId"));assertEquals("preserved",MDC.get("unrelated"));});
        assertEquals("caller-context",MDC.get("crmCorrelationId"));assertTrue(events.isEmpty());
        destroyed(request);destroyed(request);
        assertEquals(1,events.size());assertEquals(ID,response.getHeader(CorrelationFilter.HEADER));
        assertEquals(ID,events.getFirst().id());assertEquals(ID,events.getFirst().mdc());assertEquals("caller-context",MDC.get("crmCorrelationId"));
    }

    @Test void replacesMissingDuplicateOversizePiiAndCrLfWithoutReflectingRejectedInput() throws Exception {
        List<List<String>> values=new ArrayList<>();values.add(List.of());values.add(List.of(ID,ID));
        for(String value:List.of("",ID.toUpperCase(Locale.ROOT),"x".repeat(35),"x".repeat(37),"x".repeat(4097),
                "synthetic-canary@example.invalid","Bearer synthetic-private-token",ID+"\r\nInjected: value",ID.replace("-4234-","-1234-")))values.add(List.of(value));
        for(var headers:values){
            events.clear();var request=new MockHttpServletRequest("POST","/not-recorded");for(String value:headers)request.addHeader(CorrelationFilter.HEADER,value);
            request.setQueryString("private=synthetic-canary@example.invalid");request.setContent("synthetic-private-body".getBytes(StandardCharsets.UTF_8));
            var response=new MockHttpServletResponse();filter.doFilter(request,response,(in,out)->{});destroyed(request);
            String accepted=response.getHeader(CorrelationFilter.HEADER);assertTrue(safeId(accepted));assertFalse(headers.contains(accepted));
            assertEquals(1,events.size());assertEquals(accepted,events.getFirst().id());assertNull(MDC.get("crmCorrelationId"));
        }
    }

    @Test void responseResetSetAddAndCommitCannotReplaceObservationIdentifier() throws Exception {
        var request=new MockHttpServletRequest("GET","/");request.addHeader(CorrelationFilter.HEADER,ID);var response=new MockHttpServletResponse();
        filter.doFilter(request,response,(in,out)->{
            var guarded=(HttpServletResponse)out;guarded.setHeader(CorrelationFilter.HEADER,"untrusted");guarded.addHeader("x-correlation-id","untrusted");
            guarded.reset();guarded.setStatus(204);guarded.flushBuffer();
        });destroyed(request);
        assertEquals(List.of(ID),new ArrayList<>(response.getHeaders(CorrelationFilter.HEADER)));
        assertEquals(204,events.getFirst().status());
    }

    @Test void recordsRealObservedStatusesAndMapsOnlyUnknownMethodsToOther() throws Exception {
        for(int status:new int[]{200,204,302,401,403,413,429,500,599}){
            events.clear();var request=new MockHttpServletRequest("POST","/");var response=new MockHttpServletResponse();
            filter.doFilter(request,response,(in,out)->((HttpServletResponse)out).setStatus(status));destroyed(request);
            var event=events.getFirst();assertEquals(status,event.status());assertEquals("POST",event.method());assertFalse(event.failed());
            assertTrue(event.duration()>=0&&event.duration()<=86400000L);assertEquals(response.getHeader(CorrelationFilter.HEADER),event.id());
        }
        events.clear();var request=new MockHttpServletRequest("UNRECOGNIZED","/");filter.doFilter(request,new MockHttpServletResponse(),(in,out)->{});destroyed(request);
        assertEquals("OTHER",events.getFirst().method());
    }

    @Test void exceptionIsNotSerializedAndCommittedStatusIsNotRewritten() throws Exception {
        for(boolean commit:new boolean[]{false,true}){
            events.clear();var request=new MockHttpServletRequest("GET","/");var response=new MockHttpServletResponse();
            assertThrows(ServletException.class,()->filter.doFilter(request,response,(in,out)->{
                if(commit){((HttpServletResponse)out).setStatus(202);out.flushBuffer();}
                throw new ServletException("synthetic-private-message");
            }));destroyed(request);
            assertEquals(commit?202:500,events.getFirst().status());assertTrue(events.getFirst().failed());assertNull(MDC.get("crmCorrelationId"));
        }
    }

    @Test void requestAsyncErrorRedispatchAndDestroyedFallbackProduceOnlyOneRecord() throws Exception {
        var request=new MockHttpServletRequest("GET","/");request.addHeader(CorrelationFilter.HEADER,ID);var response=new MockHttpServletResponse();
        for(var dispatcher:List.of(DispatcherType.REQUEST,DispatcherType.ASYNC,DispatcherType.ERROR)){
            request.setDispatcherType(dispatcher);filter.doFilter(request,response,(in,out)->{});assertNull(MDC.get("crmCorrelationId"));
        }
        destroyed(request);destroyed(request);assertEquals(1,events.size());assertEquals(ID,events.getFirst().id());
    }

    @Test void asyncTimeoutErrorAndCompletionShareAtomicCompletionAndRestoreCallbackMdc() throws Exception {
        for(boolean timeout:new boolean[]{false,true}){
            events.clear();var request=new MockHttpServletRequest("GET","/");request.setAsyncSupported(true);var response=new MockHttpServletResponse();
            filter.doFilter(request,response,(in,out)->in.startAsync(in,out));
            var context=(MockAsyncContext)request.getAsyncContext();assertEquals(1,context.getListeners().size());
            var listener=context.getListeners().getFirst();var event=new AsyncEvent(context);
            MDC.put("crmCorrelationId","callback-context");
            if(timeout)listener.onTimeout(event);else listener.onError(new AsyncEvent(context,new IllegalStateException("synthetic-private-message")));
            listener.onStartAsync(event);assertEquals(2,context.getListeners().size());
            listener.onComplete(event);destroyed(request);listener.onComplete(event);
            assertEquals(1,events.size());assertTrue(events.getFirst().failed());assertEquals(500,events.getFirst().status());
            assertEquals("callback-context",MDC.get("crmCorrelationId"));
        }
    }

    @Test void completionRegistrationRaceStillHasDestroyedFallback() throws Exception {
        var request=new MockHttpServletRequest("GET","/"){
            @Override public boolean isAsyncStarted(){return true;}
            @Override public AsyncContext getAsyncContext(){throw new IllegalStateException("already completed");}
        };
        var response=new MockHttpServletResponse();filter.doFilter(request,response,(in,out)->{});destroyed(request);destroyed(request);
        assertEquals(1,events.size());assertNull(MDC.get("crmCorrelationId"));
    }

    @Test void typedHeaderSettersMustNotDivergeFromTheEventIdentifier() throws Exception {
        var matches=new ArrayList<Boolean>();
        for(int variant=0;variant<4;variant++){
            events.clear();var request=new MockHttpServletRequest("GET","/");request.addHeader(CorrelationFilter.HEADER,ID);var response=new MockHttpServletResponse();final int selected=variant;
            filter.doFilter(request,response,(in,out)->{
                var guarded=(HttpServletResponse)out;
                switch(selected){case 0->guarded.setIntHeader(CorrelationFilter.HEADER,7);case 1->guarded.addIntHeader(CorrelationFilter.HEADER,7);
                    case 2->guarded.setDateHeader(CorrelationFilter.HEADER,0);default->guarded.addDateHeader(CorrelationFilter.HEADER,0);}
            });destroyed(request);
            matches.add(response.getHeaders(CorrelationFilter.HEADER).size()==1&&Objects.equals(events.getFirst().id(),response.getHeader(CorrelationFilter.HEADER)));
        }
        assertTrue(matches.stream().allMatch(Boolean::booleanValue),"typed response headers diverged from the recorded UUID");
    }

    @Test void asyncOriginalResponseCommitMustPreserveTheAlreadySentStatusOnError() throws Exception {
        var request=new MockHttpServletRequest("GET","/");request.setAsyncSupported(true);var response=new MockHttpServletResponse();
        filter.doFilter(request,response,(in,out)->request.startAsync(request,response));
        var context=(MockAsyncContext)request.getAsyncContext();response.setStatus(202);response.flushBuffer();assertTrue(response.isCommitted());
        var listener=context.getListeners().getFirst();listener.onError(new AsyncEvent(context,new IllegalStateException("synthetic-error")));listener.onComplete(new AsyncEvent(context));destroyed(request);
        assertEquals(1,events.size());assertTrue(events.getFirst().failed());
        assertEquals(response.getStatus(),events.getFirst().status(),"event changed status already committed through the original async response");
    }

    @Test void asyncOverloadsKeepCorrelationAndSuppliedWrapperBehavior() throws Exception {
        for(boolean explicit:new boolean[]{false,true}){
            events.clear();var request=new MockHttpServletRequest("GET","/");request.setAsyncSupported(true);request.addHeader(CorrelationFilter.HEADER,ID);
            var response=new MockHttpServletResponse();var touches=new AtomicInteger();
            filter.doFilter(request,response,(in,out)->{
                var observed=(HttpServletRequest)in;
                if(explicit){
                    var supplied=new HttpServletResponseWrapper((HttpServletResponse)out){
                        @Override public void setHeader(String name,String value){touches.incrementAndGet();super.setHeader(name,value);}
                    };
                    observed.startAsync(in,supplied);
                }else observed.startAsync();
            });
            var context=(MockAsyncContext)request.getAsyncContext();var asyncResponse=(HttpServletResponse)context.getResponse();
            asyncResponse.setIntHeader(CorrelationFilter.HEADER,7);asyncResponse.setHeader("X-QA-Wrapper","preserved");asyncResponse.setStatus(204);asyncResponse.flushBuffer();
            for(var listener:new ArrayList<>(context.getListeners()))listener.onComplete(new AsyncEvent(context));destroyed(request);
            assertEquals(ID,response.getHeader(CorrelationFilter.HEADER));assertEquals(1,response.getHeaders(CorrelationFilter.HEADER).size());
            assertEquals("preserved",response.getHeader("X-QA-Wrapper"));assertEquals(1,events.size());assertEquals(204,events.getFirst().status());
            if(explicit)assertTrue(touches.get()>0,"supplied response wrapper behavior was discarded");
        }
    }
}
