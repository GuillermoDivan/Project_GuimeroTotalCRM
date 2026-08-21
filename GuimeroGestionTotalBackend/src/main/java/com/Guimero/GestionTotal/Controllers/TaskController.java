package com.Guimero.GestionTotal.Controllers;

import com.Guimero.GestionTotal.Dtos.Task.CreateTaskDTO;
import com.Guimero.GestionTotal.Dtos.Task.TaskResponseDTO;
import com.Guimero.GestionTotal.Dtos.Task.UpdateTaskDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Services.Interfaces.ITaskService;
import jakarta.persistence.EntityNotFoundException;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;

import java.util.UUID;

@RestController
@RequestMapping("/api/tasks")
@RequiredArgsConstructor
public class TaskController {

    private final ITaskService taskService;

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public TaskResponseDTO create(@Valid @RequestBody CreateTaskDTO dto) {
        return taskService.create(dto);
    }

    @GetMapping("/{id}")
    public TaskResponseDTO getById(@PathVariable UUID id) {
        return taskService.getById(id);
    }

    @GetMapping("/search")
    public PageResponseDTO<TaskResponseDTO> search(
            @RequestParam String query,
            @PageableDefault(page = 0, size = 10) Pageable pageable
    ) {
        return taskService.search(query, pageable);
    }

    @GetMapping
    public PageResponseDTO<TaskResponseDTO> getAll(
            @PageableDefault(page = 0, size = 10) Pageable pageable
    ) {
        return taskService.getAll(pageable);
    }

    @PutMapping("/{id}")
    public TaskResponseDTO update(
            @PathVariable UUID id,
            @Valid @RequestBody UpdateTaskDTO dto
    ) {
        return taskService.update(id, dto);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(
            @PathVariable UUID id,
            @RequestParam(defaultValue = "false") boolean hardDelete
    ) {
        taskService.delete(id, hardDelete);
    }

    @ExceptionHandler(EntityNotFoundException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    public void handleNotFound() {
    }
}
