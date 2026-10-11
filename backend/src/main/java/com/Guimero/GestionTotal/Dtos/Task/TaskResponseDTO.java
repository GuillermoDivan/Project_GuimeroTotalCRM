package com.Guimero.GestionTotal.Dtos.Task;

import com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

public record TaskResponseDTO(
        UUID id,
        String title,
        String description,
        LocalDate dueDate,
        TaskStatusEnum status,
        Boolean enabled,
        LocalDateTime createdAt,
        LocalDateTime updatedAt,
        UUID clientId,
        String clientName,
        String companyName,
        UUID assignedUserId,
        String assignedUserName
) {
}
