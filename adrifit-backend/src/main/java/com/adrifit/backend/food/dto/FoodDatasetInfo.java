package com.adrifit.backend.food.dto;

/** Where the food catalog comes from and under which licence it can be downloaded (ODbL). */
public record FoodDatasetInfo(String source, String sourceUrl, String license, String licenseUrl, long products, String dataDate) {}
