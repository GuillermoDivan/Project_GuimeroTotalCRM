package com.Guimero.GestionTotal.Dtos.Task;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.UUID;

public record CreateTaskDTO(
        @NotBlank
        @Size(max = 150)
        String title,

        @NotBlank
        String description,

        @NotNull
        LocalDate dueDate,

        @NotNull
        UUID clientId,

        @NotNull
        UUID assignedUserId
) {
}
