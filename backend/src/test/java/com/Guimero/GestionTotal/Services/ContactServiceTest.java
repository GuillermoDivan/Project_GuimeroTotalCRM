package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Dtos.Contact.ContactResponseDTO;
import com.Guimero.GestionTotal.Dtos.Contact.CreateContactDTO;
import com.Guimero.GestionTotal.Entities.Contact;
import com.Guimero.GestionTotal.Mappers.ContactMapper;
import com.Guimero.GestionTotal.Repositories.ContactRepository;
import com.Guimero.GestionTotal.TestFixtures;
import jakarta.persistence.EntityNotFoundException;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.mail.MailException;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ContactServiceTest {

    @Mock ContactRepository contactRepository;
    @Mock ContactMapper contactMapper;
    @Mock ContactNotificationService notificationService;
    @Mock com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService rateLimitService;
    @Spy BusinessTransactions transactions = TestTransactions.create();
    @InjectMocks ContactService service;

    private final Contact contact = TestFixtures.contact();
    private final CreateContactDTO dto = new CreateContactDTO("  Maria ", "maria@example.com", "  Acme  ", "  Consulta ", "  Necesito informacion  ");

    @Test
    void createNormalizesFieldsAndNotifies() {
        when(contactMapper.toEntity(dto)).thenReturn(contact);
        when(contactRepository.saveAndFlush(contact)).thenReturn(contact);
        when(contactMapper.toResponseDTO(contact)).thenReturn(response());

        assertNotNull(service.create(dto));
        assertEquals("Maria", contact.getName());
        assertEquals("Acme", contact.getCompany());
        assertEquals("Consulta", contact.getSubject());
        assertEquals("Necesito informacion", contact.getMessage());
        verify(notificationService).sendNewContactNotification(contact);
    }

    @Test
    void rejectDoesNotStartTransactionPersistOrNotify() {
        doThrow(new com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException(2))
                .when(rateLimitService).checkIpEmail("contact-pair", dto.email());
        assertThrows(com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException.class, () -> service.create(dto));
        verifyNoInteractions(transactions, contactRepository, contactMapper, notificationService);
    }

    @Test
    void createKeepsPersistenceSuccessfulWhenMailFailsAndNormalizesBlankCompany() {
        CreateContactDTO blankCompany = new CreateContactDTO("Maria", "maria@example.com", "  ", "Consulta", "Mensaje");
        when(contactMapper.toEntity(blankCompany)).thenReturn(contact);
        when(contactRepository.saveAndFlush(contact)).thenReturn(contact);
        when(contactMapper.toResponseDTO(contact)).thenReturn(response());
        doThrow(new MailException("smtp unavailable") { }).when(notificationService).sendNewContactNotification(contact);

        assertDoesNotThrow(() -> service.create(blankCompany));
        assertNull(contact.getCompany());
    }

    @Test
    void searchAndGetByIdHandleBlankQueryAndMissingContact() {
        PageRequest page = PageRequest.of(0, 10);
        assertTrue(service.search(" ", page).content().isEmpty());
        when(contactRepository.search("ana", page)).thenReturn(new PageImpl<>(List.of(contact), page, 1));
        when(contactMapper.toResponseDTO(contact)).thenReturn(response());
        assertEquals(1, service.search(" ana ", page).totalElements());
        when(contactRepository.findById(contact.getId())).thenReturn(Optional.empty());
        assertThrows(EntityNotFoundException.class, () -> service.getById(contact.getId()));
    }

    @Test
    void getByIdAndGetAllMapPersistedContacts() {
        PageRequest page = PageRequest.of(0, 10);
        when(contactRepository.findById(contact.getId())).thenReturn(Optional.of(contact));
        when(contactRepository.findAll(page)).thenReturn(new PageImpl<>(List.of(contact), page, 1));
        ContactResponseDTO mapped = response();
        when(contactMapper.toResponseDTO(contact)).thenReturn(mapped);

        assertSame(mapped, service.getById(contact.getId()));
        assertEquals(1, service.getAll(page).totalElements());
    }

    private ContactResponseDTO response() {
        return new ContactResponseDTO(contact.getId(), contact.getName(), contact.getEmail(), contact.getCompany(),
                contact.getSubject(), contact.getMessage(), contact.getCreatedAt());
    }
}
