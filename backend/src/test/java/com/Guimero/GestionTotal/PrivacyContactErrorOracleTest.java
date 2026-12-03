package com.Guimero.GestionTotal;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Proxy;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Types;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;
import static com.Guimero.GestionTotal.PrivacyContactErrorOracle.Code;
import static com.Guimero.GestionTotal.PrivacyContactErrorOracle.Data;
import static com.Guimero.GestionTotal.PrivacyContactErrorOracle.FK_SQL;
import static com.Guimero.GestionTotal.PrivacyContactErrorOracle.GRANTS_SQL;
import static com.Guimero.GestionTotal.PrivacyContactErrorOracle.Phase;
import static com.Guimero.GestionTotal.PrivacyContactErrorOracle.RENAME;
import static com.Guimero.GestionTotal.PrivacyContactErrorOracle.RESTORE;
import static com.Guimero.GestionTotal.PrivacyContactErrorOracle.TABLES_SQL;

/** JDBC/metadata/SMTP/source ownership are explicit FAKE. No fixture bootstrap, driver, network, app or Docker. */
class PrivacyContactErrorOracleTest {
    private static void need(boolean value) { if(!value)throw new AssertionError("CONTACT_ERROR_MODEL_FAILED"); }
    @FunctionalInterface interface Action { void run() throws Exception; }
    private static void denied(Action action) throws Exception { boolean denied=false;try{action.run();}catch(RuntimeException own){denied=true;need(own.getCause()==null&&own.getSuppressed().length==0&&own.getMessage().startsWith("CONTACT_"));}need(denied); }
    private static void until(BooleanSupplier done) throws Exception { long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while(!done.getAsBoolean()){need(System.nanoTime()<end);Thread.sleep(1);} }
    private static List<Object> row(Object... values) { return Arrays.asList(values); }
    private static final class OpaqueSql extends SQLException {
        int reads;
        @Override public String getMessage(){reads++;throw new AssertionError("NO_NATIVE_ERROR_FIELDS");}
        @Override public String getSQLState(){reads++;throw new AssertionError("NO_NATIVE_ERROR_FIELDS");}
        @Override public int getErrorCode(){reads++;throw new AssertionError("NO_NATIVE_ERROR_FIELDS");}
        @Override public String toString(){reads++;throw new AssertionError("NO_NATIVE_ERROR_FIELDS");}
    }
    private static Object primitive(Class<?> type) {
        if(type==void.class)return null;if(type==boolean.class)return false;if(type==int.class)return 0;if(type==long.class)return 0L;return null;
    }
    @SuppressWarnings("unchecked") private static <T>T proxy(Class<T> type,InvocationHandler handler) { return (T)Proxy.newProxyInstance(type.getClassLoader(),new Class<?>[]{type},handler); }
    private static final class Fake implements Data {
        final OpaqueSql opaque=new OpaqueSql();final Object originalOwner=new Object(),originalMysql=new Object();
        final List<String> sql=new ArrayList<>();final Map<String,List<List<Object>>> graph=new LinkedHashMap<>();
        final LoopbackSmtpFixture.Attempt attempt=new LoopbackSmtpFixture.Attempt(LoopbackSmtpFixture.Status.ACCEPTED,"private-contact-mail");
        LoopbackSmtpFixture.Observation mail=new LoopbackSmtpFixture.Observation(2,attempt,attempt,0,false,false,false,false);
        Object owner=originalOwner,mysql=originalMysql;boolean alive=true,original=true,hold,foreign,fk,permission=true,wrongEngine,metadataChanged,
                closed,autoCommit=true,readOnly,renameBeforeThrow,renameAfterThrow,inverseAfterThrow,inverseBeforeThrow,closeThrows,statementCloseThrows;
        int reserves,closes,renames,inverses,activeReads,queryTimeouts,networkTimeout;Runnable afterRename=()->{},beforeRename=()->{},beforeReserve=()->{},beforeBaselineQuery=()->{};
        final Connection connection=proxy(Connection.class,(p,m,a)->switch(m.getName()){
            case "createStatement" -> statement();case "setAutoCommit" -> {autoCommit=(boolean)a[0];yield null;}case "getAutoCommit" -> autoCommit;
            case "setNetworkTimeout" -> {networkTimeout=(int)a[1];yield null;}case "isReadOnly" -> readOnly;case "getCatalog" -> foreign?"foreign":"own";
            case "isClosed" -> closed;case "close" -> {closes++;if(closeThrows)throw opaque;closed=true;yield null;}
            case "toString" -> "FAKE_CONTACT_CONNECTION_PRIVATE";case "equals" -> p==a[0];case "hashCode" -> System.identityHashCode(p);
            default -> primitive(m.getReturnType());
        });
        Fake(){for(String name:List.of("usuarios","email_verification_tokens","empresas","clientes","tareas","mensajes_contacto"))graph.put(name,new ArrayList<>(List.of(row(new byte[]{1,2,3},"private-row-value"))));}
        public void active(){activeReads++;if(!alive)throw new IllegalStateException();}
        public Connection reserve(){reserves++;need(reserves==1);beforeReserve.run();return connection;}
        public void identity(Connection exact){if(exact!=connection||foreign||owner!=originalOwner||mysql!=originalMysql||closed||!autoCommit)throw new IllegalStateException();}
        public LoopbackSmtpFixture.Observation mail(){return mail;}
        public void close(Connection exact) throws Exception { need(exact==connection);exact.close();need(exact.isClosed()); }
        private Statement statement(){final boolean[] ddl={false};return proxy(Statement.class,(p,m,a)->{
            switch(m.getName()) {
                case "setQueryTimeout":need((int)a[0]==5);queryTimeouts++;return null;
                case "execute":{String text=(String)a[0];sql.add(text);
                    if(text.equals(RENAME)){ddl[0]=true;renames++;beforeRename.run();if(renameBeforeThrow)throw opaque;need(original&&!hold);original=false;hold=true;afterRename.run();if(renameAfterThrow)throw opaque;}
                    else if(text.equals(RESTORE)){ddl[0]=true;inverses++;if(inverseBeforeThrow)throw opaque;need(!original&&hold);original=true;hold=false;if(inverseAfterThrow)throw opaque;}
                    else need(Set.of("SET SESSION lock_wait_timeout = 3","SET SESSION innodb_lock_wait_timeout = 3").contains(text));return false;}
                case "executeQuery":return query((String)a[0]);
                case "close":if(ddl[0]&&statementCloseThrows)throw opaque;return null;
                case "toString":return "FAKE_CONTACT_STATEMENT_PRIVATE";
                default:return primitive(m.getReturnType());
            }
        });}
        private ResultSet query(String text) throws Exception {
            beforeBaselineQuery.run();
            sql.add(text);List<List<Object>> rows=new ArrayList<>();boolean data=false;
            if(text.equals(FK_SQL))rows.add(row(fk?"1":"0"));
            else if(text.equals(TABLES_SQL)){if(original)rows.add(row("mensajes_contacto","BASE TABLE",wrongEngine?"MyISAM":"InnoDB","utf8mb4_0900_ai_ci",""));if(hold)rows.add(row("qa052_contact_error_hold","BASE TABLE","InnoDB","utf8mb4_0900_ai_ci",""));}
            else if(text.equals(GRANTS_SQL)){if(permission)for(String grant:List.of("ALTER","DROP","CREATE","INSERT"))rows.add(row(grant));}
            else if(text.startsWith("SELECT COLUMN_NAME,ORDINAL_POSITION")){rows.add(row("id","1","binary(16)","NO",null,"",null));rows.add(row("subject","2",metadataChanged?"varchar(149)":"varchar(150)","NO",null,"","utf8mb4_0900_ai_ci"));}
            else if(text.startsWith("SELECT INDEX_NAME,NON_UNIQUE"))rows.add(row("PRIMARY","0","1","id","A",null,"BTREE"));
            else if(text.startsWith("SELECT * FROM ")&&text.endsWith(" ORDER BY id")){String table=text.substring(14,text.length()-12);if(table.equals("qa052_contact_error_hold")){need(hold);table="mensajes_contacto";}else if(table.equals("mensajes_contacto")&&!original)throw opaque;need(graph.containsKey(table));rows.addAll(graph.get(table));data=true;}
            else throw new AssertionError("CONTACT_FIXED_SQL_ONLY");
            return result(rows,data);
        }
        private ResultSet result(List<List<Object>> rows,boolean data){final int[] cursor={-1};return proxy(ResultSet.class,(p,m,a)->switch(m.getName()){
            case "next" -> ++cursor[0]<rows.size();case "close" -> null;
            case "getString" -> {Object value=rows.get(cursor[0]).get((int)a[0]-1);yield value==null?null:(String)value;}
            case "getBytes" -> (byte[])rows.get(cursor[0]).get(a[0] instanceof String?0:(int)a[0]-1);
            case "getMetaData" -> proxy(ResultSetMetaData.class,(x,method,args)->switch(method.getName()){case "getColumnCount"->2;case "getColumnType"->(int)args[0]==1?Types.BINARY:Types.VARCHAR;default->primitive(method.getReturnType());});
            case "toString" -> "FAKE_CONTACT_ROWS_PRIVATE";default -> primitive(m.getReturnType());
        });}
    }
    private static PrivacyContactErrorOracle baseline(Fake data){var oracle=new PrivacyContactErrorOracle(data);oracle.baseline();need(oracle.phase()==Phase.BASELINED&&data.reserves==1&&data.networkTimeout==10000);return oracle;}
    private static void close(PrivacyContactErrorOracle oracle) throws Exception {oracle.closeOwned().toCompletableFuture().get(5,TimeUnit.SECONDS);oracle.awaitClosed();need(oracle.phase()==Phase.CLOSED&&!oracle.uncertain());}

