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
    public static void main(String[] args) {
        var app = new SpringApplication(GestionTotalApplication.class, MailFixture.class);
        app.setAdditionalProfiles("ddos-e2e");
        app.run(args);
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
