package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Observability.PrivateLogFiles;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.AclEntry;
import java.nio.file.attribute.AclEntryPermission;
import java.nio.file.attribute.AclEntryType;
import java.nio.file.attribute.AclFileAttributeView;
import java.nio.file.attribute.BasicFileAttributes;
import java.nio.file.attribute.FileTime;
import java.nio.file.attribute.PosixFileAttributeView;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.junit.jupiter.api.io.TempDir;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Real own filesystem/clock. No provider capability is converted to a synthetic native PASS. */
class ObservabilityPrivateLogFilesTest {
    @TempDir Path temporary;
    private static final Instant START=Instant.parse("2030-01-02T03:04:05Z");
    private static final String FIRST="12345678-1234-4234-8234-123456789abc",SECOND="abcdefab-1234-4234-8234-123456789abc";
    static final class MutableClock extends Clock {
        private Instant value;MutableClock(Instant value){this.value=value;}void set(Instant next){value=next;}
        @Override public ZoneId getZone(){return ZoneOffset.UTC;}
        @Override public Clock withZone(ZoneId zone){return this;}
        @Override public Instant instant(){return value;}
    }
    private static List<Path> segments(Path root)throws IOException{try(var stream=Files.list(root)){return stream.filter(p->p.getFileName().toString().startsWith("events-")).sorted().toList();}}
    private static String records(Path root)throws IOException{var text=new StringBuilder();for(var path:segments(root))text.append(Files.readString(path));return text.toString();}
    private static void unsafe(Executable action){var error=assertThrows(IOException.class,action);assertEquals("PRIVATE_OPERATIONAL_LOG_STORAGE_UNSAFE",error.getMessage());}
    private Path root(String name){return temporary.resolve(name);}
    private static void privatePermissions(Path path,boolean directory)throws IOException{
        if(Files.getFileStore(path).supportsFileAttributeView(PosixFileAttributeView.class)){
            assertEquals(PosixFilePermissions.fromString(directory?"rwx------":"rw-------"),Files.getPosixFilePermissions(path));
        }else{
            var acl=Files.getFileAttributeView(path,AclFileAttributeView.class).getAcl();assertEquals(1,acl.size());
            assertEquals(AclEntryType.ALLOW,acl.getFirst().type());assertEquals(Files.getOwner(path),acl.getFirst().principal());
            assertTrue(acl.getFirst().permissions().containsAll(EnumSet.allOf(AclEntryPermission.class)));
        }
        assertNotNull(Files.readAttributes(path,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS).fileKey());
    }

    @Test void writesOnlyFixedSchemaUtcValuesWithPrivateNativePermissions() throws Exception {
        Path root=root("private");var clock=new MutableClock(START);
        try(var store=new PrivateLogFiles(root,clock,true)){
            int[] statuses={100,200,302,401,403,413,429,500,599};
            for(int status:statuses)store.appendHttp(FIRST,"GET",status,86400000,false);
            store.appendHttp(SECOND,"OTHER",200,0,true);privatePermissions(root,true);
            try(var stream=Files.list(root)){for(var file:stream.toList())privatePermissions(file,false);}
        }
        var mapper=new ObjectMapper();String[] lines=records(root).strip().split("\n");assertEquals(10,lines.length);
        Set<String> expected=Set.of("schema","event","at","correlationId","method","status","outcome","durationMs");
        for(String line:lines){var event=mapper.readTree(line);Set<String> names=new HashSet<>();event.fieldNames().forEachRemaining(names::add);assertEquals(expected,names);
            assertEquals(START,Instant.parse(event.get("at").asText()));assertEquals("http_completed",event.get("event").asText());assertEquals(1,event.get("schema").asInt());}
        assertEquals("FAILED",mapper.readTree(lines[9]).get("outcome").asText());
    }

    @Test void rejectsArbitraryEventFieldsBeforeWritingAndKeepsTheGoodRecord() throws Exception {
        Path root=root("invalid");try(var store=new PrivateLogFiles(root,new MutableClock(START),true)){
            store.appendHttp(FIRST,"GET",200,1,false);
            for(String id:List.of("synthetic-canary@example.invalid",FIRST+"\r\nInjected:value",FIRST.toUpperCase(Locale.ROOT)))unsafe(()->store.appendHttp(id,"GET",200,0,false));
            unsafe(()->store.appendHttp(FIRST,"GET /private?token=canary",200,0,false));
            for(int status:new int[]{99,600})unsafe(()->store.appendHttp(FIRST,"GET",status,0,false));
            for(long duration:new long[]{-1,86400001})unsafe(()->store.appendHttp(FIRST,"GET",200,duration,false));
        }
        assertEquals(1,records(root).lines().count());assertFalse(records(root).contains("canary"));
    }

