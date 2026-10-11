package com.Guimero.GestionTotal.Dtos.Auth;

public record AuthTokenResponseDTO(
        String access,
        String refresh,
        String role
) {
}
