package com.Guimero.GestionTotal;

import java.time.LocalDateTime;
import org.springframework.jdbc.core.JdbcTemplate;

import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.security.crypto.password.PasswordEncoder;

/** Test-only JVM entrypoint. Every datasource/server option is supplied by the owning test. */
public final class RateLimitProcessFixture {
    public static void main(String[] args) throws Exception {
        QaBoundary.require21();
        if (!QaBoundary.bindControl()) { System.exit(130); return; }
        var app = new SpringApplication(GestionTotalApplication.class, RateLimitE2EServer.MailFixture.class);
        app.setAdditionalProfiles("ddos-process-qa");
        app.addInitializers(context -> QaBoundary.install(context, "process"));
        var context = (ServletWebServerApplicationContext) app.run(args);
        var users = context.getBean(UserRepository.class);
        var user = new User();
        user.setName("Process"); user.setLastname("Fixture"); user.setUsername("process-fixture");
        user.setEmail("process@example.test");
        user.setPassword(context.getBean(PasswordEncoder.class).encode("process-password-123"));
        user.setRole(RoleEnum.ADMIN); user.setEnabled(true); user.setEmailVerified(true);
        var saved = users.saveAndFlush(user);
        // Only this ephemeral H2 fixture: stable security version permits isolating loss of refresh IDs on restart.
        context.getBean(JdbcTemplate.class).update(
                "update usuarios set updatedAt = ? where id = ?", LocalDateTime.of(2026, 1, 1, 0, 0), saved.getId());
        System.out.println("CRM_QA_READY run=" + QaBoundary.runId() + " pid=" + ProcessHandle.current().pid() + " java=21 profile=ddos-process-qa db=H2");
        System.out.println("DDOS_FIXTURE_PORT=" + context.getWebServer().getPort()); // Never tokens or data.
    }
}
