package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.apache.catalina.LifecycleState;
import org.apache.catalina.startup.Tomcat;

/** Own operation ledger. Path is not identity: no effects without revalidated dev/ino. */
public final class PerimeterTemporaryFiles {
    private record Identity(String kind,String dev,String ino) { }
    private static final class Base {
        final int index; final String kind; Identity identity; int generation=1; String previousIdentity; Integer creatorIndex;
        Base(int index,String kind,Identity identity){this.index=index;this.kind=kind;this.identity=identity;}
    }
    static final class CauseTicket {
        private final Path path; private boolean consumed;
        private CauseTicket(Path path){this.path=path;}
    }
    private record Observation(Identity namespace,Identity target) { }
    private static final AtomicInteger NEXT=new AtomicInteger();
    private static final Map<Path,Base> BASES=new HashMap<>();
    private static final Map<Path,CauseTicket> CAUSES=new HashMap<>();
    private static Identity namespaceIdentity;
    private static final ObjectMapper JSON=new ObjectMapper();
    private PerimeterTemporaryFiles(){ }
    private static Path run(){return Path.of(System.getProperty("java.io.tmpdir")).toAbsolutePath().normalize();}
    private static String operation(){String value=System.getProperty("crm.qa.temp.operation","");if(!value.matches("[a-f0-9-]{36}"))throw new IllegalStateException("TEMP_OPERATION_REQUIRED");return value;}
    private static Path namespacePath(){return run().resolve("temporary-"+operation());}
    private static Identity decode(JsonNode row)throws IOException{
        String kind=row.path("kind").asText(),dev=row.path("dev").asText(),ino=row.path("ino").asText();
        if(!Set.of("file","directory").contains(kind)||!dev.matches("[0-9]+")||!ino.matches("[0-9]+")||ino.equals("0"))throw new IOException("TEMP_IDENTITY_UNAVAILABLE");
        return new Identity(kind,dev,ino);
    }
    private static Observation observe(Path path)throws IOException{
        Path ns=namespacePath(),target=path.toAbsolutePath().normalize();
        if(!target.startsWith(ns)||Files.isSymbolicLink(target)||!target.equals(target.toRealPath()))throw new IOException("TEMP_QUERY_PATH");
        String base="-",relative="-";
        if(!target.equals(ns)){Path within=ns.relativize(target);base=within.getName(0).toString();if(within.getNameCount()>1)relative=within.subpath(1,within.getNameCount()).toString();}
        String executable=System.getProperty("crm.qa.node.executable","");
        Path script=run().getParent().getParent().resolve("scripts/qa-perimeter-temporaries.mjs").normalize();
        if(!Path.of(executable).isAbsolute()||!Files.isRegularFile(Path.of(executable),LinkOption.NOFOLLOW_LINKS)||!script.toString().equals(System.getProperty("crm.qa.temp.probe")))throw new IOException("TEMP_PROBE_REQUIRED");
        Process child=new ProcessBuilder(executable,script.toString(),"probe",run().getFileName().toString(),operation(),base,relative).start();
        try{
            if(!child.waitFor(5,TimeUnit.SECONDS)){child.destroyForcibly();if(!child.waitFor(1,TimeUnit.SECONDS))throw new IOException("TEMP_PROBE_CLOSE");throw new IOException("TEMP_PROBE_TIMEOUT");}
            byte[] stdout=child.getInputStream().readNBytes(4097),stderr=child.getErrorStream().readNBytes(4097);
            if(child.exitValue()!=0||stderr.length!=0||stdout.length>4096)throw new IOException("TEMP_PROBE_REJECTED");
            JsonNode row=JSON.readTree(stdout);if(row.path("schema").asInt()!=1||!row.path("queryOnly").asBoolean())throw new IOException("TEMP_PROBE_SHAPE");
            Identity root=decode(row.path("namespace")),actual=decode(row.path("target"));
            if(!root.kind.equals("directory")||(actual.kind.equals("file")&&!"1".equals(row.path("links").asText())))throw new IOException("TEMP_LINK");
            return new Observation(root,actual);
        }catch(InterruptedException error){Thread.currentThread().interrupt();throw new IOException("TEMP_PROBE_INTERRUPTED",error);}
        finally{if(child.isAlive()){child.destroyForcibly();try{child.waitFor(1,TimeUnit.SECONDS);}catch(InterruptedException error){Thread.currentThread().interrupt();}}}
    }
    private static Path namespace()throws IOException{
        Path path=namespacePath();Observation actual=observe(path);
        if(namespaceIdentity==null)namespaceIdentity=actual.namespace;
        if(!namespaceIdentity.equals(actual.namespace))throw new IOException("TEMP_NAMESPACE_CHANGED");return path;
    }
    private static Identity current(Path path)throws IOException{
        Observation actual=observe(path);if(!Objects.equals(namespaceIdentity,actual.namespace))throw new IOException("TEMP_NAMESPACE_CHANGED");return actual.target;
    }
    public static synchronized Path create(String kind)throws IOException{
        if(!Set.of("FIXTURE","CAUSE").contains(kind))throw new IOException("TEMP_KIND");
        Path path=Files.createTempDirectory(namespace(),"crm-perimeter-");int index=NEXT.incrementAndGet();if(index>16)throw new IOException("TEMP_LIMIT");
        BASES.put(path,new Base(index,kind,current(path)));write(path,"created",false);return path;
    }
    private static Base checked(Path path)throws IOException{
        Base base=BASES.get(path);if(base==null||!path.getParent().equals(namespace()))throw new IOException("TEMP_UNOWNED");
        if(!base.identity.equals(current(path)))throw new IOException("TEMP_BASE_IDENTITY_CHANGED");return base;
    }
    private static void write(Path path,String stage,boolean absent)throws IOException{
        Base base=BASES.get(path);var row=new LinkedHashMap<String,Object>();
        row.put("schema",1);row.put("operation",operation());row.put("index",base.index);row.put("base",path.getFileName().toString());row.put("kind",base.kind);row.put("stage",stage);row.put("absent",absent);row.put("generation",base.generation);row.put("fileKey",base.identity.toString());
        if(base.generation==2)row.put("generationProof",Map.of("cause","TOMCAT_INIT_BASE_DIR_CATALINA_HOME","previousIdentity",base.previousIdentity,"creatorIndex",base.creatorIndex,"serverStillNew",true));
        Path ledger=run().resolve("temporary-ledger-"+operation());if(Files.isSymbolicLink(ledger)||!ledger.equals(ledger.toRealPath()))throw new IOException("TEMP_LEDGER_ROOT");
        Files.writeString(ledger.resolve(stage+"-"+base.index+".json"),JSON.writeValueAsString(row)+"\n",StandardOpenOption.CREATE_NEW);
    }
    private static void collect(Path base,Path node,Map<Path,Identity> tree,int depth)throws IOException{
        checked(base);if(depth>8||tree.size()>=128)throw new IOException("TEMP_TREE_LIMIT");
        Identity identity=current(node);tree.put(node,identity);
        if(identity.kind.equals("directory"))try(var children=Files.newDirectoryStream(node)){for(Path child:children)collect(base,child,tree,depth+1);}
    }
    public static synchronized void remove(Path path)throws IOException{
        checked(path);var tree=new LinkedHashMap<Path,Identity>();collect(path,path,tree,0);
        for(Path node:tree.keySet().stream().sorted(Comparator.reverseOrder()).toList()){
            checked(path);
            for(Path parent=node.getParent();parent!=null&&parent.startsWith(path);parent=parent.getParent())if(!Objects.equals(tree.get(parent),current(parent)))throw new IOException("TEMP_TREE_CHANGED");
            if(!tree.get(node).equals(current(node)))throw new IOException("TEMP_TREE_CHANGED");
            Files.delete(node);
        }
        if(Files.exists(path,LinkOption.NOFOLLOW_LINKS))throw new IOException("TEMP_REMOVE_INCOMPLETE");write(path,"closed",true);
    }
    static synchronized CauseTicket beginCauseRecreation(Path path)throws IOException{
        Base base=checked(path);if(!base.kind.equals("CAUSE")||base.generation!=1||CAUSES.containsKey(path))throw new IOException("TEMP_CAUSE_STATE");
        // Empty-only disposal of the exact first generation; no general rebinding method exists.
        checked(path);Files.delete(path);CauseTicket ticket=new CauseTicket(path);CAUSES.put(path,ticket);return ticket;
    }
    static synchronized boolean recreateCause(CauseTicket ticket,Path second)throws Exception{
        if(ticket==null||ticket.consumed||CAUSES.get(ticket.path)!=ticket||Files.exists(ticket.path,LinkOption.NOFOLLOW_LINKS))throw new IOException("TEMP_CAUSE_STATE");
        Base base=BASES.get(ticket.path),creator=checked(second);
        if(base==null||!base.kind.equals("CAUSE")||!creator.kind.equals("CAUSE")||second.equals(ticket.path)||!ticket.path.toString().equals(System.getProperty("catalina.home")))throw new IOException("TEMP_CAUSE_SCOPE");
        Tomcat tomcat=new Tomcat();tomcat.setBaseDir(second.toString());
        try{
            var server=tomcat.getServer();
            if(server.getState()!=LifecycleState.NEW||!server.getCatalinaHome().toPath().equals(ticket.path)||!server.getCatalinaBase().toPath().equals(second))throw new IOException("TEMP_CAUSE_PROOF");
            Identity generation=current(ticket.path);if(!generation.kind.equals("directory"))throw new IOException("TEMP_CAUSE_PROOF");
            try(var children=Files.newDirectoryStream(ticket.path)){if(children.iterator().hasNext())throw new IOException("TEMP_CAUSE_NOT_EMPTY");}
            base.previousIdentity=base.identity.toString();base.identity=generation;base.generation=2;base.creatorIndex=creator.index;ticket.consumed=true;return true;
        }finally{tomcat.destroy();}
    }
}
