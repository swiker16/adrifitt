package com.adrifit.backend.reminder.dto;

import com.adrifit.backend.reminder.domain.ClientReminder.Kind;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;

public final class ReminderDtos {

    private ReminderDtos() {
    }

    public record ReminderRequest(
            @NotNull(message = "Elige qué te recordamos") Kind kind,
            @NotBlank(message = "Ponle un nombre al recordatorio") @Size(max = 80, message = "Nombre demasiado largo") String title,
            @NotBlank(message = "Elige la hora")
            @Pattern(regexp = com.adrifit.backend.supplement.dto.SupplementDtos.TIME, message = "Hora no válida (HH:mm)") String time,
            @NotEmpty(message = "Elige al menos un día") @Size(max = 7, message = "Una semana tiene 7 días")
            List<@NotNull @Min(value = 1, message = "Día no válido") @Max(value = 7, message = "Día no válido") Integer> weekdays,
            @Size(max = 200, message = "Nombre de comida demasiado largo") String mealName,
            Long supplementId,
            Boolean enabled) {
    }

    public record ReminderResponse(Long id, Kind kind, String title, String time, List<Integer> weekdays, String mealName,
                                   Long supplementId, boolean enabled) {
    }
}
