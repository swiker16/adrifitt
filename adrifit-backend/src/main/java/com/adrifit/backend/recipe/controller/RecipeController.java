package com.adrifit.backend.recipe.controller;

import com.adrifit.backend.food.service.FoodMacroService;
import com.adrifit.backend.recipe.domain.Recipe;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeRequest;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeResponse;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeSaveResponse;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeSummaryResponse;
import com.adrifit.backend.recipe.service.RecipeService;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
public class RecipeController {

    private final RecipeService service;
    private final FoodMacroService foodMacros;

    public RecipeController(RecipeService service, FoodMacroService foodMacros) {
        this.service = service;
        this.foodMacros = foodMacros;
    }

    // ── Trainer: the recipe book ───────────────────────────────────────────

    @GetMapping("/api/trainer/recipes")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<List<RecipeSummaryResponse>> findAll() {
        return ResponseEntity.ok(service.findAll());
    }

    @GetMapping("/api/trainer/recipes/{id}")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<RecipeResponse> findById(@PathVariable Long id) {
        return ResponseEntity.ok(service.findById(id));
    }

    /** Ingredients written by hand get their macros from the food catalog (looked up before the transaction). */
    @PostMapping("/api/trainer/recipes")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<RecipeSaveResponse> create(@Valid @RequestBody RecipeRequest request) {
        var matches = foodMacros.resolve(RecipeService.namesWithoutMacros(request));
        RecipeSaveResponse saved = service.create(request, matches, foodMacros);
        return ResponseEntity.created(URI.create("/api/trainer/recipes/" + saved.recipe().id())).body(saved);
    }

    @PutMapping("/api/trainer/recipes/{id}")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<RecipeSaveResponse> update(@PathVariable Long id, @Valid @RequestBody RecipeRequest request) {
        var matches = foodMacros.resolve(RecipeService.namesWithoutMacros(request));
        return ResponseEntity.ok(service.update(id, request, matches, foodMacros));
    }

    @DeleteMapping("/api/trainer/recipes/{id}")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping(value = "/api/trainer/recipes/{id}/photo", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<RecipeResponse> uploadPhoto(@PathVariable Long id, @RequestParam("file") MultipartFile file) {
        return ResponseEntity.ok(service.uploadPhoto(id, file));
    }

    @DeleteMapping("/api/trainer/recipes/{id}/photo")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<RecipeResponse> deletePhoto(@PathVariable Long id) {
        return ResponseEntity.ok(service.deletePhoto(id));
    }

    // ── Shared: the photo (the client, only for recipes of its active diet) ──

    @GetMapping("/api/recipes/{id}/photo")
    @PreAuthorize("hasAnyRole('TRAINER','CLIENT')")
    public ResponseEntity<InputStreamResource> photo(@PathVariable Long id) {
        Recipe recipe = service.getViewable(id);
        // The URL carries the photo's version (?v=): a new photo gets a new URL, so it may be kept for a day.
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(recipe.getPhotoContentType()))
                .header(HttpHeaders.CACHE_CONTROL, "private, max-age=86400")
                .body(new InputStreamResource(service.openPhoto(recipe)));
    }
}
