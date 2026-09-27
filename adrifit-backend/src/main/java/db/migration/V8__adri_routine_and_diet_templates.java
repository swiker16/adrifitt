package db.migration;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.Instant;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

/**
 * Adri's 5-day hypertrophy routine (days 1, 2, 3, 5, 6 — day 4 is rest) and the ON/OFF diet
 * (15.000 / 13.000 steps and rest days), loaded as templates the trainer assigns to clients.
 * Skipped when a routine/diet with the same name already exists.
 */
public class V8__adri_routine_and_diet_templates extends BaseJavaMigration {

    static final String WORKOUT_NAME = "Hipertrofia 5 días · Adri";
    static final String DIET_NAME = "Dieta ON/OFF · 15.000 y 13.000 pasos";

    private static final String LEGEND = String.join("\n",
            "↑ Concéntrica o positiva (músculo en proceso de contracción) · → Contraer · ↓ Excéntrica o negativa (músculo en estiramiento).",
            "RIR: repeticiones en recámara. 1 × 12 RIR 3 = 12 repeticiones pudiendo sacar 3 más; RIR 2, 2 más… RIR 0 = al fallo (no puedes sacar ninguna más).",
            "AP = aproximaciones · EF = series efectivas · R3 = RIR 3, R2 = RIR 2…",
            "Drop set (DS): al terminar la serie bajas la carga sin descanso y sigues. Ej. laterales 8 + 8: 8 reps con 10 kg, bajas a 8-6 kg y otras 8.",
            "FST-7: 7 series de 10 repeticiones con 15″ de descanso entre series.",
            "Día 4: descanso.");

    private long order;

    @Override
    public void migrate(Context context) throws Exception {
        Connection c = context.getConnection();
        if (!exists(c, "SELECT 1 FROM workouts WHERE name = ?", WORKOUT_NAME)) {
            createWorkout(c);
        }
        if (!exists(c, "SELECT 1 FROM diets WHERE name = ?", DIET_NAME)) {
            createDiet(c);
        }
    }

    // ── Routine ─────────────────────────────────────────────────────────────

