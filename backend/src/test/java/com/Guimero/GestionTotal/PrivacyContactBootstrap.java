package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.JsonNode;

/** CONTACT BOOT DATA only. Actual original reader/owner/ARGV2/Root admission remains the caller's responsibility. */
final class PrivacyContactBootstrap {
    static PrivacySessionBootstrap.Data parse(JsonNode original,BusinessFixtureOutput.Ids ownerIds,String originalExpectedNode,long nowEpoch,long nowNanos,long preparationNanos){
        try{return PrivacySessionBootstrap.parseContact(original,ownerIds,originalExpectedNode,nowEpoch,nowNanos,preparationNanos);}
        catch(Exception failure){throw new IllegalStateException("PRIVACY_CONTACT_BOOTSTRAP_REJECTED");}
    }
    private PrivacyContactBootstrap(){ }
}
