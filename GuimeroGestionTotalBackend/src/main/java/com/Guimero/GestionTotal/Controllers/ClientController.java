package com.Guimero.GestionTotal.Controllers;

import com.Guimero.GestionTotal.Dtos.Client.ClientResponseDTO;
import com.Guimero.GestionTotal.Dtos.Client.CreateClientDTO;
import com.Guimero.GestionTotal.Dtos.Client.UpdateClientDTO;
import com.Guimero.GestionTotal.Services.Interfaces.IClientService;
import jakarta.persistence.EntityNotFoundException;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.security.access.prepost.PreAuthorize;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/clients")
@RequiredArgsConstructor
public class ClientController {

    private final IClientService clientService;

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ClientResponseDTO create(@Valid @RequestBody CreateClientDTO dto) {
        return clientService.create(dto);
    }

    @GetMapping("/{id}")
    public ClientResponseDTO getById(@PathVariable UUID id) {
        return clientService.getById(id);
    }

    @GetMapping("/search")
    public List<ClientResponseDTO> search(@RequestParam String query) {
        return clientService.search(query);
    }

    @GetMapping
    public List<ClientResponseDTO> getAll(
            @RequestParam(required = false) UUID responsibleUserId
    ) {
        if (responsibleUserId == null) {
            return clientService.getAll();
        }
        return clientService.getByResponsibleUser(responsibleUserId);
    }

    @PutMapping("/{id}")
    public ClientResponseDTO update(
            @PathVariable UUID id,
            @Valid @RequestBody UpdateClientDTO dto
    ) {
        return clientService.update(id, dto);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("!#hardDelete or hasRole('ADMIN')")
    public void delete(
            @PathVariable UUID id,
            @RequestParam(defaultValue = "false") boolean hardDelete
    ) {
        clientService.delete(id, hardDelete);
    }

    @ExceptionHandler(EntityNotFoundException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    public void handleNotFound() {
    }
}
