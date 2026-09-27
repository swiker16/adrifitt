package com.adrifit.backend.food.controller;

import com.adrifit.backend.food.dto.FoodRequest;
import com.adrifit.backend.food.dto.FoodResponse;
import com.adrifit.backend.food.dto.ImportFoodRequest;
import com.adrifit.backend.food.dto.MacroCalcRequest;
import com.adrifit.backend.food.dto.MacroCalcResponse;
import com.adrifit.backend.food.service.FoodService;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Food catalog with macros per 100 g, used to build diets. */
@RestController
@RequestMapping("/api/foods")
@PreAuthorize("hasRole('TRAINER')")
public class FoodController {

    private final FoodService foodService;

    public FoodController(FoodService foodService) {
        this.foodService = foodService;
    }

    @GetMapping
    public ResponseEntity<List<FoodResponse>> search(@RequestParam(required = false) String q,
                                                     @RequestParam(defaultValue = "20") int limit) {
        return ResponseEntity.ok(foodService.search(q, limit));
    }

    @GetMapping("/{id}")
    public ResponseEntity<FoodResponse> findById(@PathVariable Long id) {
        return ResponseEntity.ok(foodService.findById(id));
    }

    /**
     * Search in an external database: {@code provider=USDA} (FoodData Central, generic foods, names in
     * English) or {@code OPEN_FOOD_FACTS} (supermarket products with their label).
     */
    @GetMapping("/external")
    public ResponseEntity<List<FoodResponse>> searchExternal(@RequestParam String q,
                                                             @RequestParam(defaultValue = "USDA") ImportFoodRequest.Provider provider,
                                                             @RequestParam(defaultValue = "15") int limit) {
        return ResponseEntity.ok(foodService.searchExternal(provider, q, limit));
    }

    /** Adds an external food (USDA fdcId or Open Food Facts barcode) to the catalog. */
    @PostMapping("/import")
    public ResponseEntity<FoodResponse> importExternal(@Valid @RequestBody ImportFoodRequest request) {
        return ResponseEntity.ok(foodService.importExternal(request));
    }

    /** Macros for a list of foods and quantities (by catalog id or by name). */
    @PostMapping("/calculate")
    public ResponseEntity<MacroCalcResponse> calculate(@Valid @RequestBody MacroCalcRequest request) {
        return ResponseEntity.ok(foodService.calculate(request));
    }

    @PostMapping
    public ResponseEntity<FoodResponse> create(@Valid @RequestBody FoodRequest request) {
        FoodResponse created = foodService.create(request);
        return ResponseEntity.created(URI.create("/api/foods/" + created.id())).body(created);
    }

    @PutMapping("/{id}")
    public ResponseEntity<FoodResponse> update(@PathVariable Long id, @Valid @RequestBody FoodRequest request) {
        return ResponseEntity.ok(foodService.update(id, request));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        foodService.delete(id);
        return ResponseEntity.noContent().build();
    }
}
