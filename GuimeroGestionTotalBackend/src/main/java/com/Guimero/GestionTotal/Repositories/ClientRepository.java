package com.Guimero.GestionTotal.Repositories;

import com.Guimero.GestionTotal.Entities.Client;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.UUID;

public interface ClientRepository extends JpaRepository<Client, UUID> {

    Page<Client> findByResponsibleUserId(UUID responsibleUserId, Pageable pageable);

    Page<Client> findByResponsibleUserIdAndEnabledTrue(UUID responsibleUserId, Pageable pageable);

    boolean existsByEmailIgnoreCase(String email);

    boolean existsByDniIgnoreCase(String dni);

    boolean existsByEmailIgnoreCaseAndIdNot(String email, UUID id);

    boolean existsByDniIgnoreCaseAndIdNot(String dni, UUID id);

    boolean existsByResponsibleUserIdAndEnabledTrue(UUID responsibleUserId);

    boolean existsByResponsibleUserId(UUID responsibleUserId);

    boolean existsByCompany_Id(UUID companyId);

    boolean existsByCompany_IdAndEnabledTrue(UUID companyId);

    Page<Client> findByEnabledTrue(Pageable pageable);

    List<Client> findByEnabledFalse();

    @Query("""
            select c from Client c
            where c.enabled = true
              and (
                    lower(c.name) like lower(concat('%', :query, '%'))
                    or lower(c.lastname) like lower(concat('%', :query, '%'))
                    or lower(c.email) like lower(concat('%', :query, '%'))
                    or lower(c.dni) like lower(concat('%', :query, '%'))
                    or lower(c.phone) like lower(concat('%', :query, '%'))
                    or lower(c.responsibleUser.name) like lower(concat('%', :query, '%'))
                    or lower(c.responsibleUser.lastname) like lower(concat('%', :query, '%'))
              )
            """)
    Page<Client> searchEnabled(@Param("query") String query, Pageable pageable);

    @Query("""
            select c from Client c
            where lower(c.name) like lower(concat('%', :query, '%'))
               or lower(c.lastname) like lower(concat('%', :query, '%'))
               or lower(c.email) like lower(concat('%', :query, '%'))
               or lower(c.dni) like lower(concat('%', :query, '%'))
               or lower(c.phone) like lower(concat('%', :query, '%'))
               or lower(c.responsibleUser.name) like lower(concat('%', :query, '%'))
               or lower(c.responsibleUser.lastname) like lower(concat('%', :query, '%'))
            """)
    Page<Client> searchAll(@Param("query") String query, Pageable pageable);
}
