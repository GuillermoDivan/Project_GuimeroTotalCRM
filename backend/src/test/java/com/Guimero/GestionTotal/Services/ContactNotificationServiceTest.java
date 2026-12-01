package com.Guimero.GestionTotal.Services;

import org.junit.jupiter.api.Assertions;
import org.mockito.ArgumentCaptor;

import com.Guimero.GestionTotal.Entities.Contact;
import com.Guimero.GestionTotal.TestFixtures;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ContactNotificationServiceTest {

    @Mock JavaMailSender mailSender;
    @InjectMocks ContactNotificationService service;

    @Test
    void sendsMessageWithContactDetails() {
        ReflectionTestUtils.setField(service, "sender", "from@example.com");
        ReflectionTestUtils.setField(service, "recipient", "to@example.com");
        Contact contact = TestFixtures.contact();

        service.sendNewContactNotification(contact);

        var captor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender).send(captor.capture());
        SimpleMailMessage message = captor.getValue();
        assertEquals("from@example.com", message.getFrom());
        assertEquals("to@example.com", message.getTo()[0]);
        assertEquals(contact.getEmail(), message.getReplyTo());
        assertEquals("Nuevo mensaje de contacto: " + contact.getSubject(), message.getSubject());
        Assertions.assertTrue(message.getText().contains(contact.getMessage()));
    }

    @Test
    void usesFallbackTextWhenCompanyIsNotProvided() {
        ReflectionTestUtils.setField(service, "sender", "from@example.com");
        ReflectionTestUtils.setField(service, "recipient", "to@example.com");
        Contact contact = TestFixtures.contact();
        contact.setCompany(null);

        service.sendNewContactNotification(contact);

        var captor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender).send(captor.capture());
        assertTrue(captor.getValue().getText().contains("Empresa: No informado"));
    }
}
