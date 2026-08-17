package com.Guimero.GestionTotal.Services.Interfaces;

import com.Guimero.GestionTotal.Dtos.Company.CompanyResponseDTO;
import com.Guimero.GestionTotal.Dtos.Company.CreateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Company.UpdateCompanyDTO;

import java.util.List;
import java.util.UUID;

public interface ICompanyService {

    CompanyResponseDTO create(CreateCompanyDTO dto);

    CompanyResponseDTO update(UUID id, UpdateCompanyDTO dto);

    CompanyResponseDTO getById(UUID id);

    List<CompanyResponseDTO> getAll();

    List<CompanyResponseDTO> search(String query);

    void delete(UUID id, boolean hardDelete);
}
