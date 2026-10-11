package com.Guimero.GestionTotal.Dtos.Contact;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateContactDTO(
        @NotBlank
        @Size(max = 50)
        String name,

        @NotBlank
        @Email
        @Size(max = 50)
        String email,

        @Size(max = 50)
        String company,

        @NotBlank
        @Size(max = 150)
        String subject,

        @NotBlank
        @Size(max = 5000)
        String message
) {
}
