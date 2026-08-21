package com.Guimero.GestionTotal.Controllers;

import com.Guimero.GestionTotal.Dtos.Company.CompanyResponseDTO;
import com.Guimero.GestionTotal.Dtos.Company.CreateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Company.UpdateCompanyDTO;
import com.Guimero.GestionTotal.Services.Interfaces.ICompanyService;
import jakarta.persistence.EntityNotFoundException;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.security.access.prepost.PreAuthorize;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/companies")
@RequiredArgsConstructor
public class CompanyController {

    private final ICompanyService companyService;

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CompanyResponseDTO create(@Valid @RequestBody CreateCompanyDTO dto) {
        return companyService.create(dto);
    }

    @GetMapping("/{id}")
    public CompanyResponseDTO getById(@PathVariable UUID id) {
        return companyService.getById(id);
    }

    @GetMapping("/search")
    public List<CompanyResponseDTO> search(@RequestParam String query) {
        return companyService.search(query);
    }

    @GetMapping
    public List<CompanyResponseDTO> getAll() {
        return companyService.getAll();
    }

    @PutMapping("/{id}")
    public CompanyResponseDTO update(@PathVariable UUID id, @Valid @RequestBody UpdateCompanyDTO dto) {
        return companyService.update(id, dto);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("!#hardDelete or hasRole('ADMIN')")
    public void delete(
            @PathVariable UUID id,
            @RequestParam(defaultValue = "false") boolean hardDelete
    ) {
        companyService.delete(id, hardDelete);
    }

    @ExceptionHandler(EntityNotFoundException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    public void handleNotFound() {
    }
}
