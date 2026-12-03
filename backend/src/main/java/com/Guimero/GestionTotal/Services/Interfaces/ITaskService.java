package com.Guimero.GestionTotal.Services.Interfaces;

import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Dtos.Task.CreateTaskDTO;
import com.Guimero.GestionTotal.Dtos.Task.TaskResponseDTO;
import com.Guimero.GestionTotal.Dtos.Task.UpdateTaskDTO;
import java.util.UUID;
import org.springframework.data.domain.Pageable;

public interface ITaskService {

    TaskResponseDTO create(CreateTaskDTO dto);

    TaskResponseDTO update(UUID id, UpdateTaskDTO dto);

    TaskResponseDTO getById(UUID id);

    PageResponseDTO<TaskResponseDTO> getAll(Pageable pageable);

    PageResponseDTO<TaskResponseDTO> search(String query, Pageable pageable);

    void delete(UUID id, boolean hardDelete);
}
