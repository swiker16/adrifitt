package com.adrifit.backend.food.domain;

public enum FoodSource {
    /** Reference catalog loaded by Flyway (average values from composition tables). */
    REFERENCE,
    /** Created or edited by the trainer (e.g. a specific brand from its label). */
    CUSTOM,
    /** Imported from USDA FoodData Central (generic foods, values per 100 g). */
    USDA,
    /** Imported from Open Food Facts (by barcode or search). */
    OPEN_FOOD_FACTS
}
