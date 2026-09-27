package db.migration;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.sql.Timestamp;
import java.text.Normalizer;
import java.time.Instant;
import java.util.Locale;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

/**
 * V9 · Food catalog used to calculate diet macros.
 *
 * <p>Values per 100 g (per 100 ml for drinks) of edible portion, raw unless the name says
 * otherwise. They are average reference values from food composition tables (BEDCA / USDA)
 * and typical Spanish labels, with carbohydrates as "available" carbs (fibre not included),
 * like EU labels. {@code unit_grams} is the weight of one unit ("ud", "cáps") so quantities in
 * units can be converted.
 *
 * <p>The names of the foods in Adri's diet (V8) are included as they are written there, so
 * that diet gets its macros calculated with one click.
 */
public class V9__food_catalog extends BaseJavaMigration {

    private static final String CARNE = "Carnes";
    private static final String PESCADO = "Pescados y marisco";
    private static final String HUEVO = "Huevos";
    private static final String LACTEO = "Lácteos";
    private static final String CEREAL = "Cereales y tubérculos";
    private static final String LEGUMBRE = "Legumbres";
    private static final String FRUTA = "Frutas";
    private static final String VERDURA = "Verduras";
    private static final String GRASA = "Grasas y frutos secos";
    private static final String SUPLE = "Suplementos";
    private static final String OTRO = "Otros";

