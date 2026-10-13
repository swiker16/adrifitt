package com.adrifit.backend.food.controller;

import com.adrifit.backend.food.dto.TrainerFoodDtos.TrainerFoodRequest;
import com.adrifit.backend.food.dto.TrainerFoodDtos.TrainerFoodResponse;
import com.adrifit.backend.food.service.TrainerFoodService;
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
import org.springframework.web.bind.annotation.RestController;

/** Library › Alimentos: the trainer's own foods, for products that are not in the Open Food Facts catalog. */
@RestController
@RequestMapping("/api/trainer/foods")
@PreAuthorize("hasRole('TRAINER')")
public class TrainerFoodController {

    private final TrainerFoodService service;

    public TrainerFoodController(TrainerFoodService service) {
        this.service = service;
    }

    @GetMapping
    public ResponseEntity<List<TrainerFoodResponse>> findAll() {
        return ResponseEntity.ok(service.findAll());
    }

    @PostMapping
    public ResponseEntity<TrainerFoodResponse> create(@Valid @RequestBody TrainerFoodRequest request) {
        TrainerFoodResponse saved = service.create(request);
        return ResponseEntity.created(URI.create("/api/trainer/foods/" + saved.id())).body(saved);
    }

    @PutMapping("/{id}")
    public ResponseEntity<TrainerFoodResponse> update(@PathVariable Long id, @Valid @RequestBody TrainerFoodRequest request) {
        return ResponseEntity.ok(service.update(id, request));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }
}
