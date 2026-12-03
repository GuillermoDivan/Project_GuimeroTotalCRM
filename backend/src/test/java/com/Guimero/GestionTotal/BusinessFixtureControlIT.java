package com.Guimero.GestionTotal;

import org.junit.jupiter.api.Test;

import static com.Guimero.GestionTotal.BusinessAcceptanceFixture.check;

/** Native fixture controls, not BA business acceptance and not included in default Surefire. */
class BusinessFixtureControlIT {
    @Test void migratedSchemaAndPoolCloseAreReal() throws Exception {
        try (var fixture = BusinessAcceptanceFixture.open()) {
            check(fixture.scalar("SELECT VERSION()").equals("8.0.36"));
            check(fixture.scalar("SELECT COUNT(*) FROM flyway_schema_history WHERE success=1 AND version IN ('1','2')").equals("2"));
            check(fixture.scalar("SELECT COUNT(*) FROM usuarios").equals("0"));
        }
    }
    @Test void failureAfterFirstSqlClosesOwnedDatabase() throws Exception { reject(BusinessAcceptanceFixture.FailurePoint.AFTER_SQL); }
    @Test void failureAfterSmtpClosesSocketAndDatabase() throws Exception { reject(BusinessAcceptanceFixture.FailurePoint.AFTER_SMTP); }
    @Test void boundStopAfterFirstSqlRejectsFurtherResourcesAndClosesDatabase() throws Exception {
        reject(BusinessAcceptanceFixture.FailurePoint.AWAIT_BOUND_STOP);
        check(BusinessFixtureSession.current().cancelledByControl());
    }
    @Test void failedSecondBootstrapClosesBothApplicationsBeforeDatabase() throws Exception {
        rejectRestart(BusinessAcceptanceFixture.FailurePoint.SECOND_BOOT);
    }
    @Test void boundStopDuringSecondBootstrapClosesBothApplicationsBeforeDatabase() throws Exception {
        rejectRestart(BusinessAcceptanceFixture.FailurePoint.AWAIT_RESTART_STOP);
        check(BusinessFixtureSession.current().cancelledByControl());
    }
    private void rejectRestart(BusinessAcceptanceFixture.FailurePoint point) throws Exception {
        var fixture = BusinessAcceptanceFixture.open(point);
        boolean rejected = false;
        try (fixture) {
            try { fixture.restartApplication(); }
            catch (IllegalStateException failure) {
                rejected = point == BusinessAcceptanceFixture.FailurePoint.SECOND_BOOT
                        ? BusinessAcceptanceFixture.isInjectedSecondBootstrapFailure(failure)
                        : "BUSINESS_BOOT_READY_REJECTED".equals(failure.getMessage());
            }
            check(rejected);
        }
        check(fixture.physicallyClosedApplications(2));
    }
    private void reject(BusinessAcceptanceFixture.FailurePoint point) throws Exception {
        boolean rejected = false;
        try (var unexpected = BusinessAcceptanceFixture.open(point)) { throw new IllegalStateException("BUSINESS_CONTROL_NOT_INDUCED"); }
        catch (IllegalStateException failure) { rejected = "BUSINESS_BOOTSTRAP_FAILED".equals(failure.getMessage()); }
        check(rejected);
    }
}
