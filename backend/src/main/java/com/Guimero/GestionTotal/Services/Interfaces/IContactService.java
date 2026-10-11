package com.Guimero.GestionTotal.Services.Interfaces;
import com.Guimero.GestionTotal.Dtos.Contact.ContactResponseDTO;
import com.Guimero.GestionTotal.Dtos.Contact.CreateContactDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import org.springframework.data.domain.Pageable;

import java.util.UUID;
public interface IContactService {

    ContactResponseDTO create(CreateContactDTO dto);

    ContactResponseDTO getById(UUID id);

    PageResponseDTO<ContactResponseDTO> search(String query, Pageable pageable);

    PageResponseDTO<ContactResponseDTO> getAll(Pageable pageable);
}
