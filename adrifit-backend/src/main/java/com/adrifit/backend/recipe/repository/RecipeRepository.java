package com.adrifit.backend.recipe.repository;

import com.adrifit.backend.recipe.domain.Recipe;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RecipeRepository extends JpaRepository<Recipe, Long> {

    List<Recipe> findAllByOrderByNameAsc();

    /** [recipe id, number of diets that suggest it in some meal], one row per recipe used. */
    @Query("SELECT r.recipe.id, COUNT(DISTINCT d.diet.id) FROM DietMealRecipe r JOIN r.dietMeal m JOIN m.dietDay d "
            + "GROUP BY r.recipe.id")
    List<Object[]> dietCounts();

    /** The recipe is suggested in the active diet of that client (the client may see it). */
    @Query("SELECT COUNT(r) > 0 FROM DietMealRecipe r JOIN r.dietMeal m JOIN m.dietDay d, ClientDiet cd "
            + "WHERE r.recipe.id = :recipeId AND cd.diet = d.diet AND cd.client.id = :clientId AND cd.active = TRUE")
    boolean inActiveDietOf(@Param("recipeId") Long recipeId, @Param("clientId") Long clientId);
}
