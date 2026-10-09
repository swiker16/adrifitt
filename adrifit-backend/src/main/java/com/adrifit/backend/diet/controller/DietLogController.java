package com.adrifit.backend.diet.controller;

import com.adrifit.backend.diet.dto.DietLogDtos.DietLogDayResponse;
import com.adrifit.backend.diet.dto.DietLogDtos.DietLogResponse;
import com.adrifit.backend.diet.dto.DietLogDtos.UpdateDietLogRequest;
import com.adrifit.backend.diet.service.DietLogService;
import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.List;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** The client's diet day by day: meals done and foods swapped ("Mi dieta"), and its adherence for the trainer. */
@RestController
public class DietLogController {

    private final DietLogService dietLogService;

    public DietLogController(DietLogService dietLogService) {
        this.dietLogService = dietLogService;
    }

    @GetMapping("/api/client/diet/log")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<DietLogResponse> myLog(
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return ResponseEntity.ok(dietLogService.myLog(date));
    }

    @PutMapping("/api/client/diet/log")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<DietLogResponse> updateMyLog(@Valid @RequestBody UpdateDietLogRequest request) {
        return ResponseEntity.ok(dietLogService.updateMyLog(request));
    }

    @GetMapping("/api/clients/{clientId}/diets/log")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<List<DietLogDayResponse>> forClient(
            @PathVariable Long clientId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ResponseEntity.ok(dietLogService.forClient(clientId, from, to));
    }
}
