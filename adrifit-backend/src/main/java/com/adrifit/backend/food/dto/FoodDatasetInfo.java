package com.adrifit.backend.food.dto;

import java.util.List;

/**
 * Where the food catalog comes from and under which licence it can be downloaded (ODbL), for the public
 * page /datos-alimentos.
 *
 * @param sizeBytes       size of the zip offered for download
 * @param topSupermarkets chains where most products were seen, most first (only a hint: may be out of date)
 */
public record FoodDatasetInfo(String source, String sourceUrl, String license, String licenseUrl, long products,
                              String dataDate, long sizeBytes, List<SupermarketResponse> topSupermarkets) {}
