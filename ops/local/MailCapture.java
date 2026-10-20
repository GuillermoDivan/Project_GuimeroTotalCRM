import com.sun.net.httpserver.HttpServer;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** Version1: local SMTP capture, at most eight messages of64KiB in RAM, no provider or payload logs. */
public final class MailCapture {
    private static final Map<Integer,byte[]> messages=new LinkedHashMap<>();
    private static int serial;
    public static void main(String[] args) throws Exception {
        if(args.length!=0 || Runtime.version().feature()!=21)throw new IllegalArgumentException("LOCAL_MAIL_RUNTIME");
        var closed=new AtomicBoolean();var sockets=ConcurrentHashMap.<Socket>newKeySet();var slots=new Semaphore(4);
        var workers=Executors.newVirtualThreadPerTaskExecutor();
        var smtp=new ServerSocket(1025,8,InetAddress.getByName("0.0.0.0"));
        var http=HttpServer.create(new InetSocketAddress("0.0.0.0",8025),8);
        http.setExecutor(workers);
        var acceptor=Thread.ofVirtual().name("local-mail-smtp").unstarted(()->{
            while(!closed.get())try {
                var socket=smtp.accept();sockets.add(socket);
                if(!slots.tryAcquire()){socket.close();sockets.remove(socket);continue;}
                workers.submit(()->{try(socket){socket.setSoTimeout(5000);serve(socket);}catch(Exception ignored){}
                    finally{sockets.remove(socket);slots.release();}});
            }catch(IOException failure){if(!closed.get())closed.set(true);}
        });
        http.createContext("/",exchange->{
            byte[] body;int status=200;String route=exchange.getRequestURI().getPath();
            try {
                if(!exchange.getRequestMethod().equals("GET")){status=405;body="GET only".getBytes(StandardCharsets.UTF_8);}
                else if(route.equals("/health")){boolean ready=!closed.get()&&acceptor.isAlive()&&!smtp.isClosed();status=ready?200:503;body=(ready?"UP":"DOWN").getBytes(StandardCharsets.UTF_8);}
                else if(route.matches("/messages/[0-9]{1,9}")){synchronized(messages){body=messages.get(Integer.parseInt(route.substring(10)));}if(body==null){status=404;body="Not found".getBytes(StandardCharsets.UTF_8);}}
                else if(route.equals("/")){synchronized(messages){body=("LOCAL private RAM mailbox / Buzón LOCAL privado en RAM\n"+String.join("\n",messages.keySet().stream().map(id->"/messages/"+id).toList())+"\n").getBytes(StandardCharsets.UTF_8);}}
                else {status=404;body="Not found".getBytes(StandardCharsets.UTF_8);}
                exchange.getResponseHeaders().set("Content-Type","text/plain; charset=utf-8");exchange.getResponseHeaders().set("X-Content-Type-Options","nosniff");exchange.getResponseHeaders().set("Cache-Control","no-store");
                exchange.sendResponseHeaders(status,body.length);exchange.getResponseBody().write(body);
            }finally{exchange.close();}
        });
        Runtime.getRuntime().addShutdownHook(new Thread(()->{closed.set(true);try{smtp.close();}catch(IOException ignored){}http.stop(0);for(var socket:sockets)try{socket.close();}catch(IOException ignored){}workers.shutdown();synchronized(messages){messages.clear();}},"local-mail-close"));
        acceptor.start();http.start();Thread.currentThread().join();
    }
    private static String line(InputStream input,int max) throws IOException {
        var bytes=new ByteArrayOutputStream();int value;
        while((value=input.read())!=-1){if(value=='\n')return bytes.toString(StandardCharsets.UTF_8).replaceFirst("\\r$","");if(bytes.size()>=max)throw new IOException("SMTP_LIMIT");bytes.write(value);}
        if(bytes.size()>0)throw new EOFException();return null;
    }
    private static void reply(OutputStream output,String text)throws IOException{output.write((text+"\r\n").getBytes(StandardCharsets.US_ASCII));output.flush();}
    private static void serve(Socket socket)throws IOException {
        var input=socket.getInputStream();var output=socket.getOutputStream();reply(output,"220 local RAM capture");
        for(int commands=0;commands<64;commands++){
            String text=line(input,1024);if(text==null)return;
            if(text.equalsIgnoreCase("QUIT")){reply(output,"221 bye");return;}
            if(text.equalsIgnoreCase("DATA")){
                reply(output,"354 send data");var message=new ByteArrayOutputStream();boolean complete=false;
                for(;;){String data=line(input,65536);if(data==null)return;if(data.equals(".")){complete=true;break;}if(data.startsWith(".."))data=data.substring(1);byte[] bytes=(data+"\r\n").getBytes(StandardCharsets.UTF_8);if(message.size()+bytes.length>65536){reply(output,"552 message too large");return;}message.writeBytes(bytes);}
                synchronized(messages){if(complete&&messages.size()<8){messages.put(++serial,decode(message.toByteArray()));reply(output,"250 captured");}else reply(output,"451 local RAM mailbox full");}
            }else reply(output,"250 ok");
        }
    }
    private static byte[] decode(byte[] mime) {
        String text=new String(mime,StandardCharsets.UTF_8);int split=text.indexOf("\r\n\r\n");if(split<0)return mime;
        String headers=text.substring(0,split),body=text.substring(split+4);
        try {
            if(headers.toLowerCase(Locale.ROOT).contains("content-transfer-encoding: base64"))body=new String(Base64.getMimeDecoder().decode(body),StandardCharsets.UTF_8);
            else if(headers.toLowerCase(Locale.ROOT).contains("content-transfer-encoding: quoted-printable")){
                String raw=body.replace("=\r\n","");var decoded=new ByteArrayOutputStream();
                for(int i=0;i<raw.length();i++){if(raw.charAt(i)=='='&&i+2<raw.length()){int a=Character.digit(raw.charAt(i+1),16),b=Character.digit(raw.charAt(i+2),16);if(a>=0&&b>=0){decoded.write((a<<4)|b);i+=2;continue;}}decoded.writeBytes(String.valueOf(raw.charAt(i)).getBytes(StandardCharsets.UTF_8));}
                body=decoded.toString(StandardCharsets.UTF_8);
            }
            return (headers+"\r\n\r\n"+body).getBytes(StandardCharsets.UTF_8);
        }catch(IllegalArgumentException failure){return mime;}
    }
}