    private void createWorkout(Connection c) throws Exception {
        long w = insert(c, "INSERT INTO workouts (name, description, objective, days_per_week, created_at) VALUES (?, ?, ?, ?, ?)",
                WORKOUT_NAME, LEGEND, "Hipertrofia", 5, Timestamp.from(Instant.now()));
        order = 0;

        String d1 = "Espalda y bíceps";
        ex(c, w, 1, d1, "Pullover con barra (apertura igual al hombro)", "1 × 12 (RIR 3)", 3, 12, null, null,
                "↑ Explosiva · contrae 2″ · ↓ negativa 4″.");
        ex(c, w, 1, d1, "Jalón en máquina convergente", "1 × 12 (RIR 1)", 4, null, null, "5+5+5 · 5+5+5 · 12 · 12",
                "2 series rest-pause 5 + 5 + 5 (15″ de recuperación entre mini-series con el mismo peso) "
                        + "+ 2 × 12 (↑ explosiva · contrae 2″ · ↓ negativa 5″).");
        ex(c, w, 1, d1, "Remo en máquina T", "1 × 12 (RIR 3)", 4, null, null, "12/10/8/6", "RIR por serie: 1, 1, 0, 0.");
        ex(c, w, 1, d1, "Remo en Smith (multipower)", "1 × 12 (RIR 3)", 3, null, null, "12/10/8",
                "1 × 12 RIR 1 · 1 × 10 al fallo · 1 × 8 al fallo.");
        ex(c, w, 1, d1, "Remo Gironda agarre supino", "1 × 12 (RIR 3)", 3, null, 0, "9-13", "Todas al fallo (RIR 0).");
        ex(c, w, 1, d1, "Curl de bíceps en Scott (en el Basic, la de placas)", "1 × 12 (RIR 3)", 4, null, null, "15/12/12",
                "RIR 1, 1, 0 · ↑ explosiva · contrae 2″ · ↓ negativa 5″. "
                        + "Última: 10 normales contrayendo arriba, descanso 10″, 12 parciales con parada de 1″ en la parcial, "
                        + "descanso 15″ y contrae en isométrico durante 30″.");
        ex(c, w, 1, d1, "Curl martillo en polea con soga", "1 × 12 (RIR 3)", 4, 12, null, null,
                "Negativa controlada. Sin subir codos ni hombros.");
        ex(c, w, 1, d1, "Encogimientos en polea", null, 3, 20, null, null, null);
        ex(c, w, 1, d1, "Elevaciones de piernas en banco con mancuerna (1-2 kg)", null, 3, 20, null, null, null);

        String d2 = "Pecho, hombro y tríceps";
        ex(c, w, 2, d2, "Aperturas en banco inclinado en polea (banco a 75º)", "2 × 12", 3, null, null, "12/10/10 + DS",
                "Drop set en la última serie · ↑ explosiva · 1″ · ↓ 5″.");
        ex(c, w, 2, d2, "Press superior en Smith", "1 × 12 (RIR 3)", 6, null, null, "10 · 3 · 8 · 3 · 6 · 8",
                "Series encadenadas: 1 × 10 (descanso 10″) · 1 × 3 (15″) · 1 × 8 (10″) · 1 × 3 (15″) · 1 × 6 (30″) · 1 × 8.");
        ex(c, w, 2, d2, "Press superior en máquina convergente (en el Basic, la de placas)", "1 × 12 (RIR 3)", 4, null, 0,
                "15/12/10/8", "Al fallo o lo más cerca. Controla el movimiento, no muevas el peso sin más: "
                        + "estira y contrae fuerte en todo el recorrido.");
        ex(c, w, 2, d2, "Press sentado en máquina de placas", "1 × 12 (RIR 3)", 4, 12, 1, null, "↑ Explosiva · 1″ · ↓ 3″.");
        ex(c, w, 2, d2, "Elevaciones laterales sentado con mancuernas", "2 × 12 (RIR 1 y RIR 3)", 5, null, 0,
                "12/10/8/8/10 + 10 DS", "Todas al fallo. Última serie con drop set de 10.");
        ex(c, w, 2, d2, "Posterior en máquina (FST-7)", "1 × 12 (RIR 3)", 7, 10, null, null,
                "FST-7: 7 × 10 con 15″ de descanso. En los descansos suelta la máquina y aprieta los posteriores "
                        + "simulando un jalón horizontal.");
        ex(c, w, 2, d2, "Tríceps unilateral en polea con agarre de muñeca", null, 3, 15, null, null,
                "Sube peso en cada serie. Negativa lenta y contrae al máximo abajo.");
        ex(c, w, 2, d2, "Press de tríceps en máquina convergente", "1 × 12 (RIR 3)", 5, null, null, "15/12/12/10/8",
                "RIR por serie: 1, 1, 0, 1, 0.");

        String d3 = "Femoral, cuádriceps y glúteo";
        ex(c, w, 3, d3, "Aductor en máquina", "2 × 15/12 (RIR 2)", 4, null, null, "12/12/10/10",
                "Descalzo o con zapatillas planas. ↑ Explosiva · 1″ · ↓ 5″. "
                        + "Al acabar, baja un 30 % la carga y aguanta en isométrico.");
        ex(c, w, 3, d3, "Prensa 45º", "20 reps (10 lentas valen)", 3, 20, null, null,
                "Pies a un palmo de separación, un poco más abajo de lo habitual. Baja hasta abajo controlando, sin negativa; "
                        + "empuja desde los talones alejando la prensa lo máximo posible. Carga: un peso con el que te cueste "
                        + "llegar a 15, pero haz 20 con micropausas si hace falta (12 reps → 10″ → 3 reps → 10″ → 3 reps… hasta 20).");
        ex(c, w, 3, d3, "Femoral tumbado", "20 reps (RIR 3)", 4, null, null, "20/20/20/10",
                "3 × 20 RIR 1 (las 5 últimas con parada abajo) + 1 × 10 al fallo con todas las reps con parada abajo.");
        ex(c, w, 3, d3, "Sentadilla hack", "1 × 12 (RIR 3)", 3, null, null, "5+5+5",
                "Pies en V. Mismo peso: 5 + 5 + 5 con 15″ entre mini-series.");
        ex(c, w, 3, d3, "Peso muerto rumano", "20 reps (RIR 3)", 3, null, 1, "12/10/8", "RIR 1 en todas.");
        ex(c, w, 3, d3, "Extensión de cuádriceps", "1 × 12 (15 RM)", 4, null, null, "10/10/10/10",
                "3 × 10 con ↑ explosiva · 5″ arriba · ↓ 2″ + 1 × 10 parciales + enteras.");
        ex(c, w, 3, d3, "Hip thrust", "1 × 10 (RIR 2)", 4, 10, 1, null, "Contrae el glúteo 2″ arriba.");
        ex(c, w, 3, d3, "Gemelo en prensa", null, 4, 20, null, null, null);

        String d5 = "Hombro, pecho y abdomen";
        ex(c, w, 5, d5, "Movilidad de hombro y rotadores", null, 2, null, null, null,
                "Calentamiento: movilidad de hombro y rotadores + un par de series de empuje de tríceps en polea.");
        ex(c, w, 5, d5, "Press de banca en Smith", "2 × 12 (RIR 3 y RIR 1)", 4, null, null, "6+6+6 · 10/8/6",
                "1 × 6 + 6 + 6 (20″ entre mini-series). Después sube carga: 3 × 10 RIR 1 / 8 RIR 1 / 6 al fallo.");
        ex(c, w, 5, d5, "Press convergente superior sentado", "1 × 12 (RIR 3)", 4, null, null, "12/12/10 · 3.3.3",
                "12 RIR 1 / 12 al fallo / 10 RIR 1 y, bajando carga, 1 × 3.3.3 al fallo.");
        ex(c, w, 5, d5, "Elevaciones frontales unilaterales en polea con muñequera", "1 × 15 (1-2 placas)", 3, 15, null, null, null);
        ex(c, w, 5, d5, "Elevaciones laterales sentado con mancuernas", "2 × 10", 5, null, 0, "18/15/12/10/8 + DS",
                "Todas al fallo; al fallar, parciales hasta el fallo de verdad. Drop set en la última.");
        ex(c, w, 5, d5, "Remo en banco inclinado con mancuerna (posterior, carga alta)", "1 × 12 (RIR 3)", 2, 12, 1, null, null);
        ex(c, w, 5, d5, "Posterior en máquina", null, 3, 15, null, null, "Aguanta la contracción 2″.");
        ex(c, w, 5, d5, "6 ways", null, 2, 10, null, null, null);
        ex(c, w, 5, d5, "Encogimientos en banco inclinado con mancuerna", null, 4, 20, null, null, null);

        String d6 = "Espalda, femoral y gemelo";
        ex(c, w, 6, d6, "Máquina bisagra de cadera", null, 3, 15, null, null, null);
        ex(c, w, 6, d6, "Peso muerto", "Varias hasta acercarte a 12", 5, null, null, "15/12/12/10/8",
                "Aproximaciones varias hasta que te vayas acercando a 12 repeticiones.");
        ex(c, w, 6, d6, "Pullover", "1 × 10 (15 RM) · 1 × 12 (RIR 1)", 4, null, 1, "10/10/10 · 5+5+5",
                "3 × 10 RIR 1 + 1 × 5 + 5 + 5 (20″ entre mini-series).");
        ex(c, w, 6, d6, "Femoral tumbado", "1 × 12 (RIR 2) · 1 × 12 (RIR 1)", 5, null, null, "15/15/12/10/10",
                "15/15/12: ↑ explosiva · 1″ · ↓ 5″. 10/10: contrae 3″ arriba y negativa de 3″.");
        ex(c, w, 6, d6, "Peso muerto rumano", "1 × 12 (15 RM)", 4, null, null, "10/8/8/6", "Pesado.");
        ex(c, w, 6, d6, "Femoral de pie", null, 3, 15, 0, null, "↑ Explosiva · 1″ · ↓ 5″.");
        ex(c, w, 6, d6, "Gemelo en prensa", null, 4, 20, null, null, null);
    }

