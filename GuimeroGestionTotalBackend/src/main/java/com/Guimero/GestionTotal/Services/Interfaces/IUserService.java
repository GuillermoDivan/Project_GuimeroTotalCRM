package com.Guimero.GestionTotal.Services.Interfaces;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UpdateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UserResponseDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import org.springframework.data.domain.Pageable;
import java.util.UUID;

public interface IUserService {

    UserResponseDTO create(CreateUserDTO dto);

    UserResponseDTO createAsAdmin(CreateUserDTO dto);

    UserResponseDTO update(UUID id, UpdateUserDTO dto);

    UserResponseDTO getById(UUID id);

    PageResponseDTO<UserResponseDTO> getAll(Pageable pageable);

    PageResponseDTO<UserResponseDTO> search(String query, Pageable pageable);

    void delete(UUID id, boolean hardDelete);

}
