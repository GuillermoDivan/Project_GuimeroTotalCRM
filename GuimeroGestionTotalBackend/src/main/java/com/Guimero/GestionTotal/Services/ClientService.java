package com.Guimero.GestionTotal.Services;

import com.Guimero.GestionTotal.Dtos.Client.ClientResponseDTO;
import com.Guimero.GestionTotal.Dtos.Client.CreateClientDTO;
import com.Guimero.GestionTotal.Dtos.Client.UpdateClientDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Entities.Client;
import com.Guimero.GestionTotal.Entities.Company;
import com.Guimero.GestionTotal.Entities.User;
import com.Guimero.GestionTotal.Exceptions.BusinessConflictException;
import com.Guimero.GestionTotal.Mappers.ClientMapper;
import com.Guimero.GestionTotal.Repositories.ClientRepository;
import com.Guimero.GestionTotal.Repositories.CompanyRepository;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Repositories.TaskRepository;
import com.Guimero.GestionTotal.Services.AuthService;
import com.Guimero.GestionTotal.Services.Interfaces.IClientService;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;

import java.util.UUID;

@Service
@RequiredArgsConstructor
public class ClientService implements IClientService {
    private final ClientRepository clientRepository;
    private final CompanyRepository companyRepository;
    private final UserRepository userRepository;
    private final TaskRepository taskRepository;
    private final ClientMapper clientMapper;
    private final AuthService authService;

    @Override
    public ClientResponseDTO create(CreateClientDTO dto) {
        validateUniqueFields(dto.email(), dto.dni(), null);
        Client client = clientMapper.toEntity(dto);
        client.setCompany(getCompany(dto.companyId()));
        client.setResponsibleUser(getResponsibleUser(dto.responsibleUserId()));
        return clientMapper.toResponseDTO(clientRepository.save(client));
    }

    @Override
    public ClientResponseDTO update(UUID id, UpdateClientDTO dto) {
        Client client = getClient(id);
        validateUniqueFields(dto.email(), dto.dni(), id);
        client = clientMapper.updateEntity(dto, client);
        client.setCompany(getCompany(dto.companyId()));
        client.setResponsibleUser(getResponsibleUser(dto.responsibleUserId()));
        return clientMapper.toResponseDTO(clientRepository.save(client));
    }

    @Override
    public ClientResponseDTO getById(UUID id) {
        return clientMapper.toResponseDTO(getClient(id));
    }

    @Override
    public PageResponseDTO<ClientResponseDTO> getAll(Pageable pageable) {
        Page<Client> clients = authService.isCurrentUserAdmin()
                ? clientRepository.findAll(pageable)
                : clientRepository.findByEnabledTrue(pageable);
        return PageResponseDTO.from(clients.map(clientMapper::toResponseDTO));
    }

    @Override
    public PageResponseDTO<ClientResponseDTO> getByResponsibleUser(
            UUID responsibleUserId,
            Pageable pageable
    ) {
        Page<Client> clients = authService.isCurrentUserAdmin()
                ? clientRepository.findByResponsibleUserId(responsibleUserId, pageable)
                : clientRepository.findByResponsibleUserIdAndEnabledTrue(responsibleUserId, pageable);
        return PageResponseDTO.from(clients.map(clientMapper::toResponseDTO));
    }

    @Override
    public PageResponseDTO<ClientResponseDTO> search(String query, Pageable pageable) {
        if (query == null || query.isBlank()) {
            return PageResponseDTO.from(Page.empty(pageable));
        }
        Page<Client> clients = authService.isCurrentUserAdmin()
                ? clientRepository.searchAll(query.trim(), pageable)
                : clientRepository.searchEnabled(query.trim(), pageable);
        return PageResponseDTO.from(clients.map(clientMapper::toResponseDTO));
    }

    @Override
    public void delete(UUID id, boolean hardDelete) {
        Client client = getClient(id);
        if (hardDelete) {
            if (taskRepository.existsByClient_Id(id)) {
                throw new BusinessConflictException(
                        "No se puede eliminar físicamente el cliente porque conserva tareas asociadas, incluso ocultas");
            }
            clientRepository.delete(client);
            return;
        }

        client.setEnabled(false);
        clientRepository.save(client);
    }

    private Client getClient(UUID id) {
        return clientRepository.findById(id)
                .filter(client -> authService.isCurrentUserAdmin() || Boolean.TRUE.equals(client.getEnabled()))
                .orElseThrow(() ->
                new EntityNotFoundException("Cliente no encontrado con id: " + id));
    }

    private User getResponsibleUser(UUID id) {
        return userRepository.findById(id)
                .filter(user -> Boolean.TRUE.equals(user.getEnabled()))
                .orElseThrow(() ->
                new EntityNotFoundException("Usuario responsable no encontrado con id: " + id));
    }

    private Company getCompany(UUID id) {
        if (id == null) {
            return null;
        }

        return companyRepository.findById(id)
                .filter(company -> Boolean.TRUE.equals(company.getEnabled()))
                .orElseThrow(() ->
                new EntityNotFoundException("Empresa no encontrada con id: " + id));
    }

    private void validateUniqueFields(
            String email,
            String dni,
            UUID currentId
    ) {
        boolean emailTaken = currentId == null
                ? clientRepository.existsByEmailIgnoreCase(email)
                : clientRepository.existsByEmailIgnoreCaseAndIdNot(email, currentId);
        if (emailTaken) {
            throw new BusinessConflictException("El email ya está registrado: " + email);
        }

        boolean dniTaken = currentId == null
                ? clientRepository.existsByDniIgnoreCase(dni)
                : clientRepository.existsByDniIgnoreCaseAndIdNot(dni, currentId);
        if (dniTaken) {
            throw new BusinessConflictException("El DNI ya está registrado: " + dni);
        }
    }
}
