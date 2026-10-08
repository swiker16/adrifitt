package com.adrifit.backend.diet.dto;

import java.util.List;

/**
 * Result of filling a diet's macros from the food catalog: how many foods and alternatives have them and
 * which ones could not be calculated (with the reason, e.g. "Vegetales (sin cantidad)").
 */
public record DietMacrosResponse(DietResponse diet, int calculated, int total, List<String> missing) {}
