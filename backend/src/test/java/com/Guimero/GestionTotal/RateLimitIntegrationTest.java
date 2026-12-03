package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitProperties;
import com.Guimero.GestionTotal.Services.Interfaces.IUserService;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.ArgumentMatchers;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {"spring.datasource.url=jdbc:h2:mem:gestiontotal-ddos-qa;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "spring.jpa.open-in-view=false", "server.forward-headers-strategy=none",
        "management.endpoints.web.exposure.include=health,metrics", "management.health.mail.enabled=false"})
@AutoConfigureMockMvc
public class RateLimitIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired UserRepository users;
    @Autowired RateLimitProperties properties;
    @MockitoBean JavaMailSender mail;
    @MockitoSpyBean com.Guimero.GestionTotal.Mappers.UserMapper userMapper;
    @Autowired IUserService userService;
    @Autowired io.micrometer.core.instrument.MeterRegistry meters;

    @Test void bothCreationPathsRemainUserWithEmailConfirmationAndNoEscalation() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String publicEmail = "public" + suffix + "@example.test";
        String adminEmail = "assigned" + suffix + "@example.test";
        mvc.perform(post("/api/auth/register").contentType("application/json").content(payload("public" + suffix, publicEmail)))
                .andExpect(status().isCreated());
        mvc.perform(post("/api/users").with(user("admin").roles("ADMIN"))
                        .contentType("application/json").content(payload("assigned" + suffix, adminEmail)))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.role").value("USER"));
        for (String email : new String[]{publicEmail, adminEmail}) {
            var created = users.findByEmail(email).orElseThrow();
            assertEquals(com.Guimero.GestionTotal.Entities.Enum.RoleEnum.USER, created.getRole());
            assertFalse(created.getEmailVerified());
            mvc.perform(post("/api/auth/login").contentType("application/json")
                            .content("{\"email\":\"" + email + "\",\"password\":\"secret123\"}"))
                    .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("EMAIL_NOT_VERIFIED"));
        }
        var captor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mail, times(2)).send(captor.capture());
        assertEquals(Set.of(publicEmail, adminEmail), captor.getAllValues().stream()
                .map(message -> message.getTo()[0]).collect(Collectors.toSet()));
        for (var message : captor.getAllValues()) {
            String raw = message.getText().split("token=", 2)[1].split("\\s", 2)[0];
            mvc.perform(post("/api/auth/verify-email").contentType("application/json").content("{\"token\":\"" + raw + "\"}"))
                    .andExpect(status().isOk());
            assertTrue(users.findByEmail(message.getTo()[0]).orElseThrow().getEmailVerified());
            var confirmedVersion = users.findByEmail(message.getTo()[0]).orElseThrow().getUpdatedAt();
            mvc.perform(post("/api/auth/verify-email").contentType("application/json").content("{\"token\":\"" + raw + "\"}"))
                    .andExpect(status().isOk());
            assertEquals(confirmedVersion, users.findByEmail(message.getTo()[0]).orElseThrow().getUpdatedAt());
            mvc.perform(post("/api/auth/login/").contentType("application/json")
                            .content("{\"email\":\"" + message.getTo()[0] + "\",\"password\":\"secret123\"}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("USER"));
        }
        mvc.perform(post("/api/users").with(user("user").roles("USER"))
                        .contentType("application/json").content(payload("blocked" + suffix, "blocked" + suffix + "@example.test")))
                .andExpect(status().isForbidden());
    }

    @Test void early429CorsAndMetricsDoNotCountTwiceOrExposeToUser() throws Exception {
        double before = meters.find("crm.rate.limit.responses").tag("operation", "auth-login").counters().stream().mapToDouble(c -> c.count()).sum();
        var policy = properties.getPolicies().get("auth-login-ip");
        int previous = policy.getCapacity();
        policy.setCapacity(1);
        try {
            String ip = "192.0.2.88";
            for (int i = 0; i < 2; i++) {
                var request = post("/api/auth/login/").with(req -> { req.setRemoteAddr(ip); return req; })
                        .header("Origin", "http://localhost:4200").header("X-Forwarded-For", "198.51.100." + i)
                        .contentType("application/json").content("{\"email\":\"missing@example.test\",\"password\":\"secret123\"}");
                if (i == 0) mvc.perform(request).andExpect(status().isUnauthorized());
                else mvc.perform(request).andExpect(status().isTooManyRequests())
                        .andExpect(jsonPath("$.status").value(429)).andExpect(jsonPath("$.code").value("RATE_LIMIT_EXCEEDED"))
                        .andExpect(jsonPath("$.errors").isEmpty()).andExpect(header().exists("Retry-After"))
                        .andExpect(header().string("Access-Control-Expose-Headers", "Retry-After"));
            }
        } finally { policy.setCapacity(previous); }
        assertEquals(before + 1, meters.find("crm.rate.limit.responses").tag("operation", "auth-login").counters().stream().mapToDouble(c -> c.count()).sum());
        mvc.perform(get("/actuator/metrics")).andExpect(status().isUnauthorized());
        mvc.perform(get("/actuator/metrics").with(user("user").roles("USER"))).andExpect(status().isForbidden());
        mvc.perform(get("/actuator/metrics").with(user("admin").roles("ADMIN"))).andExpect(status().isOk());
        String detail = "/actuator/metrics/crm.rate.limit.responses";
        mvc.perform(get(detail)).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("AUTHENTICATION_FAILED"));
        for (String actor : new String[]{"user-a", "user-b"})
            mvc.perform(get(detail).with(user(actor).roles("USER"))).andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        mvc.perform(get(detail).with(user("admin").roles("ADMIN"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("crm.rate.limit.responses"));
        mvc.perform(get("/actuator/metrics/no.such.metric").with(user("admin").roles("ADMIN")))
                .andExpect(status().isNotFound());
    }

    @Test void admittedTransactionRollsBackWhenPersistenceFails() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String email = "rollback" + suffix + "@example.test";
        doThrow(new IllegalStateException("synthetic mapping failure"))
                .when(userMapper).toResponseDTO(ArgumentMatchers.argThat(user -> email.equals(user.getEmail())));
        assertThrows(IllegalStateException.class, () -> userService.create(
                new com.Guimero.GestionTotal.Dtos.User.CreateUserDTO("Ana", "Gomez", "rollback" + suffix, email, "secret123"),
                IUserService.CreationOrigin.PUBLIC));
        assertTrue(users.findByEmail(email).isEmpty());
        // SMTP is mocked, not transactional: no new guarantee about rolling back sent mail.
    }

    private String payload(String username, String email) {
        return "{\"name\":\"Ana\",\"lastname\":\"Gomez\",\"username\":\"" + username + "\",\"email\":\"" + email + "\",\"password\":\"secret123\",\"role\":\"ADMIN\",\"enabled\":false,\"emailVerified\":true}";
    }
}
