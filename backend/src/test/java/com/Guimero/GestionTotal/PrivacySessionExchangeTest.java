package com.Guimero.GestionTotal;

import java.lang.reflect.Method;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.engine.support.descriptor.MethodSource;
import org.junit.platform.launcher.LauncherSession;
import org.junit.platform.launcher.LauncherSessionListener;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestIdentifier;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.JSON;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.write;

/** Exchange/reader/Bridge/Oracle/registry genuine; streams/socket/activity/Clock/claims/HTTP/SQL/SMTP explicit FAKE. */
class PrivacySessionExchangeTest {
    private static final long BUDGET=600_000_000_000L;
    private static final String EMAIL="exchange@example.invalid",GOOD="Exchange-good-password!",BAD="Exchange-negative-password!",VERIFY="v".repeat(48);
    private static final String USER="b".repeat(32),TOKEN="c".repeat(32),A1="exchange-original-access-one",R1="exchange-original-refresh-one",A2="exchange-original-access-two",R2="exchange-original-refresh-two";
    private static final List<String> ACTIONS=List.of("inputs-complete","advance-access-expiry","old-refresh-rejected-unchanged","logout-refresh-rejected-unchanged");
    private static void need(boolean value){if(!value)throw new AssertionError("SESSION_EXCHANGE_CONTROL_FAILED");}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    private static void reject(Work work)throws Exception{boolean denied=false;try{work.run();}catch(IllegalStateException e){denied="PRIVACY_SESSION_READ_REJECTED".equals(e.getMessage())&&e.getCause()==null&&e.getSuppressed().length==0;}need(denied);}
    private static String uuid(String h){return h.substring(0,8)+"-"+h.substring(8,12)+"-"+h.substring(12,16)+"-"+h.substring(16,20)+"-"+h.substring(20);}
    private static List<String> row(String... v){return new ArrayList<>(Arrays.asList(v));}
    private static byte[] frame(Object value)throws Exception{var out=new ByteArrayOutputStream();write(out,value);return out.toByteArray();}
    private static byte[] raw(byte[] body)throws Exception{var out=new ByteArrayOutputStream();var d=new DataOutputStream(out);d.writeInt(body.length);d.write(body);return out.toByteArray();}
    private static byte[] raw(String body)throws Exception{return raw(body.getBytes(StandardCharsets.UTF_8));}
    private static final class Data implements PrivacySessionOracle.Data {
        Instant instant=Instant.parse("2026-10-30T12:00:00Z");int calls,advances;final List<String> aux=new ArrayList<>();
        final Clock clock=new Clock(){public ZoneId getZone(){return ZoneOffset.UTC;}public Clock withZone(ZoneId z){return this;}public Instant instant(){return instant;}};
        final Map<String,Map<String,List<String>>> graph=new LinkedHashMap<>();
        final LoopbackSmtpFixture.Attempt attempt=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,"To: exchange@example.invalid\n\nprivate-exchange-MIME");
        Data(){for(String t:List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto"))graph.put(t,new LinkedHashMap<>());
            graph.get("usuarios").put(USER,row("1","1","2026-10-30 10:00:00","2026-10-30 11:00:00",USER,EMAIL,"User","Fixture","user","private-password-hash","USER"));
            graph.get("email_verification_tokens").put(TOKEN,row("2026-10-30 10:01:00","2026-10-30 10:00:00","2026-10-31 10:00:00",TOKEN,USER,"private-token-hash"));}
        public void active(){}public String userState(){calls++;return "USER:1:1";}public String userId(){calls++;return USER;}public String tokenId(){calls++;return TOKEN;}
        public String tokenCount(boolean consumed){calls++;return consumed?"1":"0";}public void verificationConsumed(String value){calls++;need(value.equals(VERIFY));}
        public Map<String,Map<String,List<String>>> graph(){calls++;return graph;}public LoopbackSmtpFixture.Observation mailObservation(){calls++;return new LoopbackSmtpFixture.Observation(1,attempt,attempt,0,false,false,false,false);}
        public void noPendingMail(){calls++;}public Clock clock(){calls++;return clock;}public Clock tokenClock(){calls++;return clock;}
        public long accessTtlMillis(){calls++;return PrivacySessionOracle.ACCESS_TTL;}public long refreshTtlMillis(){calls++;return PrivacySessionOracle.REFRESH_TTL;}
        private PrivacySessionOracle.Token token(boolean second,boolean refresh){var issued=Instant.parse("2026-10-30T12:00:00Z").plusSeconds(second?7261:0);return new PrivacySessionOracle.Token(uuid((second?(refresh?"4":"3"):(refresh?"2":"1")).repeat(32)),EMAIL,uuid(USER),"USER","2026-10-30T11:00",refresh?"refresh":"access",issued,issued.plusMillis(refresh?PrivacySessionOracle.REFRESH_TTL:PrivacySessionOracle.ACCESS_TTL));}
        public PrivacySessionOracle.Token access(String value){calls++;if(!Set.of(A1,A2).contains(value))throw new IllegalStateException("PRIVATE_BAD_JWT_"+value);return token(value.equals(A2),false);}
        public PrivacySessionOracle.Token refresh(String value){calls++;if(!Set.of(R1,R2).contains(value))throw new IllegalStateException("PRIVATE_BAD_JWT_"+value);return token(value.equals(R2),true);}
        public void expiredAccess(String value){calls++;need(value.equals(A1));}public void advanceAccessExpiry(){calls++;advances++;instant=instant.plusSeconds(7261);}
        public PrivacySessionOracle.Rejection rejectRefresh(String value){calls++;aux.add(value);return new PrivacySessionOracle.Rejection(401,JSON.valueToTree(Map.of("status",401,"code","AUTHENTICATION_FAILED","message","Autenticación inválida","errors",Map.of())));}
    }
    private static final class Input extends InputStream {
        byte[] bytes;int pos,single,bulk,closes,maxChunk=Integer.MAX_VALUE;Integer forcedSingle,forcedBulk;Runnable before=()->{},after=()->{};
        Input(byte[] bytes){this.bytes=bytes;}
        void remaining(byte[] tail){bytes=Arrays.copyOf(bytes,pos+tail.length);System.arraycopy(tail,0,bytes,pos,tail.length);}
        public int read(){single++;before.run();int value=forcedSingle!=null?forcedSingle:pos==bytes.length?-1:bytes[pos++]&255;after.run();return value;}
        public int read(byte[] b,int off,int len){bulk++;before.run();int n;if(forcedBulk!=null)n=forcedBulk;else if(len==0)n=0;else if(pos==bytes.length)n=-1;else{n=Math.min(Math.min(len,maxChunk),bytes.length-pos);System.arraycopy(bytes,pos,b,off,n);pos+=n;}after.run();return n;}
        public void close(){closes++;}
    }
    private static final class Output extends OutputStream {
        final ByteArrayOutputStream bytes=new ByteArrayOutputStream();int writes,flushes,closes,failAt=-1;boolean failFlush;Work before=()->{};Runnable afterWrite=()->{},afterFlush=()->{};
        public void write(int b)throws IOException{writes++;try{before.run();}catch(Exception e){throw new IOException("PRIVATE_OUTPUT_"+VERIFY);}if(writes==failAt)throw new IOException(VERIFY);bytes.write(b);afterWrite.run();}
        public void flush()throws IOException{flushes++;if(failFlush)throw new IOException(VERIFY);afterFlush.run();}public void close(){closes++;}
    }
    private static final class FakeSocket extends Socket {
        final List<Integer> timeouts=new ArrayList<>();Runnable after=()->{};int closes;
        public void setSoTimeout(int value){timeouts.add(value);after.run();}public void close(){closes++;}
    }
    private static final class Session {
        final Data data=new Data();final PrivacyCanaries registry=new PrivacyCanaries();final PrivacySessionOracle oracle=new PrivacySessionOracle(data,EMAIL,VERIFY);
        final Binding binding=new Binding("20261030060000000-11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222","33333333-3333-4333-8333-333333333333","44444444-4444-4444-8444-444444444444","Q".repeat(43));
        long nanos,deadline;volatile boolean bridgeAlive=true,outerAlive=true;Runnable onActivity=()->{},onClock=()->{};int activities,clocks,acked;
        final PrivacySessionBridge bridge;final PrivacySessionExchange exchange;final Input input;final Output output=new Output();final FakeSocket socket=new FakeSocket();
        Session()throws Exception{this(0);}
        Session(long now)throws Exception{nanos=now;deadline=now+BUDGET;bridge=new PrivacySessionBridge(binding,registry,Map.of("email",EMAIL,"password",GOOD),BAD,VERIFY,"http://127.0.0.1:45677","http://127.0.0.1:45678",oracle,this::inner,()->nanos,deadline);
            exchange=new PrivacySessionExchange(bridge,deadline,this::clock,this::active);var bytes=new ByteArrayOutputStream();bytes.write(frame(base()));for(int i=0;i<13;i++)bytes.write(frame(value(i)));input=new Input(bytes.toByteArray());}
        void inner(){if(!bridgeAlive)throw new IllegalStateException("PRIVATE_STOP_"+VERIFY);}
        void active(){activities++;onActivity.run();inner();if(!outerAlive)throw new IllegalStateException("PRIVATE_OUTER_"+VERIFY);}
        long clock(){clocks++;onClock.run();return nanos;}
        Map<String,Object> base(){return new LinkedHashMap<>(Map.of("run",binding.run(),"resource",binding.resource(),"operation",binding.operation(),"session",binding.session(),"nonce",binding.nonce()));}
        Map<String,Object> reg(int seq,String kind,String value,String phase){var m=base();m.putAll(Map.of("op","register-known","caseId","SESSION","seq",seq,"phase",phase,"kind",kind,"value",value));return m;}
        Map<String,Object> action(int seq){var m=base();m.putAll(Map.of("op","session","caseId","SESSION","source","USER","seq",seq,"action",ACTIONS.get(seq-1)));return m;}
        String body()throws Exception{var m=new LinkedHashMap<String,Object>();m.put("email",EMAIL);m.put("password",BAD);return JSON.writeValueAsString(m);}
        Object value(int index)throws Exception{return switch(index){case 0->reg(1,"EMAIL",EMAIL,"INPUTS");case 1->reg(2,"PASSWORD",GOOD,"INPUTS");case 2->reg(3,"PASSWORD",BAD,"INPUTS");case 3->reg(4,"BODY",body(),"INPUTS");case 4->action(1);
            case 5->reg(5,"VERIFICATION",VERIFY,"TOKENS");case 6->reg(6,"ACCESS",A1,"TOKENS");case 7->reg(7,"REFRESH",R1,"TOKENS");case 8->action(2);case 9->reg(8,"ACCESS",A2,"TOKENS");case 10->reg(9,"REFRESH",R2,"TOKENS");case 11->action(3);case 12->action(4);default->throw new AssertionError("CLOSED_INDEX");};}
        JsonNode readAuth(){return exchange.readAuth(input,socket);}void auth(){exchange.authenticateAndWrite(readAuth(),output);}
        JsonNode read(){return exchange.readNext(input,socket);}void send(){exchange.dispatchAndWrite(read(),output);acked++;}
        void prefix(int n){auth();for(int i=0;i<n;i++)send();}
        boolean finish(){return exchange.expectedEof(read());}
    }
    private static void sticky(Session s,Work work)throws Exception{reject(work);int reads=s.input.single+s.input.bulk,writes=s.output.writes,calls=s.data.calls,activities=s.activities;
        reject(s::read);reject(()->s.exchange.expectedEof(null));need(reads==s.input.single+s.input.bulk&&writes==s.output.writes&&calls==s.data.calls&&activities==s.activities&&s.input.closes==0&&s.output.closes==0&&s.socket.closes==0);}
    private static void swallowed(Session s){boolean denied=false;try{s.exchange.expectedEof(null);}catch(IllegalStateException e){denied="PRIVACY_SESSION_READ_REJECTED".equals(e.getMessage());}need(denied);}
    @Test void constructorIsFixedFourArgumentSeamWithNoCountAndNoResourceAuthority()throws Exception{
        var s=new Session();for(long left:new long[]{0,-1,BUDGET+1})reject(()->new PrivacySessionExchange(s.bridge,left,()->0,()->{}));
        reject(()->new PrivacySessionExchange(null,BUDGET,()->0,()->{}));reject(()->new PrivacySessionExchange(s.bridge,BUDGET,null,()->{}));need(PrivacySessionExchange.class.getDeclaredConstructors()[0].getParameterCount()==4);
    }
    @Test void nominalOriginalAuthThirteenAckedFramesAndOriginalNullEofCompleteLocallyWithoutClosingBorrowedRefs()throws Exception{
        var s=new Session();s.prefix(13);need(s.acked==13&&s.output.flushes==14&&s.data.advances==1&&s.data.aux.equals(List.of(R1,R2))&&s.finish());need(s.input.closes+s.output.closes+s.socket.closes==0);
    }
    @Test void firstReadRequiresActualAuthFlushNotReadOrJsonClaim()throws Exception{
        var s=new Session();sticky(s,s::read);var r=new Session();r.readAuth();sticky(r,r::read);
        var c=new Session();var auth=c.base();auth.put("authFlushed",true);c.input.remaining(frame(auth));var n=c.readAuth();sticky(c,()->c.exchange.authenticateAndWrite(n,c.output));
    }
    @Test void originalAuthAndFrameNodeIdentityCannotBeReplacedByEqualCopies()throws Exception{
        var s=new Session();var n=s.readAuth();sticky(s,()->s.exchange.authenticateAndWrite(n.deepCopy(),s.output));
        var r=new Session();r.prefix(0);var node=r.read();sticky(r,()->r.exchange.dispatchAndWrite(node.deepCopy(),r.output));need(r.acked==0);
    }
    @Test void onlyOnePendingReadAndOneAckCanAdvanceEachTurn()throws Exception{
        var s=new Session();s.auth();s.read();sticky(s,s::read);var r=new Session();r.prefix(0);var n=r.read();r.exchange.dispatchAndWrite(n,r.output);sticky(r,()->r.exchange.dispatchAndWrite(n,r.output));
    }
    @Test void originalInputSocketAndOutputLifetimesCannotBeSwappedForAliases()throws Exception{
        var s=new Session();s.auth();sticky(s,()->s.exchange.readNext(new ByteArrayInputStream(new byte[0]),s.socket));
        var r=new Session();r.auth();sticky(r,()->r.exchange.readNext(r.input,new FakeSocket()));
        var c=new Session();c.auth();var n=c.read();sticky(c,()->c.exchange.dispatchAndWrite(n,new ByteArrayOutputStream()));
    }
    @Test void existingAuthPartialFirstRemainingAndIdleTimeoutSemanticsAreRetained()throws Exception{
        var s=new Session();s.auth();need(s.socket.timeouts.getFirst()==5000);s.socket.timeouts.clear();s.nanos=50_000_000_000L;s.send();need(s.socket.timeouts.getFirst()==550000);
        s.socket.timeouts.clear();s.nanos=100_000_000_000L;s.read();need(s.socket.timeouts.getFirst()==180000);
        var auth=new Session();auth.input.after=()->auth.nanos=6_000_000_000L;sticky(auth,auth::readAuth);
        var partial=new Session();partial.auth();partial.input.maxChunk=1;partial.input.after=()->partial.nanos+=2_000_000_000L;sticky(partial,partial::read);
    }
    @Test void frameProgressCannotRenewAbsoluteBuildOrPartialDeadlineIncludingNanoTimeWrap()throws Exception{
        var s=new Session();s.auth();s.socket.timeouts.clear();boolean[] once={false};s.input.after=()->{if(!once[0]){once[0]=true;s.nanos=590_000_000_000L;}};s.send();need(s.socket.timeouts.getFirst()==600000&&s.socket.timeouts.stream().skip(1).allMatch(n->n<=5000));
        s.socket.timeouts.clear();s.nanos=599_000_000_000L;s.read();need(s.socket.timeouts.getFirst()==1000);
        for(long now:new long[]{-500,Long.MAX_VALUE-100}){var r=new Session(now);r.prefix(13);need(r.finish());}
    }
    @Test void strictOriginalReaderRejectsZeroOversizeTruncationDuplicatesAndTrailingTokens()throws Exception{
        for(byte[] bytes:List.of(new byte[]{0,0,0,0},new byte[]{0,0,16,1},new byte[]{0,0,0,5,'{'},raw("{\"x\":1,\"x\":2}"),raw("{} {}"))){var s=new Session();s.auth();s.input.remaining(bytes);sticky(s,s::read);need(s.data.calls==0&&s.acked==0);}
    }
    @Test void malformedUtf8OrJsonNeverReturnsAFrameOrCallsBridge()throws Exception{
        for(byte[] bytes:List.of(raw(new byte[]{'{','"','x','"',':','"',(byte)0xc3,0x28,'"','}'}),raw("{broken"))){var s=new Session();s.auth();s.input.remaining(bytes);sticky(s,s::read);need(s.data.calls==0);}
    }
    @Test void earlyEofAndFourteenthFrameCannotBeReportedAsOriginalExpectedEof()throws Exception{
        for(int n:List.of(0,4,8,12)){var s=new Session();s.prefix(n);s.input.remaining(new byte[0]);sticky(s,s::read);}
        var extra=new Session();extra.prefix(13);extra.input.remaining(frame(extra.action(4)));sticky(extra,extra::read);
        var fabricated=new Session();fabricated.prefix(13);sticky(fabricated,()->fabricated.exchange.expectedEof(null));
    }
    @Test void inputContractRejectsInvalidNegativeOrZeroBulkButAcceptsZeroHeaderByteAndFinalMinusOne()throws Exception{
        var s=new Session();s.input.forcedSingle=-2;sticky(s,s::readAuth);need(s.input.single==1);
        var r=new Session();r.auth();int bulk=r.input.bulk;r.input.forcedBulk=0;sticky(r,r::read);need(r.input.bulk==bulk+1); // One invalid positive-length body read, no retry loop.
        var valid=new Session();valid.prefix(13);need(valid.finish());
    }
    @Test void stopOrExpiryBeforeReadMakesNoTimeoutReadOrDispatchEffect()throws Exception{
        for(boolean expiry:List.of(false,true)){var s=new Session();s.auth();int reads=s.input.single+s.input.bulk,timeouts=s.socket.timeouts.size();if(expiry)s.nanos=s.deadline;else s.outerAlive=false;
            sticky(s,s::read);need(reads==s.input.single+s.input.bulk&&timeouts==s.socket.timeouts.size()&&s.data.calls==0);}
    }
    @Test void stopAfterOriginalHeaderOrBodyIoPreventsFollowingReadsAndAck()throws Exception{
        for(boolean header:List.of(false,true)){var s=new Session();s.auth();int writes=s.output.writes,bulk=s.input.bulk;boolean[] triggered={false};s.input.after=()->{if(!triggered[0]&&(header||s.input.bulk>bulk)){triggered[0]=true;s.outerAlive=false;}};
            sticky(s,s::read);need(triggered[0]&&s.output.writes==writes&&s.data.calls==0);}
    }
    @Test void swallowedTimeoutCallbackReentryCannotReviveTheNextInputRead()throws Exception{
        var s=new Session();s.auth();int before=s.input.single+s.input.bulk;s.socket.after=()->swallowed(s);sticky(s,s::read);need(before==s.input.single+s.input.bulk);
    }
    @Test void swallowedActivityOrClockReentryRejectsBeforeStreamAndDoesNotDisarmOuterBusy()throws Exception{
        for(boolean fromClock:List.of(false,true)){var s=new Session();s.auth();int reads=s.input.single+s.input.bulk;if(fromClock)s.onClock=()->swallowed(s);else s.onActivity=()->swallowed(s);sticky(s,s::read);need(reads==s.input.single+s.input.bulk);}
    }
    @Test void failedPartialAuthAckNeverGrantsFirstBuildReadAndCannotBeRetried()throws Exception{
        var s=new Session();var n=s.readAuth();s.output.failAt=2;sticky(s,()->s.exchange.authenticateAndWrite(n,s.output));need(s.output.bytes.size()==1&&s.output.flushes==0);
    }
    @Test void partialFrameAckOrFlushFailureCannotPromoteDispatchCountOrAcceptReplay()throws Exception{
        for(boolean flush:List.of(false,true)){var s=new Session();s.auth();var n=s.read();if(flush)s.output.failFlush=true;else s.output.failAt=s.output.writes+2;sticky(s,()->s.exchange.dispatchAndWrite(n,s.output));need(s.acked==0);}
    }
    @Test void stopDuringFinalAckFlushOrItsPostGateCannotGrantEof()throws Exception{
        for(boolean during:List.of(false,true)){var s=new Session();s.prefix(12);var n=s.read();boolean[] flushed={false};s.output.afterFlush=()->{flushed[0]=true;if(during)s.outerAlive=false;};
            s.onActivity=()->{if(flushed[0])s.outerAlive=false;};sticky(s,()->s.exchange.dispatchAndWrite(n,s.output));need(flushed[0]&&s.acked==12);}
    }
    @Test void allFourteenOriginalAckFramesWereActuallyWrittenBeforeEofRead()throws Exception{
        var s=new Session();s.prefix(13);var bytes=new DataInputStream(new ByteArrayInputStream(s.output.bytes.toByteArray()));int count=0;
        while(bytes.available()>0){int n=bytes.readInt();need(n>0&&n<=4096&&JSON.readTree(bytes.readNBytes(n)).path("ok").asBoolean());count++;}
        need(count==14&&s.output.flushes==14&&s.finish());
    }
    @Test void finalEofReadAndPostBridgeReturnGatesCanStillDenyLocalCompletion()throws Exception{
        var read=new Session();read.prefix(13);read.input.after=()->read.outerAlive=false;sticky(read,read::read);
        var post=new Session();post.prefix(13);var eof=post.read();int[] checks={0};post.onActivity=()->{if(++checks[0]==3)post.outerAlive=false;};sticky(post,()->post.exchange.expectedEof(eof));
        var replay=new Session();replay.prefix(13);need(replay.finish());reject(replay::read);reject(()->replay.exchange.expectedEof(null));
    }
    private static void waitFor(CountDownLatch latch)throws IOException{try{if(!latch.await(5,TimeUnit.SECONDS))throw new IOException("FAKE_WAIT_TIMEOUT");}catch(InterruptedException e){Thread.currentThread().interrupt();throw new IOException("FAKE_INTERRUPTED");}}
    @Test void pendingOriginalInputIsNotAbandonedByStopAndSettlesBeforeRejection()throws Exception{
        var s=new Session();s.auth();var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var done=new CountDownLatch(1);boolean[] denied={false};
        s.input.before=()->{entered.countDown();try{waitFor(release);}catch(IOException e){throw new IllegalStateException("FAKE_WAIT");}};
        Thread t=new Thread(()->{try{s.read();}catch(IllegalStateException e){denied[0]="PRIVACY_SESSION_READ_REJECTED".equals(e.getMessage());}finally{done.countDown();}},"session-exchange-fake-input");
        t.start();try{need(entered.await(5,TimeUnit.SECONDS));s.outerAlive=false;need(done.getCount()==1);release.countDown();t.join(5000);need(!t.isAlive()&&denied[0]&&done.getCount()==0);}finally{release.countDown();t.join(5000);need(!t.isAlive());}
    }
    @Test void pendingOriginalOutputIsRetainedUntilSettlementAndNoFollowingReadStarts()throws Exception{
        var s=new Session();var node=s.readAuth();var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var done=new CountDownLatch(1);boolean[] denied={false};
        s.output.before=()->{entered.countDown();waitFor(release);};Thread t=new Thread(()->{try{s.exchange.authenticateAndWrite(node,s.output);}catch(IllegalStateException e){denied[0]="PRIVACY_SESSION_READ_REJECTED".equals(e.getMessage());}finally{done.countDown();}},"session-exchange-fake-output");
        t.start();try{need(entered.await(5,TimeUnit.SECONDS));s.outerAlive=false;need(done.getCount()==1);release.countDown();t.join(5000);need(!t.isAlive()&&denied[0]&&s.output.writes==1);sticky(s,s::read);}finally{release.countDown();t.join(5000);need(!t.isAlive());}
    }
    @Test void nativeInputActivityOrOutputFailuresStayFiniteWithoutClosingBorrowedStreams()throws Exception{
        var s=new Session();s.auth();s.input.before=()->{throw new IllegalStateException(EMAIL+VERIFY);};sticky(s,s::read);
        var r=new Session();r.auth();r.onActivity=()->{throw new IllegalArgumentException(VERIFY);};sticky(r,r::read);
        var c=new Session();var auth=c.readAuth();c.output.failFlush=true;sticky(c,()->c.exchange.authenticateAndWrite(auth,c.output));
    }
    @Test void opaqueOriginalAuthFramesAreAckedBeforeNominalOracleDenialNotFilteredByExchange()throws Exception{
        var s=new Session();s.prefix(6);var tail=new ByteArrayOutputStream();tail.write(frame(s.reg(6,"ACCESS","opaque-original-access","TOKENS")));tail.write(frame(s.reg(7,"REFRESH","opaque-original-refresh","TOKENS")));tail.write(frame(s.action(2)));s.input.remaining(tail.toByteArray());
        s.send();s.send();need(s.acked==8);sticky(s,s::send);need(s.data.advances==0&&s.data.aux.isEmpty());
    }
    private static int nonUtf8AuthAccepted,nonUtf8RegistrationAccepted,nonUtf8AuthDenied,nonUtf8RegistrationDenied;
    private static boolean byteMapperBomControlAccepted,utf8BomNominal;
    private static byte[] withBom(byte[] body,byte[] bom){var all=Arrays.copyOf(bom,bom.length+body.length);System.arraycopy(body,0,all,bom.length,body.length);return all;}
    private static byte[] foreignCharset(String text,int kind,boolean bom){
        String charset=List.of("UTF-16BE","UTF-16LE","UTF-32BE","UTF-32LE").get(kind);
        byte[] bytes=text.getBytes(Charset.forName(charset));
        byte[][] marks={{(byte)0xfe,(byte)0xff},{(byte)0xff,(byte)0xfe},{0,0,(byte)0xfe,(byte)0xff},{(byte)0xff,(byte)0xfe,0,0}};
        return bom?withBom(bytes,marks[kind]):bytes;
    }
    @Test void f1Utf16AndUtf32AuthAndRegistrationsAreRejectedBeforeBridgeAckOrRegistryEffect()throws Exception{
        for(int kind=0;kind<4;kind++)for(boolean bom:List.of(false,true)){
            var s=new Session();byte[] auth=foreignCharset(JSON.writeValueAsString(s.base()),kind,bom);need(auth.length<=4096);s.input.remaining(raw(auth));boolean accepted=false;
            try{var node=s.readAuth();s.exchange.authenticateAndWrite(node,s.output);accepted=true;}catch(IllegalStateException e){need("PRIVACY_SESSION_READ_REJECTED".equals(e.getMessage()));}
            if(accepted){nonUtf8AuthAccepted++;if(bom)byteMapperBomControlAccepted=true;}else{nonUtf8AuthDenied++;need(s.output.writes==0&&s.output.flushes==0&&s.data.calls==0);}
            var r=new Session();r.auth();int writes=r.output.writes;byte[] registration=foreignCharset(JSON.writeValueAsString(r.value(0)),kind,bom);need(registration.length<=4096);r.input.remaining(raw(registration));accepted=false;
            try{r.send();accepted=true;}catch(IllegalStateException e){need("PRIVACY_SESSION_READ_REJECTED".equals(e.getMessage()));}
            if(accepted)nonUtf8RegistrationAccepted++;else{nonUtf8RegistrationDenied++;need(r.output.writes==writes&&r.output.flushes==1&&r.data.calls==0&&r.acked==0);}
        }
        need(nonUtf8AuthAccepted==0&&nonUtf8RegistrationAccepted==0&&nonUtf8AuthDenied==8&&nonUtf8RegistrationDenied==8);
    }
    @Test void f1SingleLeadingUtf8BomRemainsNominalForAuthAndEveryRegistrationAction()throws Exception{
        var s=new Session();var bytes=new ByteArrayOutputStream();byte[] bom={(byte)0xef,(byte)0xbb,(byte)0xbf};
        bytes.write(raw(withBom(JSON.writeValueAsBytes(s.base()),bom)));for(int i=0;i<13;i++)bytes.write(raw(withBom(JSON.writeValueAsBytes(s.value(i)),bom)));
        s.input.remaining(bytes.toByteArray());s.prefix(13);need(s.finish()&&s.acked==13&&s.output.flushes==14);utf8BomNominal=true;
    }
    @Test void f1JsonNullEmptyContentAndBomOnlyCannotFabricatePhysicalEof()throws Exception{
        for(byte[] body:List.of("null".getBytes(StandardCharsets.UTF_8),"\"\"".getBytes(StandardCharsets.UTF_8)," \t\n".getBytes(StandardCharsets.UTF_8),new byte[]{(byte)0xef,(byte)0xbb,(byte)0xbf})){
            var s=new Session();s.prefix(13);s.input.remaining(raw(body));sticky(s,s::read);
        }
    }
    private static final List<String> METHODS=List.of(
        "constructorIsFixedFourArgumentSeamWithNoCountAndNoResourceAuthority","nominalOriginalAuthThirteenAckedFramesAndOriginalNullEofCompleteLocallyWithoutClosingBorrowedRefs",
        "firstReadRequiresActualAuthFlushNotReadOrJsonClaim","originalAuthAndFrameNodeIdentityCannotBeReplacedByEqualCopies",
        "onlyOnePendingReadAndOneAckCanAdvanceEachTurn","originalInputSocketAndOutputLifetimesCannotBeSwappedForAliases",
        "existingAuthPartialFirstRemainingAndIdleTimeoutSemanticsAreRetained","frameProgressCannotRenewAbsoluteBuildOrPartialDeadlineIncludingNanoTimeWrap",
        "strictOriginalReaderRejectsZeroOversizeTruncationDuplicatesAndTrailingTokens","malformedUtf8OrJsonNeverReturnsAFrameOrCallsBridge",
        "earlyEofAndFourteenthFrameCannotBeReportedAsOriginalExpectedEof","inputContractRejectsInvalidNegativeOrZeroBulkButAcceptsZeroHeaderByteAndFinalMinusOne",
        "stopOrExpiryBeforeReadMakesNoTimeoutReadOrDispatchEffect","stopAfterOriginalHeaderOrBodyIoPreventsFollowingReadsAndAck",
        "swallowedTimeoutCallbackReentryCannotReviveTheNextInputRead","swallowedActivityOrClockReentryRejectsBeforeStreamAndDoesNotDisarmOuterBusy",
        "failedPartialAuthAckNeverGrantsFirstBuildReadAndCannotBeRetried","partialFrameAckOrFlushFailureCannotPromoteDispatchCountOrAcceptReplay",
        "stopDuringFinalAckFlushOrItsPostGateCannotGrantEof","allFourteenOriginalAckFramesWereActuallyWrittenBeforeEofRead",
        "finalEofReadAndPostBridgeReturnGatesCanStillDenyLocalCompletion","pendingOriginalInputIsNotAbandonedByStopAndSettlesBeforeRejection",
        "pendingOriginalOutputIsRetainedUntilSettlementAndNoFollowingReadStarts","nativeInputActivityOrOutputFailuresStayFiniteWithoutClosingBorrowedStreams",
        "opaqueOriginalAuthFramesAreAckedBeforeNominalOracleDenialNotFilteredByExchange",
        "f1Utf16AndUtf32AuthAndRegistrationsAreRejectedBeforeBridgeAckOrRegistryEffect","f1SingleLeadingUtf8BomRemainsNominalForAuthAndEveryRegistrationAction",
        "f1JsonNullEmptyContentAndBomOnlyCannotFabricatePhysicalEof");
    /** Exact new-class-only MethodSource identity, existing launcher; never exports Throwable/raw or XML reporters. */
    public static void main(String[] args){
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false,identities=false,privateCode=false;
        var results=new LinkedHashMap<String,String>();var seen=new HashSet<String>();boolean[] unique={true};
        try{capture.installSystemStreams();need(args.length==0);var own=PrivacySessionExchangeTest.class.getProtectionDomain().getCodeSource().getLocation();
            privateCode=own.equals(PrivacySessionExchange.class.getProtectionDomain().getCodeSource().getLocation())&&own.equals(PrivacySessionBridge.class.getProtectionDomain().getCodeSource().getLocation())&&own.equals(PrivacySessionOracle.class.getProtectionDomain().getCodeSource().getLocation());need(privateCode);
            var actual=Arrays.stream(PrivacySessionExchangeTest.class.getDeclaredMethods()).filter(m->m.isAnnotationPresent(Test.class)).map(Method::getName).toList();need(actual.size()==METHODS.size()&&Set.copyOf(actual).equals(Set.copyOf(METHODS)));
            var tracker=new LauncherSessionListener(){public void launcherSessionOpened(LauncherSession session){session.getLauncher().registerTestExecutionListeners(new TestExecutionListener(){
                public void executionFinished(TestIdentifier id,TestExecutionResult result){if(!id.isTest())return;
                    if(!(id.getSource().orElse(null) instanceof MethodSource source)||!source.getClassName().equals(PrivacySessionExchangeTest.class.getName())||!METHODS.contains(source.getMethodName())||!seen.add(source.getMethodName())){unique[0]=false;return;}
                    results.put(source.getMethodName(),result.getStatus()==TestExecutionResult.Status.SUCCESSFUL?"PASS":"FAIL");}
            });}};
            outcome=PrivacyTestLauncher.execute(PrivacySessionExchangeTest.class,METHODS,tracker);identities=outcome.complete()&&unique[0]&&seen.equals(Set.copyOf(METHODS))&&results.size()==METHODS.size();
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=privateCode&&identities&&safe&&!outcome.rejected()&&!outcome.secondaryFailure();
        for(String name:METHODS)output.println("SESSION_EXCHANGE_CASE name="+name+" status="+results.getOrDefault(name,"MISSING"));
        output.println("SESSION_EXCHANGE_CHARSET authAccepted="+nonUtf8AuthAccepted+" registrationAccepted="+nonUtf8RegistrationAccepted+" authDenied="+nonUtf8AuthDenied+" registrationDenied="+nonUtf8RegistrationDenied+" byteMapperBomControlAccepted="+byteMapperBomControlAccepted+" utf8BomNominal="+utf8BomNominal);
        output.println("SESSION_EXCHANGE_PURE tests="+outcome.tests()+" expected="+METHODS.size()+" failed="+outcome.failed()+" skipped="+outcome.skipped()+" complete="+outcome.complete()+" captureSafe="+safe+" privateCode="+privateCode+" identities="+identities+" passed="+passed);if(!passed)System.exit(1);
    }
}
