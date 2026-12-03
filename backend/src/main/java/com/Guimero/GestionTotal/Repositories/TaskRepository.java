package com.Guimero.GestionTotal.Repositories;
import com.Guimero.GestionTotal.Entities.Task;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface TaskRepository extends JpaRepository<Task, UUID> {

    Page<Task> findByEnabledTrue(Pageable pageable);

    boolean existsByClient_Id(UUID clientId);

    boolean existsByAssignedUser_Id(UUID userId);

    boolean existsByAssignedUser_IdAndEnabledTrue(UUID userId);

    @Query("""
            select t from Task t
            join t.client c
            join t.assignedUser u
            where t.enabled = true
              and (
                    lower(t.title) like lower(concat('%', :query, '%'))
                    or lower(cast(t.description as string)) like lower(concat('%', :query, '%'))
                    or lower(c.name) like lower(concat('%', :query, '%'))
                    or lower(c.lastname) like lower(concat('%', :query, '%'))
                    or lower(u.name) like lower(concat('%', :query, '%'))
                    or lower(u.lastname) like lower(concat('%', :query, '%'))
                    or lower(u.username) like lower(concat('%', :query, '%'))
              )
            """)
    Page<Task> searchEnabled(@Param("query") String query, Pageable pageable);

    @Query("""
            select t from Task t
            join t.client c
            join t.assignedUser u
            where lower(t.title) like lower(concat('%', :query, '%'))
               or lower(cast(t.description as string)) like lower(concat('%', :query, '%'))
               or lower(c.name) like lower(concat('%', :query, '%'))
               or lower(c.lastname) like lower(concat('%', :query, '%'))
               or lower(u.name) like lower(concat('%', :query, '%'))
               or lower(u.lastname) like lower(concat('%', :query, '%'))
               or lower(u.username) like lower(concat('%', :query, '%'))
            """)
    Page<Task> searchAll(@Param("query") String query, Pageable pageable);
}