    /** name, category, kcal, protein, carbs, fat, fibre (-1 = unknown), unit grams (0 = none). */
    private static final Object[][] FOODS = {
            // ── Carnes ──
            {"Pechuga de pollo", CARNE, 110, 23.0, 0.0, 1.5, 0, 0},
            {"Pechuga de pavo", CARNE, 105, 24.0, 0.0, 1.0, 0, 0},
            {"Muslo de pollo sin piel", CARNE, 120, 19.7, 0.0, 4.5, 0, 0},
            {"Carne roja (-8 % grasa)", CARNE, 152, 20.5, 0.0, 7.8, 0, 0},
            {"Ternera magra", CARNE, 131, 21.0, 0.0, 5.0, 0, 0},
            {"Carne picada de ternera (5 % grasa)", CARNE, 137, 21.0, 0.0, 5.5, 0, 0},
            {"Solomillo de ternera", CARNE, 140, 21.0, 0.0, 6.0, 0, 0},
            {"Lomo de cerdo", CARNE, 155, 21.0, 0.0, 8.0, 0, 0},
            {"Solomillo de cerdo", CARNE, 120, 21.0, 0.0, 4.0, 0, 0},
            {"Conejo", CARNE, 135, 21.0, 0.0, 5.5, 0, 0},
            {"Jamón serrano", CARNE, 240, 31.0, 0.0, 13.0, 0, 0},
            {"Jamón cocido extra", CARNE, 110, 19.0, 1.5, 3.0, 0, 0},
            {"Fiambre de pavo (+90 % carne)", CARNE, 105, 20.0, 2.0, 2.0, 0, 0},
            {"Cecina", CARNE, 250, 39.0, 0.5, 10.0, 0, 0},
            // ── Pescados y marisco ──
            {"Salmón", PESCADO, 208, 20.0, 0.0, 13.4, 0, 0},
            {"Salmón ahumado", PESCADO, 180, 22.0, 0.0, 10.0, 0, 0},
            {"Sardinas", PESCADO, 169, 20.6, 0.0, 9.6, 0, 0},
            {"Trucha", PESCADO, 141, 20.0, 0.0, 6.6, 0, 0},
            {"Boquerones", PESCADO, 131, 20.3, 0.0, 4.8, 0, 0},
            {"Merluza", PESCADO, 71, 15.5, 0.0, 1.0, 0, 0},
            {"Bacalao fresco", PESCADO, 74, 17.7, 0.0, 0.4, 0, 0},
            {"Atún fresco", PESCADO, 130, 23.0, 0.0, 4.5, 0, 0},
            {"Atún al natural (lata, escurrido)", PESCADO, 110, 25.0, 0.0, 1.0, 0, 0},
            {"Atún en aceite de oliva (escurrido)", PESCADO, 190, 26.0, 0.0, 9.5, 0, 0},
            {"Dorada", PESCADO, 100, 19.0, 0.0, 2.5, 0, 0},
            {"Lubina", PESCADO, 97, 18.4, 0.0, 2.5, 0, 0},
            {"Emperador", PESCADO, 120, 20.0, 0.0, 4.5, 0, 0},
            {"Gambas y langostinos", PESCADO, 85, 19.0, 0.0, 1.0, 0, 0},
            {"Calamar y sepia", PESCADO, 80, 16.0, 1.0, 1.0, 0, 0},
            {"Mejillones", PESCADO, 86, 12.0, 3.7, 2.2, 0, 0},
            // ── Huevos ──
            {"Huevo talla L", HUEVO, 143, 12.6, 0.7, 9.5, 0, 60},
            {"Huevo talla M", HUEVO, 143, 12.6, 0.7, 9.5, 0, 52},
            {"Clara de huevo", HUEVO, 52, 10.9, 0.7, 0.2, 0, 33},
            // ── Lácteos ──
            {"Leche entera", LACTEO, 63, 3.1, 4.7, 3.6, 0, 0},
            {"Leche semidesnatada", LACTEO, 46, 3.2, 4.7, 1.6, 0, 0},
            {"Leche desnatada", LACTEO, 34, 3.3, 4.8, 0.2, 0, 0},
            {"Kéfir", LACTEO, 60, 3.4, 4.0, 3.3, 0, 0},
            {"Yogur natural", LACTEO, 60, 3.8, 4.5, 3.0, 0, 125},
            {"Yogur natural desnatado", LACTEO, 41, 4.3, 5.5, 0.1, 0, 125},
            {"Yogur griego natural", LACTEO, 125, 6.0, 4.0, 9.5, 0, 125},
            {"Yogur griego 0 %", LACTEO, 54, 10.0, 3.0, 0.0, 0, 125},
            {"Skyr natural", LACTEO, 63, 11.0, 4.0, 0.2, 0, 150},
            {"Queso fresco batido 0 %", LACTEO, 46, 8.0, 3.5, 0.2, 0, 0},
            {"Queso fresco tipo Burgos", LACTEO, 180, 12.0, 3.0, 13.0, 0, 0},
            {"Queso cottage", LACTEO, 98, 11.0, 3.4, 4.3, 0, 0},
            {"Requesón", LACTEO, 110, 11.0, 3.5, 5.5, 0, 0},
            {"Queso havarti light", LACTEO, 270, 28.0, 0.5, 17.0, 0, 0},
            {"Queso curado", LACTEO, 400, 26.0, 1.0, 33.0, 0, 0},
            {"Mozzarella", LACTEO, 250, 18.0, 1.5, 19.0, 0, 0},
            {"Mozzarella light", LACTEO, 165, 21.0, 1.5, 8.5, 0, 0},
            // ── Cereales y tubérculos ──
            {"Arroz basmati", CEREAL, 350, 8.0, 77.0, 0.9, 1.3, 0},
            {"Arroz blanco", CEREAL, 354, 7.0, 79.0, 0.6, 1.0, 0},
            {"Arroz integral", CEREAL, 350, 7.5, 74.0, 2.5, 3.5, 0},
            {"Arroz blanco cocido", CEREAL, 130, 2.7, 28.0, 0.3, 0.4, 0},
            {"Crema de arroz", CEREAL, 360, 7.0, 80.0, 0.8, 1.0, 0},
            {"Copos de avena", CEREAL, 372, 13.5, 58.7, 7.0, 10.0, 0},
            {"Harina de avena", CEREAL, 375, 13.0, 60.0, 7.0, 9.0, 0},
            {"Pasta", CEREAL, 355, 12.5, 71.0, 1.5, 3.0, 0},
            {"Pasta integral", CEREAL, 350, 13.0, 64.0, 2.5, 8.0, 0},
            {"Quinoa", CEREAL, 368, 14.0, 64.0, 6.0, 7.0, 0},
            {"Cuscús", CEREAL, 360, 12.8, 72.0, 1.1, 5.0, 0},
            {"Pan blanco", CEREAL, 261, 8.5, 51.5, 1.6, 3.5, 0},
            {"Pan integral", CEREAL, 245, 10.0, 42.0, 3.5, 7.0, 0},
            {"Pan de molde", CEREAL, 265, 8.0, 48.0, 4.0, 3.0, 25},
            {"Tortitas de arroz", CEREAL, 385, 8.0, 81.0, 3.0, 3.0, 8},
            {"Tortilla de trigo (wrap)", CEREAL, 300, 8.5, 50.0, 7.5, 3.0, 40},
            {"Cereales de maíz sin azúcar", CEREAL, 375, 7.5, 84.0, 0.9, 3.0, 0},
            {"Harina de trigo", CEREAL, 340, 10.0, 72.0, 1.2, 3.0, 0},
            {"Patata", CEREAL, 77, 2.0, 17.0, 0.1, 2.0, 0},
            {"Patata cocida", CEREAL, 86, 1.9, 19.0, 0.1, 1.8, 0},
            {"Boniato", CEREAL, 86, 1.6, 20.0, 0.1, 3.0, 0},
            // ── Legumbres ──
            {"Garbanzos cocidos", LEGUMBRE, 130, 7.0, 16.0, 2.5, 5.0, 0},
            {"Lentejas cocidas", LEGUMBRE, 116, 9.0, 16.0, 0.4, 4.0, 0},
            {"Alubias cocidas", LEGUMBRE, 110, 7.5, 15.0, 0.5, 6.0, 0},
            {"Garbanzos secos", LEGUMBRE, 364, 19.0, 49.0, 6.0, 15.0, 0},
            {"Lentejas secas", LEGUMBRE, 350, 24.0, 49.0, 1.5, 11.0, 0},
            {"Alubias secas", LEGUMBRE, 333, 21.0, 45.0, 1.5, 16.0, 0},
            {"Edamame", LEGUMBRE, 121, 12.0, 9.0, 5.0, 5.0, 0},
            {"Tofu firme", LEGUMBRE, 145, 15.0, 2.0, 8.7, 2.0, 0},
            {"Hummus", LEGUMBRE, 250, 7.0, 14.0, 18.0, 6.0, 0},
            // ── Frutas ──
            {"Plátano", FRUTA, 90, 1.1, 20.0, 0.3, 2.6, 120},
            {"Manzana", FRUTA, 52, 0.3, 12.0, 0.2, 2.4, 170},
            {"Naranja", FRUTA, 47, 0.9, 9.0, 0.1, 2.2, 160},
            {"Mandarina", FRUTA, 53, 0.8, 12.0, 0.3, 1.8, 70},
            {"Pera", FRUTA, 57, 0.4, 13.0, 0.1, 3.1, 160},
            {"Kiwi", FRUTA, 61, 1.1, 12.0, 0.5, 3.0, 75},
            {"Melocotón", FRUTA, 39, 0.9, 9.0, 0.3, 1.5, 150},
            {"Fresas", FRUTA, 32, 0.7, 6.0, 0.3, 2.0, 0},
            {"Arándanos", FRUTA, 57, 0.7, 12.0, 0.3, 2.4, 0},
            {"Mango", FRUTA, 60, 0.8, 14.0, 0.4, 1.6, 0},
            {"Uva", FRUTA, 69, 0.7, 16.0, 0.2, 0.9, 0},
            {"Sandía", FRUTA, 30, 0.6, 7.0, 0.2, 0.4, 0},
            {"Melón", FRUTA, 34, 0.8, 8.0, 0.2, 0.9, 0},
            {"Piña natural", FRUTA, 50, 0.5, 11.5, 0.1, 1.4, 0},
            {"Dátiles", FRUTA, 280, 2.5, 66.0, 0.4, 8.0, 8},
            {"Pieza de fruta", FRUTA, 50, 0.6, 11.5, 0.2, 2.0, 150},
            {"Pieza de fruta de temporada", FRUTA, 50, 0.6, 11.5, 0.2, 2.0, 150},
            // ── Verduras ──
            {"Vegetales", VERDURA, 25, 1.5, 4.0, 0.2, 2.5, 0},
            {"Brócoli", VERDURA, 34, 2.8, 4.0, 0.4, 2.6, 0},
            {"Espinacas", VERDURA, 23, 2.9, 1.4, 0.4, 2.2, 0},
            {"Lechuga", VERDURA, 15, 1.4, 1.5, 0.2, 1.3, 0},
            {"Tomate", VERDURA, 18, 0.9, 3.5, 0.2, 1.2, 0},
            {"Pepino", VERDURA, 15, 0.7, 3.0, 0.1, 0.5, 0},
            {"Calabacín", VERDURA, 17, 1.2, 2.5, 0.3, 1.0, 0},
            {"Pimiento rojo", VERDURA, 31, 1.0, 6.0, 0.3, 2.1, 0},
            {"Cebolla", VERDURA, 40, 1.1, 8.0, 0.1, 1.7, 0},
            {"Zanahoria", VERDURA, 41, 0.9, 8.0, 0.2, 2.8, 0},
            {"Champiñones", VERDURA, 22, 3.1, 0.5, 0.3, 1.0, 0},
            {"Espárragos verdes", VERDURA, 20, 2.2, 2.0, 0.1, 2.1, 0},
            {"Judías verdes", VERDURA, 31, 1.8, 4.5, 0.2, 2.7, 0},
            {"Coliflor", VERDURA, 25, 1.9, 3.0, 0.3, 2.0, 0},
            {"Berenjena", VERDURA, 25, 1.0, 4.5, 0.2, 3.0, 0},
            // ── Grasas y frutos secos ──
            {"AOVE", GRASA, 899, 0.0, 0.0, 99.9, 0, 0},
            {"Aceite de oliva virgen extra", GRASA, 899, 0.0, 0.0, 99.9, 0, 0},
            {"Aceite de coco", GRASA, 900, 0.0, 0.0, 100.0, 0, 0},
            {"Mantequilla", GRASA, 740, 0.7, 0.6, 82.0, 0, 0},
            {"Aguacate", GRASA, 160, 2.0, 1.8, 15.0, 6.7, 0},
            {"Aceitunas", GRASA, 145, 1.0, 1.0, 15.0, 3.3, 0},
            {"Frutos secos", GRASA, 610, 20.0, 12.0, 53.0, 8.0, 0},
            {"Nueces", GRASA, 685, 15.0, 3.3, 68.0, 6.7, 0},
            {"Almendras", GRASA, 610, 21.0, 7.0, 52.0, 12.0, 0},
            {"Anacardos", GRASA, 580, 18.0, 27.0, 44.0, 3.3, 0},
            {"Pistachos", GRASA, 580, 20.0, 17.0, 46.0, 10.0, 0},
            {"Avellanas", GRASA, 650, 15.0, 7.0, 61.0, 10.0, 0},
            {"Crema de cacahuete", GRASA, 600, 25.0, 12.0, 50.0, 6.0, 0},
            {"Semillas de chía", GRASA, 490, 17.0, 8.0, 31.0, 34.0, 0},
            {"Chocolate negro 85 %", GRASA, 590, 11.0, 19.0, 49.0, 12.0, 0},
            // ── Suplementos ──
            {"Proteína whey", SUPLE, 390, 78.0, 7.0, 6.0, 0, 0},
            {"Proteína whey isolate", SUPLE, 370, 88.0, 2.0, 1.0, 0, 0},
            {"Caseína", SUPLE, 360, 80.0, 6.0, 1.5, 0, 0},
            {"Ciclodextrina", SUPLE, 380, 0.0, 95.0, 0.0, 0, 0},
            {"M.A.P (EAA)", SUPLE, 400, 100.0, 0.0, 0.0, 0, 1},
            {"Omega 3", SUPLE, 900, 0.0, 0.0, 100.0, 0, 1},
            {"Creatina", SUPLE, 0, 0.0, 0.0, 0.0, 0, 0},
            // ── Otros ──
            {"Bebida vegetal sin azúcar", OTRO, 33, 3.0, 0.5, 1.8, 0.5, 0},
            {"Bebida de soja sin azúcar", OTRO, 33, 3.0, 0.5, 1.8, 0.5, 0},
            {"Bebida de almendra sin azúcar", OTRO, 13, 0.5, 0.3, 1.1, 0.3, 0},
            {"Miel", OTRO, 304, 0.3, 82.0, 0.0, 0, 0},
            {"Azúcar", OTRO, 400, 0.0, 100.0, 0.0, 0, 0},
            {"Mermelada sin azúcar añadido", OTRO, 150, 0.5, 36.0, 0.1, 1.0, 0},
            {"Cacao puro en polvo", OTRO, 360, 24.0, 14.0, 11.0, 30.0, 0},
    };

