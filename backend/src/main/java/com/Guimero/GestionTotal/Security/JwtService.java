package com.Guimero.GestionTotal.Security;

import java.util.Objects;
import org.springframework.beans.factory.annotation.Autowired;
import com.Guimero.GestionTotal.Dtos.Auth.AuthTokenResponseDTO;
import com.Guimero.GestionTotal.Entities.User;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.Clock;
import java.util.Date;
import java.util.UUID;

@Service
public class JwtService {

    private static final String TOKEN_TYPE = "type";
    private static final String ACCESS_TOKEN = "access";
    private static final String REFRESH_TOKEN = "refresh";
    private static final String USER_UPDATED_AT = "userUpdatedAt";
    private final SecretKey signingKey;
    private final long accessTokenExpiration;
    private final long refreshTokenExpiration;
    private final Clock clock;

    public JwtService(
            String secret, long accessTokenExpiration, long refreshTokenExpiration
    ) {
        this(secret, accessTokenExpiration, refreshTokenExpiration, Clock.systemUTC());
    }

    @Autowired
    public JwtService(
            @Value("${security.jwt.secret}") String secret,
            @Value("${security.jwt.access-token-expiration}") long accessTokenExpiration,
            @Value("${security.jwt.refresh-token-expiration}") long refreshTokenExpiration,
            Clock clock
    ) {
        this.signingKey = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.accessTokenExpiration = accessTokenExpiration;
        this.refreshTokenExpiration = refreshTokenExpiration;
        this.clock = Objects.requireNonNull(clock);
    }

    public AuthTokenResponseDTO issueTokens(User user) {
        return new AuthTokenResponseDTO(
                createToken(user, accessTokenExpiration, false),
                createToken(user, refreshTokenExpiration, true),
                user.getRole().name()
        );
    }

    public Claims extractRefreshClaims(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(signingKey)
                .clock(() -> Date.from(clock.instant()))
                .build()
                .parseSignedClaims(token)
                .getPayload();
        if (!REFRESH_TOKEN.equals(claims.get(TOKEN_TYPE, String.class))
                || claims.getSubject() == null
                || claims.get(USER_UPDATED_AT, String.class) == null
                || claims.getId() == null) {
            throw new IllegalArgumentException("Token inválido");
        }
        return claims;
    }

    public SecretKey getSigningKey() {
        return signingKey;
    }
    public Clock getClock() { return clock; }

    private String createToken(User user, long expiration, boolean refresh) {
        Instant now = clock.instant();
        var builder = Jwts.builder()
                .id(UUID.randomUUID().toString())
                .subject(user.getEmail())
                .claim("userId", user.getId().toString())
                .claim("role", user.getRole().name())
                .claim(USER_UPDATED_AT, user.getUpdatedAt().toString())
                .claim(TOKEN_TYPE, refresh ? REFRESH_TOKEN : ACCESS_TOKEN)
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusMillis(expiration)));

        return builder.signWith(signingKey, Jwts.SIG.HS256).compact();
    }
}
