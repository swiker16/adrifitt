package com.adrifit.backend.food.controller;

import com.adrifit.backend.food.dto.FoodMacrosRequest;
import com.adrifit.backend.food.dto.FoodMacrosResponse;
import com.adrifit.backend.food.dto.FoodResponse;
import com.adrifit.backend.food.service.FoodMacroService;
import com.adrifit.backend.food.service.OpenFoodFactsClient;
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

/** Food data for the diet form, always from Open Food Facts. Nothing is stored. */
@RestController
@RequestMapping("/api/foods")
@PreAuthorize("hasRole('TRAINER')")
public class FoodController {

    private final OpenFoodFactsClient off;
    private final FoodMacroService macros;

    public FoodController(OpenFoodFactsClient off, FoodMacroService macros) {
        this.off = off;
        this.macros = macros;
    }

    /** Products for a text, to pick one by hand (explicit search, never while typing). */
    @GetMapping("/search")
    public ResponseEntity<List<FoodResponse>> search(@RequestParam String q,
                                                     @RequestParam(defaultValue = "10") int limit) {
        String query = q.trim();
        if (query.length() < 2) {
            return ResponseEntity.ok(List.of());
        }
        int n = Math.max(1, Math.min(limit, 25));
        return ResponseEntity.ok(off.search(query, n * 2).stream().limit(n).toList());
    }

    /** Macros from Open Food Facts for diet foods (name + quantity + unit). */
    @PostMapping("/macros")
    public ResponseEntity<FoodMacrosResponse> macros(@Valid @RequestBody FoodMacrosRequest request) {
        Map<String, FoodMacroService.Match> found = macros.resolve(
                request.items().stream().map(FoodMacrosRequest.Item::foodName).toList());
        List<FoodMacrosResponse.Item> items = new ArrayList<>();
        int ok = 0;
        for (int i = 0; i < request.items().size(); i++) {
            FoodMacrosRequest.Item it = request.items().get(i);
            FoodMacroService.Match match = it.foodName() == null ? null : found.get(it.foodName().trim());
            FoodMacroService.Result r = macros.calculate(match, it.quantity(), it.unit());
            if (r.status() == FoodMacroService.Status.OK) {
                ok++;
            }
            items.add(new FoodMacrosResponse.Item(i, r.status().name(),
                    match == null ? null : match.food(), match == null ? null : match.unitGrams(),
                    r.macros() == null ? null : r.macros().calories(), r.macros() == null ? null : r.macros().protein(),
                    r.macros() == null ? null : r.macros().carbs(), r.macros() == null ? null : r.macros().fat()));
        }
        return ResponseEntity.ok(new FoodMacrosResponse(items, ok));
    }
}
