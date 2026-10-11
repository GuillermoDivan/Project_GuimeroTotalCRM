package com.Guimero.GestionTotal.Services.Interfaces;

import com.Guimero.GestionTotal.Dtos.Company.CompanyResponseDTO;
import com.Guimero.GestionTotal.Dtos.Company.CreateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Company.UpdateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import org.springframework.data.domain.Pageable;

import java.util.UUID;

public interface ICompanyService {

    CompanyResponseDTO create(CreateCompanyDTO dto);

    CompanyResponseDTO update(UUID id, UpdateCompanyDTO dto);

    CompanyResponseDTO getById(UUID id);

    PageResponseDTO<CompanyResponseDTO> getAll(Pageable pageable);

    PageResponseDTO<CompanyResponseDTO> search(String query, Pageable pageable);

    void delete(UUID id, boolean hardDelete);
}
