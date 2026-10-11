package com.adrifit.backend.workout.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Builder;

/**
 * One stretch ("tramo") of a "Series encadenadas" block: its reps and the rest right after it (none
 * for the last one), plus the optional load, RIR, tempo and note of that stretch. The list order is
 * the order the client does them in.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@Builder
public record ChainSegment(
        @NotBlank(message = "Series encadenadas: indica las repeticiones de cada tramo")
        @Size(max = 30, message = "Repeticiones de un tramo: 30 caracteres como máximo")
        @Pattern(regexp = ExerciseBlock.REPS, message = "Repeticiones de un tramo: usa números separados por - o / (p. ej. 10 u 8-10)")
        String reps,
        /* Rest after this stretch, before the next one. */
        @Min(value = 0, message = "El descanso de un tramo va de 0 a 900 segundos")
        @Max(value = 900, message = "El descanso de un tramo va de 0 a 900 segundos") Integer restSeconds,
        /* Free text: "60 kg", "−10 %", "barra"… */
        @Size(max = 30, message = "La carga de un tramo admite 30 caracteres como máximo") String load,
        @Min(value = 0, message = "El RIR va de 0 a 10") @Max(value = 10, message = "El RIR va de 0 a 10") Integer rir,
        @Min(value = 0, message = "El tempo concéntrico va de 0 a 20 segundos")
        @Max(value = 20, message = "El tempo concéntrico va de 0 a 20 segundos") Integer tempoUp,
        @Min(value = 0, message = "El tempo excéntrico va de 0 a 20 segundos")
        @Max(value = 20, message = "El tempo excéntrico va de 0 a 20 segundos") Integer tempoDown,
        @Size(max = 200, message = "La nota de un tramo admite 200 caracteres como máximo") String note
) {
}
