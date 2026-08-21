package com.Guimero.GestionTotal.Controllers;

import com.Guimero.GestionTotal.Dtos.Company.CompanyResponseDTO;
import com.Guimero.GestionTotal.Dtos.Company.CreateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Company.UpdateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Services.Interfaces.ICompanyService;
import jakarta.persistence.EntityNotFoundException;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;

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
    public PageResponseDTO<CompanyResponseDTO> search(
            @RequestParam String query,
            @PageableDefault(page = 0, size = 10) Pageable pageable
    ) {
        return companyService.search(query, pageable);
    }

    @GetMapping
    public PageResponseDTO<CompanyResponseDTO> getAll(
            @PageableDefault(page = 0, size = 10) Pageable pageable
    ) {
        return companyService.getAll(pageable);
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
