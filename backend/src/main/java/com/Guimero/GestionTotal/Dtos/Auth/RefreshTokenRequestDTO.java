package com.Guimero.GestionTotal.Dtos.Auth;

import jakarta.validation.constraints.NotBlank;

public record RefreshTokenRequestDTO(
        @NotBlank String refresh
) {
}
