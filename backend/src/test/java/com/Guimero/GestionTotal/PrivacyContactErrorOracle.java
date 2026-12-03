package com.Guimero.GestionTotal;

import java.sql.Connection;
import java.sql.Statement;
import java.sql.Types;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;

/** Prepared, source-fixed CONTACT fault/restore only. No activation, HTTP, privacy verdict or Root authority. */
final class PrivacyContactErrorOracle {
    enum Phase { RESERVING, BASELINED, RENAME_ATTEMPTED, FAULT_ARMED, RESTORE_ATTEMPTED, STATE_RESTORED, CLOSED }
    enum Code { NONE, CONTACT_ADMISSION_REJECTED, CONTACT_BASELINE_REJECTED, CONTACT_IDENTITY_REJECTED,
        CONTACT_METADATA_REJECTED, CONTACT_PERMISSION_REJECTED, CONTACT_RENAME_FAILED,
        CONTACT_RESTORE_UNCERTAIN, CONTACT_RESTORE_FAILED, CONTACT_STATE_CHANGED, CONTACT_CLOSE_UNKNOWN }
    /** Explicit FAKE-capable seam. Only the fixture's private retained factory supplies genuine ownership. */
    interface Data {
        void active() throws Exception;
        Connection reserve() throws Exception;
        void identity(Connection exact) throws Exception;
        LoopbackSmtpFixture.Observation mail() throws Exception;
        void close(Connection exact) throws Exception;
    }
    static final String RENAME = "RENAME TABLE mensajes_contacto TO qa052_contact_error_hold";
    static final String RESTORE = "RENAME TABLE qa052_contact_error_hold TO mensajes_contacto";
    static final String TABLES_SQL = "SELECT TABLE_NAME,TABLE_TYPE,ENGINE,TABLE_COLLATION,CREATE_OPTIONS FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('mensajes_contacto','qa052_contact_error_hold') ORDER BY TABLE_NAME";
    static final String FK_SQL = "SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE (TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('mensajes_contacto','qa052_contact_error_hold') AND REFERENCED_TABLE_NAME IS NOT NULL) OR (REFERENCED_TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_NAME IN ('mensajes_contacto','qa052_contact_error_hold'))";
    static final String GRANTS_SQL = "SELECT PRIVILEGE_TYPE FROM information_schema.SCHEMA_PRIVILEGES WHERE TABLE_SCHEMA=DATABASE() AND REPLACE(GRANTEE,CHAR(39),'')=CURRENT_USER()";
    private static final String ORIGINAL = "mensajes_contacto", HOLD = "qa052_contact_error_hold";
    private static final List<String> TABLES = List.of("usuarios","email_verification_tokens","empresas","clientes","tareas",ORIGINAL);
    private record Metadata(List<String> table, List<List<String>> columns, List<List<String>> indexes) {
        @Override public String toString() { return "CONTACT_METADATA_PRIVATE"; }
    }
    private record Snapshot(Map<String,Map<String,List<String>>> graph, LoopbackSmtpFixture.Observation mail) {
        @Override public String toString() { return "CONTACT_SNAPSHOT_PRIVATE"; }
    }
    private static final class Failure extends RuntimeException {
        final Code code;
        Failure(Code code) { super(code.name(), null, false, false); this.code = code; }
    }
    private final Data data;
    private final Object io = new Object(), work = new Object();
    private final List<Thread> workers = new ArrayList<>();
    private volatile Phase phase = Phase.RESERVING;
    private volatile Code code = Code.NONE;
    private volatile boolean failed, stopped, uncertain;
    private boolean reserveAttempted, renameAttempted, restoreAttempted, closeAttempted;
    private Connection connection;
    private Statement renameOriginal, restoreOriginal;
    private boolean renameReturned, restoreReturned, ddlCloseUnknown;
    private Throwable primaryOriginal, secondaryOriginal; // RAM only; never inspected or attached to a projected exception.
    private Metadata originalMetadata;
    private Snapshot baseline;
    private CompletableFuture<Void> restoreWork, closeWork;
    private CompletionStage<Void> restoreView, closeView;

