package com.Guimero.GestionTotal.Dtos.Client;

import com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum;

import java.time.LocalDateTime;
import java.util.Date;
import java.util.UUID;

public record ClientResponseDTO(

        UUID id,
        String name,
        String lastname,
        String email,
        String dni,
        Date dateOfBirth,
        String phone,
        ClientStatusEnum status,
        Boolean enabled,
        LocalDateTime createdAt,
        LocalDateTime updatedAt,
        UUID companyId,
        UUID responsibleUserId,
        String responsibleUsername,
        String responsibleName,
        String responsibleLastname
) {
}
