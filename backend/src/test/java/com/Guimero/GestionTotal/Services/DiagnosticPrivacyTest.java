package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.PrivacyCase;
import com.Guimero.GestionTotal.PrivacyLogCapture;
import com.Guimero.GestionTotal.SecurityConfig;
import com.Guimero.GestionTotal.Controllers.AuthController;
import com.Guimero.GestionTotal.Controllers.UserController;
import com.Guimero.GestionTotal.Dtos.Auth.AuthTokenResponseDTO;
import com.Guimero.GestionTotal.Dtos.Auth.LoginRequestDTO;
import com.Guimero.GestionTotal.Dtos.Auth.RefreshTokenRequestDTO;
import com.Guimero.GestionTotal.Dtos.Client.CreateClientDTO;
import com.Guimero.GestionTotal.Dtos.Client.UpdateClientDTO;
import com.Guimero.GestionTotal.Dtos.Company.CreateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Company.UpdateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Contact.ContactResponseDTO;
import com.Guimero.GestionTotal.Dtos.Contact.CreateContactDTO;
import com.Guimero.GestionTotal.Dtos.Task.CreateTaskDTO;
import com.Guimero.GestionTotal.Dtos.Task.UpdateTaskDTO;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UpdateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UserResponseDTO;
import com.Guimero.GestionTotal.Entities.Client;
import com.Guimero.GestionTotal.Entities.Company;
import com.Guimero.GestionTotal.Entities.Contact;
import com.Guimero.GestionTotal.Entities.EmailVerificationToken;
import com.Guimero.GestionTotal.Entities.Task;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Exceptions.BusinessConflictException;
import com.Guimero.GestionTotal.Exceptions.EmailNotVerifiedException;
import com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler;
import com.Guimero.GestionTotal.Mappers.ClientMapper;
import com.Guimero.GestionTotal.Mappers.CompanyMapper;
import com.Guimero.GestionTotal.Mappers.ContactMapper;
import com.Guimero.GestionTotal.Mappers.TaskMapper;
import com.Guimero.GestionTotal.Mappers.UserMapper;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.CompanyRepository;
import com.Guimero.GestionTotal.Repositories.ContactRepository;
import com.Guimero.GestionTotal.Repositories.EmailVerificationTokenRepository;
import com.Guimero.GestionTotal.Repositories.TaskRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.JwtService;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLWarning;
import java.sql.Statement;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.hibernate.dialect.MySQLDialect;
import org.hibernate.engine.jdbc.env.spi.JdbcEnvironment;
import org.hibernate.engine.jdbc.spi.JdbcServices;
import org.hibernate.engine.jdbc.spi.SqlExceptionHelper;
import org.hibernate.exception.ConstraintViolationException;
import org.hibernate.exception.spi.SQLExceptionConverter;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.slf4j.LoggerFactory;
import org.springframework.core.MethodParameter;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.validation.BeanPropertyBindingResult;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;

