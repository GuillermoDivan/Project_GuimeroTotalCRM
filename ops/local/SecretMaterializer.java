import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.UUID;
import java.util.Arrays;

/** One-shot root init in its own container; never changes permissions/owner of host bind sources. */
public final class SecretMaterializer {
    public static void main(String[] args) {
        boolean complete=false;
        try {
            if(args.length!=0 || Runtime.version().feature()!=21)throw new IllegalArgumentException();
            Path destination=Path.of("/run/crm-secrets");
            if(Files.isSymbolicLink(destination))throw new IllegalStateException();
            Files.createDirectories(destination);Files.setPosixFilePermissions(destination,PosixFilePermissions.fromString("rwx------"));
            for(String name:new String[]{"DB_PASSWORD","JWT_SECRET"}) {
                Path source=Path.of("/run/secrets",name);
                if(!Files.isRegularFile(source,LinkOption.NOFOLLOW_LINKS))throw new IllegalStateException();
                byte[] bytes;
                try(var input=Files.newInputStream(source)){bytes=input.readNBytes(4097);}
                try {
                    if(bytes.length==0 || bytes.length>4096)throw new IllegalStateException();
                    Path temporary=destination.resolve(name+"-"+UUID.randomUUID()+".tmp");
                    try {
                        Files.createFile(temporary,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
                        Files.write(temporary,bytes,StandardOpenOption.WRITE);
                        Files.setAttribute(temporary,"unix:uid",10001);Files.setAttribute(temporary,"unix:gid",10001);
                        Files.setPosixFilePermissions(temporary,PosixFilePermissions.fromString("r--------"));
                        Files.move(temporary,destination.resolve(name),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
                    } finally {Files.deleteIfExists(temporary);}
                } finally {Arrays.fill(bytes,(byte)0);}
            }
            Files.setAttribute(destination,"unix:uid",10001);Files.setAttribute(destination,"unix:gid",10001);
            // Dedicated operational records, not a file appender for legacy console/SQL logging.
            Path logs=Path.of("/var/lib/crm-operational");if(Files.isSymbolicLink(logs))throw new IllegalStateException();
            Files.createDirectories(logs);Files.setPosixFilePermissions(logs,PosixFilePermissions.fromString("rwx------"));
            Files.setAttribute(logs,"unix:uid",10001);Files.setAttribute(logs,"unix:gid",10001);
            complete=true;
        } catch(Exception failure){System.err.println("LOCAL_SECRET_MATERIALIZATION_FAILED");}
        System.exit(complete?0:1);
    }
}
