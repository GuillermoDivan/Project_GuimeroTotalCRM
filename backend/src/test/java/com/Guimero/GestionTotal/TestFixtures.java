package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Entities.Client;
import com.Guimero.GestionTotal.Entities.Company;
import com.Guimero.GestionTotal.Entities.Contact;
import com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum;
import com.Guimero.GestionTotal.Entities.Task;
import com.Guimero.GestionTotal.Entities.User;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Date;
import java.util.UUID;

public final class TestFixtures {

    private TestFixtures() {
    }

    public static User user(RoleEnum role, boolean enabled) {
        User user = new User();
        user.setId(UUID.fromString("11111111-1111-1111-1111-111111111111"));
        user.setName("Ana");
        user.setLastname("Gomez");
        user.setUsername("ana");
        user.setEmail("ana@example.com");
        user.setPassword("encoded");
        user.setRole(role);
        user.setEnabled(enabled);
        user.setCreatedAt(LocalDateTime.parse("2026-01-01T10:00:00"));
        user.setUpdatedAt(LocalDateTime.parse("2026-01-02T10:00:00"));
        return user;
    }

    public static Company company(boolean enabled) {
        Company company = new Company();
        company.setId(UUID.fromString("22222222-2222-2222-2222-222222222222"));
        company.setName("Acme");
        company.setCuit("20-12345678-3");
        company.setEmail("acme@example.com");
        company.setPhone("123456");
        company.setEnabled(enabled);
        company.setCreatedAt(LocalDateTime.parse("2026-01-01T10:00:00"));
        company.setUpdatedAt(LocalDateTime.parse("2026-01-02T10:00:00"));
        return company;
    }

    public static Client client(User user, Company company, boolean enabled) {
        Client client = new Client();
        client.setId(UUID.fromString("33333333-3333-3333-3333-333333333333"));
        client.setName("Juan");
        client.setLastname("Perez");
        client.setEmail("juan@example.com");
        client.setDni("12345678");
        client.setDateOfBirth(new Date());
        client.setPhone("1122334455");
        client.setStatus(ClientStatusEnum.LEAD);
        client.setEnabled(enabled);
        client.setResponsibleUser(user);
        client.setCompany(company);
        return client;
    }

    public static Task task(Client client, User user, boolean enabled) {
        Task task = new Task();
        task.setId(UUID.fromString("44444444-4444-4444-4444-444444444444"));
        task.setTitle("Llamar cliente");
        task.setDescription("Seguimiento comercial");
        task.setDueDate(LocalDate.now().plusDays(2));
        task.setStatus(TaskStatusEnum.PENDING);
        task.setEnabled(enabled);
        task.setClient(client);
        task.setAssignedUser(user);
        return task;
    }

    public static Contact contact() {
        Contact contact = new Contact();
        contact.setId(UUID.fromString("55555555-5555-5555-5555-555555555555"));
        contact.setName("Maria");
        contact.setEmail("maria@example.com");
        contact.setCompany("Acme");
        contact.setSubject("Consulta");
        contact.setMessage("Necesito informacion");
        return contact;
    }
}
