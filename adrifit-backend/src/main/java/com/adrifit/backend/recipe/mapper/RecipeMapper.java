package com.adrifit.backend.recipe.mapper;

import com.adrifit.backend.recipe.domain.Recipe;
import com.adrifit.backend.recipe.domain.RecipeIngredient;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeIngredientResponse;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeMacros;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeResponse;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeSummaryResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.function.Function;
import org.springframework.stereotype.Component;

@Component
public class RecipeMapper {

    public RecipeResponse toResponse(Recipe r) {
        RecipeMacros total = total(r.getIngredients());
        return new RecipeResponse(
                r.getId(),
                r.getName(),
                r.getDescription(),
                r.getCategory(),
                r.getServings(),
                r.getPrepMinutes(),
                steps(r.getSteps()),
                photoUrl(r),
                r.getIngredients().stream().map(this::toIngredient).toList(),
                total,
                perServing(total, r.getServings()),
                r.getCreatedAt(),
                r.getUpdatedAt());
    }

    public RecipeSummaryResponse toSummary(Recipe r, long dietCount) {
        return new RecipeSummaryResponse(
                r.getId(),
                r.getName(),
                r.getDescription(),
                r.getCategory(),
                r.getServings(),
                r.getPrepMinutes(),
                photoUrl(r),
                r.getIngredients().size(),
                perServing(total(r.getIngredients()), r.getServings()),
                dietCount,
                r.getCreatedAt(),
                r.getUpdatedAt());
    }

    /** Steps stored one per line. */
    public static List<String> steps(String stored) {
        if (stored == null || stored.isBlank()) {
            return List.of();
        }
        return Arrays.stream(stored.split("\n")).map(String::strip).filter(s -> !s.isEmpty()).toList();
    }

    /** Relative API path of the photo; the version changes with the photo, so a new one is never served from memory. */
    public static String photoUrl(Recipe r) {
        if (r.getPhotoKey() == null) {
            return null;
        }
        return "/api/recipes/" + r.getId() + "/photo?v=" + Integer.toHexString(r.getPhotoKey().hashCode());
    }

    private RecipeIngredientResponse toIngredient(RecipeIngredient i) {
        return new RecipeIngredientResponse(i.getId(), i.getFoodName(), i.getBrand(), i.getSupermarket(), i.getQuantity(),
                i.getUnit(), i.getCalories(), i.getProteinGrams(), i.getCarbsGrams(), i.getFatGrams(), i.getOrderIndex());
    }

    private static RecipeMacros total(List<RecipeIngredient> ingredients) {
        return new RecipeMacros(
                sum(ingredients, RecipeIngredient::getCalories),
                sum(ingredients, RecipeIngredient::getProteinGrams),
                sum(ingredients, RecipeIngredient::getCarbsGrams),
                sum(ingredients, RecipeIngredient::getFatGrams));
    }

    private static RecipeMacros perServing(RecipeMacros total, Integer servings) {
        BigDecimal n = BigDecimal.valueOf(servings == null || servings < 1 ? 1 : servings);
        return new RecipeMacros(
                total.calories().divide(n, 0, RoundingMode.HALF_UP),
                total.protein().divide(n, 1, RoundingMode.HALF_UP),
                total.carbs().divide(n, 1, RoundingMode.HALF_UP),
                total.fat().divide(n, 1, RoundingMode.HALF_UP));
    }

    private static BigDecimal sum(List<RecipeIngredient> ingredients, Function<RecipeIngredient, BigDecimal> value) {
        return ingredients.stream().map(value).filter(Objects::nonNull).reduce(BigDecimal.ZERO, BigDecimal::add);
    }
}
