package com.adrifit.backend.food.controller;

import com.adrifit.backend.food.dto.FoodMacrosRequest;
import com.adrifit.backend.food.dto.FoodMacrosResponse;
import com.adrifit.backend.food.dto.FoodResponse;
import com.adrifit.backend.food.dto.SupermarketResponse;
import com.adrifit.backend.food.service.FoodCatalog;
import com.adrifit.backend.food.service.FoodMacroService;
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
 * Food data for the diet editor, from the local food catalog (Open Food Facts data, nothing is asked outside)
 * and the trainer's own foods (library › Alimentos).
 */
@RestController
@RequestMapping("/api/foods")
@PreAuthorize("hasRole('TRAINER')")
public class FoodController {

    private final FoodCatalog catalog;
    private final FoodMacroService macros;

    public FoodController(FoodCatalog catalog, FoodMacroService macros) {
        this.catalog = catalog;
        this.macros = macros;
    }

    /** Type-ahead: products for what is written (2+ characters), optionally only from one supermarket chain. */
    @GetMapping("/search")
    public ResponseEntity<List<FoodResponse>> search(@RequestParam(defaultValue = "") String q,
                                                     @RequestParam(required = false) String supermarket,
                                                     @RequestParam(defaultValue = "" + FoodCatalog.DEFAULT_LIMIT) int limit) {
        return ResponseEntity.ok(catalog.search(q, supermarket, limit));
    }

    /** Supermarket chains of the catalog and of the trainer's own foods, for the search filter. */
    @GetMapping("/supermarkets")
    public ResponseEntity<List<SupermarketResponse>> supermarkets() {
        return ResponseEntity.ok(catalog.supermarketsWithOwn());
    }

    /** Macros from the food catalog for diet foods (name + quantity + unit). */
    @PostMapping("/macros")
    public ResponseEntity<FoodMacrosResponse> macros(@Valid @RequestBody FoodMacrosRequest request) {
        Map<String, FoodMacroService.Match> found = macros.resolve(
                request.items().stream().map(FoodMacrosRequest.Item::foodName).toList());
        List<FoodMacrosResponse.Item> items = new ArrayList<>();
        int ok = 0;
        for (int i = 0; i < request.items().size(); i++) {
            FoodMacrosRequest.Item it = request.items().get(i);
            FoodMacroService.Match match = it.foodName() == null ? null : found.get(it.foodName().trim());
            FoodMacroService.Result r = macros.calculate(match, it.quantity(), it.unit(), it.unitGrams());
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
