package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Dtos.Auth.AuthTokenResponseDTO;
import com.Guimero.GestionTotal.Dtos.Auth.LoginRequestDTO;
import com.Guimero.GestionTotal.Dtos.Auth.RefreshTokenRequestDTO;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.JwtService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.AuthenticationException;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class AuthService {

    private final AuthenticationManager authenticationManager;
    private final UserRepository userRepository;
    private final JwtService jwtService;

    public AuthTokenResponseDTO login(LoginRequestDTO dto) {
        authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(dto.email(), dto.password())
        );
        return jwtService.issueTokens(getEnabledUser(dto.email()));
    }

    public AuthTokenResponseDTO refresh(RefreshTokenRequestDTO dto) {
        try {
            return jwtService.issueTokens(getEnabledUser(
                    jwtService.extractRefreshEmail(dto.refresh())
            ));
        } catch (RuntimeException exception) {
            throw new AuthenticationException("Refresh token inválido") {
            };
        }
    }

    private com.Guimero.GestionTotal.Entities.User getEnabledUser(String email) {
        return userRepository.findByEmail(email)
                .filter(user -> Boolean.TRUE.equals(user.getEnabled()))
                .orElseThrow(() -> new AuthenticationException("Credenciales inválidas") {
                });
    }
}
