package com.Guimero.GestionTotal.Services.Interfaces;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UpdateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UserResponseDTO;
import java.util.List;
import java.util.UUID;

public interface IUserService {

    UserResponseDTO create(CreateUserDTO dto);

    UserResponseDTO createAsAdmin(CreateUserDTO dto);

    UserResponseDTO update(UUID id, UpdateUserDTO dto);

    UserResponseDTO getById(UUID id);

    List<UserResponseDTO> getAll();

    List<UserResponseDTO> search(String query);

    void delete(UUID id, boolean hardDelete);

}
