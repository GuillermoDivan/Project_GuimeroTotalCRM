package com.Guimero.GestionTotal.Security;

import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.TestFixtures;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.core.userdetails.UsernameNotFoundException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DatabaseUserDetailsServiceTest {

    @Mock UserRepository userRepository;

    @Test
    void loadsEnabledUserWithRoleAndDisabledUserAsDisabled() {
        var user = TestFixtures.user(RoleEnum.ADMIN, true);
        when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        var service = new DatabaseUserDetailsService(userRepository);

        var details = service.loadUserByUsername(user.getEmail());

        assertEquals(user.getEmail(), details.getUsername());
        assertEquals("encoded", details.getPassword());
        assertTrue(details.isEnabled());
        assertTrue(details.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN")));

        var disabled = TestFixtures.user(RoleEnum.USER, false);
        when(userRepository.findByEmail("disabled@example.com")).thenReturn(Optional.of(disabled));
        assertFalse(service.loadUserByUsername("disabled@example.com").isEnabled());
    }

    @Test
    void missingUserRaisesUsernameNotFound() {
        when(userRepository.findByEmail("missing@example.com")).thenReturn(Optional.empty());
        var service = new DatabaseUserDetailsService(userRepository);

        assertThrows(UsernameNotFoundException.class, () -> service.loadUserByUsername("missing@example.com"));
    }
}
