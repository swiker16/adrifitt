package com.adrifit.backend.food.controller;

import com.adrifit.backend.food.dto.FoodResponse;
import com.adrifit.backend.food.dto.UsdaMacrosRequest;
import com.adrifit.backend.food.dto.UsdaMacrosResponse;
import com.adrifit.backend.food.service.UsdaFoodDataClient;
import com.adrifit.backend.food.service.UsdaMacroService;
import jakarta.validation.Valid;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Food data for the diet form, always from USDA FoodData Central (the API key stays on the server).
 * Nothing is stored.
 */
@RestController
@RequestMapping("/api/foods")
@PreAuthorize("hasRole('TRAINER')")
public class FoodController {

    private final UsdaFoodDataClient usda;
    private final UsdaMacroService macros;

    public FoodController(UsdaFoodDataClient usda, UsdaMacroService macros) {
        this.usda = usda;
        this.macros = macros;
    }

    /** Free search (English), for picking a food by hand. */
    @GetMapping("/search")
    public ResponseEntity<List<FoodResponse>> search(@RequestParam String q,
                                                     @RequestParam(defaultValue = "10") int limit) {
        String query = q.trim();
        if (query.length() < 2) {
            return ResponseEntity.ok(List.of());
        }
        return ResponseEntity.ok(usda.search(query, Math.max(1, Math.min(limit, 25))));
    }

    /** Macros from USDA for diet foods written in Spanish (name + quantity + unit). */
    @PostMapping("/macros")
    public ResponseEntity<UsdaMacrosResponse> macros(@Valid @RequestBody UsdaMacrosRequest request) {
        Map<String, UsdaMacroService.Match> found = macros.resolve(
                request.items().stream().map(UsdaMacrosRequest.Item::foodName).toList());
        List<UsdaMacrosResponse.Item> items = new ArrayList<>();
        int ok = 0;
        for (int i = 0; i < request.items().size(); i++) {
            UsdaMacrosRequest.Item it = request.items().get(i);
            UsdaMacroService.Match match = it.foodName() == null ? null : found.get(it.foodName().trim());
            UsdaMacroService.Result r = macros.calculate(match, it.quantity(), it.unit());
            if (r.status() == UsdaMacroService.Status.OK) {
                ok++;
            }
            items.add(new UsdaMacrosResponse.Item(i, r.status().name(),
                    match == null ? null : match.food(), match == null ? null : match.unitGrams(),
                    r.macros() == null ? null : r.macros().calories(), r.macros() == null ? null : r.macros().protein(),
                    r.macros() == null ? null : r.macros().carbs(), r.macros() == null ? null : r.macros().fat()));
        }
        return ResponseEntity.ok(new UsdaMacrosResponse(items, ok));
    }
}
