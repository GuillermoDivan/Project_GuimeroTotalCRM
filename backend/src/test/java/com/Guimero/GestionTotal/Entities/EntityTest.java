package com.Guimero.GestionTotal.Entities;

import com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Entities.Enum.TaskStatusEnum;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Date;
import java.util.UUID;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

class EntityTest {

    private static final UUID ID = UUID.fromString("11111111-1111-1111-1111-111111111111");

    @Test
    void userAccessorsEqualityAndLifecycleWork() {
        User user = new User();
        user.setId(ID);
        user.setName("Ana");
        user.setLastname("Gomez");
        user.setUsername("ana");
        user.setEmail("ana@example.com");
        user.setPassword("encoded");
        user.setRole(RoleEnum.ADMIN);
        user.setEnabled(true);
        user.setClients(new ArrayList<>());
        user.setCreatedAt(LocalDateTime.now());
        user.setUpdatedAt(LocalDateTime.now());
        assertEquals(ID, user.getId());
        assertEquals("Ana", user.getName());
        assertEquals("Gomez", user.getLastname());
        assertEquals("ana", user.getUsername());
        assertEquals("ana@example.com", user.getEmail());
        assertEquals("encoded", user.getPassword());
        assertEquals(RoleEnum.ADMIN, user.getRole());
        assertTrue(user.getEnabled());
        assertNotNull(user.getClients());
        assertNotNull(user.toString());
        assertEquals(user, User.builder().id(ID).build());
        user.onCreate();
        user.onUpdate();
        assertNotNull(user.getCreatedAt());
        assertNotNull(user.getUpdatedAt());

        User created = new User();
        created.onCreate();
        assertNotNull(created.getCreatedAt());
    }

    @Test
    void companyAccessorsEqualityAndLifecycleWork() {
        Company company = new Company();
        company.setId(ID);
        company.setName("Acme");
        company.setCuit("20-12345678-3");
        company.setEmail("acme@example.com");
        company.setPhone("123456");
        company.setEnabled(true);
        company.setCreatedAt(LocalDateTime.now());
        company.setUpdatedAt(LocalDateTime.now());
        assertEquals(ID, company.getId());
        assertEquals("Acme", company.getName());
        assertEquals("20-12345678-3", company.getCuit());
        assertEquals("acme@example.com", company.getEmail());
        assertEquals("123456", company.getPhone());
        assertTrue(company.getEnabled());
        assertNotNull(company.getCreatedAt());
        assertNotNull(company.getUpdatedAt());
        assertNotNull(company.toString());
        assertEquals(company, Company.builder().id(ID).build());
        company.onCreate();
        company.onUpdate();
    }

    @Test
    void clientAccessorsEqualityAndLifecycleWork() {
        Client client = new Client();
        User user = new User();
        Company company = new Company();
        client.setId(ID);
        client.setName("Juan");
        client.setLastname("Perez");
        client.setEmail("juan@example.com");
        client.setDni("12345678");
        client.setDateOfBirth(new Date());
        client.setPhone("1234567890");
        client.setStatus(ClientStatusEnum.ACTIVE);
        client.setEnabled(true);
        client.setCreatedAt(LocalDateTime.now());
        client.setUpdatedAt(LocalDateTime.now());
        client.setCompany(company);
        client.setResponsibleUser(user);
        assertEquals(ID, client.getId());
        assertEquals("Juan", client.getName());
        assertEquals("Perez", client.getLastname());
        assertEquals("juan@example.com", client.getEmail());
        assertEquals("12345678", client.getDni());
        assertNotNull(client.getDateOfBirth());
        assertEquals("1234567890", client.getPhone());
        assertEquals(ClientStatusEnum.ACTIVE, client.getStatus());
        assertTrue(client.getEnabled());
        assertSame(company, client.getCompany());
        assertSame(user, client.getResponsibleUser());
        assertEquals(client, Client.builder().id(ID).build());
        assertNotNull(client.toString());
        client.onCreate();
        client.onUpdate();
        Client created = new Client();
        created.onCreate();
        assertNotNull(created.getCreatedAt());
    }

    @Test
    void taskAccessorsEqualityAndLifecycleWork() {
        Task task = new Task();
        Client client = new Client();
        User user = new User();
        task.setId(ID);
        task.setTitle("Task");
        task.setDescription("Description");
        task.setDueDate(LocalDate.now());
        task.setStatus(TaskStatusEnum.CANCELLED);
        task.setEnabled(true);
        task.setCreatedAt(LocalDateTime.now());
        task.setUpdatedAt(LocalDateTime.now());
        task.setClient(client);
        task.setAssignedUser(user);
        assertEquals(ID, task.getId());
        assertEquals("Task", task.getTitle());
        assertEquals("Description", task.getDescription());
        assertEquals(TaskStatusEnum.CANCELLED, task.getStatus());
        assertTrue(task.getEnabled());
        assertSame(client, task.getClient());
        assertSame(user, task.getAssignedUser());
        assertEquals(task, Task.builder().id(ID).build());
        assertNotNull(task.toString());
        task.onCreate();
        task.onUpdate();
    }

    @Test
    void contactAccessorsEqualityAndLifecycleWork() {
        Contact contact = new Contact();
        contact.setId(ID);
        contact.setName("Maria");
        contact.setEmail("maria@example.com");
        contact.setCompany("Acme");
        contact.setSubject("Consulta");
        contact.setMessage("Mensaje");
        contact.setCreatedAt(LocalDateTime.now());
        assertEquals(ID, contact.getId());
        assertEquals("Maria", contact.getName());
        assertEquals("maria@example.com", contact.getEmail());
        assertEquals("Acme", contact.getCompany());
        assertEquals("Consulta", contact.getSubject());
        assertEquals("Mensaje", contact.getMessage());
        assertNotNull(contact.getCreatedAt());
        assertEquals(contact, newContactWithId(ID));
        contact.onCreate();
        assertNotNull(contact.getCreatedAt());
    }

    private Contact newContactWithId(UUID id) {
        Contact contact = new Contact();
        contact.setId(id);
        return contact;
    }
}
