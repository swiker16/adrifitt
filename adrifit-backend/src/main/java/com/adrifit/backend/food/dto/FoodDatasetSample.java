package com.adrifit.backend.food.dto;

import java.util.List;

/**
 * A few real rows of the downloadable food file, written exactly as in its CSV (decimal comma, "si" in
 * {@code revisar}), to show what the file looks like.
 *
 * @param columns the CSV header
 * @param rows    one list of cells per product, in the order of {@code columns}
 */
public record FoodDatasetSample(List<String> columns, List<List<String>> rows) {}
