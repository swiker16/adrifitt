package com.adrifit.backend.supplement.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;

public final class SupplementDtos {

    private SupplementDtos() {
    }

    /** Hour of the day, "HH:mm". */
    public static final String TIME = "([01]\\d|2[0-3]):[0-5]\\d";

    public record SupplementRequest(
            @NotBlank(message = "Ponle nombre al suplemento") @Size(max = 120, message = "Nombre demasiado largo") String name,
            @Size(max = 120, message = "Dosis demasiado larga") String dose,
            @Size(max = 120, message = "El momento es demasiado largo") String timing,
            @Size(max = 1000, message = "Notas demasiado largas") String notes,
            @Pattern(regexp = TIME, message = "Hora no válida (HH:mm)") String suggestedTime) {
    }

    public record SupplementResponse(Long id, String name, String dose, String timing, String notes, String suggestedTime,
                                     Instant updatedAt) {
    }
}
