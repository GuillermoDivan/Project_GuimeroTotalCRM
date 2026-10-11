package com.Guimero.GestionTotal.Repositories;
import com.Guimero.GestionTotal.Entities.User;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.Optional;
import java.util.UUID;

public interface UserRepository extends JpaRepository<User, UUID> {

    Optional<User> findByEmail(String email);

    Optional<User> findByEmailIgnoreCase(String email);

    boolean existsByEmailIgnoreCase(String email);

    boolean existsByUsernameIgnoreCase(String username);

    boolean existsByEmailIgnoreCaseAndIdNot(String email, UUID id);

    boolean existsByUsernameIgnoreCaseAndIdNot(String username, UUID id);

    @Query("select u from User u where u.enabled = true and (u.emailVerified = true or u.emailVerified is null)")
    Page<User> findByEnabledTrue(Pageable pageable);

    @Query("""
            select u from User u
            where u.enabled = true
              and (u.emailVerified = true or u.emailVerified is null)
              and (
                    lower(u.name) like lower(concat('%', :query, '%'))
                    or lower(u.lastname) like lower(concat('%', :query, '%'))
                    or lower(u.username) like lower(concat('%', :query, '%'))
                    or lower(u.email) like lower(concat('%', :query, '%'))
              )
            """)
    Page<User> searchEnabled(@Param("query") String query, Pageable pageable);

    @Query("""
            select u from User u
            where lower(u.name) like lower(concat('%', :query, '%'))
               or lower(u.lastname) like lower(concat('%', :query, '%'))
               or lower(u.username) like lower(concat('%', :query, '%'))
               or lower(u.email) like lower(concat('%', :query, '%'))
            """)
    Page<User> searchAll(@Param("query") String query, Pageable pageable);

}
