package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.lang.reflect.Method;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.engine.support.descriptor.MethodSource;
import org.junit.platform.launcher.LauncherSession;
import org.junit.platform.launcher.LauncherSessionListener;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestIdentifier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Real loopback framing controls only, no fixture admission, SQL or browser claimed. */
class BusinessBrowserProtocolTest {
    private static int loopbackScenariosClosed,foreignFramesAccepted;
    private static boolean originalByteBomControlAccepted;
    @Test void privateFramesRejectForeignIdentityNonceOperationsLimitsAndPartialData() throws Exception {
        var binding=new BusinessBrowserProtocol.Binding("run","resource","operation","session","n".repeat(43));
        var fields=Set.of("run","resource","operation","session","nonce");
        var valid=new LinkedHashMap<String,Object>(Map.of("run","run","resource","resource","operation","operation","session","session","nonce","n".repeat(43)));
        var good=BusinessBrowserProtocol.JSON.valueToTree(valid);binding.authenticate(good,fields);
        for(String field:fields){var wrong=new LinkedHashMap<>(valid);wrong.put(field,"foreign");assertThrows(IllegalStateException.class,()->binding.authenticate(BusinessBrowserProtocol.JSON.valueToTree(wrong),fields));}
        var operation=new LinkedHashMap<>(valid);operation.put("op","assert-row");operation.put("caseId","B1");operation.put("alias","public");operation.put("assertion","pending");
        assertEquals("assert-row",binding.operation(BusinessBrowserProtocol.JSON.valueToTree(operation),"B1"));
        for(var wrong:List.of(Map.entry("op","issueJwt"),Map.entry("op","verifyUser"),Map.entry("op","sql"),Map.entry("caseId","B2"),Map.entry("alias","foreign"),Map.entry("assertion","SELECT *"))) {
            var request=new LinkedHashMap<>(operation);request.put(wrong.getKey(),wrong.getValue());assertThrows(IllegalStateException.class,()->binding.operation(BusinessBrowserProtocol.JSON.valueToTree(request),"B1"));
        }
        ServerSocket[] listeners={null,null};ExecutorService[] executors={null,null};Socket[] clients={null,null},accepted={null,null};
        try(var listener=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"));var workers=Executors.newSingleThreadExecutor()) {
            listeners[0]=listener;executors[0]=workers;
            listener.setSoTimeout(5000);
            var server=workers.submit(()->{try(var peer=listener.accept()){
                accepted[0]=peer;
                binding.authenticate(BusinessBrowserProtocol.read(peer.getInputStream(),peer),fields);
                BusinessBrowserProtocol.write(peer.getOutputStream(),Map.of("ok",true));return true;
            }catch(Exception failure){return false;}});
            try(var peer=new Socket("127.0.0.1",listener.getLocalPort())){
                clients[0]=peer;
                BusinessBrowserProtocol.write(peer.getOutputStream(),valid);assertTrue(BusinessBrowserProtocol.read(peer.getInputStream(),peer).path("ok").asBoolean());
            }
            assertTrue(server.get(5,TimeUnit.SECONDS));workers.shutdown();assertTrue(workers.awaitTermination(5,TimeUnit.SECONDS));
        }
        closed(listeners[0],executors[0],clients[0],accepted[0]);
        assertThrows(IllegalStateException.class,()->BusinessBrowserProtocol.read(new ByteArrayInputStream(new byte[]{0,0,16,1}),null));
        assertThrows(Exception.class,()->BusinessBrowserProtocol.read(new ByteArrayInputStream(new byte[]{0,0,0,4,'{'}),null));
        var duplicate=new ByteArrayOutputStream();byte[] text="{\"nonce\":\"first\",\"nonce\":\"second\"}".getBytes(StandardCharsets.UTF_8);
        new DataOutputStream(duplicate).writeInt(text.length);duplicate.write(text);assertThrows(Exception.class,()->BusinessBrowserProtocol.read(new ByteArrayInputStream(duplicate.toByteArray()),null));
        try(var listener=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"));var workers=Executors.newSingleThreadExecutor()){
            listeners[1]=listener;executors[1]=workers;
            listener.setSoTimeout(5000);
            var server=workers.submit(()->{try(var peer=listener.accept()){accepted[1]=peer;BusinessBrowserProtocol.read(peer.getInputStream(),peer);return false;}catch(SocketTimeoutException expected){return true;}catch(Exception other){return false;}});
            try(var peer=new Socket("127.0.0.1",listener.getLocalPort())){clients[1]=peer;peer.getOutputStream().write(new byte[]{0,0,0,4});peer.getOutputStream().flush();assertTrue(server.get(7,TimeUnit.SECONDS));}
            workers.shutdown();assertTrue(workers.awaitTermination(5,TimeUnit.SECONDS));
        }
        closed(listeners[1],executors[1],clients[1],accepted[1]);
    }
    private static void closed(ServerSocket listener,ExecutorService executor,Socket client,Socket accepted){
        check(listener!=null&&executor!=null&&client!=null&&accepted!=null&&listener.isClosed()&&client.isClosed()&&accepted.isClosed()&&executor.isShutdown()&&executor.isTerminated());loopbackScenariosClosed++;
    }
    private static void check(boolean value){if(!value)throw new AssertionError("BUSINESS_PROTOCOL_CONTROL_FAILED");}
    @FunctionalInterface private interface Work{void run()throws Exception;}
    private static boolean denied(Work work){try{work.run();return false;}catch(Exception expected){return true;}}
    private static byte[] raw(byte[] body)throws Exception{var out=new ByteArrayOutputStream();var data=new DataOutputStream(out);data.writeInt(body.length);data.write(body);return out.toByteArray();}
    private static byte[] join(byte[] first,byte[] second){var bytes=Arrays.copyOf(first,first.length+second.length);System.arraycopy(second,0,bytes,first.length,second.length);return bytes;}
    private static JsonNode read(byte[] bytes,int caller)throws Exception{
        var input=new ByteArrayInputStream(bytes);return switch(caller){case 0->BusinessBrowserProtocol.read(input,null);case 1->BusinessBrowserProtocol.readBuild(input,null,true,600_000_000_000L,()->0);case 2->BusinessBrowserProtocol.readPublic(input,null,false,false,600_000_000_000L,()->0);default->throw new AssertionError("CLOSED_CALLER");};
    }
    @Test void utf16AndUtf32CannotBeAutodetectedByAnyOriginalReaderEntry()throws Exception{
        var auth=new LinkedHashMap<String,Object>();auth.put("run","20261030070000000-11111111-1111-4111-8111-111111111111");auth.put("resource","22222222-2222-4222-8222-222222222222");auth.put("operation","33333333-3333-4333-8333-333333333333");auth.put("session","44444444-4444-4444-8444-444444444444");auth.put("nonce","n".repeat(43));
        var binding=new BusinessBrowserProtocol.Binding((String)auth.get("run"),(String)auth.get("resource"),(String)auth.get("operation"),(String)auth.get("session"),(String)auth.get("nonce"));binding.authenticate(BusinessBrowserProtocol.JSON.valueToTree(auth),auth.keySet());
        String text=BusinessBrowserProtocol.JSON.writeValueAsString(auth);String[] charsets={"UTF-16BE","UTF-16LE","UTF-32BE","UTF-32LE"};byte[][] boms={{(byte)0xfe,(byte)0xff},{(byte)0xff,(byte)0xfe},{0,0,(byte)0xfe,(byte)0xff},{(byte)0xff,(byte)0xfe,0,0}};
        for(int kind=0;kind<4;kind++)for(boolean bom:List.of(false,true))for(int caller=0;caller<3;caller++){
            byte[] body=text.getBytes(Charset.forName(charsets[kind]));if(bom)body=join(boms[kind],body);check(body.length<=4096);byte[] frame=raw(body);final int selected=caller;
            if(!denied(()->read(frame,selected))){foreignFramesAccepted++;if(bom)originalByteBomControlAccepted=true;}
        }
        check(foreignFramesAccepted==0);
    }
    @Test void singleUtf8BomUnicodeEscapesAndCanonicalDistinctionsStayExact()throws Exception{
        String composed="é",decomposed="e\u0301",text="ñ 😀 quote\"slash\\tab\tcontrol\u001f";var value=Map.of("composed",composed,"decomposed",decomposed,"text",text,"marker","inside\ufeffvalue");
        byte[] body=BusinessBrowserProtocol.JSON.writeValueAsBytes(value),bom={(byte)0xef,(byte)0xbb,(byte)0xbf};
        for(int caller=0;caller<3;caller++)for(boolean mark:List.of(false,true)){
            var node=read(raw(mark?join(bom,body):body),caller);check(node.path("composed").textValue().equals(composed)&&node.path("decomposed").textValue().equals(decomposed)&&!node.path("composed").textValue().equals(node.path("decomposed").textValue())&&node.path("text").textValue().equals(text)&&node.path("marker").textValue().equals("inside\ufeffvalue"));
        }
        for(int caller=0;caller<3;caller++){
            final int selected=caller;
            for(byte[] invalid:List.of(join(join(bom,bom),body),join(new byte[]{' '},join(bom,body)),join(body,bom))){
                check(denied(()->read(raw(invalid),selected)));
            }
        }
    }
    @Test void malformedOverlongSurrogateTruncatedUtf8AndMisencodedBomAreNeverReplaced()throws Exception{
        byte[] before="{\"x\":\"".getBytes(StandardCharsets.UTF_8),after="\"}".getBytes(StandardCharsets.UTF_8);
        for(byte[] invalid:List.of(new byte[]{(byte)0xc3,0x28},new byte[]{(byte)0xc0,(byte)0xaf},new byte[]{(byte)0xed,(byte)0xa0,(byte)0x80},new byte[]{(byte)0xf0,(byte)0x9f,(byte)0x98},new byte[]{(byte)0xef,(byte)0xbb,0},new byte[]{(byte)0xef}))for(int caller=0;caller<3;caller++){
            final int selected=caller;byte[] frame=raw(join(join(before,invalid),after));check(denied(()->read(frame,selected)));
        }
    }
    @Test void onlyPhysicalMinusOneIsEofWhileLengthsDuplicatesAndTrailingTokensRemainStrict()throws Exception{
        for(int caller=0;caller<3;caller++){
            final int selected=caller;check(read(new byte[0],caller)==null);
            for(String text:List.of("null","\"\""," \t\n")){try{var node=read(raw(text.getBytes(StandardCharsets.UTF_8)),caller);check(node!=null);}catch(Exception allowedDenial){}}
            byte[] valid=("{\"x\":\""+"a".repeat(4088)+"\"}").getBytes(StandardCharsets.UTF_8);check(valid.length==4096&&read(raw(valid),caller).path("x").textValue().length()==4088);
            for(byte[] bad:List.of(new byte[]{0,0,0,0},new byte[]{0,0,16,1},new byte[]{0,0,0,4,'{'},raw("{\"x\":1,\"x\":2}".getBytes(StandardCharsets.UTF_8)),raw("{} {}".getBytes(StandardCharsets.UTF_8))))check(denied(()->read(bad,selected)));
        }
    }
    private static final List<String> METHODS=List.of("privateFramesRejectForeignIdentityNonceOperationsLimitsAndPartialData","utf16AndUtf32CannotBeAutodetectedByAnyOriginalReaderEntry",
        "singleUtf8BomUnicodeEscapesAndCanonicalDistinctionsStayExact","malformedOverlongSurrogateTruncatedUtf8AndMisencodedBomAreNeverReplaced","onlyPhysicalMinusOneIsEofWhileLengthsDuplicatesAndTrailingTokensRemainStrict");
    /** Existing closed JUnit boundary; known method identities and physical OWN loopback closure only. */
    public static void main(String[] args){
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false,identities=false,privateCode=false;
        var results=new LinkedHashMap<String,String>();var seen=new HashSet<String>();boolean[] unique={true};
        try{capture.installSystemStreams();check(args.length==0);var own=BusinessBrowserProtocolTest.class.getProtectionDomain().getCodeSource().getLocation();privateCode=own.equals(BusinessBrowserProtocol.class.getProtectionDomain().getCodeSource().getLocation());check(privateCode);
            var actual=Arrays.stream(BusinessBrowserProtocolTest.class.getDeclaredMethods()).filter(m->m.isAnnotationPresent(Test.class)).map(Method::getName).toList();check(actual.size()==METHODS.size()&&Set.copyOf(actual).equals(Set.copyOf(METHODS)));
            var tracker=new LauncherSessionListener(){public void launcherSessionOpened(LauncherSession session){session.getLauncher().registerTestExecutionListeners(new TestExecutionListener(){
                public void executionFinished(TestIdentifier id,TestExecutionResult result){if(!id.isTest())return;
                    if(!(id.getSource().orElse(null) instanceof MethodSource source)||!source.getClassName().equals(BusinessBrowserProtocolTest.class.getName())||!METHODS.contains(source.getMethodName())||!seen.add(source.getMethodName())){unique[0]=false;return;}
                    results.put(source.getMethodName(),result.getStatus()==TestExecutionResult.Status.SUCCESSFUL?"PASS":"FAIL");}
            });}};
            outcome=PrivacyTestLauncher.execute(BusinessBrowserProtocolTest.class,METHODS,tracker);identities=outcome.complete()&&unique[0]&&seen.equals(Set.copyOf(METHODS))&&results.size()==METHODS.size();
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=privateCode&&identities&&safe&&!outcome.rejected()&&!outcome.secondaryFailure()&&loopbackScenariosClosed==2;
        for(String name:METHODS)output.println("BUSINESS_PROTOCOL_CASE name="+name+" status="+results.getOrDefault(name,"MISSING"));
        output.println("BUSINESS_PROTOCOL_WIRE foreignFramesAccepted="+foreignFramesAccepted+" originalByteBomControlAccepted="+originalByteBomControlAccepted+" loopbackScenariosClosed="+loopbackScenariosClosed);
        output.println("BUSINESS_PROTOCOL_PURE tests="+outcome.tests()+" expected="+METHODS.size()+" failed="+outcome.failed()+" skipped="+outcome.skipped()+" complete="+outcome.complete()+" captureSafe="+safe+" privateCode="+privateCode+" identities="+identities+" passed="+passed);if(!passed)System.exit(1);
    }
}
