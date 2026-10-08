package com.adrifit.backend.food.catalog;

import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/**
 * Loads the food catalog at startup when the table has no Open Food Facts rows. V17 imports it the
 * first time; this covers the later cases without touching Flyway's history: a newer extract (delete
 * the OFF rows, set FOODS_CSV, restart) or a server first started with FOODS_CSV=none.
 */
@Component
@Order(0)
public class FoodCatalogLoader implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(FoodCatalogLoader.class);
    static final String DEFAULT_CSV = "classpath:foods/alimentos_espana.csv.gz";

    private final DataSource dataSource;
    private final String location;

    public FoodCatalogLoader(DataSource dataSource,
                             @Value("${spring.flyway.placeholders.foodsCsv:}") String location) {
        this.dataSource = dataSource;
        this.location = location == null || location.isBlank() ? DEFAULT_CSV : location.strip();
    }

    @Override
    public void run(ApplicationArguments args) {
        try (var c = dataSource.getConnection()) {
            boolean autoCommit = c.getAutoCommit();
            c.setAutoCommit(false);
            try {
                // importInto skips when the OFF rows are already there (the usual case), so this is cheap.
                FoodCsvImporter.importInto(c, location);
                c.commit();
            } catch (Exception e) {
                c.rollback();
                throw e;
            } finally {
                c.setAutoCommit(autoCommit);
            }
        } catch (Exception e) {
            // Never block the startup: the diet editor still works with manual macros.
            log.error("Food catalog: could not be loaded from {}", location, e);
        }
    }
}
