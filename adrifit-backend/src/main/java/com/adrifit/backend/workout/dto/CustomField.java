package com.adrifit.backend.workout.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** A label/value pair of an "Otro" block (e.g. "Cadencia" · "Explosiva"). */
public record CustomField(
        @NotBlank(message = "Indica el nombre de cada campo personalizado")
        @Size(max = 40, message = "El nombre de un campo personalizado admite 40 caracteres como máximo") String label,
        @Size(max = 80, message = "El valor de un campo personalizado admite 80 caracteres como máximo") String value
) {
}
