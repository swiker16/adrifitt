package com.adrifit.backend.food.controller;

import com.adrifit.backend.food.dto.FoodDatasetInfo;
import com.adrifit.backend.food.dto.FoodDatasetSample;
import com.adrifit.backend.food.service.FoodDataset;
import java.time.Duration;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Public (no login): the food catalog derived from Open Food Facts, offered for download under the
 * ODbL as that licence requires, and where it comes from (page /datos-alimentos).
 */
@RestController
@RequestMapping("/api/public/foods")
public class PublicFoodDataController {

    private final FoodDataset dataset;

    public PublicFoodDataController(FoodDataset dataset) {
        this.dataset = dataset;
    }

    @GetMapping("/dataset")
    public ResponseEntity<byte[]> dataset() {
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("application/zip"))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(FoodDataset.FILE_NAME).build().toString())
                .header("X-License", FoodDataset.LICENSE_ID)
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePublic())
                .body(dataset.zip());
    }

    /** Source, licence, date, products, size of the zip and the chains where most products were seen. */
    @GetMapping("/dataset/info")
    public ResponseEntity<FoodDatasetInfo> info() {
        return ResponseEntity.ok(dataset.info());
    }

    /** A few real rows of the file, as written in its CSV (preview on /datos-alimentos); limit 1-8. */
    @GetMapping("/sample")
    public ResponseEntity<FoodDatasetSample> sample(@RequestParam(defaultValue = "" + FoodDataset.SAMPLE_DEFAULT) int limit) {
        return ResponseEntity.ok(dataset.sample(limit));
    }
}
