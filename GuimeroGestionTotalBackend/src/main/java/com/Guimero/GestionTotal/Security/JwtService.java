package com.Guimero.GestionTotal.Security;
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
import java.util.Date;

@Service
public class JwtService {

    private static final String TOKEN_TYPE = "type";
    private static final String REFRESH_TOKEN = "refresh";
    private final SecretKey signingKey;
    private final long accessTokenExpiration;
    private final long refreshTokenExpiration;

    public JwtService(
            @Value("${security.jwt.secret}") String secret,
            @Value("${security.jwt.access-token-expiration}") long accessTokenExpiration,
            @Value("${security.jwt.refresh-token-expiration}") long refreshTokenExpiration
    ) {
        this.signingKey = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.accessTokenExpiration = accessTokenExpiration;
        this.refreshTokenExpiration = refreshTokenExpiration;
    }

    public AuthTokenResponseDTO issueTokens(User user) {
        return new AuthTokenResponseDTO(
                createToken(user, accessTokenExpiration, false),
                createToken(user, refreshTokenExpiration, true),
                user.getRole().name()
        );
    }

    public String extractRefreshEmail(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(signingKey)
                .build()
                .parseSignedClaims(token)
                .getPayload();
        if (!REFRESH_TOKEN.equals(claims.get(TOKEN_TYPE, String.class))) {
            throw new IllegalArgumentException("Token inválido");
        }
        return claims.getSubject();
    }

    public SecretKey getSigningKey() {
        return signingKey;
    }

    private String createToken(User user, long expiration, boolean refresh) {
        Instant now = Instant.now();
        var builder = Jwts.builder()
                .subject(user.getEmail())
                .claim("userId", user.getId().toString())
                .claim("role", user.getRole().name())
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusMillis(expiration)));

        if (refresh) {
            builder.claim(TOKEN_TYPE, REFRESH_TOKEN);
        }

        return builder.signWith(signingKey, Jwts.SIG.HS256).compact();
    }
}
