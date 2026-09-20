package com.Guimero.GestionTotal.Dtos.Auth;

import jakarta.validation.constraints.NotBlank;

public record VerifyEmailRequestDTO(
        @NotBlank String token
) {
}
