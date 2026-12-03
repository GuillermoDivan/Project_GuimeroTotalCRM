package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Dtos.Client.ClientResponseDTO;
import com.Guimero.GestionTotal.Dtos.Client.CreateClientDTO;
import com.Guimero.GestionTotal.Dtos.Client.UpdateClientDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Entities.Client;
import com.Guimero.GestionTotal.Entities.Company;
import com.Guimero.GestionTotal.Entities.Enum.ClientStatusEnum;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Exceptions.BusinessConflictException;
import com.Guimero.GestionTotal.Mappers.ClientMapper;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.CompanyRepository;
import com.Guimero.GestionTotal.Repositories.TaskRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.TestFixtures;
import jakarta.persistence.EntityNotFoundException;
import java.util.Date;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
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
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ClientServiceTest {

    @Mock ClientRepository clientRepository;
    @Mock CompanyRepository companyRepository;
    @Mock UserRepository userRepository;
    @Mock TaskRepository taskRepository;
    @Mock ClientMapper clientMapper;
    @Mock AuthService authService;
    @InjectMocks ClientService service;

    private final User user = TestFixtures.user(com.Guimero.GestionTotal.Entities.Enum.RoleEnum.USER, true);
    private final Company company = TestFixtures.company(true);
    private final Client client = TestFixtures.client(user, company, true);
    private final UUID id = client.getId();
    private final CreateClientDTO createDto = new CreateClientDTO("Juan", "Perez", "juan@example.com", "12345678",
            new Date(), "1122334455", company.getId(), user.getId());
    private final UpdateClientDTO updateDto = new UpdateClientDTO("Juan", "Perez", "juan2@example.com", "12345677",
            new Date(), "1122334455", company.getId(), ClientStatusEnum.ACTIVE, true, user.getId());

    @Test
    void createResolvesEnabledRelations() {
        when(clientMapper.toEntity(createDto)).thenReturn(client);
        when(companyRepository.findById(company.getId())).thenReturn(Optional.of(company));
        when(userRepository.findById(user.getId())).thenReturn(Optional.of(user));
        when(clientRepository.save(client)).thenReturn(client);
        ClientResponseDTO response = response();
        when(clientMapper.toResponseDTO(client)).thenReturn(response);

        assertSame(response, service.create(createDto));
        verify(clientRepository).save(client);
        assertSame(company, client.getCompany());
        assertSame(user, client.getResponsibleUser());
    }

    @Test
    void createRejectsDuplicateFieldsAndMissingRelations() {
        when(clientRepository.existsByEmailIgnoreCase(createDto.email())).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.create(createDto));

        when(clientRepository.existsByEmailIgnoreCase(createDto.email())).thenReturn(false);
        when(clientRepository.existsByDniIgnoreCase(createDto.dni())).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.create(createDto));

        when(clientRepository.existsByDniIgnoreCase(createDto.dni())).thenReturn(false);
        when(clientMapper.toEntity(createDto)).thenReturn(client);
        when(companyRepository.findById(company.getId())).thenReturn(Optional.of(TestFixtures.company(false)));
        assertThrows(EntityNotFoundException.class, () -> service.create(createDto));
    }

    @Test
    void updateUsesIdAwareUniquenessChecks() {
        when(clientRepository.findById(id)).thenReturn(Optional.of(client));
        when(clientRepository.existsByEmailIgnoreCaseAndIdNot(updateDto.email(), id)).thenReturn(false);
        when(clientRepository.existsByDniIgnoreCaseAndIdNot(updateDto.dni(), id)).thenReturn(false);
        when(clientMapper.updateEntity(updateDto, client)).thenReturn(client);
        when(companyRepository.findById(company.getId())).thenReturn(Optional.of(company));
        when(userRepository.findById(user.getId())).thenReturn(Optional.of(user));
        when(clientRepository.save(client)).thenReturn(client);
        when(clientMapper.toResponseDTO(client)).thenReturn(response());

        service.update(id, updateDto);

        verify(clientRepository).existsByEmailIgnoreCaseAndIdNot(updateDto.email(), id);
        verify(clientRepository).existsByDniIgnoreCaseAndIdNot(updateDto.dni(), id);
    }

    @Test
    void listingsChooseAdminAndEnabledQueriesAndBlankSearchIsEmpty() {
        PageRequest page = PageRequest.of(0, 10);
        when(authService.isCurrentUserAdmin()).thenReturn(false);
        when(clientRepository.findByEnabledTrue(page)).thenReturn(new PageImpl<>(List.of(client), page, 1));
        when(clientMapper.toResponseDTO(client)).thenReturn(response());
        PageResponseDTO<ClientResponseDTO> all = service.getAll(page);
        assertEquals(1, all.totalElements());

        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(clientRepository.findByResponsibleUserId(user.getId(), page)).thenReturn(new PageImpl<>(List.of(client), page, 1));
        service.getByResponsibleUser(user.getId(), page);
        verify(clientRepository).findByResponsibleUserId(user.getId(), page);
        assertTrue(service.search(" ", page).content().isEmpty());
    }

    @Test
    void adminListingsAndSearchIncludeDisabledRecordsAndResponsibleFilterHidesThemForUsers() {
        PageRequest page = PageRequest.of(0, 10);
        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(clientRepository.findAll(page)).thenReturn(new PageImpl<>(List.of(client), page, 1));
        when(clientRepository.findByResponsibleUserId(user.getId(), page)).thenReturn(new PageImpl<>(List.of(client), page, 1));
        when(clientRepository.searchAll("ana", page)).thenReturn(new PageImpl<>(List.of(client), page, 1));
        when(clientMapper.toResponseDTO(client)).thenReturn(response());

        assertEquals(1, service.getAll(page).totalElements());
        assertEquals(1, service.getByResponsibleUser(user.getId(), page).totalElements());
        assertEquals(1, service.search("  ana  ", page).totalElements());

        when(authService.isCurrentUserAdmin()).thenReturn(false);
        when(clientRepository.findByResponsibleUserIdAndEnabledTrue(user.getId(), page))
                .thenReturn(new PageImpl<>(List.of(client), page, 1));
        when(clientRepository.searchEnabled("ana", page)).thenReturn(new PageImpl<>(List.of(client), page, 1));
        assertEquals(1, service.getByResponsibleUser(user.getId(), page).totalElements());
        assertEquals(1, service.search("ana", page).totalElements());
        verify(clientRepository).findByResponsibleUserIdAndEnabledTrue(user.getId(), page);
        verify(clientRepository).searchEnabled("ana", page);
    }

    @Test
    void getByIdHidesDisabledClientFromNonAdmin() {
        when(clientRepository.findById(id)).thenReturn(Optional.of(TestFixtures.client(user, company, false)));
        when(authService.isCurrentUserAdmin()).thenReturn(false);
        assertThrows(EntityNotFoundException.class, () -> service.getById(id));

        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(clientMapper.toResponseDTO(any(Client.class))).thenReturn(response());
        assertNotNull(service.getById(id));
    }

    @Test
    void missingRelationsAndClientAreRejected() {
        when(clientRepository.findById(id)).thenReturn(Optional.empty());
        assertThrows(EntityNotFoundException.class, () -> service.getById(id));

        when(clientMapper.toEntity(createDto)).thenReturn(client);
        when(companyRepository.findById(company.getId())).thenReturn(Optional.of(company));
        when(userRepository.findById(user.getId())).thenReturn(Optional.of(TestFixtures.user(
                com.Guimero.GestionTotal.Entities.Enum.RoleEnum.USER, false)));
        assertThrows(EntityNotFoundException.class, () -> service.create(createDto));

        CreateClientDTO withoutCompany = new CreateClientDTO(createDto.name(), createDto.lastname(), createDto.email(),
                createDto.dni(), createDto.dateOfBirth(), createDto.phone(), null, createDto.responsibleUserId());
        when(userRepository.findById(user.getId())).thenReturn(Optional.of(user));
        when(clientMapper.toEntity(withoutCompany)).thenReturn(client);
        when(clientRepository.save(client)).thenReturn(client);
        when(clientMapper.toResponseDTO(client)).thenReturn(response());
        assertNotNull(service.create(withoutCompany));
    }

    @Test
    void deleteSoftDisablesAndHardDeleteChecksTasks() {
        when(clientRepository.findById(id)).thenReturn(Optional.of(client));
        service.delete(id, false);
        assertFalse(client.getEnabled());

        when(authService.isCurrentUserAdmin()).thenReturn(true);
        when(taskRepository.existsByClient_Id(id)).thenReturn(true);
        assertThrows(BusinessConflictException.class, () -> service.delete(id, true));
        when(taskRepository.existsByClient_Id(id)).thenReturn(false);
        service.delete(id, true);
        verify(clientRepository).delete(client);
    }

    private ClientResponseDTO response() {
        return new ClientResponseDTO(client.getId(), client.getName(), client.getLastname(), client.getEmail(), client.getDni(),
                client.getDateOfBirth(), client.getPhone(), client.getStatus(), client.getEnabled(), client.getCreatedAt(),
                client.getUpdatedAt(), company.getId(), user.getId(), user.getUsername(), user.getName(), user.getLastname());
    }
}
