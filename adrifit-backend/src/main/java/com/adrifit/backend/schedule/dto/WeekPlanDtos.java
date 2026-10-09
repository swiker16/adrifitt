package com.adrifit.backend.schedule.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

/** The client's week: which day of the routine and of the diet goes on each weekday. */
public final class WeekPlanDtos {

    private WeekPlanDtos() {
    }

    /** Routine and diet (null when none is assigned). */
    public record WeekPlanResponse(Section workout, Section diet) {
    }

    /**
     * @param days       the plan's days ("Día 1 · Espalda")
     * @param week       the 7 weekdays (1 = Monday); dayNumber null = rest (or not set when not configured)
     * @param configured the client set the week for this plan (otherwise the days rotate as before)
     */
    public record Section(Long planId, String planName, List<PlanDay> days, List<WeekDayEntry> week, boolean configured) {
    }

    public record PlanDay(int dayNumber, String name) {
    }

    public record WeekDayEntry(
            @NotNull(message = "Falta el día de la semana") @Min(value = 1, message = "Día de la semana no válido")
            @Max(value = 7, message = "Día de la semana no válido") Integer weekday,
            Integer dayNumber) {
    }

    /** The whole week at once; an empty list goes back to rotating the days. */
    public record SaveWeekRequest(@NotNull(message = "Falta la semana") @Size(max = 7, message = "Una semana tiene 7 días")
                                  List<@Valid WeekDayEntry> week) {
    }
}