    @Override
    public void migrate(Context context) throws Exception {
        Connection c = context.getConnection();
        try (Statement st = c.createStatement()) {
            st.execute("""
                    CREATE TABLE IF NOT EXISTS foods (
                        id           BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                        name         VARCHAR(200) NOT NULL,
                        search_name  VARCHAR(200) NOT NULL,
                        brand        VARCHAR(120),
                        category     VARCHAR(60),
                        kcal         NUMERIC(7, 2) NOT NULL,
                        protein      NUMERIC(6, 2) NOT NULL,
                        carbs        NUMERIC(6, 2) NOT NULL,
                        fat          NUMERIC(6, 2) NOT NULL,
                        fiber        NUMERIC(6, 2),
                        unit_grams   NUMERIC(7, 2),
                        barcode      VARCHAR(32),
                        -- Id in the external database it was imported from (USDA fdcId, Open Food Facts barcode)
                        external_id  VARCHAR(40),
                        source       VARCHAR(20) NOT NULL,
                        created_at   TIMESTAMP WITH TIME ZONE NOT NULL,
                        updated_at   TIMESTAMP WITH TIME ZONE NOT NULL,
                        CONSTRAINT ck_foods_source CHECK (source IN ('REFERENCE', 'CUSTOM', 'USDA', 'OPEN_FOOD_FACTS'))
                    )""");
            st.execute("CREATE INDEX IF NOT EXISTS idx_foods_search_name ON foods (search_name)");
            st.execute("CREATE UNIQUE INDEX IF NOT EXISTS ux_foods_barcode ON foods (barcode)");
            st.execute("CREATE UNIQUE INDEX IF NOT EXISTS ux_foods_external ON foods (source, external_id)");
        }

        Timestamp now = Timestamp.from(Instant.now());
        try (PreparedStatement ps = c.prepareStatement("""
                INSERT INTO foods (name, search_name, category, kcal, protein, carbs, fat, fiber, unit_grams,
                                   source, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'REFERENCE', ?, ?)""")) {
            for (Object[] f : FOODS) {
                ps.setString(1, (String) f[0]);
                ps.setString(2, normalize((String) f[0]));
                ps.setString(3, (String) f[1]);
                ps.setBigDecimal(4, dec(f[2]));
                ps.setBigDecimal(5, dec(f[3]));
                ps.setBigDecimal(6, dec(f[4]));
                ps.setBigDecimal(7, dec(f[5]));
                BigDecimal fiber = dec(f[6]);
                ps.setBigDecimal(8, fiber.signum() > 0 ? fiber : null);
                BigDecimal unit = dec(f[7]);
                ps.setBigDecimal(9, unit.signum() > 0 ? unit : null);
                ps.setTimestamp(10, now);
                ps.setTimestamp(11, now);
                ps.addBatch();
            }
            ps.executeBatch();
        }
    }

    private static BigDecimal dec(Object n) {
        return new BigDecimal(n.toString());
    }

    /** Same rule as FoodNames.normalize: lower case, no accents, single spaces. */
    private static String normalize(String s) {
        String n = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return n.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
    }
}
