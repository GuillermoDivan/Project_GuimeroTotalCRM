package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Dtos.Auth.LoginRequestDTO;
import com.Guimero.GestionTotal.Dtos.Auth.RefreshTokenRequestDTO;
import com.Guimero.GestionTotal.Dtos.Client.CreateClientDTO;
import com.Guimero.GestionTotal.Dtos.Client.UpdateClientDTO;
import com.Guimero.GestionTotal.Dtos.Company.CreateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Company.UpdateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Contact.CreateContactDTO;
import com.Guimero.GestionTotal.Dtos.Task.CreateTaskDTO;
import com.Guimero.GestionTotal.Dtos.Task.UpdateTaskDTO;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UpdateUserDTO;
import com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.Date;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DtoValidationTest {

    private static final UUID ID = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private final Validator validator = Validation.buildDefaultValidatorFactory().getValidator();

    @Test
    void validAuthDtosPassAndInvalidAuthDtosFail() {
        assertValid(new LoginRequestDTO("user@example.com", "secret"));
        assertValid(new RefreshTokenRequestDTO("refresh"));
        assertInvalid(new LoginRequestDTO("bad", ""));
        assertInvalid(new RefreshTokenRequestDTO(""));
    }

    @Test
    void userDtosValidateRequiredAndOptionalFields() {
        assertValid(new CreateUserDTO("Ana", "Gomez", "ana", "ana@example.com", "secret"));
        assertValid(new UpdateUserDTO("Ana", "Gomez", "ana", "ana@example.com", null, RoleEnum.ADMIN, true));
        assertInvalid(new CreateUserDTO("", "Gomez", "ana", "bad", "123"));
        assertInvalid(new UpdateUserDTO("Ana", "Gomez", "ana", "bad", "123", null, null));
    }

    @Test
    void clientDtosValidateFormatsAndRequiredAssociations() {
        Date birthDate = new Date();
        assertValid(new CreateClientDTO("Juan", "Perez", "juan@example.com", "12345678", birthDate,
                "1234567890", null, ID));
        assertValid(new UpdateClientDTO("Juan", "Perez", "juan@example.com", "12345678", birthDate,
                "1234567890", null, ClientStatusEnum.LEAD, true, ID));
        assertInvalid(new CreateClientDTO("Juan1", "Perez", "bad", "123", null, "phone", null, null));
        assertInvalid(new UpdateClientDTO("Juan", "Perez", "juan@example.com", "12345678", birthDate,
                "1234567890", null, null, null, null));
    }

    @Test
    void companyDtosValidateCuitEmailAndPhone() {
        assertValid(new CreateCompanyDTO("Acme", "20-12345678-3", "acme@example.com", "123456"));
        assertValid(new UpdateCompanyDTO("Acme", "20123456783", "acme@example.com", null, null));
        assertInvalid(new CreateCompanyDTO("", "bad", "bad", "abc"));
        assertInvalid(new UpdateCompanyDTO("Acme", "bad", "acme@example.com", "abc", null));
    }

    @Test
    void taskAndContactDtosValidateRequiredFields() {
        assertValid(new CreateTaskDTO("Task", "Description", LocalDate.now().plusDays(1), ID, ID));
        assertValid(new UpdateTaskDTO("Task", "Description", LocalDate.now().plusDays(1), TaskStatusEnum.PENDING,
                true, ID, ID));
        assertValid(new CreateContactDTO("Maria", "maria@example.com", null, "Consulta", "Mensaje"));
        assertInvalid(new CreateTaskDTO("", "", null, null, null));
        assertInvalid(new UpdateTaskDTO("Task", "Description", LocalDate.now(), null, null, null, null));
        assertInvalid(new CreateContactDTO("", "bad", null, "", ""));
    }

    private void assertValid(Object dto) {
        assertTrue(validator.validate(dto).isEmpty());
    }

    private void assertInvalid(Object dto) {
        assertFalse(validator.validate(dto).isEmpty());
    }
}
