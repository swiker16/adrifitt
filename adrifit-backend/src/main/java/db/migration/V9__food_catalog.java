package db.migration;

import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

/**
 * V9 · Intentionally empty. It used to create a local food catalog; the diet form now asks USDA
 * FoodData Central directly and nothing is stored. Kept so databases where it already ran still
 * validate; V10 removes the table there.
 */
public class V9__food_catalog extends BaseJavaMigration {

    @Override
    public void migrate(Context context) {
        // no-op
    }
}
