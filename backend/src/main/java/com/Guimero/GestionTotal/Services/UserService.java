package com.Guimero.GestionTotal.Services;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UpdateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UserResponseDTO;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Exceptions.BusinessConflictException;
import com.Guimero.GestionTotal.Mappers.UserMapper;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.EmailVerificationTokenRepository;
import com.Guimero.GestionTotal.Repositories.TaskRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Services.Interfaces.IUserService;
import jakarta.persistence.EntityNotFoundException;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class UserService implements IUserService {

    private final UserRepository userRepository;
    private final ClientRepository clientRepository;
    private final TaskRepository taskRepository;
    private final EmailVerificationTokenRepository tokenRepository;
    private final UserMapper userMapper;
    private final PasswordEncoder passwordEncoder;
    private final AuthService authService;
    private final EmailVerificationService emailVerificationService;
    private final com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService rateLimitService;
    private final BusinessTransactions transactions;

    @Override
    public UserResponseDTO create(CreateUserDTO dto) {
        return create(dto, CreationOrigin.PUBLIC);
    }

    @Override
    public UserResponseDTO create(CreateUserDTO dto, CreationOrigin origin) {
        String operation = switch (origin) {
            case PUBLIC -> "auth-register";
            case ADMIN -> "admin-user-create";
        };
        rateLimitService.checkEmail(operation + "-email", dto.email());
        rateLimitService.checkIpEmail(operation + "-pair", dto.email());
        return transactions.execute(() -> createAdmitted(dto));
    }

    private UserResponseDTO createAdmitted(CreateUserDTO dto) {
        validateUniqueFields(dto.username(), dto.email(), null);
        User user = userMapper.toEntity(dto);
        user.setPassword(passwordEncoder.encode(dto.password()));
        user.setRole(RoleEnum.USER);
        user.setEnabled(true);
        user.setEmailVerified(false);
        User savedUser = userRepository.save(user);
        emailVerificationService.createAndSend(savedUser);
        return userMapper.toResponseDTO(savedUser);
    }

    @Override
    @Transactional
    public UserResponseDTO update(UUID id, UpdateUserDTO dto) {
        User user = getUser(id);
        boolean admin = authService.isCurrentUserAdmin();
        String selfEmail = authService.currentUserEmail();
        User currentUser = userRepository.findByEmail(authService.currentUserEmail()).get();
        if ((!admin && !user.getEmail().equalsIgnoreCase(selfEmail)) || !currentUser.getEnabled()) {
            throw new AccessDeniedException("Un usuario no administrador solo puede modificar su propia cuenta");
        }
        validateUniqueFields(dto.username(), dto.email(), id);

        user = userMapper.updateEntity(dto, user);
        if (dto.password() != null && !dto.password().isBlank()) {
            user.setPassword(passwordEncoder.encode(dto.password()));
        }
        if (admin) {
            if (dto.role() != null) {user.setRole(dto.role());}
            if (dto.enabled() != null) {user.setEnabled(dto.enabled());}
        }
        User updatedUser = userRepository.save(user);
        return userMapper.toResponseDTO(updatedUser);
    }

    @Override
    public UserResponseDTO getById(UUID id) {
        User user = getUser(id);
        String selfEmail = authService.currentUserEmail();
        User currentUser = userRepository.findByEmail(authService.currentUserEmail()).get();
        if ((!authService.isCurrentUserAdmin() && !user.getEmail().equalsIgnoreCase(selfEmail)) || !currentUser.getEnabled()) {
            throw new AccessDeniedException("Un usuario no administrador solo puede consultar su propia cuenta");
        }
        return userMapper.toResponseDTO(user);
    }

    @Override
    public PageResponseDTO<UserResponseDTO> getAll(Pageable pageable) {
        Page<User> users = authService.isCurrentUserAdmin()
                ? userRepository.findAll(pageable)
                : userRepository.findByEnabledTrue(pageable);
        return PageResponseDTO.from(users.map(userMapper::toResponseDTO));
    }

    @Override
    public PageResponseDTO<UserResponseDTO> search(String query, Pageable pageable) {
        if (query == null || query.isBlank()) {
            return PageResponseDTO.from(Page.empty(pageable));
        }
        Page<User> users = authService.isCurrentUserAdmin()
                ? userRepository.searchAll(query.trim(), pageable)
                : userRepository.searchEnabled(query.trim(), pageable);
        return PageResponseDTO.from(users.map(userMapper::toResponseDTO));
    }

    @Override
    @Transactional
    public void delete(UUID id, boolean hardDelete) {
        User user = getUser(id);

        if (hardDelete) {
            if (taskRepository.existsByAssignedUser_Id(id)) {
                throw new BusinessConflictException(
                        "No se puede eliminar físicamente el usuario porque conserva tareas asociadas, incluso ocultas");
            }
            if (clientRepository.existsByResponsibleUserId(id)) {
                throw new BusinessConflictException(
                        "No se puede eliminar físicamente el usuario porque conserva clientes asociados");
            }
            tokenRepository.findByUser(user).ifPresent(token -> {
                tokenRepository.delete(token);
                tokenRepository.flush();
            });
            userRepository.delete(user);
            return;
        }

        if (taskRepository.existsByAssignedUser_IdAndEnabledTrue(id)) {
            throw new BusinessConflictException(
                    "No se puede dar de baja el usuario porque tiene tareas activas asociadas");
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
                new EntityNotFoundException("Usuario no encontrado"));
    }

    private void validateUniqueFields(String username, String email, UUID currentId) {
        boolean usernameTaken = currentId == null
                ? userRepository.existsByUsernameIgnoreCase(username)
                : userRepository.existsByUsernameIgnoreCaseAndIdNot(username, currentId);
        if (usernameTaken) {
            throw new BusinessConflictException("El username ya está registrado");
        }

        boolean emailTaken = currentId == null
                ? userRepository.existsByEmailIgnoreCase(email)
                : userRepository.existsByEmailIgnoreCaseAndIdNot(email, currentId);
        if (emailTaken) {
            throw new BusinessConflictException("El email ya está registrado");
        }
    }

}