    PrivacyContactErrorOracle(Data data) { require(data != null, Code.CONTACT_ADMISSION_REJECTED); this.data = data; }
    private static void require(boolean ok, Code code) { if (!ok) throw new Failure(code); }
    private void failed(Code own, Throwable original) {
        failed = true; if (code == Code.NONE) code = own;
        if (primaryOriginal == null) primaryOriginal = original; else if (secondaryOriginal == null) secondaryOriginal = original;
    }
    private Failure denied(Throwable original, Code fallback) {
        var own = original instanceof Failure f ? f.code : fallback; failed(own, original); return new Failure(own);
    }
    private void functional() throws Exception { require(!failed && !stopped, Code.CONTACT_ADMISSION_REJECTED); data.active(); require(!failed && !stopped, Code.CONTACT_ADMISSION_REJECTED); }
    private void identity() throws Exception {
        try { require(connection != null && connection.getAutoCommit() && !connection.isReadOnly(), Code.CONTACT_IDENTITY_REJECTED); data.identity(connection); }
        catch(Throwable original) { throw denied(original,Code.CONTACT_IDENTITY_REJECTED); }
    }
    private static List<String> immutable(List<String> values) { return Collections.unmodifiableList(new ArrayList<>(values)); }
    private List<List<String>> query(String fixedSql, int columns, int limit) throws Exception {
        var values = new ArrayList<List<String>>();
        try (var statement = connection.createStatement()) {
            statement.setQueryTimeout(5);
            try (var rows = statement.executeQuery(fixedSql)) {
                while (rows.next()) { require(values.size() < limit, Code.CONTACT_METADATA_REJECTED); var row = new ArrayList<String>();
                    for (int i=1;i<=columns;i++) row.add(rows.getString(i)); values.add(immutable(row)); }
            }
        }
        return List.copyOf(values);
    }
    private void setting(String fixedSql) throws Exception { try (var s=connection.createStatement()) { s.setQueryTimeout(5); s.execute(fixedSql); } }
    private Map<String,Metadata> metadata() throws Exception {
        identity(); var fk=query(FK_SQL,1,1); require(fk.size()==1 && "0".equals(fk.getFirst().getFirst()),Code.CONTACT_METADATA_REJECTED);
        var result=new LinkedHashMap<String,Metadata>();
        for (var table:query(TABLES_SQL,5,2)) {
            String name=table.getFirst(); require(Set.of(ORIGINAL,HOLD).contains(name) && !result.containsKey(name)
                    && "BASE TABLE".equals(table.get(1)) && "InnoDB".equals(table.get(2)),Code.CONTACT_METADATA_REJECTED);
            var columns=query("SELECT COLUMN_NAME,ORDINAL_POSITION,COLUMN_TYPE,IS_NULLABLE,COLUMN_DEFAULT,EXTRA,COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='"+name+"' ORDER BY ORDINAL_POSITION",7,64);
            var indexes=query("SELECT INDEX_NAME,NON_UNIQUE,SEQ_IN_INDEX,COLUMN_NAME,COLLATION,SUB_PART,INDEX_TYPE FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='"+name+"' ORDER BY INDEX_NAME,SEQ_IN_INDEX",7,128);
            require(!columns.isEmpty() && !indexes.isEmpty(),Code.CONTACT_METADATA_REJECTED);
            result.put(name,new Metadata(immutable(table.subList(1,5)),columns,indexes));
        }
        identity(); return Map.copyOf(result);
    }
    private Map<String,List<String>> rows(String table) throws Exception {
            require(TABLES.contains(table)||HOLD.equals(table),Code.CONTACT_METADATA_REJECTED);
            var values=new LinkedHashMap<String,List<String>>();
            try (var s=connection.createStatement()) { s.setQueryTimeout(5);
                try(var rows=s.executeQuery("SELECT * FROM "+table+" ORDER BY id")) { var m=rows.getMetaData();
                    while(rows.next()) { require(values.size()<20,Code.CONTACT_STATE_CHANGED); var row=new ArrayList<String>();
                        for(int i=1;i<=m.getColumnCount();i++) {
                            if(Set.of(Types.BINARY,Types.VARBINARY,Types.LONGVARBINARY).contains(m.getColumnType(i))) { var bytes=rows.getBytes(i);row.add(bytes==null?null:HexFormat.of().formatHex(bytes)); }
                            else row.add(rows.getString(i));
                        }
                        String id=HexFormat.of().formatHex(rows.getBytes("id"));require(!values.containsKey(id),Code.CONTACT_STATE_CHANGED);values.put(id,immutable(row));
                    }
                }
            }
            return Map.copyOf(values);
    }
    private Map<String,Map<String,List<String>>> graph() throws Exception {
        var graph=new LinkedHashMap<String,Map<String,List<String>>>(); identity();
        for (String table:TABLES) graph.put(table,rows(table));
        identity();return Map.copyOf(graph);
    }
    private void permissions() throws Exception {
        var grants=new HashSet<String>();for(var row:query(GRANTS_SQL,1,128))grants.add(row.getFirst());
        require(grants.containsAll(Set.of("ALTER","DROP","CREATE","INSERT")),Code.CONTACT_PERMISSION_REJECTED);
    }
    private LoopbackSmtpFixture.Observation mail() throws Exception {
        var m=data.mail();require(m!=null&&m.dataAttempts()>0&&m.queued()==0&&!m.failed()&&!m.closed()&&!m.dataPending()&&!m.framingPending()
                &&m.last()!=null&&m.last()==m.consumed()&&m.last().status()==LoopbackSmtpFixture.Status.ACCEPTED,Code.CONTACT_STATE_CHANGED);return m;
    }
    private static boolean sameMail(LoopbackSmtpFixture.Observation a,LoopbackSmtpFixture.Observation b) { return a.equals(b)&&a.last()==b.last()&&a.consumed()==b.consumed(); }
    private Snapshot snapshot() throws Exception { var before=mail();var g=graph();var after=mail();require(sameMail(before,after),Code.CONTACT_STATE_CHANGED);return new Snapshot(g,after); }
    private void unchanged() throws Exception { var now=snapshot();require(baseline.graph.equals(now.graph)&&sameMail(baseline.mail,now.mail),Code.CONTACT_STATE_CHANGED); }
    void baseline() {
        synchronized(io) { try {
            require(phase==Phase.RESERVING&&!reserveAttempted,Code.CONTACT_ADMISSION_REJECTED);functional();reserveAttempted=true;connection=data.reserve();
            functional(); // Retain a late original FIRST; STOP denies further preparation, cleanup still owns this connection.
            require(connection!=null,Code.CONTACT_IDENTITY_REJECTED);connection.setAutoCommit(true);connection.setNetworkTimeout(Runnable::run,10000);
            identity();setting("SET SESSION lock_wait_timeout = 3");setting("SET SESSION innodb_lock_wait_timeout = 3");
            var m=metadata();require(m.size()==1&&m.containsKey(ORIGINAL),Code.CONTACT_METADATA_REJECTED);originalMetadata=m.get(ORIGINAL);
            permissions();
            baseline=snapshot();functional();phase=Phase.BASELINED;
        } catch(Throwable original) { throw denied(original,Code.CONTACT_BASELINE_REJECTED); } }
    }
    private void ddl(String fixed) throws Exception {
        boolean inverse=RESTORE.equals(fixed);require((inverse||RENAME.equals(fixed))&&(inverse?restoreOriginal==null:renameOriginal==null),Code.CONTACT_RESTORE_UNCERTAIN);
        Statement statement;if(inverse)statement=restoreOriginal=connection.createStatement();else statement=renameOriginal=connection.createStatement(); // FIRST returned reference, separately retained for each DDL.
        try { statement.setQueryTimeout(5);statement.execute(fixed);if(inverse)restoreReturned=true;else renameReturned=true; }
        finally { try { statement.close(); } catch(Throwable original) { ddlCloseUnknown=true;throw original; } } // No retry or invented statement closure.
    }
    void armSearchFailure() {
        synchronized(io) { try {
            functional();require(phase==Phase.BASELINED&&!renameAttempted,Code.CONTACT_ADMISSION_REJECTED);identity();var m=metadata();
            require(m.size()==1&&originalMetadata.equals(m.get(ORIGINAL)),Code.CONTACT_METADATA_REJECTED);unchanged();permissions();functional();
            renameAttempted=true;phase=Phase.RENAME_ATTEMPTED;ddl(RENAME); // Intent BEFORE DDL; MySQL implicit commit, not rollback.
            identity();m=metadata();require(m.size()==1&&originalMetadata.equals(m.get(HOLD))&&baseline.graph.get(ORIGINAL).equals(rows(HOLD)),Code.CONTACT_RESTORE_UNCERTAIN);functional();phase=Phase.FAULT_ARMED;
        } catch(Throwable original) { var failure=denied(original,Code.CONTACT_RENAME_FAILED);if(renameAttempted)restoreAndAssertUnchanged();throw failure; } }
    }
    /** Revocation never uses active() and cannot undo a cleanup obligation. Future UI/ACK failure uses the same finally. */
    void invalidate() { stopped=true;failed=true; }
    private void launch(String name,Runnable body) {
        var thread=new Thread(body,name);thread.setDaemon(true);synchronized(work){workers.add(thread);}thread.start();
        // The source fixture retains these originals and awaits its private completion; UNKNOWN is never closure.
    }
    CompletionStage<Void> restoreAndAssertUnchanged() {
        synchronized(work) {
            if(restoreWork!=null)return restoreView;
            restoreWork=new CompletableFuture<>();restoreView=restoreWork.minimalCompletionStage();
            try { launch("crm052-contact-restore",()->{
                synchronized(io) { try {
                    if(!renameAttempted&&baseline==null) { require(!reserveAttempted||connection!=null,Code.CONTACT_RESTORE_UNCERTAIN);restoreWork.complete(null);return; }
                    identity();var m=metadata();
                    if(m.size()==1&&m.containsKey(HOLD)) {
                        require(originalMetadata.equals(m.get(HOLD))&&!restoreAttempted,Code.CONTACT_RESTORE_UNCERTAIN);
                        restoreAttempted=true;phase=Phase.RESTORE_ATTEMPTED;
                        try { ddl(RESTORE); } catch(Throwable original) { denied(original,Code.CONTACT_RESTORE_FAILED); } // Reconcile fixed metadata, never a second blind inverse.
                    } else require(m.size()==1&&originalMetadata.equals(m.get(ORIGINAL)),Code.CONTACT_RESTORE_UNCERTAIN);
                    m=metadata();require(m.size()==1&&originalMetadata.equals(m.get(ORIGINAL)),Code.CONTACT_RESTORE_UNCERTAIN);unchanged();identity();
                    require(!ddlCloseUnknown,Code.CONTACT_RESTORE_UNCERTAIN);phase=Phase.STATE_RESTORED;restoreWork.complete(null);
                } catch(Throwable original) { uncertain=true;denied(original,Code.CONTACT_RESTORE_FAILED); /* Original work stays pending, with refs/holder retained. */ } }
            }); } catch(Throwable original) { uncertain=true;denied(original,Code.CONTACT_RESTORE_UNCERTAIN); }
            return restoreView;
        }
    }
    CompletionStage<Void> closeOwned() {
        invalidate();synchronized(work) {
            if(closeWork!=null)return closeView;closeWork=new CompletableFuture<>();closeView=closeWork.minimalCompletionStage();
            restoreAndAssertUnchanged();restoreWork.whenComplete((unused,error)->{
                try { launch("crm052-contact-jdbc-close",()->{synchronized(io){try {
                    require(!closeAttempted,Code.CONTACT_CLOSE_UNKNOWN);closeAttempted=true;
                    if(connection!=null)data.close(connection);else require(!reserveAttempted,Code.CONTACT_CLOSE_UNKNOWN);
                    phase=Phase.CLOSED;closeWork.complete(null);
                } catch(Throwable original) { uncertain=true;denied(original,Code.CONTACT_CLOSE_UNKNOWN); } }}); }
                catch(Throwable original) { uncertain=true;denied(original,Code.CONTACT_CLOSE_UNKNOWN); }
            });return closeView;
        }
    }
    void awaitClosed() throws Exception {
        closeOwned();closeWork.get();List<Thread> original;synchronized(work){original=List.copyOf(workers);}for(var thread:original)thread.join();
        require(phase==Phase.CLOSED&&!uncertain,Code.CONTACT_CLOSE_UNKNOWN);
    }
    Phase phase() { return phase; } Code failureCode() { return code; } boolean uncertain() { return uncertain; }
    @Override public String toString() { return "CONTACT_ERROR_ORACLE_PRIVATE"; }
}
