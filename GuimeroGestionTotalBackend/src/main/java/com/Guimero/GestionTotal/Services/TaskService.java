package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Dtos.Task.CreateTaskDTO;
import com.Guimero.GestionTotal.Dtos.Task.TaskResponseDTO;
import com.Guimero.GestionTotal.Dtos.Task.UpdateTaskDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Entities.Client;
import com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum;
import com.Guimero.GestionTotal.Entities.Task;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Exceptions.TaskValidationException;
import com.Guimero.GestionTotal.Mappers.TaskMapper;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.TaskRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Services.AuthService;
import com.Guimero.GestionTotal.Services.Interfaces.ITaskService;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class TaskService implements ITaskService {

    private final TaskRepository taskRepository;
    private final ClientRepository clientRepository;
    private final UserRepository userRepository;
    private final TaskMapper taskMapper;
    private final AuthService authService;

    @Override
    @Transactional
    public TaskResponseDTO create(CreateTaskDTO dto) {
        Task task = taskMapper.toEntity(dto);
        task.setStatus(TaskStatusEnum.PENDING);
        task.setClient(getClient(dto.clientId()));
        task.setAssignedUser(getUser(dto.assignedUserId()));
        validateDueDate(task.getDueDate(), task.getStatus());

        return taskMapper.toResponseDTO(taskRepository.save(task));
    }

    @Override
    @Transactional
    public TaskResponseDTO update(UUID id, UpdateTaskDTO dto) {
        Task task = getTask(id);
        task = taskMapper.updateEntity(dto, task);
        task.setClient(getClient(dto.clientId()));
        task.setAssignedUser(getUser(dto.assignedUserId()));
        validateDueDate(task.getDueDate(), task.getStatus());

        return taskMapper.toResponseDTO(taskRepository.save(task));
    }

    @Override
    @Transactional(readOnly = true)
    public TaskResponseDTO getById(UUID id) {
        return taskMapper.toResponseDTO(getTask(id));
    }

    @Override
    @Transactional(readOnly = true)
    public PageResponseDTO<TaskResponseDTO> getAll(Pageable pageable) {
        Page<Task> tasks = authService.isCurrentUserAdmin()
                ? taskRepository.findAll(pageable)
                : taskRepository.findByEnabledTrue(pageable);
        return PageResponseDTO.from(tasks.map(taskMapper::toResponseDTO));
    }

    @Override
    @Transactional(readOnly = true)
    public PageResponseDTO<TaskResponseDTO> search(String query, Pageable pageable) {
        if (query == null || query.isBlank()) {
            return PageResponseDTO.from(Page.empty(pageable));
        }

        Page<Task> tasks = authService.isCurrentUserAdmin()
                ? taskRepository.searchAll(query.trim(), pageable)
                : taskRepository.searchEnabled(query.trim(), pageable);
        return PageResponseDTO.from(tasks.map(taskMapper::toResponseDTO));
    }

    @Override
    @Transactional
    @PreAuthorize("!#hardDelete or hasRole('ADMIN')")
    public void delete(UUID id, boolean hardDelete) {
        Task task = getTask(id);
        if (hardDelete) {
            taskRepository.delete(task);
            return;
        }

        task.setEnabled(false);
        taskRepository.save(task);
    }

    private Task getTask(UUID id) {
        return taskRepository.findById(id)
                .filter(task -> authService.isCurrentUserAdmin() || Boolean.TRUE.equals(task.getEnabled()))
                .orElseThrow(() ->
                new EntityNotFoundException("Tarea no encontrada con id: " + id));
    }

    private Client getClient(UUID id) {
        return clientRepository.findById(id)
                .filter(client -> Boolean.TRUE.equals(client.getEnabled()))
                .orElseThrow(() ->
                new EntityNotFoundException("Cliente no encontrado con id: " + id));
    }

    private User getUser(UUID id) {
        return userRepository.findById(id)
                .filter(user -> Boolean.TRUE.equals(user.getEnabled()))
                .orElseThrow(() ->
                new EntityNotFoundException("Usuario no encontrado con id: " + id));
    }

    private void validateDueDate(LocalDate dueDate, TaskStatusEnum status) {
        if ((status == TaskStatusEnum.PENDING || status == TaskStatusEnum.IN_PROGRESS)
                && dueDate.isBefore(LocalDate.now())) {
            throw new TaskValidationException(
                    "La fecha límite no puede ser anterior a hoy para tareas pendientes o en progreso");
        }
    }
}
