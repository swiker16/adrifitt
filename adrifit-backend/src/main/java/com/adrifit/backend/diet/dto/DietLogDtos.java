package com.adrifit.backend.diet.dto;

import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** What the client ate on a date: meals marked as done and foods swapped for an alternative. */
public final class DietLogDtos {

    private DietLogDtos() {
    }

    /** The client's own log of a date, by ids of the active diet (rows of an older diet keep theirs). */
    public record DietLogResponse(LocalDate date, List<MealDone> meals, List<FoodSwap> swaps) {
    }

    public record MealDone(Long mealId, Instant doneAt) {
    }

    public record FoodSwap(Long foodId, Long alternativeId) {
    }

    /**
     * One change of the client's log of {@code date}: mark ({@code done} true) or unmark a meal
     * ({@code mealId}), or swap a food ({@code foodId}) for one of its alternatives ({@code alternativeId};
     * null puts the original back). Either a meal or a food, not both.
     */
    public record UpdateDietLogRequest(
            @NotNull(message = "Indica el día") LocalDate date,
            Long mealId,
            Boolean done,
            Long foodId,
            Long alternativeId
    ) {
    }

    /**
     * For the trainer: one date with something logged (dates without anything are left out), with the
     * meals done and the swaps. {@code dayMealCount} is how many meals that day of the diet had (null when
     * unknown).
     */
    public record DietLogDayResponse(
            LocalDate date,
            int mealsDone,
            Integer dayMealCount,
            List<LoggedMeal> meals,
            List<LoggedSwap> swaps
    ) {
    }

    /** {@code mealId} is null once the trainer has edited the diet (the meal was recreated). */
    public record LoggedMeal(Long mealId, String mealName, String dayName, Instant doneAt) {
    }

    /** The ids are null once the trainer has edited the diet. */
    public record LoggedSwap(Long foodId, String foodName, Long alternativeId, String alternativeName) {
    }
}
