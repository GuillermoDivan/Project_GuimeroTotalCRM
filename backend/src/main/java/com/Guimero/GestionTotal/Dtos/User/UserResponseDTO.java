package com.Guimero.GestionTotal.Dtos.User;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import java.time.LocalDateTime;
import java.util.UUID;

public record UserResponseDTO(

        UUID id,
        String name,
        String lastname,
        String username,
        String email,
        RoleEnum role,
        Boolean enabled,
        LocalDateTime createdAt,
        LocalDateTime updatedAt

) {
}