    @Test void expiresExactlyAt168HoursNotBeforeAndDoesNotTrustMtime() throws Exception {
        Path root=root("boundary");var clock=new MutableClock(START);
        try(var store=new PrivateLogFiles(root,clock,true)){
            store.appendHttp(FIRST,"GET",200,0,false);Files.setLastModifiedTime(segments(root).getFirst(),FileTime.from(START.plus(Duration.ofDays(999))));
            clock.set(START.plus(PrivateLogFiles.RETENTION).minusNanos(1));assertEquals(0,store.purgeExpired());assertTrue(records(root).contains(FIRST));
            clock.set(START.plus(PrivateLogFiles.RETENTION));assertEquals(1,store.purgeExpired());assertTrue(segments(root).isEmpty());
        }
    }

    @Test void startupPurgesExpiredRowsInMixedSegmentButKeepsYoungRowsWithoutRenewingAge() throws Exception {
        Path root=root("mixed");var clock=new MutableClock(START);
        try(var store=new PrivateLogFiles(root,clock,true)){
            store.appendHttp(FIRST,"GET",200,0,false);clock.set(START.plusSeconds(1800));store.appendHttp(SECOND,"POST",201,0,false);assertEquals(1,segments(root).size());
        }
        clock.set(START.plus(PrivateLogFiles.RETENTION));
        try(var store=new PrivateLogFiles(root,clock,false)){
            assertEquals(0,store.purgedAtOpen());assertFalse(records(root).contains(FIRST));assertTrue(records(root).contains(SECOND));
            privatePermissions(segments(root).getFirst(),false);
            clock.set(START.plus(PrivateLogFiles.RETENTION).plusSeconds(1800));assertEquals(1,store.purgeExpired());assertTrue(segments(root).isEmpty());
        }
    }

    @Test void appendPurgesBeforeNewRecordAndCloseReleasesExclusiveWriter() throws Exception {
        Path root=root("lock");var clock=new MutableClock(START);var first=new PrivateLogFiles(root,clock,true);
        try{
            first.appendHttp(FIRST,"GET",200,0,false);unsafe(()->new PrivateLogFiles(root,clock,false));
            clock.set(START.plus(PrivateLogFiles.RETENTION));first.appendHttp(SECOND,"GET",200,0,false);
            assertFalse(records(root).contains(FIRST));assertTrue(records(root).contains(SECOND));
        }finally{first.close();first.close();}
        unsafe(()->first.appendHttp(FIRST,"GET",200,0,false));
        try(var reopened=new PrivateLogFiles(root,clock,false)){assertEquals(0,reopened.purgeExpired());}
    }

    @Test void rotatesAtHourBoundaryWithoutChangingStoredEventTimestamp() throws Exception {
        Path root=root("hour");var clock=new MutableClock(START);
        try(var store=new PrivateLogFiles(root,clock,true)){
            store.appendHttp(FIRST,"GET",200,0,false);clock.set(START.plusSeconds(3599));store.appendHttp(FIRST,"GET",200,0,false);assertEquals(1,segments(root).size());
            clock.set(START.plusSeconds(3600));store.appendHttp(SECOND,"GET",200,0,false);assertEquals(2,segments(root).size());
        }
        assertTrue(records(root).contains(START.toString()));
    }

    @Test void eachRotatedSegmentHonorsRequestedOneMiBByteBound() throws Exception {
        Path root=root("bytes");try(var store=new PrivateLogFiles(root,new MutableClock(START),true)){
            for(int i=0;i<6000;i++)store.appendHttp(FIRST,"GET",200,0,false);
        }
        assertTrue(segments(root).size()>=2);
        for(var file:segments(root))assertTrue(Files.size(file)<=1024L*1024L,"segment exceeds the requested byte threshold");
    }

    @Test void clockRollbackAndUnknownFilesFailClosedWithoutRemovingTheUnknownSentinel() throws Exception {
        Path root=root("unsafe");var clock=new MutableClock(START);
        try(var store=new PrivateLogFiles(root,clock,true)){
            store.appendHttp(FIRST,"GET",200,0,false);clock.set(START.minusNanos(1));unsafe(()->store.appendHttp(SECOND,"GET",200,0,false));
            clock.set(START);Path sentinel=root.resolve("unrecognized-file");Files.writeString(sentinel,"synthetic-sentinel");
            unsafe(store::purgeExpired);assertTrue(Files.exists(sentinel));assertTrue(Files.readString(sentinel).equals("synthetic-sentinel"));
        }
    }

    @Test void corruptOldRecordsAreRejectedWithoutDeletingOrPrintingTheirContents() throws Exception {
        Path root=root("corrupt");var clock=new MutableClock(START);
        try(var store=new PrivateLogFiles(root,clock,true)){store.appendHttp(FIRST,"GET",200,0,false);}
        Path file=segments(root).getFirst();Files.writeString(file,"synthetic-private-corrupt-data\n",StandardOpenOption.TRUNCATE_EXISTING);
        clock.set(START.plus(PrivateLogFiles.RETENTION));unsafe(()->new PrivateLogFiles(root,clock,false));
        assertTrue(Files.exists(file));assertTrue(Files.readString(file).equals("synthetic-private-corrupt-data\n"));
    }

