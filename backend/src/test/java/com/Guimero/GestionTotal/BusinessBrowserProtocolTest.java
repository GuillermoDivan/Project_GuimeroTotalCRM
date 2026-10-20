package com.Guimero.GestionTotal;

import org.junit.jupiter.api.Test;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real loopback framing controls only, no fixture admission, SQL or browser claimed. */
class BusinessBrowserProtocolTest {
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
        try(var listener=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"));var workers=Executors.newSingleThreadExecutor()) {
            listener.setSoTimeout(5000);
            var server=workers.submit(()->{try(var peer=listener.accept()){
                binding.authenticate(BusinessBrowserProtocol.read(peer.getInputStream(),peer),fields);
                BusinessBrowserProtocol.write(peer.getOutputStream(),Map.of("ok",true));return true;
            }catch(Exception failure){return false;}});
            try(var peer=new Socket("127.0.0.1",listener.getLocalPort())){
                BusinessBrowserProtocol.write(peer.getOutputStream(),valid);assertTrue(BusinessBrowserProtocol.read(peer.getInputStream(),peer).path("ok").asBoolean());
            }
            assertTrue(server.get(5,TimeUnit.SECONDS));workers.shutdown();assertTrue(workers.awaitTermination(5,TimeUnit.SECONDS));
        }
        assertThrows(IllegalStateException.class,()->BusinessBrowserProtocol.read(new ByteArrayInputStream(new byte[]{0,0,16,1}),null));
        assertThrows(Exception.class,()->BusinessBrowserProtocol.read(new ByteArrayInputStream(new byte[]{0,0,0,4,'{'}),null));
        var duplicate=new ByteArrayOutputStream();byte[] text="{\"nonce\":\"first\",\"nonce\":\"second\"}".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        new DataOutputStream(duplicate).writeInt(text.length);duplicate.write(text);assertThrows(Exception.class,()->BusinessBrowserProtocol.read(new ByteArrayInputStream(duplicate.toByteArray()),null));
        try(var listener=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"));var workers=Executors.newSingleThreadExecutor()){
            listener.setSoTimeout(5000);
            var server=workers.submit(()->{try(var peer=listener.accept()){BusinessBrowserProtocol.read(peer.getInputStream(),peer);return false;}catch(SocketTimeoutException expected){return true;}catch(Exception other){return false;}});
            try(var peer=new Socket("127.0.0.1",listener.getLocalPort())){peer.getOutputStream().write(new byte[]{0,0,0,4});peer.getOutputStream().flush();assertTrue(server.get(7,TimeUnit.SECONDS));}
            workers.shutdown();assertTrue(workers.awaitTermination(5,TimeUnit.SECONDS));
        }
    }
}
