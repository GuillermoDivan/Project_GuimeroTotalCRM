package com.Guimero.GestionTotal.Entities;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import lombok.ToString;

    @Entity
    @Table(name = "usuarios")
    @Getter
    @Setter
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @ToString(exclude = {"password", "clients"})
    @EqualsAndHashCode(of = "id")
    public class User {

        @Id
         @GeneratedValue(strategy = GenerationType.UUID)
         @Column(nullable = false, updatable = false)
         private UUID id;

         @NotBlank
         @Size(max = 150)
         @Column(nullable = false, length = 150)
         private String name;

         @NotBlank
         @Size(max = 150)
         @Column(nullable = false, length = 150)
         private String lastname;

         @NotBlank
        @Size(max = 150)
        @Column(nullable = false, unique = true, length = 150)
        private String username;

        @NotBlank
        @Email
        @Size(max = 150)
        @Column(nullable = false, unique = true, length = 150)
        private String email;

        @NotBlank
        @Column(nullable = false)
        private String password;

        @NotNull
        @Enumerated(EnumType.STRING)
        @Column(nullable = false, length = 50)
        @Builder.Default
        private RoleEnum role = RoleEnum.USER;

         @Builder.Default
         @Column(nullable = false)
         private Boolean enabled = true;

         @Builder.Default
         @Column(nullable = false, columnDefinition = "boolean default true")
         private Boolean emailVerified = true;

        @Column(nullable = false, updatable = false)
        private LocalDateTime createdAt;

        @Column(nullable = false)
        private LocalDateTime updatedAt;

         @OneToMany(mappedBy = "responsibleUser")
         @Builder.Default
         private List<Client> clients = new ArrayList<>();

        // @OneToMany(mappedBy = "assignedUser")
        // private List<Task> tasks;

        @PrePersist
        protected void onCreate() {
            this.createdAt = LocalDateTime.now();
            this.updatedAt = LocalDateTime.now();
        }

        @PreUpdate
        protected void onUpdate() {
            this.updatedAt = LocalDateTime.now();
        }

    }
