package com.Guimero.GestionTotal.Dtos.Task;

import com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.UUID;

public record UpdateTaskDTO(
        @NotBlank
        @Size(max = 100)
        String title,

        @NotBlank
        String description,

        @NotNull
        LocalDate dueDate,

        @NotNull
        TaskStatusEnum status,

        @NotNull
        Boolean enabled,

        @NotNull
        UUID clientId,

        @NotNull
        UUID assignedUserId
) {
}
