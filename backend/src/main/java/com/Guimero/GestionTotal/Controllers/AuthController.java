package com.Guimero.GestionTotal.Controllers;

import com.Guimero.GestionTotal.Dtos.Auth.LoginRequestDTO;
import com.Guimero.GestionTotal.Dtos.Auth.AuthTokenResponseDTO;
import com.Guimero.GestionTotal.Dtos.Auth.RefreshTokenRequestDTO;
import com.Guimero.GestionTotal.Dtos.Auth.MessageResponseDTO;
import com.Guimero.GestionTotal.Dtos.Auth.ResendVerificationRequestDTO;
import com.Guimero.GestionTotal.Dtos.Auth.VerifyEmailRequestDTO;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Services.AuthService;
import com.Guimero.GestionTotal.Services.Interfaces.IUserService;
import com.Guimero.GestionTotal.Services.EmailVerificationService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;
    private final IUserService userService;
    private final EmailVerificationService emailVerificationService;

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public MessageResponseDTO register(@Valid @RequestBody CreateUserDTO dto) {
        userService.create(dto, IUserService.CreationOrigin.PUBLIC);
        return new MessageResponseDTO("Cuenta creada. Revisá tu correo para confirmar la dirección.");
    }

    @PostMapping({"/login", "/login/"})
    public AuthTokenResponseDTO login(@Valid @RequestBody LoginRequestDTO dto) {
        return authService.login(dto);
    }

    @PostMapping("/refresh")
    public AuthTokenResponseDTO refresh(@Valid @RequestBody RefreshTokenRequestDTO dto) {
        return authService.refresh(dto);
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@Valid @RequestBody RefreshTokenRequestDTO dto) {
        authService.logout(dto.refresh());
    }

    @PostMapping("/verify-email")
    public MessageResponseDTO verifyEmail(@Valid @RequestBody VerifyEmailRequestDTO dto) {
        emailVerificationService.verify(dto.token());
        return new MessageResponseDTO("Correo confirmado. Ya podés iniciar sesión.");
    }

    @PostMapping("/resend-verification")
    public MessageResponseDTO resendVerification(@Valid @RequestBody ResendVerificationRequestDTO dto) {
        emailVerificationService.resend(dto.email());
        return new MessageResponseDTO("Si la cuenta puede confirmarse, recibirás un nuevo correo.");
    }

}
