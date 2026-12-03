package com.Guimero.GestionTotal.Observability;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.AclEntry;
import java.nio.file.attribute.AclEntryPermission;
import java.nio.file.attribute.AclEntryType;
import java.nio.file.attribute.AclFileAttributeView;
import java.nio.file.attribute.BasicFileAttributes;
import java.nio.file.attribute.FileAttribute;
import java.nio.file.attribute.PosixFileAttributeView;
import java.nio.file.attribute.PosixFilePermissions;
import java.nio.file.attribute.UserPrincipal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/** Dedicated operational records only. Never an appender for framework/SQL/application messages. */
public final class PrivateLogFiles implements AutoCloseable {
    public static final Duration RETENTION=Duration.ofHours(168);
    private static final long ROTATE_BYTES=1024*1024;
    private static final Duration ROTATE_AGE=Duration.ofHours(1);
    private static final Pattern RECORD=Pattern.compile("\\{\"schema\":1,\"event\":\"http_completed\",\"at\":\"([0-9TZ:.-]{20,40})\",\"correlationId\":\"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\",\"method\":\"(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE|OTHER)\",\"status\":[1-5][0-9]{2},\"outcome\":\"(?:FAILED|SERVER_ERROR|CLIENT_ERROR|REDIRECT|SUCCESS)\",\"durationMs\":[0-9]{1,8}\\}");
    private final Path root;
    private final Clock clock;
    private final boolean posix;
    private final UserPrincipal owner;
    private final Object rootKey;
    private final String storeId;
    private final Pattern names;
    private FileChannel leaseChannel,activeChannel;
    private FileLock lease;
    private Path active;
    private Object activeKey;
    private Instant activeSince,lastTime;
    private long activeBytes;
    private boolean closed;
    private int purgedAtOpen;

