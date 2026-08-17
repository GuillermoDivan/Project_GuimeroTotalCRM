package com.Guimero.GestionTotal.Services.Interfaces;

import com.Guimero.GestionTotal.Dtos.Task.CreateTaskDTO;
import com.Guimero.GestionTotal.Dtos.Task.TaskResponseDTO;
import com.Guimero.GestionTotal.Dtos.Task.UpdateTaskDTO;

import java.util.List;
import java.util.UUID;

public interface ITaskService {

    TaskResponseDTO create(CreateTaskDTO dto);

    TaskResponseDTO update(UUID id, UpdateTaskDTO dto);

    TaskResponseDTO getById(UUID id);

    List<TaskResponseDTO> getAll();

    List<TaskResponseDTO> search(String query);

    void delete(UUID id, boolean hardDelete);
}
