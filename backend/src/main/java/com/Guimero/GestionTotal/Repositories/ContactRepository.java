package com.Guimero.GestionTotal.Repositories;
import com.Guimero.GestionTotal.Entities.Contact;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.UUID;

public interface ContactRepository extends JpaRepository<Contact, UUID> {

    @Query("""
    select c from Contact c
    where lower(c.name) like lower(concat('%', :query, '%'))
       or lower(c.email) like lower(concat('%', :query, '%'))
       or lower(c.company) like lower(concat('%', :query, '%'))
       or lower(c.subject) like lower(concat('%', :query, '%'))
       or c.message like concat('%', :query, '%')
    """)
    Page<Contact> search(
            @Param("query") String query,
            Pageable pageable
    );
}
