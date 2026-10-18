package com.Guimero.GestionTotal;

import java.util.Set;
import java.util.UUID;

/** Closed native admission controls; never loads JUnit, Docker, Spring or a business fixture. */
public final class BusinessAdmissionMain {
    public static void main(String[] args) {
        var report = System.out;
        var registry = new PrivacyCanaries();
        BusinessFixtureOutput output = null;
        BusinessFixtureSession session = null;
        boolean observed = false, closed = false, clean = false;
        String mode = args.length == 1 && Set.of("bound", "no-control", "partial-control", "early-stop", "foreign-resource", "foreign-operation", "second-session", "after-close").contains(args[0]) ? args[0] : "invalid";
        try {
            var ids = new BusinessFixtureOutput.Ids(System.getenv("CRM_QA_RUN_ID"), UUID.fromString(System.getenv("CRM_QA_BUSINESS_OPERATION")), UUID.fromString(System.getenv("CRM_QA_CONTROL_RESOURCE")));
            output = BusinessFixtureOutput.install(ids, registry);
            System.out.println("BUSINESS_ADMISSION_STDOUT_CONTROL"); System.err.println("BUSINESS_ADMISSION_STDERR_CONTROL");
            if (mode.equals("invalid")) throw new IllegalArgumentException();
            var requested = mode.equals("foreign-resource") ? new BusinessFixtureOutput.Ids(ids.run(), ids.operation(), UUID.randomUUID())
                    : mode.equals("foreign-operation") ? new BusinessFixtureOutput.Ids(ids.run(), UUID.randomUUID(), ids.resource()) : ids;
            try {
                session = BusinessFixtureSession.open(requested, registry, output);
                if (mode.equals("bound")) observed = true;
                else if (mode.equals("second-session")) {
                    try { BusinessFixtureSession.open(ids, registry, output); }
                    catch (IllegalStateException rejected) { observed = "BUSINESS_SESSION_REJECTED".equals(rejected.getMessage()); }
                } else if (mode.equals("after-close")) {
                    session.close();
                    try { session.active(false); }
                    catch (IllegalStateException rejected) { observed = "BUSINESS_SESSION_REJECTED".equals(rejected.getMessage()); }
                }
            } catch (IllegalStateException rejected) {
                observed = Set.of("no-control", "partial-control", "early-stop", "foreign-operation").contains(mode)
                        && "BUSINESS_SESSION_REJECTED".equals(rejected.getMessage())
                        || mode.equals("foreign-resource") && "BUSINESS_OUTPUT_BINDING_REJECTED".equals(rejected.getMessage());
            }
        } catch (Throwable failure) { observed = false; }
        finally {
            try {
                if (session != null) session.close();
                closed = !BusinessFixtureSession.present();
            } catch (Throwable failure) { closed = false; }
            if (output != null) try {
                output.close(); var snapshot = output.snapshot();
                clean = snapshot.streams() == PrivacyCanaries.State.CLEAN && snapshot.restored() && snapshot.metadataHealthy();
            } catch (Throwable failure) { clean = false; }
        }
        boolean passed = observed && closed && clean;
        report.println("CRM_QA_ADMISSION {\"schema\":1,\"mode\":\"" + mode + "\",\"observed\":" + observed + ",\"closed\":" + closed + ",\"captureSafe\":" + clean + ",\"passed\":" + passed + "}");
        System.exit(passed ? 0 : 1);
    }
}