    public PrivateLogFiles(Path directory,Clock clock,boolean create) throws IOException {
        this.root=directory.toAbsolutePath().normalize();this.clock=Objects.requireNonNull(clock);
        Path ancestor=root;while(!Files.exists(ancestor,LinkOption.NOFOLLOW_LINKS)){ancestor=ancestor.getParent();if(ancestor==null)throw unsafe();}
        this.posix=Files.getFileStore(ancestor).supportsFileAttributeView(PosixFileAttributeView.class);
        if(!posix&&Files.getFileAttributeView(ancestor,AclFileAttributeView.class)==null)throw unsafe();
        UserPrincipal windowsOwner=null;
        if(!posix)windowsOwner=root.getFileSystem().getUserPrincipalLookupService().lookupPrincipalByName(System.getProperty("user.name"));
        Path at=root.getRoot();
        for(Path part:root){at=at.resolve(part);if(Files.exists(at,LinkOption.NOFOLLOW_LINKS)){if(Files.isSymbolicLink(at)||!Files.isDirectory(at,LinkOption.NOFOLLOW_LINKS))throw unsafe();}
            else{if(!create)throw unsafe();Files.createDirectory(at,attributes(true,windowsOwner));}}
        // Obtain effective owner outside this store: a rejected contender must never inject a
        // foreign filename into the active writer's strict inventory before acquiring its lease.
        checkPermissions(root,true,windowsOwner);
        Path probeDirectory=Files.createTempDirectory("crm-log-owner-",attributes(true,windowsOwner));
        Path probe=probeDirectory.resolve(".owner-"+UUID.randomUUID());UserPrincipal effective;
        try(var channel=FileChannel.open(probe,Set.of(StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS),attributes(false,windowsOwner))){effective=Files.getOwner(probe,LinkOption.NOFOLLOW_LINKS);}
        finally{try{Files.deleteIfExists(probe);}finally{Files.deleteIfExists(probeDirectory);}}
        this.owner=effective;checkPermissions(root,true,owner);this.rootKey=Files.readAttributes(root,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS).fileKey();
        if(rootKey==null)throw unsafe();
        Path marker=root.resolve(".store-id");String id;
        if(!Files.exists(marker,LinkOption.NOFOLLOW_LINKS)){
            if(!create)throw unsafe();id=UUID.randomUUID().toString();
            try(var channel=newFile(marker)){write(channel,(id+"\n").getBytes(StandardCharsets.US_ASCII));channel.force(true);}
        }else{checkPermissions(marker,false,owner);if(Files.size(marker)!=37)throw unsafe();id=Files.readString(marker,StandardCharsets.US_ASCII).strip();}
        if(!id.matches("[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}"))throw unsafe();
        this.storeId=id;this.names=Pattern.compile("events-"+Pattern.quote(storeId)+"-([0-9]{13})-[a-f0-9-]{36}\\.jsonl");
        Path lock=root.resolve(".writer.lock");
        try{
            if(!Files.exists(lock,LinkOption.NOFOLLOW_LINKS)){try(var channel=newFile(lock)){channel.force(true);}}
            checkPermissions(lock,false,owner);leaseChannel=FileChannel.open(lock,Set.of(StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS));lease=leaseChannel.tryLock();if(lease==null)throw unsafe();
            purgedAtOpen=purgeExpired();
        }catch(Exception failure){if(leaseChannel!=null)leaseChannel.close();throw unsafe();}
    }
    private FileAttribute<?>[] attributes(boolean directory,UserPrincipal windowsOwner){
        if(posix)return new FileAttribute<?>[]{PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString(directory?"rwx------":"rw-------"))};
        var entry=AclEntry.newBuilder().setType(AclEntryType.ALLOW).setPrincipal(windowsOwner).setPermissions(EnumSet.allOf(AclEntryPermission.class)).build();
        return new FileAttribute<?>[]{new FileAttribute<List<AclEntry>>(){public String name(){return "acl:acl";}public List<AclEntry> value(){return List.of(entry);}}};
    }
    private void checkPermissions(Path path,boolean directory,UserPrincipal expected) throws IOException {
        if(Files.isSymbolicLink(path)||directory!=Files.isDirectory(path,LinkOption.NOFOLLOW_LINKS)||!directory&&!Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS))throw unsafe();
        var actual=Files.getOwner(path,LinkOption.NOFOLLOW_LINKS);if(expected!=null&&!actual.equals(expected))throw unsafe();
        if(posix){if(!Files.getPosixFilePermissions(path,LinkOption.NOFOLLOW_LINKS).equals(PosixFilePermissions.fromString(directory?"rwx------":"rw-------")))throw unsafe();}
        else{var acl=Files.getFileAttributeView(path,AclFileAttributeView.class,LinkOption.NOFOLLOW_LINKS).getAcl();
            if(acl.size()!=1||acl.get(0).type()!=AclEntryType.ALLOW||!acl.get(0).principal().equals(actual)||!acl.get(0).permissions().containsAll(EnumSet.allOf(AclEntryPermission.class)))throw unsafe();}
    }
    private void validateRoot() throws IOException {
        if(closed||lease==null||!lease.isValid())throw unsafe();Path at=root.getRoot();for(Path part:root){at=at.resolve(part);if(Files.isSymbolicLink(at))throw unsafe();}
        checkPermissions(root,true,owner);if(!Objects.equals(rootKey,Files.readAttributes(root,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS).fileKey()))throw unsafe();
    }
    private FileChannel newFile(Path path) throws IOException {return FileChannel.open(path,Set.of(StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS),attributes(false,owner));}
    private static void write(FileChannel channel,byte[] bytes)throws IOException{var buffer=ByteBuffer.wrap(bytes);while(buffer.hasRemaining()){if(channel.write(buffer)<=0)throw unsafe();}}
    private Instant now() throws IOException {Instant current=clock.instant();if(current.toEpochMilli()<0||current.toEpochMilli()>9999999999999L||lastTime!=null&&current.isBefore(lastTime))throw unsafe();lastTime=current;return current;}
    public int purgedAtOpen(){return purgedAtOpen;}
    public synchronized void appendHttp(String correlation,String method,int status,long duration,boolean failed) throws IOException {
        if(!correlation.matches("[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}")||!Set.of("GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS","TRACE","OTHER").contains(method)||status<100||status>599||duration<0||duration>86400000)throw unsafe();
        validateRoot();Instant current=now();purge(current);
        String outcome=failed?"FAILED":status>=500?"SERVER_ERROR":status>=400?"CLIENT_ERROR":status>=300?"REDIRECT":"SUCCESS";
        byte[] line=("{\"schema\":1,\"event\":\"http_completed\",\"at\":\""+current+"\",\"correlationId\":\""+correlation+"\",\"method\":\""+method+"\",\"status\":"+status+",\"outcome\":\""+outcome+"\",\"durationMs\":"+duration+"}\n").getBytes(StandardCharsets.UTF_8);
        if(line.length>ROTATE_BYTES)throw unsafe();
        if(activeChannel!=null&&(activeBytes+line.length>ROTATE_BYTES||!current.isBefore(activeSince.plus(ROTATE_AGE))))closeActive();
        if(activeChannel==null){activeSince=current;active=root.resolve("events-"+storeId+"-"+String.format(Locale.ROOT,"%013d",current.toEpochMilli())+"-"+UUID.randomUUID()+".jsonl");activeChannel=newFile(active);activeKey=Files.readAttributes(active,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS).fileKey();if(activeKey==null)throw unsafe();activeBytes=0;}
        checkPermissions(active,false,owner);if(!Objects.equals(activeKey,Files.readAttributes(active,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS).fileKey()))throw unsafe();
        write(activeChannel,line);activeChannel.force(false);activeBytes+=line.length;
    }
    public synchronized int purgeExpired() throws IOException {validateRoot();return purge(now());}
    private int purge(Instant current) throws IOException {
        int deleted=0,count=0;var candidates=new ArrayList<Path>();
        try(var entries=Files.newDirectoryStream(root)){
            for(Path path:entries){if(++count>16384)throw unsafe();String name=path.getFileName().toString();if(Set.of(".store-id",".writer.lock").contains(name))continue;
                var matcher=names.matcher(name);if(!matcher.matches())throw unsafe();checkPermissions(path,false,owner);
                Instant created=Instant.ofEpochMilli(Long.parseLong(matcher.group(1)));
                if(created.isAfter(current))throw unsafe();
                if(!current.isBefore(created.plus(RETENTION)))candidates.add(path);
            }
        }
        // Snapshot names before creating temporary replacements; never treat a clean prefix as valid.
        for(Path path:candidates){
            if(path.equals(active))closeActive();checkPermissions(path,false,owner);
            if(Files.size(path)>ROTATE_BYTES+1024)throw unsafe();String text=Files.readString(path,StandardCharsets.UTF_8);
            if(!text.endsWith("\n"))throw unsafe();var retained=new StringBuilder();boolean removed=false;
            for(String line:text.split("\n")){
                var record=RECORD.matcher(line);if(!record.matches())throw unsafe();Instant at;
                try{at=Instant.parse(record.group(1));}catch(RuntimeException malformed){throw unsafe();}
                if(at.isAfter(current))throw unsafe();
                if(!current.isBefore(at.plus(RETENTION)))removed=true;else retained.append(line).append('\n');
            }
            if(!removed)continue;
            if(retained.length()==0){Files.delete(path);deleted++;continue;}
            Path temporary=root.resolve(".rewrite-"+UUID.randomUUID());
            try{try(var channel=newFile(temporary)){write(channel,retained.toString().getBytes(StandardCharsets.UTF_8));channel.force(true);}
                Files.move(temporary,path,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
            }finally{Files.deleteIfExists(temporary);}
        }
        return deleted;
    }
    private void closeActive() throws IOException {if(activeChannel!=null){var channel=activeChannel;activeChannel=null;active=null;activeKey=null;activeBytes=0;try{channel.force(false);}finally{channel.close();}}}
    @Override public synchronized void close() throws IOException {if(closed)return;closed=true;try{closeActive();}finally{try{if(lease!=null)lease.release();}finally{if(leaseChannel!=null)leaseChannel.close();}}}
    private static IOException unsafe(){return new IOException("PRIVATE_OPERATIONAL_LOG_STORAGE_UNSAFE");}
}
