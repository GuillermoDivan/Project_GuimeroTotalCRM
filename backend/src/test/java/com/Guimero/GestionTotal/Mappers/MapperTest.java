package com.Guimero.GestionTotal.Mappers;

import com.Guimero.GestionTotal.Dtos.Client.CreateClientDTO;
import com.Guimero.GestionTotal.Dtos.Client.UpdateClientDTO;
import com.Guimero.GestionTotal.Dtos.Company.CreateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Company.UpdateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Contact.CreateContactDTO;
import com.Guimero.GestionTotal.Dtos.Task.CreateTaskDTO;
import com.Guimero.GestionTotal.Dtos.Task.UpdateTaskDTO;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UpdateUserDTO;
import com.Guimero.GestionTotal.Entities.Client;
import com.Guimero.GestionTotal.Entities.Company;
import com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum;
import com.Guimero.GestionTotal.Entities.Task;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.TestFixtures;
import java.time.LocalDate;
import java.util.Date;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mapstruct.factory.Mappers;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;

class MapperTest {

    private static final UUID ID = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private final UserMapper userMapper = Mappers.getMapper(UserMapper.class);
    private final CompanyMapper companyMapper = Mappers.getMapper(CompanyMapper.class);
    private final ClientMapper clientMapper = Mappers.getMapper(ClientMapper.class);
    private final TaskMapper taskMapper = Mappers.getMapper(TaskMapper.class);
    private final ContactMapper contactMapper = Mappers.getMapper(ContactMapper.class);

    @Test
    void userMapperMapsCreatesUpdatesResponsesAndNulls() {
        CreateUserDTO create = new CreateUserDTO("Ana", "Gomez", "ana", "ana@example.com", "secret");
        User user = userMapper.toEntity(create);
        assertEquals(create.email(), user.getEmail());
        assertNull(userMapper.toEntity(null));

        UpdateUserDTO update = new UpdateUserDTO("Bea", "Lopez", "bea", "bea@example.com", null, null, null);
        assertSame(user, userMapper.updateEntity(update, user));
        assertEquals("bea@example.com", user.getEmail());
        assertSame(user, userMapper.updateEntity(new UpdateUserDTO(null, null, null, null, null, null, null), user));
        assertSame(user, userMapper.updateEntity(null, user));
        assertNotNull(userMapper.toResponseDTO(user));
        assertNull(userMapper.toResponseDTO(null));
    }

    @Test
    void companyMapperMapsCreatesUpdatesResponsesAndNulls() {
        CreateCompanyDTO create = new CreateCompanyDTO("Acme", "20-12345678-3", "acme@example.com", "123456");
        Company company = companyMapper.toEntity(create);
        assertEquals("Acme", company.getName());
        assertNull(companyMapper.toEntity(null));

        UpdateCompanyDTO update = new UpdateCompanyDTO("Acme 2", "27-12345678-9", "new@example.com", null, false);
        assertSame(company, companyMapper.updateEntity(update, company));
        assertFalse(company.getEnabled());
        assertSame(company, companyMapper.updateEntity(new UpdateCompanyDTO(null, null, null, null, null), company));
        assertSame(company, companyMapper.updateEntity(null, company));
        assertNotNull(companyMapper.toResponseDTO(company));
        assertNull(companyMapper.toResponseDTO(null));
    }

    @Test
    void clientMapperMapsRelationsAndNullAwareUpdates() {
        Date birthDate = new Date();
        CreateClientDTO create = new CreateClientDTO("Juan", "Perez", "juan@example.com", "12345678", birthDate,
                "1234567890", null, ID);
        Client client = clientMapper.toEntity(create);
        assertEquals("Juan", client.getName());
        assertNull(clientMapper.toEntity(null));

        User user = TestFixtures.user(RoleEnum.USER, true);
        Company company = TestFixtures.company(true);
        client.setId(ID);
        client.setCompany(company);
        client.setResponsibleUser(user);
        UpdateClientDTO update = new UpdateClientDTO("Jose", "Sosa", "jose@example.com", "1234567", birthDate,
                "0987654321", company.getId(), ClientStatusEnum.ACTIVE, false, user.getId());
        assertSame(client, clientMapper.updateEntity(update, client));
        assertEquals(ClientStatusEnum.ACTIVE, client.getStatus());
        assertFalse(client.getEnabled());
        assertSame(client, clientMapper.updateEntity(new UpdateClientDTO(null, null, null, null, null, null,
                null, null, null, null), client));
        assertSame(client, clientMapper.updateEntity(null, client));
        assertEquals(user.getUsername(), clientMapper.toResponseDTO(client).responsibleUsername());

        client.setCompany(null);
        client.setResponsibleUser(null);
        var response = clientMapper.toResponseDTO(client);
        assertNull(response.companyId());
        assertNull(response.responsibleUserId());
        assertNull(clientMapper.toResponseDTO(null));
    }

    @Test
    void taskMapperMapsNestedValuesAndNullAwareUpdates() {
        User user = TestFixtures.user(RoleEnum.USER, true);
        Client client = TestFixtures.client(user, TestFixtures.company(true), true);
        Task task = TestFixtures.task(client, user, true);
        CreateTaskDTO create = new CreateTaskDTO("Llamar", "Seguimiento", LocalDate.now().plusDays(1), client.getId(), user.getId());
        Task mapped = taskMapper.toEntity(create);
        assertEquals(create.title(), mapped.getTitle());
        assertNull(taskMapper.toEntity(null));

        UpdateTaskDTO update = new UpdateTaskDTO("Visitar", "Reunion", LocalDate.now().plusDays(2),
                TaskStatusEnum.DONE, false, client.getId(), user.getId());
        assertSame(task, taskMapper.updateEntity(update, task));
        assertEquals(TaskStatusEnum.DONE, task.getStatus());
        assertFalse(task.getEnabled());
        assertSame(task, taskMapper.updateEntity(new UpdateTaskDTO(null, null, null, null, null, null, null), task));
        assertSame(task, taskMapper.updateEntity(null, task));
        var response = taskMapper.toResponseDTO(task);
        assertEquals("Juan Perez", response.clientName());
        assertEquals("Ana Gomez", response.assignedUserName());
        task.getClient().setCompany(null);
        assertNull(taskMapper.toResponseDTO(task).companyName());
        assertNull(taskMapper.toResponseDTO(null));
    }

    @Test
    void contactMapperMapsCreateResponseAndNulls() {
        CreateContactDTO create = new CreateContactDTO("Maria", "maria@example.com", "Acme", "Consulta", "Mensaje");
        var contact = contactMapper.toEntity(create);
        assertEquals("Maria", contact.getName());
        assertNull(contactMapper.toEntity(null));
        contact.setId(ID);
        assertEquals("maria@example.com", contactMapper.toResponseDTO(contact).email());
        assertNull(contactMapper.toResponseDTO(null));
    }
}
