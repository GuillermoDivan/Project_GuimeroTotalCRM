package com.Guimero.GestionTotal.Controllers;
import com.Guimero.GestionTotal.Dtos.Contact.ContactResponseDTO;
import com.Guimero.GestionTotal.Dtos.Contact.CreateContactDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Services.Interfaces.IContactService;
import jakarta.persistence.EntityNotFoundException;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/contact-message")
@RequiredArgsConstructor
public class ContactController {

    private final IContactService contactService;

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ContactResponseDTO create(@Valid @RequestBody CreateContactDTO dto) {
        return contactService.create(dto);
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ContactResponseDTO getById(@PathVariable UUID id) {
        return contactService.getById(id);
    }

    @GetMapping("/search")
    @PreAuthorize("hasRole('ADMIN')")
    public PageResponseDTO<ContactResponseDTO> search(
            @RequestParam String query,
            @PageableDefault(page = 0, size = 10) Pageable pageable
    ) {
        return contactService.search(query, pageable);
    }

    @GetMapping
    @PreAuthorize("hasRole('ADMIN')")
    public PageResponseDTO<ContactResponseDTO> getAll(
            @PageableDefault(page = 0, size = 10) Pageable pageable
    ) {
        return contactService.getAll(pageable);
    }

    @ExceptionHandler(EntityNotFoundException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    public void handleNotFound() {
    }
}
