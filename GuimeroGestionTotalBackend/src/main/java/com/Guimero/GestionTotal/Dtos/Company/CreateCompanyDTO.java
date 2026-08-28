package com.Guimero.GestionTotal.Dtos.Company;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;


public record CreateCompanyDTO(
        @NotBlank
        @Size(max = 20)
        String name,

        @NotBlank
        @Size(max = 50)
        @Pattern(regexp = "^\\d{2}-?\\d{8}-?\\d$")
        String cuit,

        @NotBlank
        @Email
        @Size(max = 50)
        String email,

        @Size(max = 20)
        @Pattern(regexp = "^\\d*$")
        String phone

) {
}
