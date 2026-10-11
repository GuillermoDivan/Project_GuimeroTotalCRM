package com.Guimero.GestionTotal;

import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Test-only JDK21 argument file: no options removed, no command line expansion/short paths. */
final class QaJavaArguments implements AutoCloseable {
    private final Path file;
    private final java.nio.channels.FileChannel channel;
    static String encode(List<String> arguments) {
        var encoded = new ArrayList<String>();
        for (String value : arguments) {
            if (value == null || value.indexOf('\0') >= 0) throw new IllegalArgumentException("Invalid controlled Java argument");
            encoded.add("\"" + value.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n")
                    .replace("\r", "\\r").replace("\t", "\\t").replace("\f", "\\f") + "\"");
        }
        return String.join("\n", encoded) + "\n";
    }
    QaJavaArguments(Path directory, List<String> arguments) throws java.io.IOException {
        Path checkout;
        try { checkout = QaDirectShutdown.checkoutRoot(); }
        catch (Exception failure) { throw new java.io.IOException("Argument-file factory checkout binding unavailable", failure); }
        Path destination = directory.toAbsolutePath().normalize();
        validate(checkout, destination);
        Files.createDirectories(destination);
        validate(checkout, destination);
        file = destination.resolve("java-" + UUID.randomUUID() + ".args");
        channel = java.nio.channels.FileChannel.open(file, StandardOpenOption.CREATE_NEW, StandardOpenOption.READ, StandardOpenOption.WRITE);
        try {
            var bytes = java.nio.ByteBuffer.wrap(encode(arguments).getBytes(StandardCharsets.UTF_8));
            while (bytes.hasRemaining()) if (channel.write(bytes) <= 0) throw new java.io.IOException("Incomplete Java argument file");
            channel.force(true);
        } catch (Throwable failure) { try { channel.close(); } catch (Throwable secondary) { failure.addSuppressed(secondary); } throw failure; }
    }
    private static void validate(Path checkout, Path destination) throws java.io.IOException {
        if (!destination.startsWith(checkout) || !checkout.toRealPath().equals(checkout)) throw new java.io.IOException("Unowned Java argument-file destination");
        Path current = checkout;
        for (Path part : checkout.relativize(destination)) {
            current = current.resolve(part);
            if (Files.isSymbolicLink(current) || (Files.exists(current) && !current.toRealPath().equals(current))) throw new java.io.IOException("Linked argument-file ancestor");
        }
    }
    List<String> invocation(String executable) { return List.of(executable, "@" + file); }
    @Override public void close() throws java.io.IOException {
        channel.close(); // No public fstat(FileChannel), no late path fileKey adoption or unproved unlink.
    }
}
