package com.Guimero.GestionTotal.Services;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UpdateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UserResponseDTO;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Exceptions.BusinessConflictException;
import com.Guimero.GestionTotal.Mappers.UserMapper;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Services.Interfaces.IUserService;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class UserService implements IUserService {

    private final UserRepository userRepository;
    private final ClientRepository clientRepository;
    private final UserMapper userMapper;
    private final PasswordEncoder passwordEncoder;

    @Override
    public UserResponseDTO create(CreateUserDTO dto) {
        validateUniqueFields(dto.username(), dto.email(), null);
        User user = userMapper.toEntity(dto);
        user.setPassword(passwordEncoder.encode(dto.password()));
        User savedUser = userRepository.save(user);
        return userMapper.toResponseDTO(savedUser);
    }

    @Override
    public UserResponseDTO update(UUID id, UpdateUserDTO dto) {
        User user = getUser(id);
        validateUniqueFields(dto.username(), dto.email(), id);

        user.setName(dto.name());
        user.setLastname(dto.lastname());
        user.setUsername(dto.username());
        user.setEmail(dto.email());
        if (dto.password() != null && !dto.password().isBlank()) {
            user.setPassword(passwordEncoder.encode(dto.password()));
        }
        if (dto.role() != null) {
            user.setRole(dto.role());
        }
        user.setEnabled(dto.enabled());
        User updatedUser = userRepository.save(user);
        return userMapper.toResponseDTO(updatedUser);
    }

    @Override
    public UserResponseDTO getById(UUID id) {
        return userMapper.toResponseDTO(getUser(id));
    }

    @Override
    public List<UserResponseDTO> getAll() {
        return userMapper.toResponseDTOList(userRepository.findByEnabledTrue());
    }

    @Override
    public List<UserResponseDTO> search(String query) {
        if (query == null || query.isBlank()) {
            return List.of();
        }
        return userMapper.toResponseDTOList(userRepository.searchEnabled(query.trim()));
    }

    @Override
    public void delete(UUID id, boolean hardDelete) {
        User user = getUser(id);

        if (hardDelete) {
            if (clientRepository.existsByResponsibleUserId(id)) {
                throw new BusinessConflictException(
                        "No se puede eliminar físicamente el usuario porque conserva clientes asociados");
            }
            userRepository.delete(user);
            return;
        }

        if (clientRepository.existsByResponsibleUserIdAndEnabledTrue(id)) {
            throw new BusinessConflictException(
                    "No se puede dar de baja el usuario porque tiene clientes activos asociados");
        }

        user.setEnabled(false);
        userRepository.save(user);
    }

    private User getUser(UUID id) {
        return userRepository.findById(id).orElseThrow(() ->
                new EntityNotFoundException("Usuario no encontrado con id: " + id));
    }

    private void validateUniqueFields(String username, String email, UUID currentId) {
        boolean usernameTaken = currentId == null
                ? userRepository.existsByUsernameIgnoreCase(username)
                : userRepository.existsByUsernameIgnoreCaseAndIdNot(username, currentId);
        if (usernameTaken) {
            throw new BusinessConflictException("El username ya está registrado: " + username);
        }

        boolean emailTaken = currentId == null
                ? userRepository.existsByEmailIgnoreCase(email)
                : userRepository.existsByEmailIgnoreCaseAndIdNot(email, currentId);
        if (emailTaken) {
            throw new BusinessConflictException("El email ya está registrado: " + email);
        }
    }

}
