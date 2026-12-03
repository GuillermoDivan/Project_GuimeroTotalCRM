package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Dtos.Auth.AuthTokenResponseDTO;
import com.Guimero.GestionTotal.Dtos.Auth.LoginRequestDTO;
import com.Guimero.GestionTotal.Dtos.Auth.RefreshTokenRequestDTO;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.JwtService;
import com.Guimero.GestionTotal.TestFixtures;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import java.time.Clock;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AuthServiceTest {

    @Mock AuthenticationManager authenticationManager;
    @Mock UserRepository userRepository;
    @Mock JwtService jwtService;
    @Mock Claims refreshClaims;
    @Mock com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService rateLimitService;
    @Mock Clock clock;
    @InjectMocks AuthService service;

    @BeforeEach void currentClock() {
        lenient().when(clock.instant()).thenAnswer(ignored -> Instant.now());
    }

    private final User user = TestFixtures.user(RoleEnum.USER, true);
    private final AuthTokenResponseDTO tokens = new AuthTokenResponseDTO("access", "refresh", "USER");

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void bodyRejectionPreventsAuthenticationQueriesAndTokens() {
        doThrow(new com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException(2))
                .when(rateLimitService).checkEmail("auth-login-email", user.getEmail());
        assertThrows(com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException.class,
                () -> service.login(new LoginRequestDTO(user.getEmail(), "password")));
        verifyNoInteractions(authenticationManager, userRepository, jwtService);
        doThrow(new com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException(2))
                .when(rateLimitService).checkToken("auth-refresh-token", "token");
        assertThrows(com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException.class,
                () -> service.refresh(new RefreshTokenRequestDTO("token")));
        verifyNoInteractions(jwtService, userRepository);
    }

    @Test
    void loginAuthenticatesAndIssuesTokensForEnabledUser() {
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        stubIssuedRefresh("refresh-id");

        AuthTokenResponseDTO result = service.login(new LoginRequestDTO(user.getEmail(), "password"));

        assertSame(tokens, result);
        verify(authenticationManager).authenticate(any(UsernamePasswordAuthenticationToken.class));
    }

    @Test
    void loginRejectsDisabledOrUnknownUser() {
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(TestFixtures.user(RoleEnum.USER, false)));

        assertThrows(AuthenticationException.class,
                () -> service.login(new LoginRequestDTO(user.getEmail(), "password")));
        verify(jwtService, never()).issueTokens(any());

        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.empty());
        assertThrows(AuthenticationException.class,
                () -> service.login(new LoginRequestDTO(user.getEmail(), "password")));
    }

    @Test
    void refreshRotatesTokenAndRejectsReplay() {
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        AuthTokenResponseDTO initialTokens = new AuthTokenResponseDTO("access-1", "refresh-1", "USER");
        AuthTokenResponseDTO rotatedTokens = new AuthTokenResponseDTO("access-2", "refresh-2", "USER");
        Claims initialClaims = mock(Claims.class);
        Claims rotatedClaims = mock(Claims.class);
        stubClaims(initialClaims, "refresh-id", user);
        lenient().when(rotatedClaims.getId()).thenReturn("new-refresh-id");
        lenient().when(rotatedClaims.getExpiration()).thenReturn(Date.from(Instant.now().plusSeconds(3600)));
        when(jwtService.issueTokens(user)).thenReturn(initialTokens, rotatedTokens);
        when(jwtService.extractRefreshClaims(initialTokens.refresh())).thenReturn(initialClaims);
        when(jwtService.extractRefreshClaims(rotatedTokens.refresh())).thenReturn(rotatedClaims);
        service.login(new LoginRequestDTO(user.getEmail(), "password"));

        AuthTokenResponseDTO result = service.refresh(new RefreshTokenRequestDTO("refresh-1"));

        assertSame(rotatedTokens, result);
        assertThrows(AuthenticationException.class,
                () -> service.refresh(new RefreshTokenRequestDTO("refresh-1")));
    }

    @Test
    void refreshRejectsMalformedAndStaleTokens() {
        when(jwtService.extractRefreshClaims("bad")).thenThrow(new JwtException("bad") { });
        assertThrows(AuthenticationException.class,
                () -> service.refresh(new RefreshTokenRequestDTO("bad")));

        when(jwtService.extractRefreshClaims("stale")).thenReturn(refreshClaims);
        when(refreshClaims.getSubject()).thenReturn(user.getEmail());
        when(refreshClaims.get("userUpdatedAt", String.class))
                .thenReturn("old-version", user.getUpdatedAt().toString());
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        assertThrows(AuthenticationException.class,
                () -> service.refresh(new RefreshTokenRequestDTO("stale")));

        when(jwtService.extractRefreshClaims("illegal"))
                .thenThrow(new IllegalArgumentException("bad"));
        assertThrows(AuthenticationException.class,
                () -> service.refresh(new RefreshTokenRequestDTO("illegal")));

        when(jwtService.extractRefreshClaims("unknown")).thenReturn(refreshClaims);
        when(refreshClaims.getSubject()).thenReturn(user.getEmail());
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.empty());
        assertThrows(AuthenticationException.class,
                () -> service.refresh(new RefreshTokenRequestDTO("unknown")));
    }

    @Test
    void refreshRejectsExpiredActiveEntryAndCurrentHelpersRequireAuthentication() {
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        when(jwtService.issueTokens(user)).thenReturn(tokens);
        when(refreshClaims.getId()).thenReturn("expired-id");
        when(refreshClaims.getExpiration()).thenReturn(Date.from(Instant.now().minusSeconds(1)));
        when(jwtService.extractRefreshClaims(tokens.refresh())).thenReturn(refreshClaims);
        service.login(new LoginRequestDTO(user.getEmail(), "password"));
        service.login(new LoginRequestDTO(user.getEmail(), "password"));

        when(refreshClaims.getSubject()).thenReturn(user.getEmail());
        when(refreshClaims.get("userUpdatedAt", String.class)).thenReturn(user.getUpdatedAt().toString());
        assertThrows(AuthenticationException.class,
                () -> service.refresh(new RefreshTokenRequestDTO(tokens.refresh())));

        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user.getEmail(), null, List.of()));
        assertFalse(service.isCurrentUserAdmin());
        SecurityContextHolder.clearContext();
        assertThrows(IllegalStateException.class, service::currentUserEmail);
    }

    @Test
    void logoutRevokesKnownTokenAndIsIdempotentForInvalidToken() {
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        stubIssuedRefresh("refresh-id");
        service.login(new LoginRequestDTO(user.getEmail(), "password"));

        service.logout("refresh");
        assertThrows(AuthenticationException.class,
                () -> service.refresh(new RefreshTokenRequestDTO("refresh")));

        when(jwtService.extractRefreshClaims("invalid")).thenThrow(new IllegalArgumentException());
        assertDoesNotThrow(() -> service.logout("invalid"));

        when(jwtService.extractRefreshClaims("malformed"))
                .thenThrow(new JwtException("bad") { });
        assertDoesNotThrow(() -> service.logout("malformed"));
    }

    @Test
    void currentUserHelpersReadAuthenticationAndAdminRole() {
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(
                        user.getEmail(), null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))));

        assertTrue(service.isCurrentUserAdmin());
        assertEquals(user.getEmail(), service.currentUserEmail());
    }

    @Test
    void registeredRefreshExpiresAfterClockAdvanceEvenWhenParserStillAcceptsIt() {
        var now = new AtomicReference<>(Instant.parse("2030-01-01T00:00:00Z"));
        when(clock.instant()).thenAnswer(ignored -> now.get());
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        stubClaims("live-id", user);
        when(refreshClaims.getExpiration()).thenReturn(Date.from(now.get().plusSeconds(172800)));
        when(jwtService.issueTokens(user)).thenReturn(tokens);
        when(jwtService.extractRefreshClaims(tokens.refresh())).thenReturn(refreshClaims);
        service.login(new LoginRequestDTO(user.getEmail(), "password")); // Register while active, do NOT consume.
        now.set(now.get().plusSeconds(172801));
        assertSame(refreshClaims, jwtService.extractRefreshClaims(tokens.refresh())); // Isolate the map, not JJWT expiration.
        assertThrows(AuthenticationException.class, () -> service.refresh(new RefreshTokenRequestDTO(tokens.refresh())));
        verify(jwtService, times(1)).issueTokens(user);
        verify(userRepository, never()).save(any());
    }

    @Test
    void newServiceInstanceLosesRefreshRegistryButOriginalInstanceStillRotatesOnce() {
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        stubClaims("live-id", user);
        when(jwtService.issueTokens(user)).thenReturn(tokens);
        when(jwtService.extractRefreshClaims(tokens.refresh())).thenReturn(refreshClaims);
        service.login(new LoginRequestDTO(user.getEmail(), "password"));
        var restarted = new AuthService(authenticationManager, userRepository, jwtService, rateLimitService, clock);
        assertThrows(AuthenticationException.class, () -> restarted.refresh(new RefreshTokenRequestDTO(tokens.refresh())));
        assertSame(tokens, service.refresh(new RefreshTokenRequestDTO(tokens.refresh())));
    }

    private void stubIssuedRefresh(String id) {
        when(jwtService.issueTokens(user)).thenReturn(tokens);
        when(refreshClaims.getId()).thenReturn(id);
        when(refreshClaims.getExpiration()).thenReturn(Date.from(Instant.now().plusSeconds(3600)));
        when(jwtService.extractRefreshClaims(tokens.refresh())).thenReturn(refreshClaims);
    }

    private void stubClaims(String id, User tokenUser) {
        stubClaims(refreshClaims, id, tokenUser);
    }

    private void stubClaims(Claims claims, String id, User tokenUser) {
        when(claims.getId()).thenReturn(id);
        when(claims.getSubject()).thenReturn(tokenUser.getEmail());
        when(claims.get("userUpdatedAt", String.class)).thenReturn(tokenUser.getUpdatedAt().toString());
        when(claims.getExpiration()).thenReturn(Date.from(Instant.now().plusSeconds(3600)));
    }
}
