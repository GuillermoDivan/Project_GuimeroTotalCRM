package com.Guimero.GestionTotal;

import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import org.junit.platform.launcher.LauncherSessionListener;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.Binding;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.JSON;
import static com.Guimero.GestionTotal.BusinessBrowserProtocol.write;

/** Real finite exchange/bridge/Oracle/registry; explicit FAKE clocks, streams, socket timeouts, SQL/SMTP data. */
@Timeout(5)
class PrivacyAdminAuthMailExchangeTest {
    private static final long BUDGET=600_000_000_000L;
    private static final String EMAIL="created@example.invalid",PASSWORD="Created-pass!",ADMIN_EMAIL="admin@example.invalid",ADMIN_PASSWORD="Admin-pass!";
    private static final String OLD="v".repeat(43),NEW="w".repeat(43),ACCESS="original-ui-access-private",REFRESH="original-ui-refresh-private";
    private static final Map<String,Object> ADMIN=Map.of("email",ADMIN_EMAIL,"password",ADMIN_PASSWORD);
    private static final Map<String,Object> ACCOUNT=Map.of("username","created","password",PASSWORD,"name","Prueba","lastname","Usuario","email",EMAIL);
    private static final List<String> ACTIONS=List.of("inputs-complete","pending","mail","cooldown-unchanged","advance-resend-cooldown","replacement-mail","old-token-unchanged","confirmed","idempotent");
    private static void need(boolean value){if(!value)throw new AssertionError("ADMIN_EXCHANGE_CONTROL_FAILED");}
    @FunctionalInterface private interface Work{void run() throws Exception;}
    private static void reject(Work work) throws Exception {boolean rejected=false;try{work.run();}catch(IllegalStateException failure){
        rejected="PRIVACY_ADMIN_READ_REJECTED".equals(failure.getMessage())&&failure.getCause()==null&&failure.getSuppressed().length==0;}need(rejected);}
    private static byte[] frame(Object value) throws Exception {var out=new ByteArrayOutputStream();write(out,value);return out.toByteArray();}
    private static final class FakeSocket extends Socket {
        final List<Integer> timeouts=new ArrayList<>();Runnable afterTimeout=()->{};
        @Override public void setSoTimeout(int timeout){timeouts.add(timeout);afterTimeout.run();}
    }
    private static final class Session {
        final PrivacyAdminAuthMailOracleTest.FakeData data=new PrivacyAdminAuthMailOracleTest.FakeData();
        final PrivacyCanaries registry=new PrivacyCanaries();
        final Binding binding=new Binding("20261029210055000-12345678-1234-1234-1234-123456789abc","12345678-1234-1234-1234-123456789abd",
                "12345678-1234-1234-1234-123456789abe","12345678-1234-1234-1234-123456789abf","n".repeat(43));
        long now;boolean alive=true,outerAlive=true;Runnable outerCheck=()->{};
        final PrivacyAdminAuthMailBridge bridge=new PrivacyAdminAuthMailBridge(binding,registry,ADMIN,ACCOUNT,"http://127.0.0.1:14567","http://127.0.0.1:14568",
                new PrivacyAdminAuthMailOracle(data),this::active,()->now,BUDGET);
        final PrivacyAdminAuthMailExchange exchange=new PrivacyAdminAuthMailExchange(bridge,BUDGET,()->now,this::outerActive);
        void active(){if(!alive)throw new IllegalStateException("PRIVATE_STOP"+OLD);}
        void outerActive(){outerCheck.run();active();if(!outerAlive)throw new IllegalStateException("PRIVATE_OUTER_STOP"+REFRESH);}
        Map<String,Object> base(){return new LinkedHashMap<>(Map.of("run",binding.run(),"resource",binding.resource(),"operation",binding.operation(),"session",binding.session(),"nonce",binding.nonce()));}
        Map<String,Object> register(int seq,String kind,String value,String phase){var f=base();f.putAll(Map.of("op","register-known","caseId","AUTH_MAIL","seq",seq,"kind",kind,"value",value,"phase",phase));return f;}
        Map<String,Object> action(int seq){var f=base();f.putAll(Map.of("op","admin-auth-mail","source","ADMIN","caseId","AUTH_MAIL","seq",seq,"action",ACTIONS.get(seq-1)));return f;}
        String body() throws Exception {var login=new LinkedHashMap<String,Object>();login.put("email",ADMIN_EMAIL);login.put("password",ADMIN_PASSWORD);return JSON.writeValueAsString(login);}
        Map<String,Object> value(int index) throws Exception {return switch(index){
            case 0->register(1,"EMAIL",ADMIN_EMAIL,"INPUTS");case 1->register(2,"PASSWORD",ADMIN_PASSWORD,"INPUTS");case 2->register(3,"EMAIL",EMAIL,"INPUTS");case 3->register(4,"PASSWORD",PASSWORD,"INPUTS");
            case 4->register(5,"BODY",body(),"INPUTS");case 5->action(1);case 6->register(6,"ACCESS",ACCESS,"TOKENS");case 7->register(7,"REFRESH",REFRESH,"TOKENS");
            case 8->action(2);case 9->action(3);case 10->register(8,"VERIFICATION",OLD,"TOKENS");case 11->action(4);case 12->action(5);case 13->action(6);
            case 14->register(9,"VERIFICATION",NEW,"TOKENS");case 15->action(7);case 16->action(8);case 17->action(9);default->throw new AssertionError("CLOSED_CONTROL");};}
        void prepare(int index){if(index==8)data.create();if(index==13)data.replace();if(index==16)data.confirm();}
        JsonNode readAuth() throws Exception {return exchange.readAuth(new ByteArrayInputStream(frame(base())),new FakeSocket());}
        void auth() throws Exception {exchange.authenticateAndWrite(readAuth(),new ByteArrayOutputStream());}
        JsonNode read(int index) throws Exception {return exchange.readNext(new ByteArrayInputStream(frame(value(index))),new FakeSocket());}
        void send(int index) throws Exception {prepare(index);exchange.dispatchAndWrite(read(index),new ByteArrayOutputStream());}
        void before(int count) throws Exception {auth();for(int i=0;i<count;i++)send(i);}
        void full() throws Exception {before(18);}
        JsonNode eof(){return exchange.readNext(new ByteArrayInputStream(new byte[0]),new FakeSocket());}
    }
    private static int count(Session s) throws Exception {var field=PrivacyAdminAuthMailExchange.class.getDeclaredField("dispatched");field.setAccessible(true);return field.getInt(s.exchange);}
    @Test void nominalAuthSeparateEighteenActualWritesAndOriginalEof() throws Exception {
        var s=new Session();need(count(s)==0);s.auth();need(count(s)==0);for(int i=0;i<18;i++){s.send(i);need(count(s)==i+1);}
        need(s.data.mails==2&&s.data.advances==1&&s.data.confirmed);s.exchange.expectedEof(s.eof());need(count(s)==18);
        reject(()->s.exchange.expectedEof(null));reject(()->s.exchange.readNext(new ByteArrayInputStream(new byte[0]),new FakeSocket()));
    }
    @Test void constructorHasNoSelectableCountAndRejectsMissingOrInvalidBudgets() throws Exception {
        var s=new Session();for(long deadline:List.of(0L,-1L,BUDGET+1))reject(()->new PrivacyAdminAuthMailExchange(s.bridge,deadline,()->0,()->{}));
        reject(()->new PrivacyAdminAuthMailExchange(null,BUDGET,()->0,()->{}));reject(()->new PrivacyAdminAuthMailExchange(s.bridge,BUDGET,null,()->{}));
        need(PrivacyAdminAuthMailExchange.class.getDeclaredConstructors().length==1&&PrivacyAdminAuthMailExchange.class.getDeclaredConstructors()[0].getParameterCount()==4);
    }
    @Test void firstBuildReadRequiresAuthActuallyFlushedNotAReadOrMetadataClaim() throws Exception {
        var absent=new Session();var socket=new FakeSocket();reject(()->absent.exchange.readNext(new ByteArrayInputStream(new byte[0]),socket));need(socket.timeouts.isEmpty());
        var readOnly=new Session();readOnly.readAuth();var denied=new FakeSocket();reject(()->readOnly.exchange.readNext(new ByteArrayInputStream(new byte[0]),denied));need(denied.timeouts.isEmpty());
        var forged=new Session();var value=forged.base();value.put("authFlushed",true);var node=forged.exchange.readAuth(new ByteArrayInputStream(frame(value)),new FakeSocket());
        reject(()->forged.exchange.authenticateAndWrite(node,new ByteArrayOutputStream()));need(count(forged)==0);
    }
    @Test void originalReadIdentityAndSinglePendingReadAreRequiredWithoutClaimingResourceOwnership() throws Exception {
        var auth=new Session();var read=auth.readAuth();reject(()->auth.exchange.authenticateAndWrite(read.deepCopy(),new ByteArrayOutputStream()));
        var copied=new Session();copied.auth();var node=copied.read(0);reject(()->copied.exchange.dispatchAndWrite(node.deepCopy(),new ByteArrayOutputStream()));need(count(copied)==0);
        var reread=new Session();reread.auth();reread.read(0);reject(()->reread.read(0));need(count(reread)==0);
    }
    @Test void authIsSingleAndFailureCannotBeReplayedOrGrantBuildWait() throws Exception {
        var s=new Session();var node=s.readAuth();var output=new ByteArrayOutputStream(){@Override public void flush() throws IOException {throw new IOException(OLD);}};
        reject(()->s.exchange.authenticateAndWrite(node,output));need(count(s)==0);var socket=new FakeSocket();reject(()->s.exchange.readNext(new ByteArrayInputStream(new byte[0]),socket));need(socket.timeouts.isEmpty());
        var partial=new Session();var auth=partial.readAuth();int[] bytes={0};var shortWrite=new OutputStream(){public void write(int value) throws IOException {if(bytes[0]++>=2)throw new IOException(ADMIN_PASSWORD);}};
        reject(()->partial.exchange.authenticateAndWrite(auth,shortWrite));need(count(partial)==0);reject(()->partial.exchange.authenticateAndWrite(auth,new ByteArrayOutputStream()));
        var again=new Session();again.auth();reject(()->again.readAuth());
    }
    @Test void authFiveSecondBudgetAndPartialFiveSecondBudgetRemainAbsolute() throws Exception {
        var late=new Session();var socket=new FakeSocket();var input=new ByteArrayInputStream(frame(late.base())){
            @Override public synchronized int read(){late.now=6_000_000_000L;return super.read();}};
        reject(()->late.exchange.readAuth(input,socket));need(socket.timeouts.getFirst()==5000&&count(late)==0);
        var partial=new Session();partial.auth();var bytes=frame(partial.value(0));var progressing=new ByteArrayInputStream(bytes){
            @Override public synchronized int read(){partial.now+=2_000_000_000L;return super.read();}};
        reject(()->partial.exchange.readNext(progressing,new FakeSocket()));need(count(partial)==0);
    }
    @Test void firstRegistrationUsesOnlyOriginalRemainingThenIdleOneEightySeconds() throws Exception {
        var s=new Session();s.auth();s.now=50_000_000_000L;var first=new FakeSocket();var node=s.exchange.readNext(new ByteArrayInputStream(frame(s.value(0))),first);
        need(first.timeouts.getFirst()==550000);s.exchange.dispatchAndWrite(node,new ByteArrayOutputStream());s.now=100_000_000_000L;
        var next=new FakeSocket();s.exchange.readNext(new ByteArrayInputStream(frame(s.value(1))),next);need(next.timeouts.getFirst()==180000);
        var reduced=new Session();reduced.auth();reduced.now=500_000_000_000L;var socket=new FakeSocket();reduced.exchange.readNext(new ByteArrayInputStream(frame(reduced.value(0))),socket);
        need(socket.timeouts.getFirst()==100000);
    }
    @Test void frameProgressCannotRenewFirstBuildOrPartialDeadline() throws Exception {
        var s=new Session();s.auth();var socket=new FakeSocket();var input=new ByteArrayInputStream(frame(s.value(0))){
            int reads;@Override public synchronized int read(){if(reads++==0)s.now=590_000_000_000L;return super.read();}};
        var node=s.exchange.readNext(input,socket);need(socket.timeouts.getFirst()==600000&&socket.timeouts.stream().skip(1).allMatch(n->n<=5000));
        s.exchange.dispatchAndWrite(node,new ByteArrayOutputStream());s.now=599_000_000_000L;var last=new FakeSocket();s.exchange.readNext(new ByteArrayInputStream(frame(s.value(1))),last);
        need(last.timeouts.getFirst()==1000);
    }
    @Test void rawFrameBoundTruncationDuplicateAndTrailingJsonAreRejectedBeforeBridge() throws Exception {
        for(byte[] bytes:List.of(new byte[]{0,0,16,1},new byte[]{0,0,0,0},new byte[]{0,0,0,5,'{'},raw("{\"x\":1,\"x\":2}"),raw("{} {}"))){
            var s=new Session();s.auth();reject(()->s.exchange.readNext(new ByteArrayInputStream(bytes),new FakeSocket()));need(count(s)==0&&s.data.calls==0);}
    }
    private static byte[] raw(String value) throws Exception {byte[] body=value.getBytes(StandardCharsets.UTF_8);var out=new ByteArrayOutputStream();var data=new DataOutputStream(out);data.writeInt(body.length);data.write(body);return out.toByteArray();}
    @Test void stopOrExpiryBeforeReadHasNoStreamTimeoutOrBridgeEffects() throws Exception {
        for(boolean expiry:List.of(false,true)){var s=new Session();s.auth();if(expiry)s.now=BUDGET;else s.outerAlive=false;var socket=new FakeSocket();int[] reads={0};
            var input=new InputStream(){public int read(){reads[0]++;return -1;}};reject(()->s.exchange.readNext(input,socket));need(reads[0]==0&&socket.timeouts.isEmpty()&&count(s)==0);}
    }
    @Test void stopOrExpiryAfterReadIncludingEofIsStickyWithoutDispatchOrAck() throws Exception {
        for(boolean eof:List.of(false,true))for(boolean expiry:List.of(false,true)){
            var s=new Session();s.auth();byte[] bytes=eof?new byte[0]:frame(s.value(0));var input=new ByteArrayInputStream(bytes){
                @Override public synchronized int read(){if(expiry)s.now=BUDGET;else s.outerAlive=false;return super.read();}};
            reject(()->s.exchange.readNext(input,new FakeSocket()));need(count(s)==0&&s.data.calls==0);s.now=0;s.outerAlive=true;
            reject(()->s.exchange.dispatchAndWrite(JSON.valueToTree(s.value(0)),new ByteArrayOutputStream()));need(count(s)==0);
        }
    }
    @Test void authPostReadGateAndAuthPostFlushGateCannotGrantBuildPermission() throws Exception {
        var read=new Session();var input=new ByteArrayInputStream(frame(read.base())){@Override public synchronized int read(){read.outerAlive=false;return super.read();}};
        reject(()->read.exchange.readAuth(input,new FakeSocket()));need(count(read)==0);
        var flushed=new Session();var node=flushed.readAuth();boolean[] complete={false};flushed.outerCheck=()->{if(complete[0])flushed.outerAlive=false;};
        var output=new ByteArrayOutputStream(){@Override public void flush(){complete[0]=true;}};
        reject(()->flushed.exchange.authenticateAndWrite(node,output));need(output.size()>4&&count(flushed)==0);
        var denied=new FakeSocket();reject(()->flushed.exchange.readNext(new ByteArrayInputStream(new byte[0]),denied));need(denied.timeouts.isEmpty());
    }
    @Test void partialAckOrFlushFailureNeverIncrementsCountOrAllowsReplay() throws Exception {
        for(int limit:List.of(0,2,10,Integer.MAX_VALUE)){
            var s=new Session();s.auth();var node=s.read(0);int[] written={0};var out=new OutputStream(){public void write(int value) throws IOException {if(written[0]>=limit)throw new IOException(OLD);written[0]++;}
                @Override public void flush() throws IOException {throw new IOException(REFRESH);}};
            reject(()->s.exchange.dispatchAndWrite(node,out));need(count(s)==0);reject(()->s.exchange.dispatchAndWrite(node,new ByteArrayOutputStream()));need(count(s)==0);
        }
    }
    @Test void stopOrExpiryDuringFinalAckFlushRetainsSeventeenNotEighteen() throws Exception {
        for(boolean expiry:List.of(false,true)){var s=new Session();s.before(17);var node=s.read(17);var out=new ByteArrayOutputStream(){@Override public void flush(){if(expiry)s.now=BUDGET;else s.alive=false;}};
            reject(()->s.exchange.dispatchAndWrite(node,out));need(out.size()>4&&count(s)==17);s.now=0;s.alive=true;reject(()->s.exchange.expectedEof(null));}
    }
    @Test void outerPostWriteGateRejectsEvenWhenGenuineBridgeAckWasFullyFlushed() throws Exception {
        for(boolean expiry:List.of(false,true)){
            var s=new Session();s.before(17);var node=s.read(17);boolean[] flushed={false};s.outerCheck=()->{if(flushed[0]){if(expiry)s.now=BUDGET;else s.outerAlive=false;}};
            var out=new ByteArrayOutputStream(){@Override public void flush(){flushed[0]=true;}};reject(()->s.exchange.dispatchAndWrite(node,out));
            need(out.size()>4&&count(s)==17);s.outerAlive=true;s.now=0;s.outerCheck=()->{};int calls=s.data.calls;
            reject(()->s.exchange.dispatchAndWrite(node,new ByteArrayOutputStream()));need(s.data.calls==calls&&count(s)==17);
        }
    }
    @Test void unauthenticatedCopiedOrJsonMetadataCannotCreditDispatches() throws Exception {
        var noAuth=new Session();var output=new ByteArrayOutputStream();reject(()->noAuth.exchange.dispatchAndWrite(JSON.valueToTree(noAuth.value(0)),output));need(count(noAuth)==0&&output.size()==0);
        var fake=new Session();fake.auth();var metadata=Map.of("dispatches",18,"registrations",9,"actions",9);var node=fake.exchange.readNext(new ByteArrayInputStream(frame(metadata)),new FakeSocket());
        reject(()->fake.exchange.dispatchAndWrite(node,new ByteArrayOutputStream()));need(count(fake)==0);
    }
    @Test void oldSeventeenAndExternalBridgeCompletionCannotSatisfyExchangeEof() throws Exception {
        var shortRun=new Session();shortRun.before(17);reject(()->shortRun.exchange.expectedEof(shortRun.eof()));need(count(shortRun)==17);
        var bypass=new Session();bypass.before(17);var ack=bypass.bridge.dispatch(JSON.valueToTree(bypass.value(17)));bypass.bridge.writeAck(new ByteArrayOutputStream(),ack);
        reject(()->bypass.exchange.expectedEof(bypass.eof()));need(count(bypass)==17);
    }
    @Test void extraNineteenthDispatchHasNoBridgeOracleEffect() throws Exception {
        var s=new Session();s.full();var extra=s.exchange.readNext(new ByteArrayInputStream(frame(s.action(9))),new FakeSocket());int calls=s.data.calls,graphs=s.data.graphs;
        reject(()->s.exchange.dispatchAndWrite(extra,new ByteArrayOutputStream()));need(count(s)==18&&s.data.calls==calls&&s.data.graphs==graphs);
    }
    @Test void eofNeedsActualReadNullAndBridgeAcceptsNoDataExtra() throws Exception {
        var invented=new Session();invented.full();reject(()->invented.exchange.expectedEof(null));need(count(invented)==18);
        var data=new Session();data.full();var node=data.exchange.readNext(new ByteArrayInputStream(frame(Map.of("count",18))),new FakeSocket());
        reject(()->data.exchange.expectedEof(node));need(count(data)==18);
    }
    @Test void eofReadStopAndPostBridgeEofGateFailureCannotBeRecovered() throws Exception {
        var stopped=new Session();stopped.full();var input=new ByteArrayInputStream(new byte[0]){@Override public synchronized int read(){stopped.outerAlive=false;return -1;}};
        reject(()->stopped.exchange.readNext(input,new FakeSocket()));need(count(stopped)==18);
        var after=new Session();after.full();var eof=after.eof();int[] gates={0};after.outerCheck=()->{if(++gates[0]==2)after.outerAlive=false;};
        reject(()->after.exchange.expectedEof(eof));after.outerAlive=true;after.outerCheck=()->{};reject(()->after.exchange.expectedEof(eof));need(count(after)==18);
    }
    @Test void expiredClockRollbackAndMoreThanSixHundredRemainingCannotRestoreExchange() throws Exception {
        var expired=new Session();expired.auth();expired.now=BUDGET;reject(()->expired.eof());expired.now=0;reject(()->expired.eof());need(count(expired)==0);
        var backward=new Session();backward.auth();backward.now=-1;var socket=new FakeSocket();reject(()->backward.exchange.readNext(new ByteArrayInputStream(new byte[0]),socket));need(socket.timeouts.isEmpty());
    }
    @Test void firstWaitCannotBeRearmedAndReadsCannotOverlapOriginalPendingNode() throws Exception {
        var s=new Session();s.auth();var first=new FakeSocket();var node=s.exchange.readNext(new ByteArrayInputStream(frame(s.value(0))),first);need(first.timeouts.getFirst()==600000);
        s.exchange.dispatchAndWrite(node,new ByteArrayOutputStream());var next=new FakeSocket();s.exchange.readNext(new ByteArrayInputStream(frame(s.value(1))),next);need(next.timeouts.getFirst()==180000);
        var blocked=new FakeSocket();reject(()->s.exchange.readNext(new ByteArrayInputStream(frame(s.value(2))),blocked));need(blocked.timeouts.isEmpty());
    }
    @Test void originalReadAndWriteExceptionsAreSanitizedWithoutPayloadCauseOrReplay() throws Exception {
        var s=new Session();var broken=new InputStream(){public int read() throws IOException {throw new IOException(OLD+ADMIN_PASSWORD);}};
        reject(()->s.exchange.readAuth(broken,new FakeSocket()));reject(()->s.readAuth());need(count(s)==0);
        var oracle=new Session();oracle.before(8);oracle.prepare(8);oracle.data.userOverride="ADMIN:1:0";var node=oracle.read(8);
        reject(()->oracle.exchange.dispatchAndWrite(node,new ByteArrayOutputStream()));need(count(oracle)==8&&oracle.data.mails==0);
    }
    @Test void reentrantReadOrWriteCannotAcquireBusyExchangeOrCountProgress() throws Exception {
        var s=new Session();boolean[] called={false};var input=new ByteArrayInputStream(frame(s.base())){@Override public synchronized int read(){
            if(!called[0]){called[0]=true;try{s.exchange.readAuth(new ByteArrayInputStream(new byte[0]),new FakeSocket());need(false);}catch(IllegalStateException expected){need(expected.getMessage().equals("PRIVACY_ADMIN_READ_REJECTED"));}}return super.read();}};
        reject(()->s.exchange.readAuth(input,new FakeSocket()));need(count(s)==0);
        var writing=new Session();writing.auth();var node=writing.read(0);var out=new ByteArrayOutputStream(){@Override public void flush(){
            try{writing.exchange.dispatchAndWrite(node,new ByteArrayOutputStream());need(false);}catch(IllegalStateException expected){need(expected.getMessage().equals("PRIVACY_ADMIN_READ_REJECTED"));}}};
        reject(()->writing.exchange.dispatchAndWrite(node,out));need(count(writing)==0);
    }
    private static final List<String> METHODS=List.of(
        "nominalAuthSeparateEighteenActualWritesAndOriginalEof","constructorHasNoSelectableCountAndRejectsMissingOrInvalidBudgets",
        "firstBuildReadRequiresAuthActuallyFlushedNotAReadOrMetadataClaim","originalReadIdentityAndSinglePendingReadAreRequiredWithoutClaimingResourceOwnership",
        "authIsSingleAndFailureCannotBeReplayedOrGrantBuildWait","authFiveSecondBudgetAndPartialFiveSecondBudgetRemainAbsolute",
        "firstRegistrationUsesOnlyOriginalRemainingThenIdleOneEightySeconds","frameProgressCannotRenewFirstBuildOrPartialDeadline",
        "rawFrameBoundTruncationDuplicateAndTrailingJsonAreRejectedBeforeBridge","stopOrExpiryBeforeReadHasNoStreamTimeoutOrBridgeEffects",
        "stopOrExpiryAfterReadIncludingEofIsStickyWithoutDispatchOrAck","authPostReadGateAndAuthPostFlushGateCannotGrantBuildPermission",
        "partialAckOrFlushFailureNeverIncrementsCountOrAllowsReplay","stopOrExpiryDuringFinalAckFlushRetainsSeventeenNotEighteen",
        "outerPostWriteGateRejectsEvenWhenGenuineBridgeAckWasFullyFlushed","unauthenticatedCopiedOrJsonMetadataCannotCreditDispatches",
        "oldSeventeenAndExternalBridgeCompletionCannotSatisfyExchangeEof","extraNineteenthDispatchHasNoBridgeOracleEffect",
        "eofNeedsActualReadNullAndBridgeAcceptsNoDataExtra","eofReadStopAndPostBridgeEofGateFailureCannotBeRecovered",
        "expiredClockRollbackAndMoreThanSixHundredRemainingCannotRestoreExchange","firstWaitCannotBeRearmedAndReadsCannotOverlapOriginalPendingNode",
        "originalReadAndWriteExceptionsAreSanitizedWithoutPayloadCauseOrReplay","reentrantReadOrWriteCannotAcquireBusyExchangeOrCountProgress");
    /** Exact new-class-only JUnit boundary. All exception/functional content stays in RAM. */
    public static void main(String[] args){
        var output=System.out;var capture=new PrivacyCanaries.Capture(Set.of());var results=new LinkedHashMap<String,String>();
        var outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);boolean safe=false,identities=false,privateCode=false;
        try{
            capture.installSystemStreams();need(args.length==0);var own=PrivacyAdminAuthMailExchangeTest.class.getProtectionDomain().getCodeSource().getLocation();
            privateCode=own.equals(PrivacyAdminAuthMailExchange.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(PrivacyAdminAuthMailBridge.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(PrivacyAdminAuthMailOracle.class.getProtectionDomain().getCodeSource().getLocation())
                    &&own.equals(PrivacyAdminAuthMailOracleTest.FakeData.class.getProtectionDomain().getCodeSource().getLocation());need(privateCode);
            var actual=Arrays.stream(PrivacyAdminAuthMailExchangeTest.class.getDeclaredMethods()).filter(m->m.isAnnotationPresent(Test.class)).map(Method::getName).toList();
            need(actual.size()==METHODS.size()&&Set.copyOf(actual).equals(Set.copyOf(METHODS)));
            var selections=METHODS.stream().map(name->new PrivacyTestLauncher.Selection(name,PrivacyAdminAuthMailExchangeTest.class.getName(),name)).toList();
            var execute=PrivacyTestLauncher.class.getDeclaredMethod("executeSelections",List.class,LauncherSessionListener.class,boolean.class,Map.class);
            execute.setAccessible(true);outcome=(PrivacyTestLauncher.Outcome)execute.invoke(null,selections,null,false,results);
            identities=results.size()==METHODS.size()&&METHODS.stream().allMatch(results::containsKey);
        }catch(Throwable failure){outcome=new PrivacyTestLauncher.Outcome(0,1,0,false,false);}
        finally{try{capture.close();safe=capture.safeForPublication();}catch(Throwable failure){safe=false;}}
        boolean passed=privateCode&&identities&&safe&&!outcome.rejected()&&!outcome.secondaryFailure()&&outcome.tests()==METHODS.size();
        for(String name:METHODS)if(!"PASS".equals(results.get(name)))output.println("ADMIN_EXCHANGE_CASE name="+name+" status=FAIL");
        output.println("ADMIN_EXCHANGE_PURE tests="+outcome.tests()+" expected="+METHODS.size()+" failed="+outcome.failed()+" skipped="+outcome.skipped()
                +" complete="+outcome.complete()+" captureSafe="+safe+" privateCode="+privateCode+" identities="+identities+" passed="+passed);
        if(!passed)System.exit(1);
    }
}