    @Test void originalMetadataSql6AndSmtpRestoreExactlyOnceAndShareReadOnlyCompletion() throws Exception {
        var d=new Fake();var o=baseline(d);o.armSearchFailure();need(o.phase()==Phase.FAULT_ARMED&&!d.original&&d.hold);
        var work=o.restoreAndAssertUnchanged();need(work==o.restoreAndAssertUnchanged());work.toCompletableFuture().get(5,TimeUnit.SECONDS);need(o.phase()==Phase.STATE_RESTORED&&d.original&&!d.hold&&d.renames==1&&d.inverses==1);
        close(o);need(d.closes==1&&o.closeOwned()==o.closeOwned()&&work==o.restoreAndAssertUnchanged()&&d.opaque.reads==0);denied(o::armSearchFailure);
    }
    @Test void stopAndUiOrAckFailureNeverNeedActiveOrPoolToRestoreAndFixtureCloseSharesTheWork() throws Exception {
        preparingStop("reserve");preparingStop("baseline");
        for(String moment:List.of("before","after","ui","ack","during")){var d=new Fake();var o=baseline(d);
            if(moment.equals("before")){d.alive=false;o.invalidate();denied(o::armSearchFailure);}
            else if(moment.equals("after")){d.afterRename=()->{d.alive=false;o.invalidate();};denied(o::armSearchFailure);}
            else if(moment.equals("during")){var entered=new CountDownLatch(1);var release=new CountDownLatch(1);d.beforeRename=()->{entered.countDown();try{need(release.await(5,TimeUnit.SECONDS));}catch(InterruptedException e){throw new AssertionError("CONTACT_MODEL_INTERRUPTED");}};
                var arm=new Thread(()->{try{o.armSearchFailure();}catch(RuntimeException finite){}});arm.start();need(entered.await(5,TimeUnit.SECONDS));d.alive=false;var shared=o.closeOwned();release.countDown();shared.toCompletableFuture().get(5,TimeUnit.SECONDS);arm.join(5000);need(!arm.isAlive());}
            else {o.armSearchFailure();d.alive=false;o.invalidate();}
            int calls=d.activeReads;var restore=o.restoreAndAssertUnchanged();need(restore==o.restoreAndAssertUnchanged());close(o);need(d.activeReads==calls&&d.original&&!d.hold&&d.closes==1&&d.renames<=1&&d.inverses<=1&&d.opaque.reads==0);denied(o::armSearchFailure);
        }
    }
    /** Monitor model + static source boundary below, not a fabricated production fixture/owner. No reflection/Unsafe/bootstrap. */
    private static void preparingStop(String cut) throws Exception {
        var d=new Fake();var monitor=new Object();var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var closeAdmitted=new CountDownLatch(1);
        var published=new AtomicReference<PrivacyContactErrorOracle>();var preparationFailure=new AtomicReference<Throwable>();var closeFailure=new AtomicReference<Throwable>();
        var closeOriginal=new AtomicReference<CompletionStage<Void>>();var held=new AtomicBoolean();
        Runnable block=()->{if(!held.compareAndSet(false,true))return;need(!Thread.holdsLock(monitor));entered.countDown();try{need(release.await(5,TimeUnit.SECONDS));}catch(InterruptedException original){throw new AssertionError("CONTACT_MODEL_INTERRUPTED");}};
        if(cut.equals("reserve"))d.beforeReserve=block;else d.beforeBaselineQuery=block;
        var prepare=new Thread(()->{try{final PrivacyContactErrorOracle original;synchronized(monitor){need(published.get()==null);original=new PrivacyContactErrorOracle(d);published.set(original);}original.baseline();}catch(Throwable original){preparationFailure.set(original);}},"contact-f1-model-prepare");
        var closer=new Thread(()->{try{synchronized(monitor){var original=published.get();need(original!=null);d.alive=false;closeOriginal.set(original.closeOwned());closeAdmitted.countDown();original.awaitClosed();}}catch(Throwable original){closeFailure.set(original);}},"contact-f1-model-close");
        prepare.start();try{need(entered.await(5,TimeUnit.SECONDS));var original=published.get();need(original!=null&&d.reserves==1);closer.start();need(closeAdmitted.await(5,TimeUnit.SECONDS));need(prepare.isAlive()&&!closeOriginal.get().toCompletableFuture().isDone());need(original.closeOwned()==closeOriginal.get());}
        finally{release.countDown();prepare.join(5000);if(closer.getState()!=Thread.State.NEW)closer.join(5000);}
        need(!prepare.isAlive()&&!closer.isAlive()&&preparationFailure.get()!=null&&closeFailure.get()==null);var original=published.get();need(original.phase()==Phase.CLOSED&&!original.uncertain()&&d.closes==1&&d.renames==0&&d.inverses==0&&d.opaque.reads==0);
        if(cut.equals("reserve"))need(d.sql.isEmpty()&&d.networkTimeout==0);denied(original::armSearchFailure);
    }
    @Test void effectiveRenameThenThrowAndInverseThenThrowReconcileWithoutBlindRetry() throws Exception {
        for(boolean inverse:List.of(false,true)){var d=new Fake();var o=baseline(d);if(inverse){o.armSearchFailure();d.inverseAfterThrow=true;}else {d.renameAfterThrow=true;denied(o::armSearchFailure);}
            o.restoreAndAssertUnchanged().toCompletableFuture().get(5,TimeUnit.SECONDS);close(o);need(d.original&&!d.hold&&d.renames==1&&d.inverses==1&&d.closes==1&&d.opaque.reads==0);}
    }
    @Test void foreignSourceDestinationForeignKeysEngineAndPermissionRejectBeforeDdl() throws Exception {
        for(String kind:List.of("identity","owner","mysql","destination","fk","engine","permission")){var d=new Fake();switch(kind){case "identity"->d.foreign=true;case "owner"->d.owner=new Object();case "mysql"->d.mysql=new Object();case "destination"->d.hold=true;case "fk"->d.fk=true;case "engine"->d.wrongEngine=true;case "permission"->d.permission=false;}
            var o=new PrivacyContactErrorOracle(d);denied(o::baseline);need(d.renames==0&&d.inverses==0&&o.failureCode()!=Code.NONE);close(o);need(d.closes==1&&d.opaque.reads==0);}
    }
    @Test void missingBothMetadataOrDataDeltaIoAndOriginalCloseUnknownNeverClaimRestorationOrRetry() throws Exception {
        for(String kind:List.of("missing","both","foreign","metadata","sql","smtp","io","statementClose","connectionClose")){var d=new Fake();var o=baseline(d);o.armSearchFailure();switch(kind){case "missing"->d.hold=false;case "both"->d.original=true;case "foreign"->d.foreign=true;case "metadata"->d.metadataChanged=true;case "sql"->d.graph.get("clientes").set(0,row(new byte[]{1,2,3},"private-changed-row"));case "smtp"->d.mail=new LoopbackSmtpFixture.Observation(3,d.attempt,d.attempt,0,false,false,false,false);case "io"->d.inverseBeforeThrow=true;case "statementClose"->d.statementCloseThrows=true;case "connectionClose"->d.closeThrows=true;}
            if(kind.equals("connectionClose")){var closed=o.closeOwned().toCompletableFuture();until(o::uncertain);need(!closed.isDone()&&d.closes==1);o.closeOwned();need(d.closes==1);}
            else {var restored=o.restoreAndAssertUnchanged().toCompletableFuture();until(o::uncertain);need(!restored.isDone()&&o.phase()!=Phase.STATE_RESTORED&&o.phase()!=Phase.CLOSED);need(d.closes==0);}
            need(o.failureCode()!=Code.NONE&&d.renames==1&&d.inverses<=1&&d.opaque.reads==0);
        }
    }
    @Test void defaultNonContactFixtureHasNoActivationAndAdmitsCleanupBeforeWaitingAheadOfAppPoolMysql() throws Exception {
        var source=Files.readString(Path.of("src/test/java/com/Guimero/GestionTotal/BusinessAcceptanceFixture.java"));var body=source.substring(source.indexOf("@Override public synchronized void close()"),source.indexOf("private boolean closeApplication()"));
        need(body.indexOf("contactErrorOracle.closeOwned()")<body.indexOf("browserBroker.close()")&&body.indexOf("contactErrorOracle.awaitClosed()")<body.indexOf("closeApplication()")&&body.indexOf("contactErrorOracle.awaitClosed()")<body.indexOf("mysql.disposeOwned()"));
        need(source.indexOf("prepareContactErrorOracle()") == source.lastIndexOf("prepareContactErrorOracle()"));need(body.contains("if(contactErrorOracle!=null)"));
        int start=source.indexOf("    PrivacyContactErrorOracle prepareContactErrorOracle()"),end=source.indexOf("    void diagnostic()",start);need(start>=0&&end>start);var preparation=source.substring(start,end);
        int lock=preparation.indexOf("synchronized (this)"),publish=preparation.indexOf("contactErrorOracle = original = new PrivacyContactErrorOracle(data)"),outside=preparation.indexOf("\n        }\n        original.baseline(); return original;");
        need(lock>=0&&publish>lock&&outside>publish&&preparation.contains("contactErrorOracle == null")&&!preparation.contains("synchronized PrivacyContactErrorOracle"));
    }
}
