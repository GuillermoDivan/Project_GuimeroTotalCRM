package com.Guimero.GestionTotal.Dtos.User;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateUserDTO(

        @NotBlank
        @Size(min = 3, max = 20)
        String name,

        @NotBlank
        @Size(min = 3, max = 20)
        String lastname,

        @NotBlank
        @Size(min = 3, max = 20)
        String username,

        @NotBlank
        @Email
        @Size(max = 25)
        String email,

        @NotBlank
        @Size(min = 6, max = 50)
        String password,

        RoleEnum role
) {
}
