package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Entities.EmailVerificationToken;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Exceptions.EmailVerificationException;
import com.Guimero.GestionTotal.Repositories.EmailVerificationTokenRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.TestFixtures;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class EmailVerificationServiceTest {

    @Mock EmailVerificationTokenRepository tokenRepository;
    @Mock UserRepository userRepository;
    @Mock JavaMailSender mailSender;
    @Mock com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService rateLimitService;
    @Spy BusinessTransactions transactions = TestTransactions.create();
    @Mock Clock clock;
    @InjectMocks EmailVerificationService service;

    private User user;

    @BeforeEach
    void setUp() {
        lenient().when(clock.instant()).thenAnswer(ignored -> Instant.now());
        user = TestFixtures.user(RoleEnum.USER, true);
        user.setEmailVerified(false);
        ReflectionTestUtils.setField(service, "sender", "sender@example.com");
        ReflectionTestUtils.setField(service, "frontendUrl", "http://localhost:4200");
        ReflectionTestUtils.setField(service, "expirationMillis", 86_400_000L);
        ReflectionTestUtils.setField(service, "resendCooldownMillis", 60_000L);
    }

    @Test
    void createAndSendPersistsHashedTokenAndSendsEmail() {
        when(tokenRepository.findByUser(user)).thenReturn(Optional.empty());

        service.createAndSend(user);

        ArgumentCaptor<EmailVerificationToken> tokenCaptor = ArgumentCaptor.forClass(EmailVerificationToken.class);
        verify(tokenRepository).saveAndFlush(tokenCaptor.capture());
        EmailVerificationToken token = tokenCaptor.getValue();
        assertSame(user, token.getUser());
        assertEquals(64, token.getTokenHash().length());
        assertTrue(token.getExpiresAt().isAfter(Instant.now()));

        ArgumentCaptor<SimpleMailMessage> messageCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender).send(messageCaptor.capture());
        assertArrayEquals(new String[]{user.getEmail()}, messageCaptor.getValue().getTo());
        assertTrue(messageCaptor.getValue().getText().contains("\nhttp://localhost:4200/verificar-email?token="),
                "Confirmation link must keep the configured local base");
    }

    @Test
    void confirmationLinkNormalizesTrailingSlashesOnLocalBase() {
        ReflectionTestUtils.setField(service, "frontendUrl", "http://localhost:4300///");
        when(tokenRepository.findByUser(user)).thenReturn(Optional.empty());

        service.createAndSend(user);

        ArgumentCaptor<SimpleMailMessage> messageCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender).send(messageCaptor.capture());
        assertTrue(messageCaptor.getValue().getText().contains("\nhttp://localhost:4300/verificar-email?token="),
                "Confirmation link must strip trailing slashes from the configured local base");
    }

    @Test
    void verifyAndResendRejectBeforeTransactionQueriesOrSmtp() {
        doThrow(new com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException(2))
                .when(rateLimitService).checkToken("auth-verify-token", "token");
        assertThrows(com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException.class, () -> service.verify("token"));
        doThrow(new com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException(2))
                .when(rateLimitService).checkEmail("auth-resend-email", user.getEmail());
        assertThrows(com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException.class, () -> service.resend(user.getEmail()));
        verifyNoInteractions(transactions, tokenRepository, userRepository, mailSender);
    }

    @Test
    void verifyMarksAccountAndSecondConfirmationIsIdempotent() {
        EmailVerificationToken token = token(Instant.now().plusSeconds(60));
        when(tokenRepository.findByTokenHash(anyString())).thenReturn(Optional.of(token));

        service.verify("raw-token");
        service.verify("raw-token");

        assertTrue(user.getEmailVerified());
        assertNotNull(token.getConsumedAt());
        verify(userRepository, times(1)).save(user);
        verify(tokenRepository, times(1)).save(token);
    }

    @Test
    void verifyRejectsMissingAndExpiredTokens() {
        when(tokenRepository.findByTokenHash(anyString())).thenReturn(Optional.empty());
        assertThrows(EmailVerificationException.class, () -> service.verify("missing"));

        when(tokenRepository.findByTokenHash(anyString())).thenReturn(Optional.of(token(Instant.now().minusSeconds(1))));
        assertThrows(EmailVerificationException.class, () -> service.verify("expired"));
        verify(userRepository, never()).save(any());
    }

    @Test
    void resendHonorsCooldownAndDoesNotRevealUnknownEmail() {
        EmailVerificationToken token = token(Instant.now().minusSeconds(10));
        when(userRepository.findByEmailIgnoreCase(user.getEmail())).thenReturn(Optional.of(user));
        when(tokenRepository.findByUser(user)).thenReturn(Optional.of(token));

        service.resend(user.getEmail());

        verify(mailSender, never()).send(any(SimpleMailMessage.class));
        verify(tokenRepository, never()).saveAndFlush(any());
        service.resend("missing@example.com");
        verifyNoMoreInteractions(mailSender);
    }

    @Test
    void resendReplacesExpiredCooldownToken() {
        EmailVerificationToken token = token(Instant.now().minusSeconds(120));
        ReflectionTestUtils.setField(token, "createdAt", Instant.now().minusSeconds(120));
        when(userRepository.findByEmailIgnoreCase(user.getEmail())).thenReturn(Optional.of(user));
        when(tokenRepository.findByUser(user)).thenReturn(Optional.of(token));

        service.resend(user.getEmail());

        verify(tokenRepository).delete(token);
        verify(tokenRepository, times(1)).saveAndFlush(any(EmailVerificationToken.class));
        verify(mailSender).send(any(SimpleMailMessage.class));
    }

    private EmailVerificationToken token(Instant expiresAt) {
        EmailVerificationToken token = new EmailVerificationToken();
        token.setUser(user);
        token.setTokenHash("a".repeat(64));
        token.setExpiresAt(expiresAt);
        ReflectionTestUtils.setField(token, "createdAt", Instant.now());
        return token;
    }

    @Test
    void suppliedClockSetsCreationAndExpiryAndCooldownOpensExactlyAtItsBoundary() {
        var start = Instant.parse("2030-01-01T00:00:00Z");
        var now = new AtomicReference<>(start);
        when(clock.instant()).thenAnswer(ignored -> now.get());
        var existing = token(start.plusSeconds(86400)); existing.setCreatedAt(start);
        when(userRepository.findByEmailIgnoreCase(user.getEmail())).thenReturn(Optional.of(user));
        when(tokenRepository.findByUser(user)).thenReturn(Optional.of(existing));
        now.set(start.plusMillis(59999)); service.resend(user.getEmail());
        verify(mailSender, never()).send(any(SimpleMailMessage.class));
        now.set(start.plusMillis(60000)); service.resend(user.getEmail());
        var saved = ArgumentCaptor.forClass(EmailVerificationToken.class);
        verify(tokenRepository).saveAndFlush(saved.capture());
        assertEquals(now.get(), saved.getValue().getCreatedAt());
        assertEquals(now.get().plusSeconds(86400), saved.getValue().getExpiresAt());
        verify(tokenRepository).delete(existing);
        verify(mailSender).send(any(SimpleMailMessage.class));
    }

    @Test
    void confirmationUsesClockAtExpiryAndRejectsAfterItWithoutSavingOrConsuming() {
        var expires = Instant.parse("2030-01-02T00:00:00Z");
        var now = new AtomicReference<>(expires.plusMillis(1));
        when(clock.instant()).thenAnswer(ignored -> now.get());
        var existing = token(expires);
        when(tokenRepository.findByTokenHash(anyString())).thenReturn(Optional.of(existing));
        assertThrows(EmailVerificationException.class, () -> service.verify("raw"));
        assertNull(existing.getConsumedAt()); assertFalse(user.getEmailVerified());
        verify(userRepository, never()).save(any()); verify(tokenRepository, never()).save(any());
        now.set(expires); service.verify("raw");
        assertTrue(user.getEmailVerified()); assertEquals(expires, existing.getConsumedAt());
    }
}
