package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Dtos.Company.CompanyResponseDTO;
import com.Guimero.GestionTotal.Dtos.Company.CreateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Company.UpdateCompanyDTO;
import com.Guimero.GestionTotal.Entities.Company;
import com.Guimero.GestionTotal.Exceptions.BusinessConflictException;
import com.Guimero.GestionTotal.Mappers.CompanyMapper;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.CompanyRepository;
import com.Guimero.GestionTotal.Services.Interfaces.ICompanyService;
import com.Guimero.GestionTotal.Services.AuthService;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class CompanyService implements ICompanyService {

    private final CompanyRepository companyRepository;
    private final ClientRepository clientRepository;
    private final CompanyMapper companyMapper;
    private final AuthService authService;

    @Override
    @Transactional
    public CompanyResponseDTO create(CreateCompanyDTO dto) {
        validateUniqueFields(dto.email(), dto.cuit(), null);

        Company company = companyMapper.toEntity(dto);
        return companyMapper.toResponseDTO(companyRepository.save(company));
    }

    @Override
    @Transactional
    public CompanyResponseDTO update(UUID id, UpdateCompanyDTO dto) {
        Company company = getCompany(id);
        validateUniqueFields(dto.email(), dto.cuit(), id);

        company = companyMapper.updateEntity(dto, company);
        return companyMapper.toResponseDTO(companyRepository.save(company));
    }

    @Override
    @Transactional(readOnly = true)
    public CompanyResponseDTO getById(UUID id) {
        return companyMapper.toResponseDTO(getCompany(id));
    }

    @Override
    @Transactional(readOnly = true)
    public List<CompanyResponseDTO> getAll() {
        return companyMapper.toResponseDTOList(authService.isCurrentUserAdmin()
                ? companyRepository.findAll()
                : companyRepository.findByEnabledTrue());
    }

    @Override
    @Transactional(readOnly = true)
    public List<CompanyResponseDTO> search(String query) {
        if (query == null || query.isBlank()) {
            return List.of();
        }

        return companyMapper.toResponseDTOList(authService.isCurrentUserAdmin()
                ? companyRepository.searchAll(query.trim())
                : companyRepository.searchEnabled(query.trim()));
    }

    @Override
    @Transactional
    public void delete(UUID id, boolean hardDelete) {
        Company company = getCompany(id);

        if (hardDelete) {
            if (clientRepository.existsByCompany_Id(id)) {
                throw new BusinessConflictException(
                        "No se puede eliminar físicamente la empresa porque conserva clientes asociados");
            }
            companyRepository.delete(company);
            return;
        }

        if (clientRepository.existsByCompany_IdAndEnabledTrue(id)) {
            throw new BusinessConflictException(
                    "No se puede dar de baja la empresa porque tiene clientes activos asociados");
        }

        company.setEnabled(false);
        companyRepository.save(company);
    }

    private Company getCompany(UUID id) {
        return companyRepository.findById(id)
                .filter(company -> authService.isCurrentUserAdmin() || Boolean.TRUE.equals(company.getEnabled()))
                .orElseThrow(() ->
                new EntityNotFoundException("Empresa no encontrada con id: " + id));
    }

    private void validateUniqueFields(String email, String cuit, UUID currentId) {
        boolean emailTaken = currentId == null
                ? companyRepository.existsByEmailIgnoreCase(email)
                : companyRepository.existsByEmailIgnoreCaseAndIdNot(email, currentId);
        if (emailTaken) {
            throw new BusinessConflictException("El email ya está registrado: " + email);
        }

        boolean cuitTaken = currentId == null
                ? companyRepository.existsByCuitIgnoreCase(cuit)
                : companyRepository.existsByCuitIgnoreCaseAndIdNot(cuit, currentId);
        if (cuitTaken) {
            throw new BusinessConflictException("El CUIT ya está registrado: " + cuit);
        }
    }
}