    private void ex(Connection c, long workoutId, int day, String dayName, String name, String warmUp, int sets,
                    Integer reps, Integer rir, String approxReps, String notes) throws Exception {
        try (PreparedStatement ps = c.prepareStatement("INSERT INTO workout_exercises (workout_id, exercise_name, sets, reps, rir, "
                + "rest_seconds, notes, order_index, day_number, day_name, warm_up_sets, approx_reps) "
                + "VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)")) {
            ps.setLong(1, workoutId);
            ps.setString(2, name);
            ps.setInt(3, sets);
            setInt(ps, 4, reps);
            setInt(ps, 5, rir);
            ps.setString(6, notes);
            ps.setLong(7, order++);
            ps.setInt(8, day);
            ps.setString(9, dayName);
            ps.setString(10, warmUp);
            ps.setString(11, approxReps);
            ps.executeUpdate();
        }
    }

    // ── Diet ────────────────────────────────────────────────────────────────

    private void createDiet(Connection c) throws Exception {
        Timestamp now = Timestamp.from(Instant.now());
        long diet = insert(c, "INSERT INTO diets (name, description, objective, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                DIET_NAME,
                "Días ON de 15.000 pasos (entreno de los días 1, 2 y 6), días ON de 13.000 pasos (días 3 y 5) y días OFF "
                        + "de descanso. Cantidades en gramos salvo que se indique otra unidad. Vegetales sin cantidad: a voluntad.",
                "Rendimiento y composición corporal", true, now, now);

        // ── Días ON · 15.000 pasos ──
        long on15 = day(c, diet, 1, "Días ON · 15.000 pasos", "Días de entreno 1, 2 y 6.", 0);
        long m = meal(c, on15, "Comida 1", null, 0);
        food(c, m, "Clara de huevo", 140, "g", 0);
        food(c, m, "Huevo talla L", 1, "ud", 1);
        alt(c, food(c, m, "Copos de avena", 70, "g", 2), "Harina de avena", 70, "g");
        food(c, m, "Miel", 10, "g", 3);
        food(c, m, "Crema de cacahuete", 20, "g", 4);
        food(c, m, "Proteína whey", 20, "g", 5);
        food(c, m, "Omega 3", 2, "cáps", 6);
        m = meal(c, on15, "Comida 2", "En el trabajo", 1);
        alt(c, food(c, m, "Pechuga de pollo", 150, "g", 0), "Pechuga de pavo", 150, "g");
        food(c, m, "Arroz basmati", 80, "g", 1);
        food(c, m, "Pieza de fruta", 1, "ud", 2);
        food(c, m, "Frutos secos", 20, "g", 3);
        m = meal(c, on15, "Comida 3 · pre-entreno", null, 2);
        food(c, m, "Crema de arroz", 100, "g", 0);
        food(c, m, "Plátano", 1, "ud", 1);
        m = meal(c, on15, "Intra-entreno", null, 3);
        food(c, m, "M.A.P (EAA)", 8, "g", 0);
        food(c, m, "Ciclodextrina", 20, "g", 1);
        m = meal(c, on15, "Comida 4 · post-entreno", null, 4);
        alt(c, food(c, m, "Pechuga de pollo", 130, "g", 0), "Pechuga de pavo", 130, "g");
        food(c, m, "Arroz basmati", 110, "g", 1);
        food(c, m, "Omega 3", 2, "cáps", 2);
        vegetables(c, m, 3);
        food(c, m, "AOVE", 3, "g", 4);

        // ── Días ON · 13.000 pasos ──
        long on13 = day(c, diet, 2, "Días ON · 13.000 pasos", "Días de entreno 3 y 5.", 1);
        m = meal(c, on13, "Comida 1", null, 0);
        food(c, m, "Clara de huevo", 120, "g", 0);
        alt(c, food(c, m, "Copos de avena", 115, "g", 1), "Harina de avena", 115, "g");
        food(c, m, "Miel", 20, "g", 2);
        food(c, m, "Proteína whey", 10, "g", 3);
        food(c, m, "Omega 3", 1, "cáps", 4);
        m = meal(c, on13, "Comida 2", "En el trabajo", 1);
        alt(c, food(c, m, "Pechuga de pollo", 120, "g", 0), "Pechuga de pavo", 120, "g");
        food(c, m, "Arroz basmati", 120, "g", 1);
        food(c, m, "Pieza de fruta", 1, "ud", 2);
        food(c, m, "Frutos secos", 15, "g", 3);
        m = meal(c, on13, "Comida 3 · pre-entreno", null, 2);
        food(c, m, "Proteína whey", 20, "g", 0);
        food(c, m, "Crema de arroz", 120, "g", 1);
        food(c, m, "Miel", 20, "g", 2);
        food(c, m, "Plátano", 1, "ud", 3);
        m = meal(c, on13, "Intra-entreno", null, 3);
        food(c, m, "M.A.P (EAA)", 5, "g", 0);
        food(c, m, "Ciclodextrina", 20, "g", 1);
        m = meal(c, on13, "Comida 4 · post-entreno", null, 4);
        food(c, m, "Carne roja (-8 % grasa)", 110, "g", 0);
        food(c, m, "Arroz basmati", 140, "g", 1);
        food(c, m, "Omega 3", 1, "cáps", 2);
        vegetables(c, m, 3);
        food(c, m, "AOVE", 3, "g", 4);

        // ── Días OFF · descanso ──
        long off = day(c, diet, 3, "Días OFF · descanso", "Días sin entreno.", 2);
        m = meal(c, off, "Comida 1", null, 0);
        food(c, m, "Huevo talla L", 2, "ud", 0);
        food(c, m, "Fiambre de pavo (+90 % carne)", 100, "g", 1);
        food(c, m, "Queso havarti light", 25, "g", 2);
        food(c, m, "Pan blanco", 60, "g", 3);
        food(c, m, "Omega 3", 1, "cáps", 4);
        m = meal(c, off, "Comida 2", null, 1);
        food(c, m, "Proteína whey", 40, "g", 0);
        food(c, m, "Bebida vegetal sin azúcar", 250, "ml", 1);
        food(c, m, "Cereales de maíz sin azúcar", 50, "g", 2);
        food(c, m, "Nueces", 20, "g", 3);
        m = meal(c, off, "Comida 3", null, 2);
        food(c, m, "Pechuga de pollo", 200, "g", 0);
        food(c, m, "Pasta", 70, "g", 1);
        vegetables(c, m, 2);
        food(c, m, "AOVE", 8, "g", 3);
        food(c, m, "Pieza de fruta de temporada", 1, "ud", 4);
        m = meal(c, off, "Comida 4", null, 3);
        long fish = food(c, m, "Salmón", 200, "g", 0);
        alt(c, fish, "Sardinas", 200, "g");
        alt(c, fish, "Trucha", 200, "g");
        alt(c, fish, "Boquerones", 200, "g");
        food(c, m, "Patata", 200, "g", 1);
        vegetables(c, m, 2);
        food(c, m, "Piña natural", 100, "g", 3);
    }

