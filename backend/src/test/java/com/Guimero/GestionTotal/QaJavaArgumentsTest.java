package com.Guimero.GestionTotal;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Pure argument construction; runtime parsing/long command launch remains a separate held native check. */
class QaJavaArgumentsTest {
    @Test void keepsAllOptionsAndLongClasspathAsQuotedTokens() {
        String cp = "D:\\path with spaces\\" + "dependency.jar;".repeat(5000);
        var values = List.of("-Dspring.dotenv.enabled=false", "-cp", cp, "com.Guimero.GestionTotal.RateLimitProcessFixture", "--server.port=0");
        String encoded = QaJavaArguments.encode(values);
        assertTrue(encoded.length() > 65497);
        assertEquals(values.size(), encoded.lines().count());
        assertTrue(encoded.contains("\"-Dspring.dotenv.enabled=false\""));
        assertTrue(encoded.contains("\"--server.port=0\""));
        for (String charset : List.of("UTF-8", "windows-1252")) {
            assertEquals(encoded, new String(QaJavaArguments.argumentBytes(values, charset, "C:\\JDK with spaces\\bin\\java.exe", "@D:\\QA with spaces\\owned.args"),
                    QaJavaArguments.launcherCharset(charset)));
        }
        var unicode = List.of("-Doption=á/界/😀", "-cp", cp, "Main");
        assertEquals(QaJavaArguments.encode(unicode), new String(QaJavaArguments.argumentBytes(unicode, "UTF-8"), StandardCharsets.UTF_8));
        assertArrayEquals(new byte[] {(byte) 0xe1, (byte) 0x80}, QaJavaArguments.strictBytes("á€", "Cp1252"));
        assertEquals("á€", new String(QaJavaArguments.strictBytes("á€", "Cp1252"), QaJavaArguments.launcherCharset("Cp1252")));
        var inherited = Map.of("LANG", "es_ES.UTF-8", "LC_ALL", "C.UTF-8", "LC_CTYPE", "en_US.UTF-8", "PATH", "tools",
                "JAVA_TOOL_OPTIONS", "external", "JDK_JAVA_OPTIONS", "external", "_JAVA_OPTIONS", "external",
                "SPRING_DATASOURCE_URL", "sentinel", "CRM_QA_STOP_FILE", "foreign");
        var environment = QaJavaArguments.processEnvironment(inherited);
        assertEquals(Map.of("LANG", "es_ES.UTF-8", "LC_ALL", "C.UTF-8", "LC_CTYPE", "en_US.UTF-8", "PATH", "tools"), environment);
        for (String locale : List.of("LANG", "LC_ALL", "LC_CTYPE")) assertEquals(System.getenv(locale), QaJavaArguments.processEnvironment(System.getenv()).get(locale));
    }
    @Test void rejectsNullCharacterAndEscapesQuotesBackslashes() {
        assertThrows(IllegalArgumentException.class, () -> QaJavaArguments.encode(List.of("bad\0value")));
        assertEquals("\"D:\\\\path with spaces\\\\x\\\"y\"\n", QaJavaArguments.encode(List.of("D:\\path with spaces\\x\"y")));
        for (String value : List.of("界", "😀", "\ud800", "\udc00", "\u0081")) {
            assertThrows(IllegalArgumentException.class, () -> QaJavaArguments.argumentBytes(List.of(value), "Cp1252"));
            assertThrows(IllegalArgumentException.class, () -> QaJavaArguments.argumentBytes(List.of("Main"), "Cp1252", "@D:\\" + value + "\\owned.args"));
        }
        assertThrows(IllegalArgumentException.class, () -> QaJavaArguments.strictBytes("\ud800", "UTF-8"));
        assertThrows(IllegalArgumentException.class, () -> QaJavaArguments.strictBytes("valid", "unknown"));
        String controls = "quotes\" backslash\\ line\n\r\t\f spaces";
        assertEquals(QaJavaArguments.encode(List.of(controls)), new String(QaJavaArguments.argumentBytes(List.of(controls), "Cp1252"), QaJavaArguments.launcherCharset("Cp1252")));
    }
}
