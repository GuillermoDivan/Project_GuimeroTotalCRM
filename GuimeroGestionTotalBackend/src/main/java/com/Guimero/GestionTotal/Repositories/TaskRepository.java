package com.Guimero.GestionTotal.Repositories;

import com.Guimero.GestionTotal.Entities.Task;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.UUID;

public interface TaskRepository extends JpaRepository<Task, UUID> {

    List<Task> findByEnabledTrue();

    boolean existsByClient_Id(UUID clientId);

    boolean existsByAssignedUser_Id(UUID userId);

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
    List<Task> searchEnabled(@Param("query") String query);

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
    List<Task> searchAll(@Param("query") String query);
}
