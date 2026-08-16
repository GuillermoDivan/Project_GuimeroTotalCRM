package com.Guimero.GestionTotal.Controllers;

import com.Guimero.GestionTotal.Dtos.Auth.LoginRequestDTO;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UserResponseDTO;
import com.Guimero.GestionTotal.Exceptions.BusinessConflictException;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Services.Interfaces.IUserService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private final IUserService userService;
    private final UserRepository userRepository;

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public UserResponseDTO register(@Valid @RequestBody CreateUserDTO dto) {
        return userService.create(dto);
    }

    @PostMapping({"/login", "/login/"})
    public UserResponseDTO login(@Valid @RequestBody LoginRequestDTO dto) {
        var user = userRepository.findByUsernameOrEmail(dto.username(), dto.username())
                .filter(foundUser -> Boolean.TRUE.equals(foundUser.getEnabled()))
                .filter(foundUser -> foundUser.getPassword().equals(dto.password()))
                .orElseThrow(() -> new BadCredentialsException("Credenciales inválidas"));
        return new UserResponseDTO(
                user.getId(),
                user.getName(),
                user.getLastname(),
                user.getUsername(),
                user.getEmail(),
                user.getRole(),
                user.getEnabled(),
                user.getCreatedAt(),
                user.getUpdatedAt()
        );
    }

    @ExceptionHandler(AuthenticationException.class)
    @ResponseStatus(HttpStatus.UNAUTHORIZED)
    public void handleAuthenticationFailure() {
    }

    @ExceptionHandler(BusinessConflictException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public void handleConflict() {
    }
}
