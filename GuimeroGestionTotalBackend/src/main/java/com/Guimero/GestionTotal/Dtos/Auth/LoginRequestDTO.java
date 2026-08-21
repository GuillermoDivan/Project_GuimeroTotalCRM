package com.Guimero.GestionTotal.Dtos.Auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record LoginRequestDTO(
        @NotBlank @Size(max = 25) String email,
        @NotBlank @Size(max = 50) String password
) {
}
