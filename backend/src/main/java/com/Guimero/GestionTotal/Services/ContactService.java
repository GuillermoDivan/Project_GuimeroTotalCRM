package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Dtos.Contact.ContactResponseDTO;
import com.Guimero.GestionTotal.Dtos.Contact.CreateContactDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Entities.Contact;
import com.Guimero.GestionTotal.Mappers.ContactMapper;
import com.Guimero.GestionTotal.Repositories.ContactRepository;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService;
import com.Guimero.GestionTotal.Services.Interfaces.IContactService;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.mail.MailException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;

import java.util.UUID;

@Service
@RequiredArgsConstructor
@Slf4j
public class ContactService implements IContactService {

    private final ContactRepository contactRepository;
    private final ContactMapper contactMapper;
    private final ContactNotificationService contactNotificationService;
    private final RateLimitService rateLimitService;
    private final BusinessTransactions transactions;

    @Override
    public ContactResponseDTO create(CreateContactDTO dto) {
        rateLimitService.checkEmail("contact-email", dto.email());
        rateLimitService.checkIpEmail("contact-pair", dto.email());
        return transactions.execute(() -> createAdmitted(dto));
    }

    private ContactResponseDTO createAdmitted(CreateContactDTO dto) {
        Contact contact = contactMapper.toEntity(dto);
        contact.setName(dto.name().trim());
        contact.setEmail(dto.email());
        contact.setCompany(normalizeOptional(dto.company()));
        contact.setSubject(dto.subject().trim());
        contact.setMessage(dto.message().trim());
        Contact savedContact = contactRepository.saveAndFlush(contact);
        try {
            contactNotificationService.sendNewContactNotification(savedContact);
        } catch (MailException exception) {
            log.error("No se pudo enviar la notificación de contacto; envío degradado (sin diagnóstico individual)");
        }
        return contactMapper.toResponseDTO(savedContact);
    }

    @Override
    public ContactResponseDTO getById(UUID id) {
        return contactMapper.toResponseDTO(getContact(id));
    }

    @Override
    public PageResponseDTO<ContactResponseDTO> search(String query, Pageable pageable) {
        if (query == null || query.isBlank()) {
            return PageResponseDTO.from(Page.empty(pageable));
        }
        Page<Contact> contacts = contactRepository.search(query.trim(), pageable);
        return PageResponseDTO.from(contacts.map(contactMapper::toResponseDTO));
    }

    @Override
    public PageResponseDTO<ContactResponseDTO> getAll(Pageable pageable) {
        Page<Contact> contacts = contactRepository.findAll(pageable);
        return PageResponseDTO.from(contacts.map(contactMapper::toResponseDTO));
    }

    private Contact getContact(UUID id) {
        return contactRepository.findById(id).orElseThrow(() ->
                new EntityNotFoundException("Contacto no encontrado con id: " + id));
    }

    private String normalizeOptional(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }
}
