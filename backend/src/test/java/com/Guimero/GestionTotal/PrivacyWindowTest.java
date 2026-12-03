package com.Guimero.GestionTotal;

import org.slf4j.Logger;

import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import static com.Guimero.GestionTotal.PrivacyCase.expect;
import static com.Guimero.GestionTotal.PrivacyCase.require;

/** Expected gate rejections, not application leaks accepted as clean. No registry reset. */
class PrivacyWindowTest {
    private String firstWindow() {
        try (var first = new PrivacyCase()) { return first.body; }
    }
    private void opaque(PrivacyCase.Rejection rejection, PrivacyCase.Code code) {
        require(rejection.code == code && rejection.getCause() == null && rejection.getSuppressed().length == 0
                && rejection.getMessage().equals(code.name()));
    }
    @Test void priorCaseLogbackRejected() {
        String previous = firstWindow(); // X is registered in case1, which finishes CLEAN.
        try (var second = new PrivacyCase()) {
            require(!previous.equals(second.body)); // case2 has independent fixture values.
            LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME).error(previous);
            opaque(expect(PrivacyCase.Rejection.class, second::close), PrivacyCase.Code.LOGBACK_LEAK);
        }
        try (var benign = new PrivacyCase()) { System.out.print("benign-after-logback-control"); }
    }
    @Test void priorCaseStreamsAndDiagnosticRejected() throws Exception {
        for (int sink = 0; sink < 3; sink++) {
            String previous = firstWindow();
            try (var second = new PrivacyCase()) {
                require(!previous.equals(second.body));
                if (sink == 0) System.out.print(previous);
                else if (sink == 1) System.err.print(previous);
                else second.diagnosticText(previous);
                opaque(expect(PrivacyCase.Rejection.class, second::close), sink == 2
                        ? PrivacyCase.Code.DIAGNOSTIC_LEAK : PrivacyCase.Code.STREAM_REJECTED);
            }
        }
        try (var benign = new PrivacyCase()) { System.out.print("benign-after-stream-control"); benign.diagnosticText("benign-diagnostic-control"); }
    }
}
