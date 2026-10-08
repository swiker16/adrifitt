package com.adrifit.backend.food.controller;

import com.adrifit.backend.food.dto.FoodDatasetInfo;
import com.adrifit.backend.food.service.FoodDataset;
import java.time.Duration;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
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
                .contentType(MediaType.parseMediaType("application/gzip"))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(FoodDataset.FILE_NAME).build().toString())
                .header("X-License", FoodDataset.LICENSE_ID)
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePublic())
                .body(dataset.gzip());
    }

    @GetMapping("/dataset/info")
    public ResponseEntity<FoodDatasetInfo> info() {
        return ResponseEntity.ok(dataset.info());
    }
}
