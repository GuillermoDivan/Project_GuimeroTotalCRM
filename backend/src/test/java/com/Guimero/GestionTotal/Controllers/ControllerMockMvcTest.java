package com.Guimero.GestionTotal.Controllers;

import com.Guimero.GestionTotal.Dtos.Auth.AuthTokenResponseDTO;
import com.Guimero.GestionTotal.Dtos.Client.ClientResponseDTO;
import com.Guimero.GestionTotal.Dtos.Company.CompanyResponseDTO;
import com.Guimero.GestionTotal.Dtos.Contact.ContactResponseDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Dtos.Task.TaskResponseDTO;
import com.Guimero.GestionTotal.Dtos.User.UserResponseDTO;
import com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum;
import com.Guimero.GestionTotal.Exceptions.BusinessConflictException;
import com.Guimero.GestionTotal.Exceptions.TaskValidationException;
import com.Guimero.GestionTotal.PaginationConfig;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.DatabaseUserDetailsService;
import com.Guimero.GestionTotal.Security.JwtService;
import com.Guimero.GestionTotal.Services.AuthService;
import com.Guimero.GestionTotal.Services.EmailVerificationService;
import com.Guimero.GestionTotal.Services.Interfaces.IClientService;
import com.Guimero.GestionTotal.Services.Interfaces.ICompanyService;
import com.Guimero.GestionTotal.Services.Interfaces.IContactService;
import com.Guimero.GestionTotal.Services.Interfaces.ITaskService;
import com.Guimero.GestionTotal.Services.Interfaces.IUserService;
import jakarta.persistence.EntityNotFoundException;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {
        AuthController.class, UserController.class, ClientController.class,
        CompanyController.class, TaskController.class, ContactController.class
})
@Import({com.Guimero.GestionTotal.SecurityConfig.class, PaginationConfig.class,
        com.Guimero.GestionTotal.Security.RateLimiting.RateLimitProperties.class,
        com.Guimero.GestionTotal.Security.RateLimiting.RateLimitRouteResolver.class,
        com.Guimero.GestionTotal.Security.RateLimiting.RateLimitBucketStore.class,
        com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService.class,
        ControllerMockMvcTest.Metrics.class})
class ControllerMockMvcTest {
    @TestConfiguration
    static class Metrics {
        @Bean
        io.micrometer.core.instrument.MeterRegistry registry() { return new io.micrometer.core.instrument.simple.SimpleMeterRegistry(); }
    }

    @Autowired MockMvc mockMvc;

