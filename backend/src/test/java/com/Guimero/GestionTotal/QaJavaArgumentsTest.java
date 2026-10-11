package com.Guimero.GestionTotal;

import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

/** Pure argument construction; runtime parsing/long command launch remains a separate held native check. */
class QaJavaArgumentsTest {
    @Test void keepsAllOptionsAndLongClasspathAsQuotedTokens() {
        String cp = "D:\\path with spaces\\" + "dependency.jar;".repeat(3000);
        var values = List.of("-Dspring.dotenv.enabled=false", "-cp", cp, "com.Guimero.GestionTotal.RateLimitProcessFixture", "--server.port=0");
        String encoded = QaJavaArguments.encode(values);
        assertTrue(encoded.length() > 32767);
        assertEquals(values.size(), encoded.lines().count());
        assertTrue(encoded.contains("\"-Dspring.dotenv.enabled=false\""));
        assertTrue(encoded.contains("\"--server.port=0\""));
    }
    @Test void rejectsNullCharacterAndEscapesQuotesBackslashes() {
        assertThrows(IllegalArgumentException.class, () -> QaJavaArguments.encode(List.of("bad\0value")));
        assertEquals("\"D:\\\\path with spaces\\\\x\\\"y\"\n", QaJavaArguments.encode(List.of("D:\\path with spaces\\x\"y")));
    }
}
