package com.Guimero.GestionTotal.Services.Interfaces;

import com.Guimero.GestionTotal.Dtos.Client.ClientResponseDTO;
import com.Guimero.GestionTotal.Dtos.Client.CreateClientDTO;
import com.Guimero.GestionTotal.Dtos.Client.UpdateClientDTO;

import java.util.List;
import java.util.UUID;

public interface IClientService {

    ClientResponseDTO create(CreateClientDTO dto);

    ClientResponseDTO update(UUID id, UpdateClientDTO dto);

    ClientResponseDTO getById(UUID id);

    List<ClientResponseDTO> getAll();

    List<ClientResponseDTO> getByResponsibleUser(UUID responsibleUserId);

    List<ClientResponseDTO> search(String query);

    void delete(UUID id, boolean hardDelete);
}
