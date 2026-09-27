package com.adrifit.backend.food.controller;

import com.adrifit.backend.food.dto.FoodResponse;
import com.adrifit.backend.food.service.UsdaFoodDataClient;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Food search for the diet form. It only forwards the query to USDA FoodData Central (the API key
 * stays on the server) and returns its answer; nothing is stored.
 */
@RestController
@RequestMapping("/api/foods")
@PreAuthorize("hasRole('TRAINER')")
public class FoodController {

    private final UsdaFoodDataClient usda;

    public FoodController(UsdaFoodDataClient usda) {
        this.usda = usda;
    }

    @GetMapping("/search")
    public ResponseEntity<List<FoodResponse>> search(@RequestParam String q,
                                                     @RequestParam(defaultValue = "10") int limit) {
        String query = q.trim();
        if (query.length() < 2) {
            return ResponseEntity.ok(List.of());
        }
        return ResponseEntity.ok(usda.search(query, Math.max(1, Math.min(limit, 25))));
    }
}
