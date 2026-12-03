package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UpdateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UserResponseDTO;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.EmailVerificationToken;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Exceptions.BusinessConflictException;
import com.Guimero.GestionTotal.Mappers.UserMapper;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.EmailVerificationTokenRepository;
import com.Guimero.GestionTotal.Repositories.TaskRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.TestFixtures;
import jakarta.persistence.EntityNotFoundException;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class UserServiceTest {

    @Mock UserRepository userRepository;
    @Mock ClientRepository clientRepository;
    @Mock EmailVerificationTokenRepository tokenRepository;
    @Mock TaskRepository taskRepository;
    @Mock UserMapper userMapper;
    @Mock PasswordEncoder passwordEncoder;
    @Mock AuthService authService;
    @Mock EmailVerificationService emailVerificationService;
    @Mock com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService rateLimitService;
    @Spy BusinessTransactions transactions = TestTransactions.create();
    @InjectMocks UserService service;

    private final User user = TestFixtures.user(RoleEnum.USER, true);
    private final UUID id = user.getId();
    private final CreateUserDTO createDto = new CreateUserDTO("Ana", "Gomez", "ana", "ana@example.com", "secret");
    private final UpdateUserDTO updateDto = new UpdateUserDTO("Ana", "Gomez", "ana2", "ana2@example.com", "newpass", null, null);

    @Test
    void createEncodesPasswordAndUsesUserRole() {
        when(userRepository.existsByUsernameIgnoreCase(createDto.username())).thenReturn(false);
        when(userRepository.existsByEmailIgnoreCase(createDto.email())).thenReturn(false);
        when(userMapper.toEntity(createDto)).thenReturn(user);
        when(passwordEncoder.encode(createDto.password())).thenReturn("encoded-secret");
        when(userRepository.save(user)).thenReturn(user);
        UserResponseDTO response = response(user);
        when(userMapper.toResponseDTO(user)).thenReturn(response);

        assertSame(response, service.create(createDto));
        assertEquals(RoleEnum.USER, user.getRole());
        assertTrue(user.getEnabled());
        assertFalse(user.getEmailVerified());
        verify(emailVerificationService).createAndSend(user);
        verify(passwordEncoder).encode(createDto.password());
    }

    @Test
    void bothCreationOriginsRejectBeforeTransactionEncoderRepositoryOrMail() {
        for (var origin : com.Guimero.GestionTotal.Services.Interfaces.IUserService.CreationOrigin.values()) {
            String operation = origin == com.Guimero.GestionTotal.Services.Interfaces.IUserService.CreationOrigin.PUBLIC ? "auth-register" : "admin-user-create";
            doThrow(new com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException(2))
                    .when(rateLimitService).checkEmail(operation + "-email", createDto.email());
            assertThrows(com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException.class,
                    () -> service.create(createDto, origin));
        }
        verifyNoInteractions(transactions, userRepository, userMapper, passwordEncoder, emailVerificationService);
    }

    @Test
    void createRejectsDuplicateUsernameOrEmail() {
        when(userRepository.existsByUsernameIgnoreCase(createDto.username())).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.create(createDto));

        when(userRepository.existsByUsernameIgnoreCase(createDto.username())).thenReturn(false);
        when(userRepository.existsByEmailIgnoreCase(createDto.email())).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.create(createDto));
        verify(userMapper, never()).toEntity(any());
    }

    @Test
    void updateAllowsOwnFieldsAndEncodesNonBlankPassword() {
        when(userRepository.findById(id)).thenReturn(Optional.of(user));
        when(authService.isCurrentUserAdmin()).thenReturn(false);
        when(authService.currentUserEmail()).thenReturn(user.getEmail());
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        when(userMapper.updateEntity(updateDto, user)).thenReturn(user);
        when(passwordEncoder.encode(updateDto.password())).thenReturn("new-encoded");
        when(userRepository.save(user)).thenReturn(user);
        when(userMapper.toResponseDTO(user)).thenReturn(response(user));

        service.update(id, updateDto);

        assertEquals("new-encoded", user.getPassword());
    }

    @Test
    void adminCanUpdateRoleAndEnabledFlagWithoutChangingPasswordWhenBlank() {
        when(userRepository.findById(id)).thenReturn(Optional.of(user));
        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(authService.currentUserEmail()).thenReturn("admin@example.com");
        when(userRepository.findByEmail("admin@example.com")).thenReturn(Optional.of(TestFixtures.user(RoleEnum.ADMIN, true)));
        UpdateUserDTO adminUpdate = new UpdateUserDTO("Ana", "Gomez", "ana", user.getEmail(), "", RoleEnum.ADMIN, false);
        when(userMapper.updateEntity(adminUpdate, user)).thenReturn(user);
        when(userRepository.save(user)).thenReturn(user);
        when(userMapper.toResponseDTO(user)).thenReturn(response(user));

        service.update(id, adminUpdate);

        assertEquals(RoleEnum.ADMIN, user.getRole());
        assertFalse(user.getEnabled());
        verify(passwordEncoder, never()).encode(anyString());
    }

    @Test
    void disabledCurrentUserCannotUpdateOrReadEvenItsOwnRecord() {
        when(userRepository.findById(id)).thenReturn(Optional.of(user));
        when(authService.isCurrentUserAdmin()).thenReturn(false);
        when(authService.currentUserEmail()).thenReturn(user.getEmail());
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(TestFixtures.user(RoleEnum.USER, false)));
        assertThrows(AccessDeniedException.class, () -> service.update(id, updateDto));
        assertThrows(AccessDeniedException.class, () -> service.getById(id));
    }

    @Test
    void nonAdminCannotModifyAnotherUserOrRole() {
        when(userRepository.findById(id)).thenReturn(Optional.of(user));
        when(authService.isCurrentUserAdmin()).thenReturn(false);
        when(authService.currentUserEmail()).thenReturn("other@example.com");
        when(userRepository.findByEmail("other@example.com")).thenReturn(Optional.of(user));
        assertThrows(AccessDeniedException.class, () -> service.update(id, updateDto));

        when(authService.currentUserEmail()).thenReturn(user.getEmail());
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        UpdateUserDTO roleUpdate = new UpdateUserDTO("Ana", "Gomez", "ana", user.getEmail(), null, RoleEnum.ADMIN, null);
        when(userMapper.updateEntity(roleUpdate, user)).thenReturn(user);
        when(userRepository.save(user)).thenReturn(user);
        when(userMapper.toResponseDTO(user)).thenReturn(response(user));
        service.update(id, roleUpdate);
        assertEquals(RoleEnum.USER, user.getRole());
    }

    @Test
    void getAllAndSearchUseAdminOrEnabledRepositories() {
        PageRequest page = PageRequest.of(0, 10);
        when(authService.isCurrentUserAdmin()).thenReturn(false);
        when(userRepository.findByEnabledTrue(page)).thenReturn(new PageImpl<>(List.of(user), page, 1));
        when(userMapper.toResponseDTO(user)).thenReturn(response(user));
        PageResponseDTO<UserResponseDTO> result = service.getAll(page);
        assertEquals(1, result.totalElements());

        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(userRepository.searchAll("ana", page)).thenReturn(new PageImpl<>(List.of(user), page, 1));
        service.search("  ana  ", page);
        verify(userRepository).searchAll("ana", page);
        assertTrue(service.search(" ", page).content().isEmpty());
    }

    @Test
    void getByIdRestrictsNonAdminAndReturnsOwnUser() {
        when(userRepository.findById(id)).thenReturn(Optional.of(user));
        when(authService.isCurrentUserAdmin()).thenReturn(false);
        when(authService.currentUserEmail()).thenReturn(user.getEmail());
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        UserResponseDTO response = response(user);
        when(userMapper.toResponseDTO(user)).thenReturn(response);
        assertSame(response, service.getById(id));

        when(authService.currentUserEmail()).thenReturn("other@example.com");
        when(userRepository.findByEmail("other@example.com")).thenReturn(Optional.of(user));
        assertThrows(AccessDeniedException.class, () -> service.getById(id));
        when(userRepository.findById(id)).thenReturn(Optional.empty());
        assertThrows(EntityNotFoundException.class, () -> service.getById(id));
    }

    @Test
    void adminCanReadAndSearchAllUsersAndMissingCurrentUserIsNotAccepted() {
        var page = PageRequest.of(0, 10);
        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(userRepository.findAll(page)).thenReturn(new PageImpl<>(List.of(user), page, 1));
        when(userRepository.searchAll("ana", page)).thenReturn(new PageImpl<>(List.of(user), page, 1));
        when(userMapper.toResponseDTO(user)).thenReturn(response(user));
        assertEquals(1, service.getAll(page).totalElements());
        assertEquals(1, service.search(" ana ", page).totalElements());

        when(userRepository.findById(id)).thenReturn(Optional.of(user));
        when(authService.currentUserEmail()).thenReturn(user.getEmail());
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.empty());
        assertThrows(NoSuchElementException.class, () -> service.getById(id));
    }

    @Test
    void deleteCoversSoftAndHardConflictBranches() {
        when(userRepository.findById(id)).thenReturn(Optional.of(user));
        when(clientRepository.existsByResponsibleUserIdAndEnabledTrue(id)).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.delete(id, false));

        when(clientRepository.existsByResponsibleUserIdAndEnabledTrue(id)).thenReturn(false);
        service.delete(id, false);
        assertFalse(user.getEnabled());

        when(taskRepository.existsByAssignedUser_Id(id)).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.delete(id, true));
        when(taskRepository.existsByAssignedUser_Id(id)).thenReturn(false);
        when(clientRepository.existsByResponsibleUserId(id)).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.delete(id, true));
        when(clientRepository.existsByResponsibleUserId(id)).thenReturn(false);
        service.delete(id, true);
        verify(userRepository).delete(user);
    }

    @Test
    void hardDeleteRemovesConfirmationBeforeUserAndSoftDeletePreservesIt() {
        var token = new EmailVerificationToken();
        when(userRepository.findById(id)).thenReturn(Optional.of(user));
        when(tokenRepository.findByUser(user)).thenReturn(Optional.of(token));

        service.delete(id, false);
        verifyNoInteractions(tokenRepository);
        service.delete(id, true);

        var order = inOrder(tokenRepository, userRepository);
        order.verify(tokenRepository).findByUser(user);
        order.verify(tokenRepository).delete(token);
        order.verify(tokenRepository).flush();
        order.verify(userRepository).delete(user);
    }

    private UserResponseDTO response(User value) {
        return new UserResponseDTO(value.getId(), value.getName(), value.getLastname(), value.getUsername(),
                value.getEmail(), value.getRole(), value.getEnabled(), value.getCreatedAt(), value.getUpdatedAt());
    }
}
