package com.Guimero.GestionTotal;

import java.nio.file.*;
import java.nio.charset.*;
import java.util.*;

/** Test-only JDK21 argument file: no options removed, no command line expansion/short paths. */
final class QaJavaArguments implements AutoCloseable {
    private final Path file;
    private final java.nio.channels.FileChannel channel;
    private final String encoding;
    static Charset launcherCharset(String name) {
        if (name != null && name.matches("(?i)UTF-?8")) return StandardCharsets.UTF_8;
        if (name != null && name.matches("(?i)(Cp1252|windows-1252)")) return Charset.forName("windows-1252");
        throw new IllegalArgumentException("UNSUPPORTED_LAUNCHER_CHARSET: select a compatible existing JDK21/environment; no fallback");
    }
    static String currentEncoding() {
        if (Runtime.version().feature() != 21) throw new IllegalArgumentException("JDK21_LAUNCHER_REQUIRED");
        Charset charset = launcherCharset(System.getProperty("sun.jnu.encoding"));
        if (!charset.equals(launcherCharset(System.getProperty("native.encoding")))) throw new IllegalArgumentException("INCONSISTENT_LAUNCHER_CHARSET");
        return charset.name();
    }
    // Same java.home and native locale as this JDK21; no host charset flags or external JVM options.
    // LANG/LC_ALL/LC_CTYPE select native transport on Unix and must survive environment sanitation.
    static Map<String, String> processEnvironment(Map<String, String> inherited) {
        var environment = new HashMap<String, String>();
        for (String key : List.of("SystemRoot", "WINDIR", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "PATH",
                "LANG", "LC_ALL", "LC_CTYPE", "CRM_QA_RUN_ID")) {
            if (inherited.containsKey(key)) environment.put(key, inherited.get(key));
        }
        return environment;
    }
    static byte[] strictBytes(String value, String encoding) {
        Charset charset = launcherCharset(encoding);
        if (value == null || value.indexOf('\0') >= 0) throw new IllegalArgumentException("UNICODE_UNREPRESENTABLE: no null token/path");
        try {
            var buffer = charset.newEncoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
                    .encode(java.nio.CharBuffer.wrap(value));
            var bytes = new byte[buffer.remaining()]; buffer.get(bytes);
            String decoded = charset.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(java.nio.ByteBuffer.wrap(bytes)).toString();
            if (!value.equals(decoded)) throw new CharacterCodingException();
            return bytes;
        } catch (CharacterCodingException failure) {
            throw new IllegalArgumentException("UNICODE_UNREPRESENTABLE: selected JDK21 launcher cannot transport token/path exactly; no substitution", failure);
        }
    }
    static byte[] argumentBytes(List<String> arguments, String encoding, String... paths) {
        for (String value : arguments) strictBytes(value, encoding);
        for (String value : paths) strictBytes(value, encoding);
        return strictBytes(encode(arguments), encoding);
    }
    private static Path selectedExecutable() {
        return Path.of(System.getProperty("java.home"), "bin", System.getProperty("os.name").startsWith("Windows") ? "java.exe" : "java")
                .toAbsolutePath().normalize();
    }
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
        encoding = currentEncoding(); // This factory launches ONLY the same java.home/JDK21, never a guessed other JDK charset.
        file = destination.resolve("java-" + UUID.randomUUID() + ".args");
        byte[] content = argumentBytes(arguments, encoding, selectedExecutable().toString(), "@" + file);
        Files.createDirectories(destination);
        validate(checkout, destination);
        channel = java.nio.channels.FileChannel.open(file, StandardOpenOption.CREATE_NEW, StandardOpenOption.READ, StandardOpenOption.WRITE);
        try {
            var bytes = java.nio.ByteBuffer.wrap(content);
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
    List<String> invocation(String executable) throws java.io.IOException {
        try {
            if (!Path.of(executable).toAbsolutePath().normalize().equals(selectedExecutable())) throw new IllegalArgumentException("SELECTED_JDK_MISMATCH");
            strictBytes(executable, encoding); strictBytes("@" + file, encoding);
            return List.of(executable, "@" + file);
        } catch (RuntimeException failure) {
            try { channel.close(); } catch (Throwable secondary) { failure.addSuppressed(secondary); }
            throw failure;
        }
    }
    @Override public void close() throws java.io.IOException {
        channel.close(); // No public fstat(FileChannel), no late path fileKey adoption or unproved unlink.
    }
}
