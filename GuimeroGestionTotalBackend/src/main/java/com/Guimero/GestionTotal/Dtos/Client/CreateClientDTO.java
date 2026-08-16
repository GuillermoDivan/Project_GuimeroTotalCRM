package com.Guimero.GestionTotal.Dtos.Client;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.Date;
import java.util.UUID;

public record CreateClientDTO(

        @NotBlank
        @Size(max = 50)
        String name,

        @NotBlank
        @Size(max = 50)
        String lastname,

        @NotBlank
        @Email
        @Size(max = 50)
        String email,

        @NotBlank
        @Size(min = 7, max = 8)
        String dni,

        @NotNull
        Date dateOfBirth,

        String phone,

        UUID companyId,

        @NotNull
        UUID responsibleUserId
) {
}
