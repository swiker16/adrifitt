package com.adrifit.backend.auth.dto;

import jakarta.validation.constraints.NotBlank;

public record LoginRequest(
        @NotBlank(message = "Indica el usuario")
        String username,

        @NotBlank(message = "Indica la contraseña")
        String password
) {
}
