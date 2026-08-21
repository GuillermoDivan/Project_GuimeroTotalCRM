package com.Guimero.GestionTotal.Services.Interfaces;

import com.Guimero.GestionTotal.Dtos.Client.ClientResponseDTO;
import com.Guimero.GestionTotal.Dtos.Client.CreateClientDTO;
import com.Guimero.GestionTotal.Dtos.Client.UpdateClientDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import org.springframework.data.domain.Pageable;

import java.util.UUID;

public interface IClientService {

    ClientResponseDTO create(CreateClientDTO dto);

    ClientResponseDTO update(UUID id, UpdateClientDTO dto);

    ClientResponseDTO getById(UUID id);

    PageResponseDTO<ClientResponseDTO> getAll(Pageable pageable);

    PageResponseDTO<ClientResponseDTO> getByResponsibleUser(UUID responsibleUserId, Pageable pageable);

    PageResponseDTO<ClientResponseDTO> search(String query, Pageable pageable);

    void delete(UUID id, boolean hardDelete);
}
