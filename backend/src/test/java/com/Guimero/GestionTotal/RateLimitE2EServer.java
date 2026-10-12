package com.Guimero.GestionTotal;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;

/** Owned single-instance browser fixture: isolated in-memory DB, no real SMTP or .env credentials. */
public class RateLimitE2EServer {
    public static void main(String[] args) throws Exception {
        QaBoundary.require21();
        QaBoundary.requireFixtureLayer("browser-h2");
        if (!QaBoundary.bindControl()) { System.exit(130); return; }
        var app = new SpringApplication(GestionTotalApplication.class, MailFixture.class);
        app.setAdditionalProfiles("ddos-e2e");
        app.addInitializers(context -> QaBoundary.install(context, "browser-h2"));
        var context = app.run(args);
        System.out.println("CRM_QA_READY run=" + QaBoundary.runId() + " pid=" + ProcessHandle.current().pid() + " java=21 profile=ddos-e2e db=H2");
    }
    @TestConfiguration
    static class MailFixture {
        @Bean @Primary JavaMailSender fixtureMail() {
            return new JavaMailSenderImpl() {
                @Override public void send(SimpleMailMessage... messages) { }
                @Override public void send(SimpleMailMessage message) { }
            };
        }
    }
}
