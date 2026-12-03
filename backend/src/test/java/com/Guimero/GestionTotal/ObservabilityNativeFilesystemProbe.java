package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Observability.PrivateLogFiles;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Comparator;

/** Explicit POSIX native test entrypoint, not discovered as default JUnit or used as Windows evidence. */
public final class ObservabilityNativeFilesystemProbe {
    private static final Instant START=Instant.parse("2030-01-02T03:04:05Z");
    private static final String ID="12345678-1234-4234-8234-123456789abc",YOUNG="abcdefab-1234-4234-8234-123456789abc";
    private static final class Time extends Clock{
        Instant now=START;public Instant instant(){return now;}public ZoneId getZone(){return ZoneOffset.UTC;}public Clock withZone(ZoneId zone){return this;}
    }
    private static List<Path> segments(Path root)throws Exception{try(var files=Files.list(root)){return files.filter(x->x.getFileName().toString().startsWith("events-")).toList();}}
    private static String rows(Path root)throws Exception{var out=new StringBuilder();for(var file:segments(root))out.append(Files.readString(file));return out.toString();}
    private static void require(boolean value){if(!value)throw new IllegalStateException("NATIVE_FILESYSTEM_ASSERTION_FAILED");}
    private static void rejected(Checked operation)throws Exception{
        try{operation.run();throw new IllegalStateException("UNSAFE_PATH_ACCEPTED");}
        catch(IOException expected){require("PRIVATE_OPERATIONAL_LOG_STORAGE_UNSAFE".equals(expected.getMessage()));}
    }
    @FunctionalInterface private interface Checked {void run()throws Exception;}
    public static void main(String[] args){
        boolean complete=false;Path base=null;int cases=0;String stage="PROVIDER";boolean byteBound=true;long maxSegmentBytes=0;
        try{
            require(args.length==0&&Runtime.version().feature()==21);base=Files.createTempDirectory("qa058-native-posix-");
            require(Files.getFileStore(base).supportsFileAttributeView("posix"));
            stage="SYMLINK";Path target=base.resolve("owned-target");
            try(var store=new PrivateLogFiles(target,Clock.fixed(Instant.parse("2030-01-02T03:04:05Z"),ZoneOffset.UTC),true)){
                store.appendHttp("12345678-1234-4234-8234-123456789abc","GET",200,0,false);
            }
            Path link=base.resolve("controlled-link");Files.createSymbolicLink(link,target);
            rejected(()->{try(var store=new PrivateLogFiles(link,Clock.systemUTC(),true)){};});require(Files.isSymbolicLink(link)&&Files.exists(target.resolve(".store-id")));cases++;
            stage="ROOT_FILE_KEY";Path root=base.resolve("key-root"),previous=base.resolve("key-root-before");
            try(var store=new PrivateLogFiles(root,Clock.systemUTC(),true)){
                Files.move(root,previous);Files.createDirectory(root,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
                rejected(()->store.appendHttp("12345678-1234-4234-8234-123456789abc","GET",200,0,false));cases++;
            }
            stage="RETENTION_BOUNDARY";var time=new Time();Path expiry=base.resolve("expiry");
            try(var store=new PrivateLogFiles(expiry,time,true)){
                store.appendHttp(ID,"GET",200,0,false);Files.setLastModifiedTime(segments(expiry).getFirst(),FileTime.from(START.plus(Duration.ofDays(999))));
                time.now=START.plus(Duration.ofHours(168)).minusNanos(1);require(store.purgeExpired()==0&&!rows(expiry).isEmpty());
                time.now=START.plus(Duration.ofHours(168));require(store.purgeExpired()==1&&segments(expiry).isEmpty());cases++;
            }
            stage="MIXED_STARTUP_REWRITE";time=new Time();Path mixed=base.resolve("mixed");
            try(var store=new PrivateLogFiles(mixed,time,true)){store.appendHttp(ID,"GET",200,0,false);time.now=START.plusSeconds(1800);store.appendHttp(YOUNG,"GET",200,0,false);}
            time.now=START.plus(Duration.ofHours(168));
            try(var store=new PrivateLogFiles(mixed,time,false)){
                require(store.purgedAtOpen()==0&&!rows(mixed).contains(ID)&&rows(mixed).contains(YOUNG));
                time.now=START.plus(Duration.ofHours(168)).plusSeconds(1800);require(store.purgeExpired()==1&&segments(mixed).isEmpty());cases++;
            }
            stage="HOUR_ROTATION_AND_CLOCK";time=new Time();Path hourly=base.resolve("hourly");
            try(var store=new PrivateLogFiles(hourly,time,true)){
                store.appendHttp(ID,"GET",200,0,false);time.now=START.plusSeconds(3599);store.appendHttp(ID,"GET",200,0,false);require(segments(hourly).size()==1);
                time.now=START.plusSeconds(3600);store.appendHttp(YOUNG,"GET",200,0,false);require(segments(hourly).size()==2&&rows(hourly).contains(START.toString()));
                time.now=START;rejected(()->store.appendHttp(ID,"GET",200,0,false));cases++;
            }
            stage="WRITER_EXCLUSION";Path locking=base.resolve("locking");
            try(var store=new PrivateLogFiles(locking,Clock.fixed(START,ZoneOffset.UTC),true)){
                rejected(()->{try(var second=new PrivateLogFiles(locking,Clock.fixed(START,ZoneOffset.UTC),false)){};});
                store.appendHttp(ID,"GET",200,0,false);require(!rows(locking).isEmpty());cases++;
            }
            stage="BYTE_ROTATION";Path bytes=base.resolve("bytes");
            try(var store=new PrivateLogFiles(bytes,Clock.fixed(START,ZoneOffset.UTC),true)){for(int i=0;i<6000;i++)store.appendHttp(ID,"GET",200,0,false);}
            require(segments(bytes).size()>=2);for(var file:segments(bytes))maxSegmentBytes=Math.max(maxSegmentBytes,Files.size(file));byteBound=maxSegmentBytes<=1024L*1024L;cases++;
            stage="COMPLETE";
            complete=true;
        }catch(Exception failure){/* Only fixed metadata below; never provider paths/messages/Throwable. */}
        finally{
            if(base!=null)try(var paths=Files.walk(base)){for(var entry:paths.sorted(Comparator.reverseOrder()).toList())Files.delete(entry);}
            catch(Exception cleanup){complete=false;}
            System.out.println("QA058_NATIVE_FILESYSTEM complete="+complete+" cases="+cases+" byteBound="+byteBound+" maxSegmentBytes="+maxSegmentBytes+" stage="+stage+" scope=POSIX_ONLY_NOT_WINDOWS");
        }
        if(!complete||!byteBound)System.exit(1);
    }
}
