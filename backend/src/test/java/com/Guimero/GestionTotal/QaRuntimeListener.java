package com.Guimero.GestionTotal;

/** Loaded before JUnit discovery/execution, including before Testcontainers lifecycle callbacks. */
public final class QaRuntimeListener implements org.junit.platform.launcher.LauncherSessionListener {
    @Override public void launcherSessionOpened(org.junit.platform.launcher.LauncherSession session) {
        QaBoundary.requireRuntime21();
        if (BusinessFixtureSession.present()) {
            try { BusinessFixtureSession.current().opened(session); return; }
            catch (Exception failure) { throw new IllegalStateException("BUSINESS_SESSION_ADMISSION_REJECTED"); }
        }
        if (!QaBoundary.PROCESS_SAFETY_REVIEW_REQUIRED) {
            try { if (!QaBoundary.bindControl()) throw new IllegalStateException("Bound session cancelled before discovery/bootstrap"); }
            catch (Exception failure) { throw new IllegalStateException("JUnit control binding failed before fixtures", failure); }
        }
    }
    @Override public void launcherSessionClosed(org.junit.platform.launcher.LauncherSession session) {
        if (BusinessFixtureSession.present()) {
            try { BusinessFixtureSession.current().finished(session); return; }
            catch (Exception failure) { throw new IllegalStateException("BUSINESS_SESSION_CLOSE_INCOMPLETE"); }
        }
        try { QaBoundary.closeOwnedContexts(); QaBoundary.finishControl(); }
        catch (Exception error) { throw new IllegalStateException("Owned context finalization failed before JUnit output closed", error); }
    }
}
