package com.Guimero.GestionTotal.Dtos.Company;
import java.time.LocalDateTime;
import java.util.UUID;

public record CompanyResponseDTO(
       UUID id,
       String name,
       String cuit,
        String email,
         String phone,
        Boolean enabled,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
}
