package com.Guimero.GestionTotal.Mappers;

import com.Guimero.GestionTotal.Dtos.Task.CreateTaskDTO;
import com.Guimero.GestionTotal.Dtos.Task.TaskResponseDTO;
import com.Guimero.GestionTotal.Dtos.Task.UpdateTaskDTO;
import com.Guimero.GestionTotal.Entities.Task;
import org.mapstruct.BeanMapping;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;
import org.mapstruct.MappingTarget;
import org.mapstruct.NullValuePropertyMappingStrategy;

import java.util.List;

@Mapper(componentModel = "spring")
public interface TaskMapper {

    @Mapping(target = "id", ignore = true)
    @Mapping(target = "status", ignore = true)
    @Mapping(target = "enabled", ignore = true)
    @Mapping(target = "createdAt", ignore = true)
    @Mapping(target = "updatedAt", ignore = true)
    @Mapping(target = "client", ignore = true)
    @Mapping(target = "assignedUser", ignore = true)
    Task toEntity(CreateTaskDTO dto);

    @BeanMapping(nullValuePropertyMappingStrategy = NullValuePropertyMappingStrategy.IGNORE)
    @Mapping(target = "id", ignore = true)
    @Mapping(target = "createdAt", ignore = true)
    @Mapping(target = "updatedAt", ignore = true)
    @Mapping(target = "client", ignore = true)
    @Mapping(target = "assignedUser", ignore = true)
    Task updateEntity(UpdateTaskDTO dto, @MappingTarget Task task);

    @Mapping(target = "clientId", source = "client.id")
    @Mapping(target = "clientName", expression = "java(task.getClient().getName() + \" \" + task.getClient().getLastname())")
    @Mapping(target = "companyName", expression = "java(task.getClient().getCompany() == null ? null : task.getClient().getCompany().getName())")
    @Mapping(target = "assignedUserId", source = "assignedUser.id")
    @Mapping(target = "assignedUserName", expression = "java(task.getAssignedUser().getName() + \" \" + task.getAssignedUser().getLastname())")
    TaskResponseDTO toResponseDTO(Task task);

    List<TaskResponseDTO> toResponseDTOList(List<Task> tasks);
}
