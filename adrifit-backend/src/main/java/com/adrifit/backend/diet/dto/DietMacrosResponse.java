package com.adrifit.backend.diet.dto;

import java.util.List;

/**
 * Result of filling a diet's macros from Open Food Facts: how many foods have them and which ones could not
 * be calculated (with the reason, e.g. "Vegetales (sin cantidad)").
 */
public record DietMacrosResponse(DietResponse diet, int calculated, int total, List<String> missing) {}
