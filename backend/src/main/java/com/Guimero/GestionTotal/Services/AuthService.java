package com.Guimero.GestionTotal.Services;

import java.time.Clock;
import org.springframework.beans.factory.annotation.Autowired;

import com.Guimero.GestionTotal.Dtos.Auth.AuthTokenResponseDTO;
import com.Guimero.GestionTotal.Dtos.Auth.LoginRequestDTO;
import com.Guimero.GestionTotal.Dtos.Auth.RefreshTokenRequestDTO;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.JwtService;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService;
import com.Guimero.GestionTotal.Exceptions.EmailNotVerifiedException;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import lombok.RequiredArgsConstructor;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;

@Service
@RequiredArgsConstructor(onConstructor_ = @Autowired)
public class AuthService {

    private final AuthenticationManager authenticationManager;
    private final UserRepository userRepository;
    private final JwtService jwtService;
    private final RateLimitService rateLimitService;
    @lombok.NonNull private final Clock clock;
    private final Map<String, Instant> activeRefreshTokens = new ConcurrentHashMap<>();

    public AuthService(AuthenticationManager authenticationManager, UserRepository userRepository, JwtService jwtService, RateLimitService rateLimitService) {
        this(authenticationManager, userRepository, jwtService, rateLimitService, Clock.systemUTC());
    }

    public AuthTokenResponseDTO login(LoginRequestDTO dto) {
        rateLimitService.checkEmail("auth-login-email", dto.email());
        rateLimitService.checkIpEmail("auth-login-pair", dto.email());
        authenticationManager.authenticate(new UsernamePasswordAuthenticationToken(dto.email(), dto.password()));
        var user = userRepository.findByEmail(dto.email())
                .filter(userEntity -> Boolean.TRUE.equals(userEntity.getEnabled()))
                .orElseThrow(() -> new AuthenticationException("Credenciales inválidas") {
                });
        if (Boolean.FALSE.equals(user.getEmailVerified())) {
            throw new EmailNotVerifiedException();
        }
        return issueTokens(user);
    }

    public AuthTokenResponseDTO refresh(RefreshTokenRequestDTO dto) {
        rateLimitService.checkToken("auth-refresh-token", dto.refresh());
        Claims claims;
        try {
            claims = jwtService.extractRefreshClaims(dto.refresh());
        } catch (JwtException | IllegalArgumentException exception) {
            throw new AuthenticationException("Refresh token inválido") {
            };
        }

        var user = getEnabledUser(claims.getSubject());
        if (!Objects.equals(
                claims.get("userUpdatedAt", String.class),
                user.getUpdatedAt().toString()
        )) {
            throw new AuthenticationException("Refresh token inválido") {
            };
        }
        if (!consumeRefreshToken(claims)) {
            throw new AuthenticationException("Refresh token inválido") {
            };
        }
        return issueTokens(user);
    }

    public void logout(String refreshToken) {
        rateLimitService.checkToken("auth-logout-token", refreshToken);
        try {
            Claims claims = jwtService.extractRefreshClaims(refreshToken);
            activeRefreshTokens.remove(claims.getId());
        } catch (JwtException | IllegalArgumentException ignored) {
            // Logout is idempotente aunque el token local ya sea inválido.
        }
    }

    public boolean isCurrentUserAdmin() {
        return currentAuthentication().getAuthorities().stream()
                .anyMatch(authority -> "ROLE_ADMIN".equals(authority.getAuthority()));
    }

    public String currentUserEmail() {
        return currentAuthentication().getName();
    }

    private AuthTokenResponseDTO issueTokens(com.Guimero.GestionTotal.Entities.User user) {
        activeRefreshTokens.entrySet().removeIf(entry -> entry.getValue().isBefore(clock.instant()));
        AuthTokenResponseDTO response = jwtService.issueTokens(user);
        Claims refreshClaims = jwtService.extractRefreshClaims(response.refresh());
        activeRefreshTokens.put(refreshClaims.getId(), refreshClaims.getExpiration().toInstant());
        return response;
    }

    private boolean consumeRefreshToken(Claims claims) {
        Instant expiration = activeRefreshTokens.get(claims.getId());
        if (expiration == null || expiration.isBefore(clock.instant())) {
            activeRefreshTokens.remove(claims.getId());
            return false;
        }
        return activeRefreshTokens.remove(claims.getId(), expiration);
    }

    private Authentication currentAuthentication() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null) {
            throw new IllegalStateException("No hay un usuario autenticado");
        }
        return authentication;
    }

    private com.Guimero.GestionTotal.Entities.User getEnabledUser(String email) {
        return userRepository.findByEmail(email)
                .filter(user -> Boolean.TRUE.equals(user.getEnabled())
                        && !Boolean.FALSE.equals(user.getEmailVerified()))
                .orElseThrow(() -> new AuthenticationException("Credenciales inválidas") {
                });
    }
}