    private long day(Connection c, long dietId, int number, String name, String notes, int order) throws Exception {
        return insert(c, "INSERT INTO diet_days (diet_id, name, day_number, notes, order_index) VALUES (?, ?, ?, ?, ?)",
                dietId, name, number, notes, order);
    }

    private long meal(Connection c, long dayId, String name, String notes, int order) throws Exception {
        return insert(c, "INSERT INTO diet_meals (diet_day_id, name, time, notes, order_index) VALUES (?, ?, NULL, ?, ?)",
                dayId, name, notes, order);
    }

    private long food(Connection c, long mealId, String name, double quantity, String unit, int order) throws Exception {
        return insert(c, "INSERT INTO diet_foods (diet_meal_id, food_name, quantity, unit, order_index) VALUES (?, ?, ?, ?, ?)",
                mealId, name, BigDecimal.valueOf(quantity), unit, order);
    }

    private void vegetables(Connection c, long mealId, int order) throws Exception {
        insert(c, "INSERT INTO diet_foods (diet_meal_id, food_name, quantity, unit, notes, order_index) VALUES (?, ?, NULL, NULL, ?, ?)",
                mealId, "Vegetales", "A voluntad", order);
    }

    private int altOrder;

    private void alt(Connection c, long foodId, String name, double quantity, String unit) throws Exception {
        insert(c, "INSERT INTO diet_alternatives (diet_food_id, alternative_name, quantity, unit, order_index) VALUES (?, ?, ?, ?, ?)",
                foodId, name, BigDecimal.valueOf(quantity), unit, altOrder++);
    }

    // ── JDBC helpers ────────────────────────────────────────────────────────

    private static boolean exists(Connection c, String sql, String param) throws Exception {
        try (PreparedStatement ps = c.prepareStatement(sql)) {
            ps.setString(1, param);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    /** Runs an INSERT and returns the generated id (PostgreSQL and H2). */
    private static long insert(Connection c, String sql, Object... params) throws Exception {
        try (PreparedStatement ps = c.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)) {
            for (int i = 0; i < params.length; i++) {
                Object p = params[i];
                if (p == null) {
                    ps.setNull(i + 1, Types.VARCHAR);
                } else {
                    ps.setObject(i + 1, p);
                }
            }
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                keys.next();
                return keys.getLong(1);
            }
        }
    }

    private static void setInt(PreparedStatement ps, int index, Integer value) throws Exception {
        if (value == null) {
            ps.setNull(index, Types.INTEGER);
        } else {
            ps.setInt(index, value);
        }
    }
}