import static com.Guimero.GestionTotal.PrivacyCanaries.Kind.ACCESS;
import static com.Guimero.GestionTotal.PrivacyCanaries.Kind.BODY;
import static com.Guimero.GestionTotal.PrivacyCanaries.Kind.REFRESH;
import static com.Guimero.GestionTotal.PrivacyCanaries.Kind.VERIFICATION;
import static com.Guimero.GestionTotal.PrivacyCase.expect;
import static com.Guimero.GestionTotal.PrivacyCase.require;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** A01-A16 + M01-M06: real services/writers, mocks at I/O boundaries; never Spring/SMTP/DB. */
public class DiagnosticPrivacyTest {
    private PrivacyCase c;
    private GlobalExceptionHandler advice;
    @BeforeEach void setup() { c = new PrivacyCase(); advice = new GlobalExceptionHandler(); }
    @AfterEach void cleanup() { if (c != null) c.close(); }
    private User user() {
        var user = new User(); user.setId(UUID.randomUUID()); user.setName("Prueba"); user.setLastname("Local");
        user.setUsername(c.username); user.setEmail(c.email); user.setPassword("encoded-fixture");
        user.setRole(RoleEnum.USER); user.setEnabled(true); user.setEmailVerified(true);
        user.setCreatedAt(LocalDateTime.of(2026, 1, 1, 0, 0)); user.setUpdatedAt(user.getCreatedAt()); return user;
    }
    private record Auth(User user, UserRepository repo, AuthenticationManager manager, JwtService jwt, AuthService service) { }
    private Auth auth() {
        var repo = mock(UserRepository.class); var manager = mock(AuthenticationManager.class);
        var jwt = new JwtService(UUID.randomUUID().toString().repeat(2), 60000, 120000);
        return new Auth(user(), repo, manager, jwt, new AuthService(manager, repo, jwt, mock(RateLimitService.class)));
    }
    private AuthTokenResponseDTO login(Auth fixture) {
        when(fixture.repo().findByEmail(c.email)).thenReturn(Optional.of(fixture.user()));
        var response = fixture.service().login(new LoginRequestDTO(c.email, c.password)); register(response); return response;
    }
    private void register(AuthTokenResponseDTO response) {
        c.registry.register(ACCESS, response.access()); c.registry.register(REFRESH, response.refresh());
        require(response.role().equals("USER") && !response.access().equals(response.refresh()));
    }
    private void authError(Executable action) throws Exception {
        expect(AuthenticationException.class, action);
        var error = advice.handleAuthenticationFailure(); require(error.status() == 401 && error.code().equals("AUTHENTICATION_FAILED")); c.diagnostic(error);
    }
    @Test void a01LoginValid() {
        var f = auth(); var response = login(f);
        require(f.jwt().extractRefreshClaims(response.refresh()).getSubject().equals(c.email));
        verify(f.manager()).authenticate(any(UsernamePasswordAuthenticationToken.class));
    }
    @Test void a02CredentialsFailure() throws Exception {
        var f = auth(); when(f.manager().authenticate(any())).thenThrow(new BadCredentialsException(c.password, new IllegalStateException(c.email)));
        authError(() -> f.service().login(new LoginRequestDTO(c.email, c.password))); verifyNoInteractions(f.repo());
    }
    @Test void a03Disabled() throws Exception {
        var f = auth(); f.user().setEnabled(false); when(f.repo().findByEmail(c.email)).thenReturn(Optional.of(f.user()));
        authError(() -> f.service().login(new LoginRequestDTO(c.email, c.password)));
    }
    @Test void a04Unconfirmed() throws Exception {
        var f = auth(); f.user().setEmailVerified(false); when(f.repo().findByEmail(c.email)).thenReturn(Optional.of(f.user()));
        var exception = expect(EmailNotVerifiedException.class, () -> f.service().login(new LoginRequestDTO(c.email, c.password)));
        var error = advice.handleEmailNotVerified(exception); require(error.status() == 403); c.diagnostic(error);
    }
    @Test void a05RefreshMalformedAndType() throws Exception {
        var f = auth(); authError(() -> f.service().refresh(new RefreshTokenRequestDTO(c.body)));
        var issued = f.jwt().issueTokens(f.user()); register(issued);
        authError(() -> f.service().refresh(new RefreshTokenRequestDTO(issued.access()))); verifyNoInteractions(f.repo());
    }
    @Test void a06RefreshStale() throws Exception {
        var f = auth(); var initial = login(f); f.user().setUpdatedAt(f.user().getUpdatedAt().plusSeconds(1));
        authError(() -> f.service().refresh(new RefreshTokenRequestDTO(initial.refresh())));
    }
    @Test void a07RotationReplay() throws Exception {
        var f = auth(); var initial = login(f);
        var rotated = f.service().refresh(new RefreshTokenRequestDTO(initial.refresh())); register(rotated);
        require(!initial.refresh().equals(rotated.refresh()));
        authError(() -> f.service().refresh(new RefreshTokenRequestDTO(initial.refresh())));
        var active = (Map<?, ?>) ReflectionTestUtils.getField(f.service(), "activeRefreshTokens"); require(active != null && active.size() == 1);
        var freshService = new AuthService(f.manager(), f.repo(), f.jwt(), mock(RateLimitService.class));
        authError(() -> freshService.refresh(new RefreshTokenRequestDTO(rotated.refresh()))); // No persistent refresh registry.
    }
    @Test void a08LogoutIdempotent() throws Exception {
        var f = auth(); var response = login(f); f.service().logout(response.refresh()); f.service().logout(response.refresh()); f.service().logout(c.body);
        authError(() -> f.service().refresh(new RefreshTokenRequestDTO(response.refresh())));
    }
    private record Users(UserRepository repo, UserMapper mapper, PasswordEncoderHolder encoder,
                         EmailVerificationService verification, RateLimitService limiter, UserService service) { }
    private record PasswordEncoderHolder(PasswordEncoder value) { }
    private Users users() {
        var repo = mock(UserRepository.class); var mapper = mock(UserMapper.class);
        var encoder = mock(PasswordEncoder.class);
        var verification = mock(EmailVerificationService.class); var limiter = mock(RateLimitService.class);
        var service = new UserService(repo, mock(ClientRepository.class), mock(TaskRepository.class), mock(EmailVerificationTokenRepository.class), mapper, encoder,
                mock(AuthService.class), verification, limiter, PrivacyCase.transactions());
        return new Users(repo, mapper, new PasswordEncoderHolder(encoder), verification, limiter, service);
    }
    private CreateUserDTO dto() { return new CreateUserDTO("Prueba", "Local", c.username, c.email, c.password); }
    private UserResponseDTO response(User user) { return new UserResponseDTO(user.getId(), user.getName(), user.getLastname(), user.getUsername(), user.getEmail(), user.getRole(), user.getEnabled(), user.getCreatedAt(), user.getUpdatedAt()); }
    private void creation(boolean admin) throws Exception {
        var f = users(); var entity = user(); entity.setRole(RoleEnum.ADMIN); entity.setEnabled(false); entity.setEmailVerified(true);
        var dto = dto(); when(f.mapper().toEntity(dto)).thenReturn(entity); when(f.encoder().value().encode(c.password)).thenReturn("encoded-fixture");
        when(f.repo().save(entity)).thenReturn(entity); when(f.mapper().toResponseDTO(entity)).thenAnswer(call -> response(entity));
        if (admin) {
            var result = new UserController(f.service()).create(dto);
            require(result.role() == RoleEnum.USER && result.email().equals(c.email));
        } else {
            var result = new AuthController(mock(AuthService.class), f.service(), f.verification()).register(dto);
            c.diagnostic(result); require(result.message().equals("Cuenta creada. Revisá tu correo para confirmar la dirección."));
        }
        require(entity.getRole() == RoleEnum.USER && entity.getEnabled() && !entity.getEmailVerified() && !entity.getPassword().equals(c.password));
        verify(f.verification()).createAndSend(entity);
        String operation = admin ? "admin-user-create" : "auth-register";
        verify(f.limiter()).checkEmail(operation + "-email", c.email); verify(f.limiter()).checkIpEmail(operation + "-pair", c.email);
    }
    @Test void a09PublicRegistration() throws Exception { creation(false); }
    @Test void a10AdminCreationUserPending() throws Exception { creation(true); }
    private void conflict(boolean email) throws Exception {
        var f = users();
        if (email) when(f.repo().existsByEmailIgnoreCase(c.email)).thenReturn(true);
        else when(f.repo().existsByUsernameIgnoreCase(c.username)).thenReturn(true);
        var exception = expect(BusinessConflictException.class, () -> f.service().create(dto()));
        var error = advice.handleConflict(exception);
        require(error.status() == 409 && error.code().equals("BUSINESS_CONFLICT")
                && error.message().startsWith(email ? "El email ya está registrado" : "El username ya está registrado"));
        c.diagnostic(error); verifyNoInteractions(f.mapper(), f.encoder().value(), f.verification());
        businessConflicts(email);
    }
    private void businessConflicts(boolean email) throws Exception {
        String digits = Long.toString(10_000_000L + Math.floorMod(UUID.randomUUID().getLeastSignificantBits(), 90_000_000L));
        String cuit = "20" + digits + "1"; c.registry.register(BODY, digits); c.registry.register(BODY, cuit);
        var companies = mock(CompanyRepository.class); var companyMapper = mock(CompanyMapper.class);
        var companyClients = mock(ClientRepository.class); var auth = mock(AuthService.class);
        var companyService = new CompanyService(companies, companyClients, companyMapper, auth);
        var company = new Company(); company.setId(UUID.randomUUID()); company.setEnabled(true);
        when(companies.findById(company.getId())).thenReturn(Optional.of(company));
        if (email) {
            when(companies.existsByEmailIgnoreCase(c.email)).thenReturn(true);
            when(companies.existsByEmailIgnoreCaseAndIdNot(c.email, company.getId())).thenReturn(true);
        } else {
            when(companies.existsByCuitIgnoreCase(cuit)).thenReturn(true);
            when(companies.existsByCuitIgnoreCaseAndIdNot(cuit, company.getId())).thenReturn(true);
        }
        var companyCreate = new CreateCompanyDTO("Empresa", cuit, c.email, "1234567890");
        var companyUpdate = new UpdateCompanyDTO("Empresa", cuit, c.email, "1234567890", true);
        businessConflict(() -> companyService.create(companyCreate), email ? "El email ya está registrado" : "El CUIT ya está registrado");
        businessConflict(() -> companyService.update(company.getId(), companyUpdate), email ? "El email ya está registrado" : "El CUIT ya está registrado");
        verify(companies, never()).save(any()); verify(companies, never()).delete(any());
        verifyNoInteractions(companyMapper, companyClients);

        var clients = mock(ClientRepository.class); var clientCompanies = mock(CompanyRepository.class);
        var users = mock(UserRepository.class); var tasks = mock(TaskRepository.class); var clientMapper = mock(ClientMapper.class);
        var clientService = new ClientService(clients, clientCompanies, users, tasks, clientMapper, auth);
        var client = new Client(); client.setId(UUID.randomUUID()); client.setEnabled(true);
        when(clients.findById(client.getId())).thenReturn(Optional.of(client));
        if (email) {
            when(clients.existsByEmailIgnoreCase(c.email)).thenReturn(true);
            when(clients.existsByEmailIgnoreCaseAndIdNot(c.email, client.getId())).thenReturn(true);
        } else {
            when(clients.existsByDniIgnoreCase(digits)).thenReturn(true);
            when(clients.existsByDniIgnoreCaseAndIdNot(digits, client.getId())).thenReturn(true);
        }
        UUID responsible = UUID.randomUUID(); var birth = new Date(0);
        var clientCreate = new CreateClientDTO("Persona", "Prueba", c.email, digits, birth, "1234567890", null, responsible);
        var clientUpdate = new UpdateClientDTO("Persona", "Prueba", c.email, digits, birth, "1234567890", null,
                com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum.LEAD, true, responsible);
        businessConflict(() -> clientService.create(clientCreate), email ? "El email ya está registrado" : "El DNI ya está registrado");
        businessConflict(() -> clientService.update(client.getId(), clientUpdate), email ? "El email ya está registrado" : "El DNI ya está registrado");
        verify(clients, never()).save(any()); verify(clients, never()).delete(any());
        verifyNoInteractions(clientMapper, clientCompanies, users, tasks);
    }
    private void businessConflict(Executable action, String expected) throws Exception {
        var exception = expect(BusinessConflictException.class, action);
        var error = advice.handleConflict(exception); c.diagnostic(error);
        require(error.status() == 409 && error.code().equals("BUSINESS_CONFLICT") && error.errors().isEmpty()
                && error.message().startsWith(expected)); // Canary capture rejects a value appended to this field-specific message.
    }
    @Test void a11DuplicateEmail() throws Exception { conflict(true); }
    @Test void a12DuplicateUsername() throws Exception { conflict(false); }
    @Test void a19MissingCompany() throws Exception { missingBusinessResource(true); }
    @Test void a20MissingClient() throws Exception { missingBusinessResource(false); }
    private void missingBusinessResource(boolean company) throws Exception {
        UUID missing = UUID.randomUUID(); c.registry.register(BODY, missing.toString());
        var companies = mock(CompanyRepository.class); var clients = mock(ClientRepository.class); var auth = mock(AuthService.class);
        if (company) {
            var mapper = mock(CompanyMapper.class); var service = new CompanyService(companies, clients, mapper, auth);
            when(companies.findById(missing)).thenReturn(Optional.empty());
            notFound(() -> service.getById(missing), "Empresa no encontrada");
            notFound(() -> service.update(missing, new UpdateCompanyDTO("Empresa", "20123456781", c.email, "1234567890", true)), "Empresa no encontrada");
            notFound(() -> service.delete(missing, false), "Empresa no encontrada");
            verify(companies, times(3)).findById(missing); verify(companies, never()).save(any()); verify(companies, never()).delete(any());
            verifyNoInteractions(mapper, clients);
        } else {
            var users = mock(UserRepository.class); var tasks = mock(TaskRepository.class); var mapper = mock(ClientMapper.class);
            var service = new ClientService(clients, companies, users, tasks, mapper, auth);
            when(clients.findById(missing)).thenReturn(Optional.empty());
            notFound(() -> service.getById(missing), "Cliente no encontrado");
            notFound(() -> service.update(missing, new UpdateClientDTO("Persona", "Prueba", c.email, "12345678", new Date(0), "1234567890", null,
                    com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum.LEAD, true, UUID.randomUUID())), "Cliente no encontrado");
            notFound(() -> service.delete(missing, false), "Cliente no encontrado");
            verify(clients, times(3)).findById(missing); verify(clients, never()).save(any()); verify(clients, never()).delete(any());
            verifyNoInteractions(mapper, companies, users, tasks);
        }
    }
    @Test void a21MissingResponsible() throws Exception { missingBusinessReference(true); }
    @Test void a22MissingCompanyReference() throws Exception { missingBusinessReference(false); }
    private void missingBusinessReference(boolean responsible) throws Exception {
        UUID missing = UUID.randomUUID(); c.registry.register(BODY, missing.toString());
        var clients = mock(ClientRepository.class); var companies = mock(CompanyRepository.class); var users = mock(UserRepository.class);
        var tasks = mock(TaskRepository.class); var mapper = mock(ClientMapper.class); var auth = mock(AuthService.class);
        var service = new ClientService(clients, companies, users, tasks, mapper, auth);
        var existing = new Client(); existing.setId(UUID.randomUUID()); existing.setEnabled(true);
        var create = new CreateClientDTO("Persona", "Prueba", c.email, "12345678", new Date(0), "1234567890",
                responsible ? null : missing, responsible ? missing : UUID.randomUUID());
        var update = new UpdateClientDTO(create.name(), create.lastname(), create.email(), create.dni(), create.dateOfBirth(), create.phone(),
                create.companyId(), com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum.LEAD, true, create.responsibleUserId());
        when(mapper.toEntity(create)).thenReturn(new Client()); when(clients.findById(existing.getId())).thenReturn(Optional.of(existing));
        when(mapper.updateEntity(update, existing)).thenReturn(existing);
        if (responsible) when(users.findById(missing)).thenReturn(Optional.empty());
        else when(companies.findById(missing)).thenReturn(Optional.empty());
        String message = responsible ? "Usuario responsable no encontrado" : "Empresa no encontrada";
        notFound(() -> service.create(create), message); notFound(() -> service.update(existing.getId(), update), message);
        verify(clients, never()).save(any()); verify(clients, never()).delete(any()); verify(mapper, never()).toResponseDTO(any());
        verifyNoInteractions(tasks);
        if (responsible) { verify(users, times(2)).findById(missing); verifyNoInteractions(companies); }
        else { verify(companies, times(2)).findById(missing); verifyNoInteractions(users); }
    }
    private void notFound(Executable action, String expected) throws Exception {
        var exception = expect(EntityNotFoundException.class, action);
        var error = advice.handleNotFound(exception); c.diagnostic(error);
        require(error.status() == 404 && error.code().equals("RESOURCE_NOT_FOUND") && error.errors().isEmpty()
                && error.message().startsWith(expected)); // Original canary capture rejects an appended identifier.
    }
    @Test void a23MissingUser() throws Exception {
        UUID missing = UUID.randomUUID(); c.registry.register(BODY, missing.toString());
        var f = users(); when(f.repo().findById(missing)).thenReturn(Optional.empty());
        notFound(() -> f.service().getById(missing), "Usuario no encontrado");
        notFound(() -> f.service().update(missing, new UpdateUserDTO("Prueba", "Local", c.username, c.email, c.password, RoleEnum.USER, true)), "Usuario no encontrado");
        notFound(() -> f.service().delete(missing, false), "Usuario no encontrado");
        verify(f.repo(), times(3)).findById(missing); verify(f.repo(), never()).save(any()); verify(f.repo(), never()).delete(any());
        verifyNoInteractions(f.mapper(), f.encoder().value(), f.verification(), f.limiter());
    }
    @Test void a24MissingTask() throws Exception {
        UUID missing = UUID.randomUUID(); c.registry.register(BODY, missing.toString());
        var tasks = mock(TaskRepository.class); var clients = mock(ClientRepository.class); var users = mock(UserRepository.class);
        var mapper = mock(TaskMapper.class); var service = new TaskService(tasks, clients, users, mapper, mock(AuthService.class));
        when(tasks.findById(missing)).thenReturn(Optional.empty());
        notFound(() -> service.getById(missing), "Tarea no encontrada");
        notFound(() -> service.update(missing, new UpdateTaskDTO("Tarea", c.body, LocalDate.now().plusDays(2),
                com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum.PENDING, true, UUID.randomUUID(), UUID.randomUUID())), "Tarea no encontrada");
        notFound(() -> service.delete(missing, false), "Tarea no encontrada");
        verify(tasks, times(3)).findById(missing); verify(tasks, never()).save(any()); verify(tasks, never()).delete(any());
        verifyNoInteractions(mapper, clients, users);
    }
    @Test void a25MissingContact() throws Exception {
        UUID missing = UUID.randomUUID(); c.registry.register(BODY, missing.toString());
        var contacts = mock(ContactRepository.class); var mapper = mock(ContactMapper.class);
        var notification = mock(ContactNotificationService.class); var limiter = mock(RateLimitService.class);
        var service = new ContactService(contacts, mapper, notification, limiter, PrivacyCase.transactions());
        when(contacts.findById(missing)).thenReturn(Optional.empty());
        notFound(() -> service.getById(missing), "Contacto no encontrado");
        verify(contacts).findById(missing); verify(contacts, never()).saveAndFlush(any());
        verifyNoInteractions(mapper, notification, limiter);
    }
    @Test void a26MissingTaskClient() throws Exception { missingTaskReference(true); }
    @Test void a27MissingTaskAssignee() throws Exception { missingTaskReference(false); }
    private void missingTaskReference(boolean clientMissing) throws Exception {
        UUID missing = UUID.randomUUID(); c.registry.register(BODY, missing.toString());
        var tasks = mock(TaskRepository.class); var clients = mock(ClientRepository.class); var users = mock(UserRepository.class);
        var mapper = mock(TaskMapper.class); var service = new TaskService(tasks, clients, users, mapper, mock(AuthService.class));
        var existing = new Task(); existing.setId(UUID.randomUUID()); existing.setEnabled(true);
        var create = new CreateTaskDTO("Tarea", c.body, LocalDate.now().plusDays(2),
                clientMissing ? missing : UUID.randomUUID(), clientMissing ? UUID.randomUUID() : missing);
        var update = new UpdateTaskDTO(create.title(), create.description(), create.dueDate(),
                com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum.PENDING, true, create.clientId(), create.assignedUserId());
        when(mapper.toEntity(create)).thenReturn(new Task()); when(tasks.findById(existing.getId())).thenReturn(Optional.of(existing));
        when(mapper.updateEntity(update, existing)).thenReturn(existing);
        if (clientMissing) when(clients.findById(missing)).thenReturn(Optional.empty());
        else {
            var client = new Client(); client.setEnabled(true);
            when(clients.findById(create.clientId())).thenReturn(Optional.of(client));
            when(users.findById(missing)).thenReturn(Optional.empty());
        }
        String message = clientMissing ? "Cliente no encontrado" : "Usuario no encontrado";
        notFound(() -> service.create(create), message); notFound(() -> service.update(existing.getId(), update), message);
        verify(tasks, never()).save(any()); verify(tasks, never()).delete(any()); verify(mapper, never()).toResponseDTO(any());
        if (clientMissing) { verify(clients, times(2)).findById(missing); verifyNoInteractions(users); }
        else { verify(clients, times(2)).findById(create.clientId()); verify(users, times(2)).findById(missing); }
    }
    private interface SqlAction { void run(SqlExceptionHelper helper) throws Exception; }
    private void withSqlHelper(SqlExceptionHelper original, SqlAction action) throws Exception {
        var environment = mock(JdbcEnvironment.class);
        when(environment.getSqlExceptionHelper()).thenReturn(original);
        when(environment.getDialect()).thenReturn(new MySQLDialect());
        var registry = new StandardServiceRegistryBuilder().addService(JdbcEnvironment.class, environment).build();
        try {
            var services = registry.getService(JdbcServices.class);
            require(services != null && services.getJdbcEnvironment() == environment && services.getSqlStatementLogger() != null
                    && services.getDialect() instanceof MySQLDialect);
            require(LoggerFactory.getLogger(SqlExceptionHelper.class).isErrorEnabled()
                    && LoggerFactory.getLogger(SqlExceptionHelper.class).isWarnEnabled());
            action.run(services.getSqlExceptionHelper());
        } finally { StandardServiceRegistryBuilder.destroy(registry); }
    }
    @Test void s01SqlExceptionOriginals() throws Exception {
        withSqlHelper(new SqlExceptionHelper(false), helper -> {
            var failure = new SQLException("Duplicate entry " + c.email, "23000", 1062);
            failure.setNextException(new SQLException(c.password, "23000", 1451));
            helper.logExceptions(failure, c.body);
            var logger = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(SqlExceptionHelper.class);
            var level = logger.getLevel();
            try {
                logger.setLevel(ch.qos.logback.classic.Level.DEBUG);
                helper.logExceptions(failure, c.body); helper.logExceptions(null, c.body);
            } finally { logger.setLevel(level); }
            require(failure.getMessage().contains(c.email) && failure.getNextException().getMessage().equals(c.password));
        });
    }
    @Test void s02SqlConversionAndWarnings() throws Exception {
        var original = new SqlExceptionHelper(false);
        withSqlHelper(original, helper -> {
            var failure = new SQLException(c.email, "23000", 1062);
            SQLExceptionConverter converter = (exception, message, sql) -> {
                require(exception == failure && message.contains(c.email) && sql.equals(c.body));
                return new ConstraintViolationException(message, exception, sql, "fixture_constraint");
            };
            helper.setSqlExceptionConverter(converter);
            require(helper.getSqlExceptionConverter() == converter && original.getSqlExceptionConverter() == converter);
            var converted = helper.convert(failure, () -> "Fixture operation failed", c.body);
            require(converted.getSQLException() == failure && converted.getSQL().equals(c.body)
                    && converted.getErrorCode() == 1062 && "23000".equals(converted.getSQLState()));
            var response = advice.handleIntegrityConflict(new DataIntegrityViolationException("Fixture failure", converted));
            require(response.getStatusCode().value() == 409 && response.getBody().code().equals("BUSINESS_CONFLICT"));
            c.diagnostic(response.getBody());
            var connection = mock(Connection.class); var statement = mock(Statement.class);
            var handler = mock(SqlExceptionHelper.WarningHandler.class);
            helper.handleAndClearWarnings(connection, handler); helper.logAndClearWarnings(connection);
            helper.handleAndClearWarnings(statement, handler); helper.logAndClearWarnings(statement);
            verify(connection, times(2)).clearWarnings(); verify(connection, never()).getWarnings();
            verify(statement, times(2)).clearWarnings(); verify(statement, never()).getWarnings(); verifyNoInteractions(handler);
        });
    }
    @Test void s03SqlMetadataAndWarningBoundaries() throws Exception {
        withSqlHelper(new SqlExceptionHelper(true), helper -> {
            var failure = new SQLException(c.password, c.email, Integer.MAX_VALUE); var last = failure;
            for (int i = 0; i < 16; i++) {
                var next = new SQLException(c.body, "23000", 1062); last.setNextException(next); last = next;
            }
            helper.logExceptions(failure, c.body);
            require(failure.getSQLState().equals(c.email) && failure.getErrorCode() == Integer.MAX_VALUE);
            var warning = new SQLWarning("Benign fixture warning", "01000", 1);
            var connection = mock(Connection.class); var statement = mock(Statement.class);
            var handler = mock(SqlExceptionHelper.WarningHandler.class);
            when(connection.getWarnings()).thenReturn(warning); when(statement.getWarnings()).thenReturn(warning);
            when(handler.doProcess()).thenReturn(true);
            helper.handleAndClearWarnings(connection, handler); helper.walkWarnings(warning, handler); helper.logAndClearWarnings(statement);
            verify(connection).clearWarnings(); verify(statement).clearWarnings();
            verify(handler, times(2)).prepare(warning); verify(handler, times(2)).handleWarning(warning);
        });
    }
    @Test void s04DefaultSqlWarnings() throws Exception {
        withSqlHelper(new SqlExceptionHelper(true), helper -> {
            var warning = new SQLWarning(c.email, "01000", 1292);
            warning.initCause(new SQLException(c.password));
            var next = new SQLWarning(c.body, c.password, Integer.MAX_VALUE); warning.setNextWarning(next);
            var connection = mock(Connection.class); var statement = mock(Statement.class);
            when(connection.getWarnings()).thenReturn(warning); when(statement.getWarnings()).thenReturn(warning);
            var logger = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(SqlExceptionHelper.class);
            var level = logger.getLevel();
            try {
                logger.setLevel(ch.qos.logback.classic.Level.DEBUG);
                helper.logAndClearWarnings(connection); helper.logAndClearWarnings(statement);
                helper.handleAndClearWarnings(connection, SqlExceptionHelper.STANDARD_WARNING_HANDLER);
                helper.handleAndClearWarnings(statement, SqlExceptionHelper.STANDARD_WARNING_HANDLER);
            } finally { logger.setLevel(level); }
            verify(connection, times(2)).getWarnings(); verify(statement, times(2)).getWarnings();
            verify(connection, times(2)).clearWarnings(); verify(statement, times(2)).clearWarnings();
            require(warning.getMessage().equals(c.email) && warning.getCause().getMessage().equals(c.password)
                    && warning.getNextWarning() == next && next.getMessage().equals(c.body)
                    && next.getSQLState().equals(c.password) && next.getErrorCode() == Integer.MAX_VALUE);
        });
    }
    @Test void s05WarningPoliciesAndCustomHandlers() throws Exception {
        withSqlHelper(new SqlExceptionHelper(false), helper -> {
            var connection = mock(Connection.class); var statement = mock(Statement.class);
            helper.logAndClearWarnings(connection); helper.logAndClearWarnings(statement);
            helper.handleAndClearWarnings(connection, SqlExceptionHelper.STANDARD_WARNING_HANDLER);
            helper.handleAndClearWarnings(statement, SqlExceptionHelper.STANDARD_WARNING_HANDLER);
            verify(connection, never()).getWarnings(); verify(statement, never()).getWarnings();
            verify(connection, times(2)).clearWarnings(); verify(statement, times(2)).clearWarnings();
            var warning = new SQLWarning(c.body, "01000", 1292);
            var custom = mock(SqlExceptionHelper.WarningHandler.class); when(custom.doProcess()).thenReturn(true);
            helper.walkWarnings(warning, custom);
            verify(custom).prepare(warning); verify(custom).handleWarning(warning);
            // An explicit walk is requested regardless of the automatic logWarnings flag.
            helper.walkWarnings(warning, SqlExceptionHelper.STANDARD_WARNING_HANDLER);
            require(warning.getMessage().equals(c.body));
        });
    }
    private void withWarningDebug(SqlExceptionHelper helper, SqlAction action) throws Exception {
        var logger = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(SqlExceptionHelper.class);
        var level = logger.getLevel();
        try { logger.setLevel(ch.qos.logback.classic.Level.DEBUG); action.run(helper); }
        finally { logger.setLevel(level); }
    }
    @Test void s06WarningReadFailures() throws Exception {
        withSqlHelper(new SqlExceptionHelper(true), helper -> {
            var connection = mock(Connection.class); var statement = mock(Statement.class);
            var readConnection = new SQLException(c.email, "HY000", 101);
            readConnection.initCause(new SQLException(c.password)); readConnection.addSuppressed(new SQLException(c.body));
            var readStatement = new SQLException(c.body, c.password, Integer.MAX_VALUE);
            when(connection.getWarnings()).thenThrow(readConnection); when(statement.getWarnings()).thenThrow(readStatement);
            withWarningDebug(helper, current -> {
                current.logAndClearWarnings(connection);
                current.handleAndClearWarnings(statement, SqlExceptionHelper.STANDARD_WARNING_HANDLER);
            });
            verify(connection).getWarnings(); verify(statement).getWarnings();
            verify(connection).clearWarnings(); verify(statement).clearWarnings(); // Attempts continue after the read error; no real-JDBC cleanup claim.
            require(readConnection.getMessage().equals(c.email) && readConnection.getCause().getMessage().equals(c.password)
                    && readConnection.getSuppressed()[0].getMessage().equals(c.body)
                    && readStatement.getSQLState().equals(c.password) && readStatement.getErrorCode() == Integer.MAX_VALUE);
        });
    }
    @Test void s07WarningClearFailures() throws Exception {
        for (boolean enabled : new boolean[]{false, true}) withSqlHelper(new SqlExceptionHelper(enabled), helper -> {
            var connection = mock(Connection.class); var statement = mock(Statement.class);
            var clearConnection = new SQLException(c.password, "HY000", 102);
            clearConnection.initCause(new SQLException(c.email)); clearConnection.addSuppressed(new SQLException(c.body));
            var clearStatement = new SQLException(c.body, c.email, Integer.MAX_VALUE);
            doThrow(clearConnection).when(connection).clearWarnings(); doThrow(clearStatement).when(statement).clearWarnings();
            withWarningDebug(helper, current -> {
                current.handleAndClearWarnings(connection, SqlExceptionHelper.STANDARD_WARNING_HANDLER);
                current.logAndClearWarnings(statement);
            });
            verify(connection, times(enabled ? 1 : 0)).getWarnings(); verify(statement, times(enabled ? 1 : 0)).getWarnings();
            verify(connection).clearWarnings(); verify(statement).clearWarnings(); // Failure is intentional, not verified successful clearing.
            require(clearConnection.getMessage().equals(c.password) && clearConnection.getCause().getMessage().equals(c.email)
                    && clearConnection.getSuppressed()[0].getMessage().equals(c.body)
                    && clearStatement.getSQLState().equals(c.email) && clearStatement.getErrorCode() == Integer.MAX_VALUE);
        });
        withSqlHelper(new SqlExceptionHelper(true), helper -> {
            var connection = mock(Connection.class); var original = new IllegalStateException(c.body);
            when(connection.getWarnings()).thenThrow(original);
            require(expect(IllegalStateException.class, () -> helper.logAndClearWarnings(connection)) == original);
            verify(connection, never()).clearWarnings(); // Preserve the existing unchecked-exception contract, not a fabricated SQLException.
        });
    }
    @Test void a13Malformed() throws Exception {
        var request = new MockHttpServletRequest(); request.setContent((c.body + c.password).getBytes(StandardCharsets.UTF_8));
        var malformed = new HttpMessageNotReadableException(c.body, new IllegalArgumentException(c.password), new ServletServerHttpRequest(request));
        require(malformed.getCause() != null);
        var error = advice.handleMalformedRequest(); require(error.status() == 400 && error.code().equals("MALFORMED_REQUEST")); c.diagnostic(error);
    }
    @Test void a14Validation() throws Exception {
        var binding = new BeanPropertyBindingResult(dto(), "createUserDTO");
        binding.addError(new FieldError("createUserDTO", "email", c.email, false, null, null, "Debe ser válido"));
        var method = new MethodParameter(AuthController.class.getMethod("register", CreateUserDTO.class), 0);
        var error = advice.handleValidation(new MethodArgumentNotValidException(method, binding));
        require(error.status() == 400 && error.errors().get("email").equals(List.of("Debe ser válido"))); c.diagnostic(error);
    }
    @Test void a15UnexpectedCause() throws Exception {
        var failure = new IllegalStateException(c.body, new IllegalArgumentException(c.password)); failure.addSuppressed(new IllegalStateException(c.email));
        var error = advice.handleUnexpected(failure); require(error.status() == 500 && error.code().equals("INTERNAL_ERROR")); c.diagnostic(error);
    }
    @Test void a16SecurityWriters() throws Exception {
        var config = new SecurityConfig(); var request = new MockHttpServletRequest(); request.addHeader("Authorization", c.password);
        AuthenticationEntryPoint entry = ReflectionTestUtils.invokeMethod(config, "authenticationEntryPoint", new ObjectMapper());
        AccessDeniedHandler denied = ReflectionTestUtils.invokeMethod(config, "accessDeniedHandler", new ObjectMapper());
        var unauthorized = new MockHttpServletResponse(); entry.commence(request, unauthorized, new BadCredentialsException(c.email));
        var forbidden = new MockHttpServletResponse(); denied.handle(request, forbidden, new AccessDeniedException(c.body));
        require(unauthorized.getStatus() == 401 && forbidden.getStatus() == 403);
        c.diagnosticText(unauthorized.getContentAsString()); c.diagnosticText(forbidden.getContentAsString());
    }
    private record Email(User user, EmailVerificationTokenRepository tokens, UserRepository users, JavaMailSender sender,
                         EmailVerificationService service, List<SimpleMailMessage> messages, List<EmailVerificationToken> saved) { }
    private Email email(boolean failure) {
        var tokens = mock(EmailVerificationTokenRepository.class); var users = mock(UserRepository.class); var sender = mock(JavaMailSender.class);
        var service = new EmailVerificationService(tokens, users, sender, mock(RateLimitService.class), PrivacyCase.transactions());
        ReflectionTestUtils.setField(service, "sender", "sender@example.invalid"); ReflectionTestUtils.setField(service, "frontendUrl", "http://localhost:4200");
        ReflectionTestUtils.setField(service, "expirationMillis", 60000L); ReflectionTestUtils.setField(service, "resendCooldownMillis", 1000L);
        var user = user(); user.setEmailVerified(false); var messages = new ArrayList<SimpleMailMessage>(); var saved = new ArrayList<EmailVerificationToken>();
        when(tokens.saveAndFlush(any())).thenAnswer(call -> { var token = (EmailVerificationToken) call.getArgument(0); saved.add(token); return token; });
        doAnswer(call -> {
            SimpleMailMessage message = call.getArgument(0); messages.add(new SimpleMailMessage(message));
            c.registry.register(VERIFICATION, rawToken(message));
            if (failure) throw contaminated(message);
            return null;
        }).when(sender).send(any(SimpleMailMessage.class));
        return new Email(user, tokens, users, sender, service, messages, saved);
    }
    private String rawToken(SimpleMailMessage message) { return message.getText().split("token=", 2)[1].split("\\s", 2)[0]; }
    private MailSendException contaminated(SimpleMailMessage message) {
        var cause = new IllegalStateException(c.password); cause.addSuppressed(new IllegalArgumentException(c.email));
        return new MailSendException(c.body, cause, Map.of(message, new IllegalArgumentException(c.email)));
    }
    @Test void m01ConfirmationHashAndVerify() throws Exception {
        var f = email(false); f.service().createAndSend(f.user()); var mail = f.messages().getFirst(); var token = f.saved().getFirst();
        var raw = rawToken(mail); String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        require(token.getTokenHash().equals(digest) && token.getTokenHash().length() == 64 && !digest.equals(raw));
        require(Arrays.equals(mail.getTo(), new String[]{c.email}) && mail.getFrom().equals("sender@example.invalid") && mail.getCc() == null && mail.getBcc() == null);
        require(mail.getText().contains("http://localhost:4200/verificar-email?token=" + raw));
        when(f.tokens().findByTokenHash(digest)).thenReturn(Optional.of(token));
        f.service().verify(raw); f.service().verify(raw); require(f.user().getEmailVerified() && token.getConsumedAt() != null); verify(f.users()).save(f.user());
    }
    @Test void m02ConfirmationFailure() {
        var f = email(true); f.service().createAndSend(f.user()); require(f.messages().size() == 1 && f.saved().size() == 1 && !f.user().getEmailVerified());
    }
    @Test void m03ResendCooldownUnknown() {
        var f = email(false); var existing = new EmailVerificationToken(); existing.setCreatedAt(Instant.now());
        when(f.users().findByEmailIgnoreCase(c.email)).thenReturn(Optional.of(f.user())); when(f.tokens().findByUser(f.user())).thenReturn(Optional.of(existing));
        f.service().resend(c.email); f.service().resend("unknown@example.invalid"); require(f.messages().isEmpty());
        existing.setCreatedAt(Instant.now().minusSeconds(60)); f.service().resend(c.email);
        require(f.messages().size() == 1 && f.saved().size() == 1); verify(f.tokens()).delete(existing);
    }
    private Contact contact() {
        var contact = new Contact(); contact.setId(UUID.randomUUID()); contact.setName("Prueba"); contact.setEmail(c.email);
        contact.setCompany(null); contact.setSubject("Consulta"); contact.setMessage(c.body); return contact;
    }
    private ContactNotificationService notifier(JavaMailSender sender) {
        var service = new ContactNotificationService(sender); ReflectionTestUtils.setField(service, "sender", "sender@example.invalid");
        ReflectionTestUtils.setField(service, "recipient", "recipient@example.invalid"); return service;
    }
    @Test void m04ContactFunctionalMail() {
        var sender = mock(JavaMailSender.class); var captured = new ArrayList<SimpleMailMessage>();
        doAnswer(call -> { captured.add(new SimpleMailMessage((SimpleMailMessage) call.getArgument(0))); return null; }).when(sender).send(any(SimpleMailMessage.class));
        notifier(sender).sendNewContactNotification(contact()); var message = captured.getFirst();
        require(Arrays.equals(message.getTo(), new String[]{"recipient@example.invalid"}) && message.getReplyTo().equals(c.email)
                && message.getFrom().equals("sender@example.invalid") && message.getSubject().equals("Nuevo mensaje de contacto: Consulta")
                && message.getText().contains(c.body) && message.getText().contains(c.email) && message.getText().contains("No informado"));
    }
    @Test void m05ContactPersistsDespiteMailFailure() {
        var repo = mock(ContactRepository.class); var mapper = mock(ContactMapper.class); var sender = mock(JavaMailSender.class);
        var notification = notifier(sender); var dto = new CreateContactDTO("Prueba", c.email, null, "Consulta", c.body); var contact = contact();
        when(mapper.toEntity(dto)).thenReturn(contact); when(repo.saveAndFlush(contact)).thenReturn(contact);
        var response = new ContactResponseDTO(contact.getId(), "Prueba", c.email, null, "Consulta", c.body, null);
        when(mapper.toResponseDTO(contact)).thenReturn(response);
        doAnswer(call -> { throw contaminated(call.getArgument(0)); }).when(sender).send(any(SimpleMailMessage.class));
        var service = new ContactService(repo, mapper, notification, mock(RateLimitService.class), PrivacyCase.transactions());
        require(service.create(dto) == response); verify(repo).saveAndFlush(contact); verify(mapper).toResponseDTO(contact);
    }
    @Test void m06LogCaptureControls() { PrivacyLogCapture.verifyControls(c.registry, c.body); }
}
