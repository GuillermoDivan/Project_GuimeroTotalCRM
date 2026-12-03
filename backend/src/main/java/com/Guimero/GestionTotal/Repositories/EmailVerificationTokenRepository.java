package com.Guimero.GestionTotal.Repositories;

import com.Guimero.GestionTotal.Entities.EmailVerificationToken;
import com.Guimero.GestionTotal.Entities.User;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EmailVerificationTokenRepository extends JpaRepository<EmailVerificationToken, UUID> {

    Optional<EmailVerificationToken> findByTokenHash(String tokenHash);

    Optional<EmailVerificationToken> findByUser(User user);
}
