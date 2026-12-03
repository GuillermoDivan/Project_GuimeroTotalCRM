package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Dtos.Task.CreateTaskDTO;
import com.Guimero.GestionTotal.Dtos.Task.TaskResponseDTO;
import com.Guimero.GestionTotal.Dtos.Task.UpdateTaskDTO;
import com.Guimero.GestionTotal.Entities.Client;
import com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum;
import com.Guimero.GestionTotal.Entities.Task;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Exceptions.TaskValidationException;
import com.Guimero.GestionTotal.Mappers.TaskMapper;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.TaskRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.TestFixtures;
import jakarta.persistence.EntityNotFoundException;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TaskServiceTest {

    @Mock TaskRepository taskRepository;
    @Mock ClientRepository clientRepository;
    @Mock UserRepository userRepository;
    @Mock TaskMapper taskMapper;
    @Mock AuthService authService;
    @InjectMocks TaskService service;

    private final User user = TestFixtures.user(com.Guimero.GestionTotal.Entities.Enum.RoleEnum.USER, true);
    private final Client client = TestFixtures.client(user, TestFixtures.company(true), true);
    private final Task task = TestFixtures.task(client, user, true);

    @Test
    void createSetsPendingAndResolvesEnabledRelations() {
        CreateTaskDTO dto = new CreateTaskDTO("Llamar", "Seguimiento", LocalDate.now().plusDays(1), client.getId(), user.getId());
        when(taskMapper.toEntity(dto)).thenReturn(task);
        when(clientRepository.findById(client.getId())).thenReturn(Optional.of(client));
        when(userRepository.findById(user.getId())).thenReturn(Optional.of(user));
        when(taskRepository.save(task)).thenReturn(task);
        when(taskMapper.toResponseDTO(task)).thenReturn(response());

        assertNotNull(service.create(dto));
        assertEquals(TaskStatusEnum.PENDING, task.getStatus());
    }

    @Test
    void createRejectsPastDuePendingTaskAndMissingRelations() {
        CreateTaskDTO dto = new CreateTaskDTO("Llamar", "Seguimiento", LocalDate.now().minusDays(1), client.getId(), user.getId());
        task.setDueDate(LocalDate.now().minusDays(1));
        when(taskMapper.toEntity(dto)).thenReturn(task);
        when(clientRepository.findById(client.getId())).thenReturn(Optional.of(client));
        when(userRepository.findById(user.getId())).thenReturn(Optional.of(user));
        assertThrows(TaskValidationException.class, () -> service.create(dto));

        when(clientRepository.findById(client.getId())).thenReturn(Optional.empty());
        assertThrows(EntityNotFoundException.class, () -> service.create(dto));
    }

    @Test
    void updateValidatesStatusAndDueDate() {
        UpdateTaskDTO dto = new UpdateTaskDTO("Llamar", "Seguimiento", LocalDate.now().plusDays(1),
                TaskStatusEnum.IN_PROGRESS, true, client.getId(), user.getId());
        when(taskRepository.findById(task.getId())).thenReturn(Optional.of(task));
        when(taskMapper.updateEntity(dto, task)).thenReturn(task);
        when(clientRepository.findById(client.getId())).thenReturn(Optional.of(client));
        when(userRepository.findById(user.getId())).thenReturn(Optional.of(user));
        when(taskRepository.save(task)).thenReturn(task);
        when(taskMapper.toResponseDTO(task)).thenReturn(response());
        service.update(task.getId(), dto);
        verify(taskRepository).save(task);
    }

    @Test
    void listingsAndSearchUseVisibilityBranch() {
        PageRequest page = PageRequest.of(0, 10);
        when(authService.isCurrentUserAdmin()).thenReturn(false);
        when(taskRepository.findByEnabledTrue(page)).thenReturn(new PageImpl<>(List.of(task), page, 1));
        when(taskMapper.toResponseDTO(task)).thenReturn(response());
        PageResponseDTO<TaskResponseDTO> result = service.getAll(page);
        assertEquals(1, result.totalElements());
        assertTrue(service.search(" ", page).content().isEmpty());
    }

    @Test
    void adminListingAndBothSearchVisibilityBranchesAreCovered() {
        PageRequest page = PageRequest.of(0, 10);
        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(taskRepository.findAll(page)).thenReturn(new PageImpl<>(List.of(task), page, 1));
        when(taskRepository.searchAll("llamar", page)).thenReturn(new PageImpl<>(List.of(task), page, 1));
        when(taskMapper.toResponseDTO(task)).thenReturn(response());
        assertEquals(1, service.getAll(page).totalElements());
        assertEquals(1, service.search(" llamar ", page).totalElements());

        when(authService.isCurrentUserAdmin()).thenReturn(false);
        when(taskRepository.searchEnabled("llamar", page)).thenReturn(new PageImpl<>(List.of(task), page, 1));
        assertEquals(1, service.search("llamar", page).totalElements());
        verify(taskRepository).searchEnabled("llamar", page);
    }

    @Test
    void getByIdHidesDisabledTaskFromNonAdmin() {
        Task disabled = TestFixtures.task(client, user, false);
        when(taskRepository.findById(task.getId())).thenReturn(Optional.of(disabled));
        when(authService.isCurrentUserAdmin()).thenReturn(false);
        assertThrows(EntityNotFoundException.class, () -> service.getById(task.getId()));
        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(taskMapper.toResponseDTO(disabled)).thenReturn(response());
        assertNotNull(service.getById(task.getId()));
    }

    @Test
    void missingRelationsAndCompletedPastTaskAreHandled() {
        CreateTaskDTO dto = new CreateTaskDTO("Llamar", "Seguimiento", LocalDate.now().plusDays(1), client.getId(), user.getId());
        Task completed = TestFixtures.task(client, user, true);
        completed.setStatus(TaskStatusEnum.DONE);
        when(taskMapper.toEntity(dto)).thenReturn(completed);
        when(clientRepository.findById(client.getId())).thenReturn(Optional.of(client));
        when(userRepository.findById(user.getId())).thenReturn(Optional.of(user));
        when(taskRepository.save(completed)).thenReturn(completed);
        when(taskMapper.toResponseDTO(completed)).thenReturn(response());
        assertNotNull(service.create(dto));

        completed.setDueDate(LocalDate.now().minusDays(1));
        completed.setStatus(TaskStatusEnum.DONE);
        UpdateTaskDTO completedUpdate = new UpdateTaskDTO("Llamar", "Seguimiento", LocalDate.now().minusDays(1),
                TaskStatusEnum.DONE, true, client.getId(), user.getId());
        when(taskRepository.findById(task.getId())).thenReturn(Optional.of(task));
        when(taskMapper.updateEntity(completedUpdate, task)).thenReturn(completed);
        when(taskMapper.toResponseDTO(completed)).thenReturn(response());
        assertNotNull(service.update(task.getId(), completedUpdate));

        when(userRepository.findById(user.getId())).thenReturn(Optional.empty());
        assertThrows(EntityNotFoundException.class, () -> service.create(dto));
        when(taskRepository.findById(task.getId())).thenReturn(Optional.empty());
        assertThrows(EntityNotFoundException.class, () -> service.getById(task.getId()));
    }

    @Test
    void deleteSoftDisablesAndHardDeletes() {
        when(taskRepository.findById(task.getId())).thenReturn(Optional.of(task));
        service.delete(task.getId(), false);
        assertFalse(task.getEnabled());
        when(authService.isCurrentUserAdmin()).thenReturn(true);
        service.delete(task.getId(), true);
        verify(taskRepository).delete(task);
    }

    private TaskResponseDTO response() {
        return new TaskResponseDTO(task.getId(), task.getTitle(), task.getDescription(), task.getDueDate(), task.getStatus(),
                task.getEnabled(), task.getCreatedAt(), task.getUpdatedAt(), client.getId(), client.getName(),
                client.getCompany().getName(), user.getId(), user.getName());
    }
}
