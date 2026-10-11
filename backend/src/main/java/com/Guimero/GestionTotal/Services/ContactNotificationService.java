package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Entities.Contact;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class ContactNotificationService {

    private final JavaMailSender mailSender;

    @Value("${spring.mail.username}")
    private String sender;

    @Value("${contact.notification.to}")
    private String recipient;

    public void sendNewContactNotification(Contact contact) {
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(sender);
        message.setTo(recipient);
        message.setReplyTo(contact.getEmail());
        message.setSubject("Nuevo mensaje de contacto: " + contact.getSubject());
        message.setText(buildBody(contact));

        mailSender.send(message);
    }

    private String buildBody(Contact contact) {
        return """
                Se recibió un nuevo mensaje desde el formulario de contacto.

                Nombre: %s
                Email: %s
                Empresa: %s
                Asunto: %s

                Mensaje:
                %s
                """.formatted(
                contact.getName(),
                contact.getEmail(),
                contact.getCompany() == null ? "No informado" : contact.getCompany(),
                contact.getSubject(),
                contact.getMessage()
        );
    }
}
