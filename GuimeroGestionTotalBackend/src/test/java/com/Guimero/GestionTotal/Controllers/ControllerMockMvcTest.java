package com.Guimero.GestionTotal.Controllers;

import com.Guimero.GestionTotal.Dtos.Auth.AuthTokenResponseDTO;
import com.Guimero.GestionTotal.Dtos.Client.ClientResponseDTO;
import com.Guimero.GestionTotal.Dtos.Company.CompanyResponseDTO;
import com.Guimero.GestionTotal.Dtos.Contact.ContactResponseDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Dtos.Task.TaskResponseDTO;
import com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.DatabaseUserDetailsService;
import com.Guimero.GestionTotal.Security.JwtService;
import com.Guimero.GestionTotal.Services.AuthService;
import com.Guimero.GestionTotal.Services.Interfaces.IClientService;
import com.Guimero.GestionTotal.Services.Interfaces.ICompanyService;
import com.Guimero.GestionTotal.Services.Interfaces.IContactService;
import com.Guimero.GestionTotal.Services.Interfaces.ITaskService;
import com.Guimero.GestionTotal.Services.Interfaces.IUserService;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(controllers = {
        AuthController.class, UserController.class, ClientController.class,
        CompanyController.class, TaskController.class, ContactController.class
})
@Import(com.Guimero.GestionTotal.SecurityConfig.class)
class ControllerMockMvcTest {

    @Autowired MockMvc mockMvc;

    @MockBean AuthService authService;
    @MockBean IUserService userService;
    @MockBean IClientService clientService;
    @MockBean ICompanyService companyService;
    @MockBean ITaskService taskService;
    @MockBean IContactService contactService;
    @MockBean JwtService jwtService;
    @MockBean JwtDecoder jwtDecoder;
    @MockBean DatabaseUserDetailsService databaseUserDetailsService;
    @MockBean UserRepository userRepository;

    private static final UUID ID = UUID.fromString("11111111-1111-1111-1111-111111111111");

    @Test
    void loginIsPublicAndReturnsTokens() throws Exception {
        when(authService.login(any())).thenReturn(new AuthTokenResponseDTO("access", "refresh", "USER"));

        mockMvc.perform(post("/api/auth/login")
                        .contentType("application/json")
                        .content("{\"email\":\"user@example.com\",\"password\":\"secret\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.access").value("access"));
    }

    @Test
    void invalidPublicPayloadReturnsValidationErrors() throws Exception {
        mockMvc.perform(post("/api/contact-message")
                        .contentType("application/json")
                        .content("{\"name\":\"\",\"email\":\"bad\",\"subject\":\"\",\"message\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Datos invalidos"))
                .andExpect(jsonPath("$.errors").exists());
    }

    @Test
    void protectedEndpointRequiresAuthenticationAndAdminUsersListWorks() throws Exception {
        mockMvc.perform(get("/api/users")).andExpect(status().isUnauthorized());
        when(userService.getAll(any())).thenReturn(emptyPage());

        mockMvc.perform(get("/api/users").with(org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user("admin").roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isArray());
    }

    @Test
    @WithMockUser(roles = "USER")
    void regularUserCanReadClientButCannotHardDelete() throws Exception {
        when(clientService.getById(ID)).thenReturn(new ClientResponseDTO(ID, "Juan", "Perez", "juan@example.com", "12345678",
                null, "1122334455", null, true, null, null, null, ID, "user", "User", "Test"));
        mockMvc.perform(get("/api/clients/{id}", ID))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(ID.toString()));

        mockMvc.perform(delete("/api/clients/{id}", ID).param("hardDelete", "true"))
                .andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    void adminCanUseHardDeleteAndOtherCrudEndpointsAreMapped() throws Exception {
        doNothing().when(clientService).delete(ID, true);
        when(companyService.getById(ID)).thenReturn(new CompanyResponseDTO(ID, "Acme", "20-12345678-3", "acme@example.com", null, true, null, null));
        when(taskService.getById(ID)).thenReturn(new TaskResponseDTO(ID, "Task", "Description", LocalDate.now().plusDays(1),
                TaskStatusEnum.PENDING, true, null, null, ID, "Client", "Acme", ID, "User"));
        when(contactService.getAll(any())).thenReturn(emptyPage());

        mockMvc.perform(delete("/api/clients/{id}", ID).param("hardDelete", "true"))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/api/companies/{id}", ID)).andExpect(status().isOk());
        mockMvc.perform(get("/api/tasks/{id}", ID)).andExpect(status().isOk());
        mockMvc.perform(get("/api/contact-message")).andExpect(status().isOk());
    }

    @Test
    void contactCreationIsPublicAndReturnsCreated() throws Exception {
        when(contactService.create(any())).thenReturn(new ContactResponseDTO(ID, "Maria", "maria@example.com", null,
                "Consulta", "Mensaje", null));

        mockMvc.perform(post("/api/contact-message")
                        .contentType("application/json")
                        .content("{\"name\":\"Maria\",\"email\":\"maria@example.com\",\"subject\":\"Consulta\",\"message\":\"Mensaje\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.email").value("maria@example.com"));
    }

    @Test
    @WithMockUser(roles = "USER")
    void contactAdministrationRequiresAdminRole() throws Exception {
        mockMvc.perform(get("/api/contact-message")).andExpect(status().isForbidden());
    }

    private <T> PageResponseDTO<T> emptyPage() {
        return new PageResponseDTO<>(List.of(), 0, 10, 0, 0);
    }
}
