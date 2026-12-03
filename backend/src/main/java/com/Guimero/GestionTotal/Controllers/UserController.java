package com.Guimero.GestionTotal.Controllers;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Dtos.User.CreateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UpdateUserDTO;
import com.Guimero.GestionTotal.Dtos.User.UserResponseDTO;
import com.Guimero.GestionTotal.Services.Interfaces.IUserService;
import jakarta.validation.Valid;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/users")
@RequiredArgsConstructor
public class UserController {

    private final IUserService userService;

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('ADMIN')")
    public UserResponseDTO create(@Valid @RequestBody CreateUserDTO dto) {
        return userService.create(dto, IUserService.CreationOrigin.ADMIN);
    }

    @GetMapping("/{id}")
    public UserResponseDTO getById(@PathVariable UUID id) {
        return userService.getById(id);
    }

    @GetMapping("/search")
    @PreAuthorize("hasRole('ADMIN')")
    public PageResponseDTO<UserResponseDTO> search(
            @RequestParam String query,
            @PageableDefault(page = 0, size = 10) Pageable pageable
    ) {
        return userService.search(query, pageable);
    }

    @GetMapping
    public PageResponseDTO<UserResponseDTO> getAll(
            @PageableDefault(page = 0, size = 10) Pageable pageable
    ) {
        return userService.getAll(pageable);
    }

    @PutMapping("/{id}")
    public UserResponseDTO update(@PathVariable UUID id, @Valid @RequestBody UpdateUserDTO dto) {
        return userService.update(id, dto);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('ADMIN')")
    public void delete(
            @PathVariable UUID id,
            @RequestParam(defaultValue = "false") boolean hardDelete
    ) {
        userService.delete(id, hardDelete);
    }

}
