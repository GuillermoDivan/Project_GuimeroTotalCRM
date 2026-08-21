package com.Guimero.GestionTotal.Repositories;
import com.Guimero.GestionTotal.Entities.Company;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.List;
import java.util.UUID;

public interface CompanyRepository extends JpaRepository<Company, UUID> {

    List<Company> findByEnabledTrue();

    boolean existsByEmailIgnoreCase(String email);

    boolean existsByEmailIgnoreCaseAndIdNot(String email, UUID id);

    boolean existsByCuitIgnoreCase(String cuit);

    boolean existsByCuitIgnoreCaseAndIdNot(String cuit, UUID id);

    @Query("""
            select c from Company c
            where c.enabled = true
              and (
                    lower(c.name) like lower(concat('%', :query, '%'))
                    or lower(c.cuit) like lower(concat('%', :query, '%'))
                    or lower(c.email) like lower(concat('%', :query, '%'))
                    or lower(c.phone) like lower(concat('%', :query, '%'))
              )
            """)
    List<Company> searchEnabled(@Param("query") String query);

    @Query("""
            select c from Company c
            where lower(c.name) like lower(concat('%', :query, '%'))
               or lower(c.cuit) like lower(concat('%', :query, '%'))
               or lower(c.email) like lower(concat('%', :query, '%'))
               or lower(c.phone) like lower(concat('%', :query, '%'))
            """)
    List<Company> searchAll(@Param("query") String query);

}
