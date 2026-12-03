package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Mappers.UserMapper;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Services.AuthService;
import com.Guimero.GestionTotal.Services.UserService;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.mapstruct.factory.Mappers;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.oauth2.jwt.Jwt;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Legacy null is tested at the compatible layer, not inserted into the NOT NULL schema. */
class AuthorizationCompatibilityTest {
    @Test void legacyNullConfirmationAcceptedAndDatabaseRoleOverridesClaim() {
        var repository = mock(UserRepository.class);
        var user = TestFixtures.user(RoleEnum.USER, true); user.setEmailVerified(null);
        when(repository.findById(user.getId())).thenReturn(Optional.of(user));
        var token = Jwt.withTokenValue("synthetic").header("alg", "HS256").subject(user.getEmail())
                .claim("userId", user.getId().toString()).claim("type", "access").claim("role", "ADMIN")
                .claim("userUpdatedAt", user.getUpdatedAt().toString()).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build();
        var authentication = new SecurityConfig().jwtAuthenticationConverter(repository).convert(token);
        assertNotNull(authentication);
        assertEquals(List.of("ROLE_USER"), authentication.getAuthorities().stream().map(a -> a.getAuthority()).toList());
    }

    @Test void explicitFalseConfirmationRejectedByConverter() {
        var repository = mock(UserRepository.class);
        var user = TestFixtures.user(RoleEnum.USER, true); user.setEmailVerified(false);
        when(repository.findById(user.getId())).thenReturn(Optional.of(user));
        var token = Jwt.withTokenValue("synthetic").header("alg", "HS256").subject(user.getEmail())
                .claim("userId", user.getId().toString()).claim("type", "access")
                .claim("userUpdatedAt", user.getUpdatedAt().toString()).build();
        assertThrows(BadCredentialsException.class, () -> new SecurityConfig().jwtAuthenticationConverter(repository).convert(token));
    }

    @Test void legacyNullOptionMappedWithoutChangingItsState() {
        var repository = mock(UserRepository.class); var auth = mock(AuthService.class);
        var legacy = TestFixtures.user(RoleEnum.USER, true); legacy.setEmailVerified(null);
        var page = PageRequest.of(0, 10);
        when(repository.findByEnabledTrue(page)).thenReturn(new PageImpl<>(List.of(legacy), page, 1));
        var service = new UserService(repository, null, null, null, Mappers.getMapper(UserMapper.class), null, auth, null, null, null);
        var response = service.getAll(page);
        assertEquals(legacy.getId(), response.content().getFirst().id()); assertEquals(1, response.totalElements());
        assertNull(legacy.getEmailVerified()); assertTrue(legacy.getEnabled());
        verify(repository).findByEnabledTrue(page); verify(repository, never()).save(any());
    }
}
