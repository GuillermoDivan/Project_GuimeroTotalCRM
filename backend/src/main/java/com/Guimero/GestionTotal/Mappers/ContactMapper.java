package com.Guimero.GestionTotal.Mappers;
import com.Guimero.GestionTotal.Dtos.Contact.ContactResponseDTO;
import com.Guimero.GestionTotal.Dtos.Contact.CreateContactDTO;
import com.Guimero.GestionTotal.Entities.Contact;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;

@Mapper(componentModel = "spring")
public interface ContactMapper {
    @Mapping(target = "id", ignore = true)
    @Mapping(target = "createdAt", ignore = true)
    Contact toEntity(CreateContactDTO dto);

    ContactResponseDTO toResponseDTO(Contact entity);
}