    @Test void refusesMissingMaintenanceStoreAndMalformedIdentityWithoutCreatingFallbackStore() throws Exception {
        Path missing=root("missing");unsafe(()->new PrivateLogFiles(missing,new MutableClock(START),false));assertFalse(Files.exists(missing));
        Path root=root("identity");try(var store=new PrivateLogFiles(root,new MutableClock(START),true)){}
        Files.writeString(root.resolve(".store-id"),"not-an-owned-store",StandardOpenOption.TRUNCATE_EXISTING);
        unsafe(()->new PrivateLogFiles(root,new MutableClock(START),false));
    }

    @Test void nativeInsecurePermissionChangeIsRejectedWithoutPermissiveFallback() throws Exception {
        Path root=root("permissions");try(var store=new PrivateLogFiles(root,new MutableClock(START),true)){
            store.appendHttp(FIRST,"GET",200,0,false);
            if(Files.getFileStore(root).supportsFileAttributeView(PosixFileAttributeView.class)){
                var original=Files.getPosixFilePermissions(root);
                try{Files.setPosixFilePermissions(root,PosixFilePermissions.fromString("rwxr-----"));unsafe(()->store.appendHttp(SECOND,"GET",200,0,false));}
                finally{Files.setPosixFilePermissions(root,original);}
            }else{
                var view=Files.getFileAttributeView(root,AclFileAttributeView.class);var original=view.getAcl();
                var permissions=EnumSet.allOf(AclEntryPermission.class);permissions.remove(AclEntryPermission.DELETE);
                var restricted=AclEntry.newBuilder(original.getFirst()).setPermissions(permissions).build();
                try{view.setAcl(List.of(restricted));unsafe(()->store.appendHttp(SECOND,"GET",200,0,false));}
                finally{view.setAcl(original);}
            }
            assertEquals(1,records(root).lines().count());privatePermissions(root,true);
        }
    }

    @Test void replacementOfOpenStoreIsBlockedOrRejectedWithoutWritingToReplacement() throws Exception {
        Path root = root("root-replacement");
        Path parked = temporary.resolve("parked-store");
        try (var store = new PrivateLogFiles(root, new MutableClock(START), true)) {
            store.appendHttp(FIRST, "GET", 200, 0, false);
            String originalRecords = records(root);
            var posix = Files.getFileStore(root).supportsFileAttributeView(PosixFileAttributeView.class);
            var acl = posix ? null : Files.getFileAttributeView(root, AclFileAttributeView.class).getAcl();
            try {
                Files.move(root, parked);
            } catch (IOException blocked) {
                assertTrue(Files.isDirectory(root));
                store.appendHttp(SECOND, "GET", 200, 0, false);
                assertEquals(2, records(root).lines().count());
                return;
            }
            Files.createDirectory(root);
            if (posix) Files.setPosixFilePermissions(root, PosixFilePermissions.fromString("rwx------"));
            else Files.getFileAttributeView(root, AclFileAttributeView.class).setAcl(acl);
            Path sentinel = root.resolve("synthetic-sentinel");
            Files.writeString(sentinel, "unchanged");
            unsafe(() -> store.appendHttp(SECOND, "GET", 200, 0, false));
            assertEquals("unchanged", Files.readString(sentinel));
            try (var entries = Files.list(root)) {
                assertEquals(Set.of("synthetic-sentinel"), entries.map(path -> path.getFileName().toString()).collect(java.util.stream.Collectors.toSet()));
            }
            assertEquals(originalRecords, records(parked));
        }
    }

    @Test void replacementOfOpenSegmentByHardLinkIsBlockedOrRejected() throws Exception {
        Path root = root("segment-replacement");
        try (var store = new PrivateLogFiles(root, new MutableClock(START), true)) {
            store.appendHttp(FIRST, "GET", 200, 0, false);
            Path segment = segments(root).getFirst();
            var posix = Files.getFileStore(segment).supportsFileAttributeView(PosixFileAttributeView.class);
            var acl = posix ? null : Files.getFileAttributeView(segment, AclFileAttributeView.class).getAcl();
            Path parked = temporary.resolve("parked-segment");
            try {
                Files.move(segment, parked);
            } catch (IOException blocked) {
                assertTrue(Files.isRegularFile(segment));
                store.appendHttp(SECOND, "GET", 200, 0, false);
                assertEquals(2, records(root).lines().count());
                return;
            }
            Path foreign = temporary.resolve("foreign-segment");
            Files.writeString(foreign, "synthetic-foreign\n");
            if (posix) Files.setPosixFilePermissions(foreign, PosixFilePermissions.fromString("rw-------"));
            else Files.getFileAttributeView(foreign, AclFileAttributeView.class).setAcl(acl);
            Files.createLink(segment, foreign);
            unsafe(() -> store.appendHttp(SECOND, "GET", 200, 0, false));
            assertEquals("synthetic-foreign\n", Files.readString(foreign));
            assertEquals(1, Files.readAllLines(parked).size());
        }
    }
}
