package com.Guimero.GestionTotal.Dtos.Contact;
import java.time.LocalDateTime;
import java.util.UUID;

public record ContactResponseDTO(
        UUID id,
        String name,
        String email,
        String company,
        String subject,
        String message,
        LocalDateTime createdAt
) {
}
