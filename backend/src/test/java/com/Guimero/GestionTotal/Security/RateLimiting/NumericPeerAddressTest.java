package com.Guimero.GestionTotal.Security.RateLimiting;

import java.net.InetAddress;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.CALLS_REAL_METHODS;
import static org.mockito.Mockito.anyString;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;

class NumericPeerAddressTest {
    @Test void literalsNeverUseDnsEvenForHexOnlyNamesOrMalformedNumericInputs() {
        try (var addresses = mockStatic(InetAddress.class, CALLS_REAL_METHODS)) {
            for (String invalid : new String[]{"abcdef", "face", "localhost", "example.test", "127.1", "1234",
                    "1.2.3.256", "01.2.3.4", "1.2.3.4.", "[::1]", "1:::2", "1::2::3", "::gg", "::1%host", "1.2.3.4%1"}) {
                assertEquals("unknown", RateLimitService.normalizeIp(invalid), invalid);
            }
            assertEquals("192.0.2.1", RateLimitService.normalizeIp("192.0.2.1"));
            assertEquals(RateLimitService.normalizeIp("2001:db8::1"), RateLimitService.normalizeIp("2001:0db8:0:0:0:0:0:1"));
            assertEquals(RateLimitService.normalizeIp("fe80::1"), RateLimitService.normalizeIp("fe80::1%12"));
            assertEquals("192.0.2.1", RateLimitService.normalizeIp("::ffff:192.0.2.1"));
            addresses.verify(() -> InetAddress.getByName(anyString()), never());
            addresses.verify(() -> InetAddress.getAllByName(anyString()), never());
        }
    }
}
