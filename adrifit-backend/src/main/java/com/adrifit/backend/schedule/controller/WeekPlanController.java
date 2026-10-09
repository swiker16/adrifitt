package com.adrifit.backend.schedule.controller;

import com.adrifit.backend.schedule.domain.ClientWeekDay.Kind;
import com.adrifit.backend.schedule.dto.WeekPlanDtos.SaveWeekRequest;
import com.adrifit.backend.schedule.dto.WeekPlanDtos.WeekPlanResponse;
import com.adrifit.backend.schedule.service.WeekPlanService;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** "Mi semana": which day of the routine and of the diet the client does on each weekday. */
@RestController
public class WeekPlanController {

    private final WeekPlanService service;

    public WeekPlanController(WeekPlanService service) {
        this.service = service;
    }

    @GetMapping("/api/client/week-plan")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<WeekPlanResponse> mine() {
        return ResponseEntity.ok(service.myPlan());
    }

    /** {@code kind}: rutina or dieta. */
    @PutMapping("/api/client/week-plan/{kind}")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<WeekPlanResponse> save(@PathVariable String kind, @Valid @RequestBody SaveWeekRequest request) {
        return ResponseEntity.ok(service.saveMine(kindOf(kind), request));
    }

    @GetMapping("/api/clients/{clientId}/week-plan")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<WeekPlanResponse> ofClient(@PathVariable Long clientId) {
        return ResponseEntity.ok(service.planFor(clientId));
    }

    private static Kind kindOf(String kind) {
        return switch (kind) {
            case "rutina" -> Kind.WORKOUT;
            case "dieta" -> Kind.DIET;
            default -> throw new com.adrifit.backend.common.exception.ResourceNotFoundException("No existe esa semana");
        };
    }
}
