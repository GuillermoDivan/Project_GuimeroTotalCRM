package com.Guimero.GestionTotal.Services;

import java.time.Clock;
import org.springframework.beans.factory.annotation.Autowired;

import com.Guimero.GestionTotal.Entities.EmailVerificationToken;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Exceptions.EmailVerificationException;
import com.Guimero.GestionTotal.Repositories.EmailVerificationTokenRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;

@Service
@RequiredArgsConstructor(onConstructor_ = @Autowired)
@Slf4j
public class EmailVerificationService {

    private final EmailVerificationTokenRepository tokenRepository;
    private final UserRepository userRepository;
    private final JavaMailSender mailSender;
    private final RateLimitService rateLimitService;
    private final BusinessTransactions transactions;
    @lombok.NonNull private final Clock clock;
    private final SecureRandom secureRandom = new SecureRandom();

    public EmailVerificationService(EmailVerificationTokenRepository tokenRepository, UserRepository userRepository,
                                    JavaMailSender mailSender, RateLimitService rateLimitService, BusinessTransactions transactions) {
        this(tokenRepository, userRepository, mailSender, rateLimitService, transactions, Clock.systemUTC());
    }

    @Value("${spring.mail.username}")
    private String sender;

    @Value("${app.frontend-url:http://localhost:4200}")
    private String frontendUrl;

    @Value("${security.email-verification.expiration:86400000}")
    private long expirationMillis;

    @Value("${security.email-verification.resend-cooldown:60000}")
    private long resendCooldownMillis;

    @Transactional
    public void createAndSend(User user) {
        tokenRepository.findByUser(user).ifPresent(existing -> {
            tokenRepository.delete(existing);
            tokenRepository.flush();
        });
        sendNewToken(user);
    }

    public void verify(String rawToken) {
        rateLimitService.checkToken("auth-verify-token", rawToken);
        transactions.execute(() -> { verifyAdmitted(rawToken); return null; });
    }

    private void verifyAdmitted(String rawToken) {
        EmailVerificationToken verificationToken = tokenRepository.findByTokenHash(hash(rawToken))
                .orElseThrow(EmailVerificationException::new);
        if (verificationToken.getConsumedAt() != null) {
            return;
        }
        if (verificationToken.getExpiresAt().isBefore(clock.instant())) {
            throw new EmailVerificationException();
        }

        User user = verificationToken.getUser();
        user.setEmailVerified(true);
        userRepository.save(user);
        verificationToken.setConsumedAt(clock.instant());
        tokenRepository.save(verificationToken);
    }

    public void resend(String email) {
        rateLimitService.checkEmail("auth-resend-email", email);
        rateLimitService.checkIpEmail("auth-resend-pair", email);
        transactions.execute(() -> { resendAdmitted(email); return null; });
    }

    private void resendAdmitted(String email) {
        userRepository.findByEmailIgnoreCase(email).ifPresent(user -> {
            if (!Boolean.FALSE.equals(user.getEmailVerified())) {
                return;
            }

            var existing = tokenRepository.findByUser(user);
            if (existing.isPresent()
                    && existing.get().getCreatedAt().plusMillis(resendCooldownMillis).isAfter(clock.instant())) {
                return;
            }
            existing.ifPresent(token -> {
                tokenRepository.delete(token);
                tokenRepository.flush();
            });
            sendNewToken(user);
        });
    }

    private void sendNewToken(User user) {
        String rawToken = generateToken();
        EmailVerificationToken token = new EmailVerificationToken();
        token.setUser(user);
        token.setTokenHash(hash(rawToken));
        Instant now = clock.instant();
        token.setCreatedAt(now);
        token.setExpiresAt(now.plusMillis(expirationMillis));
        tokenRepository.saveAndFlush(token);

        try {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(sender);
            message.setTo(user.getEmail());
            message.setSubject("Confirmá tu cuenta de Gestión Total");
            message.setText(buildMessage(user, rawToken));
            mailSender.send(message);
        } catch (MailException exception) {
            log.error("No se pudo enviar la confirmación de email; envío degradado (sin diagnóstico individual)");
        }
    }

    private String buildMessage(User user, String token) {
        String verificationUrl = frontendUrl.replaceAll("/+$", "")
                + "/verificar-email?token=" + token;
        return "Hola " + user.getName() + ",\n\n"
                + "Confirmá tu dirección de email para terminar el alta de tu cuenta:\n"
                + verificationUrl + "\n\n"
                + "El enlace vence en 24 horas. Si no solicitaste esta cuenta, podés ignorar este mensaje.";
    }

    private String generateToken() {
        byte[] bytes = new byte[32];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private String hash(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder result = new StringBuilder(digest.length * 2);
            for (byte item : digest) {
                result.append(String.format("%02x", item));
            }
            return result.toString();
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("No se pudo preparar el token de confirmación", exception);
        }
    }
}
