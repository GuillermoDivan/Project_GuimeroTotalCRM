package com.Guimero.GestionTotal;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;

class BusinessRestartOracleTest {
    @Test void readinessAndTextualImitationsCannotSatisfySecondBootstrapInjection() {
        for (Throwable cause : new Throwable[] { null, new IllegalStateException("BUSINESS_CONTROL_FAILURE"),
                new IllegalStateException("BUSINESS_SECOND_BOOT_INJECTED"), new IllegalStateException("BUSINESS_ASSERTION_FAILED") }) {
            assertFalse(BusinessAcceptanceFixture.isInjectedSecondBootstrapFailure(
                    new IllegalStateException("BUSINESS_BOOT_READY_REJECTED", cause)));
        }
        assertFalse(BusinessAcceptanceFixture.isInjectedSecondBootstrapFailure(null));
        assertFalse(BusinessAcceptanceFixture.isInjectedSecondBootstrapFailure(new IllegalStateException("BUSINESS_BOOT_READY_REJECTED")));
    }
}
