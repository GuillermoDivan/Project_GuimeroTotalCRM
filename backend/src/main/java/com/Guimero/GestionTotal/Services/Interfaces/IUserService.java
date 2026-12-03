package com.Guimero.GestionTotal.Services.Interfaces;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UpdateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UserResponseDTO;
import java.util.UUID;
import org.springframework.data.domain.Pageable;

public interface IUserService {
    enum CreationOrigin { PUBLIC, ADMIN }

    UserResponseDTO create(CreateUserDTO dto);
    UserResponseDTO create(CreateUserDTO dto, CreationOrigin origin);

    UserResponseDTO update(UUID id, UpdateUserDTO dto);

    UserResponseDTO getById(UUID id);

    PageResponseDTO<UserResponseDTO> getAll(Pageable pageable);

    PageResponseDTO<UserResponseDTO> search(String query, Pageable pageable);

    void delete(UUID id, boolean hardDelete);

}
