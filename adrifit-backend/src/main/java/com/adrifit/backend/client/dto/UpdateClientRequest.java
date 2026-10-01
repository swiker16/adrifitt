package com.adrifit.backend.client.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Past;
import java.time.LocalDate;

public record UpdateClientRequest(
        @NotBlank(message = "Indica el nombre")
        String firstName,

        @NotBlank(message = "Indica los apellidos")
        String lastName,

        String phone,

        @Past(message = "La fecha de nacimiento tiene que ser anterior a hoy")
        LocalDate birthDate,

        String objective,

        String notes,

        @jakarta.validation.constraints.Pattern(regexp = "MUJER|HOMBRE|OTRO", message = "Sexo no válido")
        String sex
) {
}
