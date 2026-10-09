package com.adrifit.backend.landing;

import com.adrifit.backend.landing.LandingAvailabilityService.AvailabilityRequest;
import com.adrifit.backend.landing.LandingAvailabilityService.PublicAvailability;
import com.adrifit.backend.landing.LandingAvailabilityService.TrainerAvailability;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Open spots of the month on the landing: public read, set by the trainer. */
@RestController
public class LandingAvailabilityController {

    private final LandingAvailabilityService service;

    public LandingAvailabilityController(LandingAvailabilityService service) {
        this.service = service;
    }

    /** Public (no login): the landing's "quedan N" pill and the payment methods it can announce. */
    @GetMapping("/api/public/availability")
    public ResponseEntity<PublicAvailability> publicAvailability() {
        return ResponseEntity.ok(service.publicView());
    }

    @GetMapping("/api/trainer/availability")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<TrainerAvailability> trainerAvailability() {
        return ResponseEntity.ok(service.trainerView());
    }

    /** {@code {"openSpots": 4}} sets the spots left this month; {@code {"openSpots": null}} hides the count. */
    @PutMapping("/api/trainer/availability")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<TrainerAvailability> update(@Valid @RequestBody AvailabilityRequest request) {
        return ResponseEntity.ok(service.update(request));
    }
}
