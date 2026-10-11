package com.Guimero.GestionTotal.Dtos.Auth;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record ResendVerificationRequestDTO(
        @NotBlank @Email @Size(max = 150) String email
) {
}
