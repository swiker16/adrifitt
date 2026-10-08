package db.migration;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Which food catalog file V17 loads for each value of FOODS_CSV. */
class V17FoodProductsTest {

    @Test
    void placeholder_defaultsToTheShippedFile_unlessSet() {
        assertThat(V17__food_products.placeholder(null)).isEqualTo("classpath:foods/alimentos_espana.csv.gz");
        assertThat(V17__food_products.placeholder(Map.of())).isEqualTo("classpath:foods/alimentos_espana.csv.gz");
        // An empty FOODS_CSV= in an env file must not leave the catalog empty.
        assertThat(V17__food_products.placeholder(Map.of("foodsCsv", "  "))).isEqualTo("classpath:foods/alimentos_espana.csv.gz");
        assertThat(V17__food_products.placeholder(Map.of("foodscsv", " file:/srv/x.csv.gz "))).isEqualTo("file:/srv/x.csv.gz");
        Map<String, String> other = new HashMap<>(Map.of("FOODSCSV", "none"));
        other.put("somethingElse", "x");
        assertThat(V17__food_products.placeholder(other)).isEqualTo("none");
    }
}
