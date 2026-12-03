package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Dtos.Company.CompanyResponseDTO;
import com.Guimero.GestionTotal.Dtos.Company.CreateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.Company.UpdateCompanyDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Entities.Company;
import com.Guimero.GestionTotal.Exceptions.BusinessConflictException;
import com.Guimero.GestionTotal.Mappers.CompanyMapper;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.CompanyRepository;
import com.Guimero.GestionTotal.TestFixtures;
import jakarta.persistence.EntityNotFoundException;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CompanyServiceTest {

    @Mock CompanyRepository companyRepository;
    @Mock ClientRepository clientRepository;
    @Mock CompanyMapper companyMapper;
    @Mock AuthService authService;
    @InjectMocks CompanyService service;

    private final Company company = TestFixtures.company(true);
    private final CreateCompanyDTO createDto = new CreateCompanyDTO("Acme", "20-12345678-3", "acme@example.com", "123456");
    private final UpdateCompanyDTO updateDto = new UpdateCompanyDTO("Acme 2", "20-12345678-3", "acme2@example.com", "123456", true);

    @Test
    void createAndUpdateValidateUniqueFields() {
        when(companyMapper.toEntity(createDto)).thenReturn(company);
        when(companyRepository.save(company)).thenReturn(company);
        when(companyMapper.toResponseDTO(company)).thenReturn(response());
        assertNotNull(service.create(createDto));

        when(companyRepository.findById(company.getId())).thenReturn(Optional.of(company));
        when(companyMapper.updateEntity(updateDto, company)).thenReturn(company);
        when(companyRepository.existsByEmailIgnoreCaseAndIdNot(updateDto.email(), company.getId())).thenReturn(false);
        when(companyRepository.existsByCuitIgnoreCaseAndIdNot(updateDto.cuit(), company.getId())).thenReturn(false);
        service.update(company.getId(), updateDto);
        verify(companyRepository).existsByCuitIgnoreCaseAndIdNot(updateDto.cuit(), company.getId());
    }

    @Test
    void createRejectsDuplicateEmailAndCuit() {
        when(companyRepository.existsByEmailIgnoreCase(createDto.email())).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.create(createDto));
        when(companyRepository.existsByEmailIgnoreCase(createDto.email())).thenReturn(false);
        when(companyRepository.existsByCuitIgnoreCase(createDto.cuit())).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.create(createDto));
    }

    @Test
    void listingsRespectAdminVisibilityAndBlankSearch() {
        PageRequest page = PageRequest.of(0, 10);
        when(authService.isCurrentUserAdmin()).thenReturn(false);
        when(companyRepository.findByEnabledTrue(page)).thenReturn(new PageImpl<>(List.of(company), page, 1));
        when(companyMapper.toResponseDTO(company)).thenReturn(response());
        PageResponseDTO<CompanyResponseDTO> result = service.getAll(page);
        assertEquals(1, result.totalElements());
        assertTrue(service.search(" ", page).content().isEmpty());
    }

    @Test
    void adminListingsAndBothSearchVisibilityBranchesAreCovered() {
        PageRequest page = PageRequest.of(0, 10);
        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(companyRepository.findAll(page)).thenReturn(new PageImpl<>(List.of(company), page, 1));
        when(companyRepository.searchAll("acme", page)).thenReturn(new PageImpl<>(List.of(company), page, 1));
        when(companyMapper.toResponseDTO(company)).thenReturn(response());
        assertEquals(1, service.getAll(page).totalElements());
        assertEquals(1, service.search(" acme ", page).totalElements());

        when(authService.isCurrentUserAdmin()).thenReturn(false);
        when(companyRepository.searchEnabled("acme", page)).thenReturn(new PageImpl<>(List.of(company), page, 1));
        assertEquals(1, service.search("acme", page).totalElements());
        verify(companyRepository).searchEnabled("acme", page);
    }

    @Test
    void getAndDeleteHandleDisabledAndAssociatedClients() {
        when(companyRepository.findById(company.getId())).thenReturn(Optional.of(TestFixtures.company(false)));
        when(authService.isCurrentUserAdmin()).thenReturn(false);
        assertThrows(EntityNotFoundException.class, () -> service.getById(company.getId()));

        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(companyRepository.findById(company.getId())).thenReturn(Optional.of(company));
        when(companyMapper.toResponseDTO(any(Company.class))).thenReturn(response());
        assertNotNull(service.getById(company.getId()));

        when(clientRepository.existsByCompany_Id(company.getId())).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.delete(company.getId(), true));
        when(clientRepository.existsByCompany_IdAndEnabledTrue(company.getId())).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.delete(company.getId(), false));
        when(clientRepository.existsByCompany_IdAndEnabledTrue(company.getId())).thenReturn(false);
        service.delete(company.getId(), false);
        assertFalse(company.getEnabled());
    }

    @Test
    void missingCompanyAndSuccessfulHardDeleteAreHandled() {
        when(companyRepository.findById(company.getId())).thenReturn(Optional.empty());
        assertThrows(EntityNotFoundException.class, () -> service.getById(company.getId()));

        when(companyRepository.findById(company.getId())).thenReturn(Optional.of(company));
        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(clientRepository.existsByCompany_Id(company.getId())).thenReturn(false);
        service.delete(company.getId(), true);
        verify(companyRepository).delete(company);
    }

    private CompanyResponseDTO response() {
        return new CompanyResponseDTO(company.getId(), company.getName(), company.getCuit(), company.getEmail(), company.getPhone(),
                company.getEnabled(), company.getCreatedAt(), company.getUpdatedAt());
    }
}
