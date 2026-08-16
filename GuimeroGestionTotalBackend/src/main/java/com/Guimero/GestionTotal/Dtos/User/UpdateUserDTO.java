package com.Guimero.GestionTotal.Dtos.User;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record UpdateUserDTO(

        @NotBlank
        @Size(max = 150)
        String name,

        @NotBlank
        @Size(max = 150)
        String lastname,

        @NotBlank
        @Size(max = 150)
        String username,

        @NotBlank
        @Email
        @Size(max = 150)
        String email,

        @Size(min = 6, max = 255)
        String password,

        RoleEnum role,

        @NotNull
        Boolean enabled

) {
}