    @MockitoBean AuthService authService;
    @MockitoBean EmailVerificationService emailVerificationService;
    @MockitoBean IUserService userService;
    @MockitoBean IClientService clientService;
    @MockitoBean ICompanyService companyService;
    @MockitoBean ITaskService taskService;
    @MockitoBean IContactService contactService;
    @MockitoBean JwtService jwtService;
    @MockitoBean JwtDecoder jwtDecoder;
    @MockitoBean DatabaseUserDetailsService databaseUserDetailsService;
    @MockitoBean UserRepository userRepository;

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
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.message").value("Los datos enviados no son válidos"))
                .andExpect(jsonPath("$.errors").exists());
    }

    @Test
    void authenticationFailureReturnsUnauthorized() throws Exception {
        when(authService.login(any())).thenThrow(new BadCredentialsException("Credenciales inválidas"));

        mockMvc.perform(post("/api/auth/login")
                        .contentType("application/json")
                        .content("{\"email\":\"user@example.com\",\"password\":\"secret\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401))
                .andExpect(jsonPath("$.code").value("AUTHENTICATION_FAILED"))
                .andExpect(jsonPath("$.errors").isEmpty());
    }

    @Test
    @WithMockUser(roles = "USER")
    void entityNotFoundReturnsNotFound() throws Exception {
        when(clientService.getById(ID)).thenThrow(new EntityNotFoundException("Cliente no encontrado"));

        mockMvc.perform(get("/api/clients/{id}", ID))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    @WithMockUser(roles = "USER")
    void businessConflictReturnsConflict() throws Exception {
        when(clientService.create(any())).thenThrow(new BusinessConflictException("Email duplicado"));

        mockMvc.perform(post("/api/clients")
                        .contentType("application/json")
                        .content("{\"name\":\"Ana\",\"lastname\":\"Gomez\",\"email\":\"ana@example.com\",\"dni\":\"12345678\",\"dateOfBirth\":\"1990-01-01\",\"phone\":\"1234567890\",\"responsibleUserId\":\"11111111-1111-1111-1111-111111111111\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("BUSINESS_CONFLICT"))
                .andExpect(jsonPath("$.message").value("Email duplicado"));
    }

    @Test
    @WithMockUser(roles = "USER")
    void taskValidationReturnsBadRequest() throws Exception {
        when(taskService.create(any())).thenThrow(new TaskValidationException("Fecha inválida"));

        mockMvc.perform(post("/api/tasks")
                        .contentType("application/json")
                        .content("{\"title\":\"Tarea\",\"description\":\"Descripción\",\"dueDate\":\"2099-01-01\",\"clientId\":\"11111111-1111-1111-1111-111111111111\",\"assignedUserId\":\"11111111-1111-1111-1111-111111111111\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("TASK_VALIDATION_ERROR"));
    }

    @Test
    void usersListRequiresAuthenticationAndAllowsRegularUsersToLoadOptions() throws Exception {
        mockMvc.perform(get("/api/users")).andExpect(status().isUnauthorized());
        when(userService.getAll(any())).thenReturn(emptyPage());

        mockMvc.perform(get("/api/users").with(SecurityMockMvcRequestPostProcessors.user("user").roles("USER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isArray());

        mockMvc.perform(get("/api/users").with(SecurityMockMvcRequestPostProcessors.user("admin").roles("ADMIN")))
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
    void emailVerificationAndResendArePublic() throws Exception {
        mockMvc.perform(post("/api/auth/verify-email")
                        .contentType("application/json")
                        .content("{\"token\":\"token\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Correo confirmado. Ya podés iniciar sesión."));

        mockMvc.perform(post("/api/auth/resend-verification")
                        .contentType("application/json")
                        .content("{\"email\":\"ana@example.com\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Si la cuenta puede confirmarse, recibirás un nuevo correo."));
    }

    @Test
    void authRegisterRefreshAndLogoutEndpointsAreMapped() throws Exception {
        when(userService.create(any(), eq(IUserService.CreationOrigin.PUBLIC))).thenReturn(new UserResponseDTO(ID, "Ana", "Gomez", "ana",
                "ana@example.com", com.Guimero.GestionTotal.Entities.Enum.RoleEnum.USER, true, null, null));
        when(authService.refresh(any())).thenReturn(new AuthTokenResponseDTO("new-access", "new-refresh", "USER"));

        mockMvc.perform(post("/api/auth/register")
                        .contentType("application/json")
                        .content("{\"name\":\"Ana\",\"lastname\":\"Gomez\",\"username\":\"ana\",\"email\":\"ana@example.com\",\"password\":\"secret\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.message").value("Cuenta creada. Revisá tu correo para confirmar la dirección."));
        mockMvc.perform(post("/api/auth/refresh")
                        .contentType("application/json")
                        .content("{\"refresh\":\"refresh\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.access").value("new-access"));
        mockMvc.perform(post("/api/auth/logout")
                        .contentType("application/json")
                        .content("{\"refresh\":\"refresh\"}"))
                .andExpect(status().isNoContent());
        verify(authService).logout("refresh");
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    void userSearchUpdateAndSoftDeleteEndpointsAreMapped() throws Exception {
        when(userService.create(any(), eq(IUserService.CreationOrigin.ADMIN))).thenReturn(new UserResponseDTO(ID, "Ana", "Gomez", "ana",
                "ana@example.com", com.Guimero.GestionTotal.Entities.Enum.RoleEnum.USER, true, null, null));
        when(userService.search("ana", PageRequest.of(0, 10)))
                .thenReturn(emptyPage());
        when(userService.getById(ID)).thenReturn(new UserResponseDTO(ID, "Ana", "Gomez", "ana",
                "ana@example.com", com.Guimero.GestionTotal.Entities.Enum.RoleEnum.USER, true, null, null));
        when(userService.update(eq(ID), any())).thenReturn(new UserResponseDTO(ID, "Ana", "Gomez", "ana",
                "ana@example.com", com.Guimero.GestionTotal.Entities.Enum.RoleEnum.USER, true, null, null));
        doNothing().when(userService).delete(ID, false);

        mockMvc.perform(post("/api/users")
                        .contentType("application/json")
                        .content("{\"name\":\"Ana\",\"lastname\":\"Gomez\",\"username\":\"ana\",\"email\":\"ana@example.com\",\"password\":\"secret\"}"))
                .andExpect(status().isCreated());
        mockMvc.perform(get("/api/users/search").param("query", "ana"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/users/{id}", ID)).andExpect(status().isOk());
        mockMvc.perform(put("/api/users/{id}", ID)
                        .contentType("application/json")
                        .content("{\"name\":\"Ana\",\"lastname\":\"Gomez\",\"username\":\"ana\",\"email\":\"ana@example.com\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/users/{id}", ID)).andExpect(status().isNoContent());
        verify(userService).delete(ID, false);
    }

    @Test
    @WithMockUser(roles = "USER")
    void userSearchAndDeleteAreForbiddenForRegularUsers() throws Exception {
        mockMvc.perform(get("/api/users/search").param("query", "ana"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        mockMvc.perform(delete("/api/users/{id}", ID)).andExpect(status().isForbidden());
    }

    @Test
    void userCreationRequiresAdminAuthentication() throws Exception {
        String body = "{\"name\":\"Ana\",\"lastname\":\"Gomez\",\"username\":\"ana\",\"email\":\"ana@example.com\",\"password\":\"secret\"}";

        mockMvc.perform(post("/api/users").contentType("application/json").content(body))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("AUTHENTICATION_FAILED"));

        mockMvc.perform(post("/api/users").with(SecurityMockMvcRequestPostProcessors.user("user").roles("USER"))
                        .contentType("application/json").content(body))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
    }

    @Test
    @WithMockUser(roles = "USER")
    void clientCreateUpdateSearchFilterAndSoftDeleteEndpointsAreMapped() throws Exception {
        when(clientService.create(any())).thenReturn(null);
        when(clientService.update(eq(ID), any())).thenReturn(null);
        when(clientService.search("ana", PageRequest.of(0, 10))).thenReturn(emptyPage());
        when(clientService.getByResponsibleUser(eq(ID), any())).thenReturn(emptyPage());
        doNothing().when(clientService).delete(ID, false);

        mockMvc.perform(post("/api/clients")
                        .contentType("application/json")
                        .content("{\"name\":\"Ana\",\"lastname\":\"Gomez\",\"email\":\"ana@example.com\",\"dni\":\"12345678\",\"dateOfBirth\":\"2020-01-01T00:00:00.000+0000\",\"phone\":\"1234567890\",\"responsibleUserId\":\"11111111-1111-1111-1111-111111111111\"}"))
                .andExpect(status().isCreated());
        mockMvc.perform(put("/api/clients/{id}", ID)
                        .contentType("application/json")
                        .content("{\"name\":\"Ana\",\"lastname\":\"Gomez\",\"email\":\"ana@example.com\",\"dni\":\"12345678\",\"dateOfBirth\":\"2020-01-01T00:00:00.000+0000\",\"phone\":\"1234567890\",\"enabled\":true,\"responsibleUserId\":\"11111111-1111-1111-1111-111111111111\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/clients/search").param("query", "ana")).andExpect(status().isOk());
        mockMvc.perform(get("/api/clients").param("responsibleUserId", ID.toString())).andExpect(status().isOk());
        mockMvc.perform(delete("/api/clients/{id}", ID)).andExpect(status().isNoContent());
        verify(clientService).delete(ID, false);
    }

    @Test
    @WithMockUser(roles = "USER")
    void companyCrudSearchAndSoftDeleteEndpointsAreMapped() throws Exception {
        when(companyService.create(any())).thenReturn(null);
        when(companyService.update(eq(ID), any())).thenReturn(null);
        when(companyService.search("acme", PageRequest.of(0, 10))).thenReturn(emptyPage());
        doNothing().when(companyService).delete(ID, false);

        mockMvc.perform(post("/api/companies")
                        .contentType("application/json")
                        .content("{\"name\":\"Acme\",\"cuit\":\"20-12345678-3\",\"email\":\"acme@example.com\",\"phone\":\"123456\"}"))
                .andExpect(status().isCreated());
        mockMvc.perform(get("/api/companies")).andExpect(status().isOk());
        mockMvc.perform(get("/api/companies/search").param("query", "acme")).andExpect(status().isOk());
        mockMvc.perform(put("/api/companies/{id}", ID)
                        .contentType("application/json")
                        .content("{\"name\":\"Acme\",\"cuit\":\"20-12345678-3\",\"email\":\"acme@example.com\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/companies/{id}", ID)).andExpect(status().isNoContent());
        verify(companyService).delete(ID, false);
    }

    @Test
    @WithMockUser(roles = "USER")
    void hardDeleteCompanyIsForbiddenForRegularUsers() throws Exception {
        mockMvc.perform(delete("/api/companies/{id}", ID).param("hardDelete", "true"))
                .andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(roles = "USER")
    void taskCrudSearchAndDeleteEndpointsAreMapped() throws Exception {
        when(taskService.create(any())).thenReturn(null);
        when(taskService.update(eq(ID), any())).thenReturn(null);
        when(taskService.search("task", PageRequest.of(0, 10))).thenReturn(emptyPage());
        doNothing().when(taskService).delete(ID, false);

        mockMvc.perform(post("/api/tasks")
                        .contentType("application/json")
                        .content("{\"title\":\"Task\",\"description\":\"Description\",\"dueDate\":\"2099-01-01\",\"clientId\":\"11111111-1111-1111-1111-111111111111\",\"assignedUserId\":\"11111111-1111-1111-1111-111111111111\"}"))
                .andExpect(status().isCreated());
        mockMvc.perform(get("/api/tasks")).andExpect(status().isOk());
        mockMvc.perform(get("/api/tasks/search").param("query", "task")).andExpect(status().isOk());
        mockMvc.perform(put("/api/tasks/{id}", ID)
                        .contentType("application/json")
                        .content("{\"title\":\"Task\",\"description\":\"Description\",\"dueDate\":\"2099-01-01\",\"status\":\"PENDING\",\"enabled\":true,\"clientId\":\"11111111-1111-1111-1111-111111111111\",\"assignedUserId\":\"11111111-1111-1111-1111-111111111111\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/tasks/{id}", ID)).andExpect(status().isNoContent());
        verify(taskService).delete(ID, false);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    void adminCanReadAndSearchContacts() throws Exception {
        when(contactService.getById(ID)).thenReturn(new ContactResponseDTO(ID, "Maria", "maria@example.com", null,
                "Consulta", "Mensaje", null));
        when(contactService.search("maria", PageRequest.of(0, 10))).thenReturn(emptyPage());
        when(contactService.getAll(any())).thenReturn(emptyPage());

        mockMvc.perform(get("/api/contact-message/{id}", ID)).andExpect(status().isOk());
        mockMvc.perform(get("/api/contact-message/search").param("query", "maria")).andExpect(status().isOk());
        mockMvc.perform(get("/api/contact-message")).andExpect(status().isOk());
    }

    @Test
    @WithMockUser(roles = "USER")
    void regularUsersCannotReadContacts() throws Exception {
        mockMvc.perform(get("/api/contact-message/{id}", ID)).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/contact-message/search").param("query", "maria"))
                .andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(roles = "USER")
    void contactAdministrationRequiresAdminRole() throws Exception {
        mockMvc.perform(get("/api/contact-message")).andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(roles = "USER")
    void pageableUsesZeroBasedIndexAndCapsRequestedSize() throws Exception {
        when(clientService.getAll(any())).thenReturn(emptyPage());

        mockMvc.perform(get("/api/clients")
                        .param("page", "-1")
                        .param("size", "5000"))
                .andExpect(status().isOk());

        var pageable = ArgumentCaptor.forClass(Pageable.class);
        verify(clientService).getAll(pageable.capture());
        Assertions.assertEquals(0, pageable.getValue().getPageNumber());
        Assertions.assertEquals(1000, pageable.getValue().getPageSize());
    }

    private <T> PageResponseDTO<T> emptyPage() {
        return new PageResponseDTO<>(List.of(), 0, 10, 0, 0);
    }
}
