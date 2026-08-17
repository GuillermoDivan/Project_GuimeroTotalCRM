package com.Guimero.GestionTotal.Dtos.Company;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;


public record CreateCompanyDTO(
        @NotBlank
        @Size(max = 50)
        String name,

        @NotBlank
        @Size(max = 50)
        String cuit,

        @NotBlank
        @Email
        @Size(max = 50)
        String email,

        @Size(max = 20)
        String phone

) {
}
