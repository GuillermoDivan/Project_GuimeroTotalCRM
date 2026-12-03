package com.Guimero.GestionTotal;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;

import org.junit.jupiter.api.Test;
import org.apache.catalina.startup.Tomcat;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.List;
import java.util.Map;
import static com.Guimero.GestionTotal.PrivacyCase.expect;
import static com.Guimero.GestionTotal.PrivacyCase.require;

/** Narrow lifecycle/CSP regressions. Not a new product endpoint or a global TEMP cleaner. */
public class HttpPerimeterLifecycleTest {
    private static boolean causeRecreated;
    private static int cspCases;
    private static boolean initializationClosed;
    private static boolean identityRejected;
    private static boolean causeSubstitutionRejected;
    @Test void b24NativeCatalinaHomeRecreationIsBoundToOwnBases() throws Exception {
        try (var c = new PrivacyCase()) {
            try (var fixture = new HttpPerimeterWireFixture(c, "", false)) { fixture.expectContact();fixture.checkStatus(fixture.exchange("POST", "/api/contact-message",Map.of("Content-Type","application/json"),fixture.contact(512),false),201);fixture.verifyContactBody(); }
            String oldBase=System.getProperty("catalina.base"), oldHome=System.getProperty("catalina.home");
            Path first=PerimeterTemporaryFiles.create("CAUSE"), second=PerimeterTemporaryFiles.create("CAUSE");
            var one=new Tomcat();
            try {
                System.clearProperty("catalina.base"); System.clearProperty("catalina.home");
                one.setBaseDir(first.toString()); one.getServer(); one.destroy();
                var ticket=PerimeterTemporaryFiles.beginCauseRecreation(first);
                boolean absent=!Files.exists(first);
                Files.createDirectory(first);Path impostor=first.resolve("cause-control.txt");Files.writeString(impostor,"OWN_NEGATIVE_CONTROL");
                var rejectedCause=expect(IOException.class,()->PerimeterTemporaryFiles.recreateCause(ticket,second));
                require("TEMP_CAUSE_STATE".equals(rejectedCause.getMessage()));
                require("OWN_NEGATIVE_CONTROL".equals(Files.readString(impostor)));causeSubstitutionRejected=true;
                Files.delete(impostor);Files.delete(first);
                causeRecreated=absent&&PerimeterTemporaryFiles.recreateCause(ticket,second)&&Files.isDirectory(first);
                require(causeRecreated);
                expect(IOException.class,()->PerimeterTemporaryFiles.recreateCause(ticket,second));
                var proof=Map.of("schema",1,"operation",System.getProperty("crm.qa.temp.operation"),"cause","TOMCAT_INIT_BASE_DIR_CATALINA_HOME", "first",first.getFileName().toString(),"second",second.getFileName().toString(),"absentBefore",absent,"recreatedBeforeShutdown",Files.exists(first),"serverStillNew",causeRecreated,"substitutionRejected",causeSubstitutionRejected);
                Files.writeString(Path.of(System.getProperty("java.io.tmpdir"),"cause-proof.json"),new ObjectMapper().writeValueAsString(proof),StandardOpenOption.CREATE_NEW);
            } finally {
                one.destroy();
                PerimeterTemporaryFiles.remove(first); PerimeterTemporaryFiles.remove(second);
                if(oldBase==null)System.clearProperty("catalina.base");else System.setProperty("catalina.base",oldBase);
                if(oldHome==null)System.clearProperty("catalina.home");else System.setProperty("catalina.home",oldHome);
            }
            Path original=PerimeterTemporaryFiles.create("FIXTURE"),parked=original.resolveSibling(original.getFileName()+"-control");
            Files.move(original,parked);Files.createDirectory(original);Path foreign=original.resolve("foreign-control.txt");Files.writeString(foreign,"OWN_SUBSTITUTION_CONTROL");
            try{
                var rejectedBase=expect(IOException.class,()->PerimeterTemporaryFiles.remove(original));
                require("TEMP_BASE_IDENTITY_CHANGED".equals(rejectedBase.getMessage()));
                require("OWN_SUBSTITUTION_CONTROL".equals(Files.readString(foreign))&&Files.isDirectory(parked));identityRejected=true;
            }finally{Files.delete(foreign);Files.delete(original);Files.move(parked,original);PerimeterTemporaryFiles.remove(original);}
            try{new HttpPerimeterWireFixture(c,"",false,()->{throw new IOException("CONTROLLED_TEMP_CREATION_FAILURE");});throw new AssertionError("TEMP_FAILURE_MISSING");}
            catch(HttpPerimeterWireFixture.ControlledTemporaryFailure expected){require(expected.getCause() instanceof IOException);initializationClosed=true;}
        }
    }
    @Test void b25ErrorRemovesOnlyOwnCspValuesInEitherOrder() throws Exception {
        try(var c=new PrivacyCase();var fixture=new HttpPerimeterWireFixture(c,"",false)) {
            fixture.identity();fixture.errorPage(true);
            try {
                for(String action:List.of("ERROR_MULTI_FIRST","ERROR_MULTI_LAST","ERROR_MULTI_MIXED")) {
                    var reply=fixture.exchange("POST","/api/wire-contract",Map.of("X-CRM-Contract",action,"Authorization","Bearer fixture-wire-access"),new byte[0],false);
                    fixture.checkStatus(reply,400);
                    require(reply.headers().getOrDefault("content-security-policy",List.of()).equals(List.of("script-src 'self'","img-src 'none'")));
                    require("true".equals(reply.header("X-CRM-Preserved"))&&"no-referrer".equals(reply.header("Referrer-Policy"))&&fixture.json.readTree(reply.body()).path("errorDispatch").asBoolean());cspCases++;
                }
            } finally {fixture.errorPage(false);}
        }
    }
    public static Map<String,Object> coverage(){return Map.of("causeRecreated",causeRecreated,"cspCases",cspCases,"initializationClosed",initializationClosed,"identityRejected",identityRejected,"causeSubstitutionRejected",causeSubstitutionRejected);}
}
