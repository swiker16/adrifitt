package com.adrifit.backend.clientimport;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;

/**
 * The sheets and columns of the import template (Clientes › Importar). The template is written from
 * here and the uploaded file is read with the same keys, so the two can't drift apart. Headers are
 * matched loosely ({@link #key(String)}): case, accents, the "*" of required columns and the hint in
 * brackets don't matter, so a trainer who retypes a header still gets it read.
 */
final class ImportColumns {

    private ImportColumns() {
    }

    /**
     * @param header  as written in the template ("Fecha de nacimiento")
     * @param hint    short format hint shown in brackets in the header ("dd/mm/aaaa"), or null
     * @param help    one line for the instructions sheet and the header's comment
     * @param width   column width in characters
     */
    record Column(String header, boolean required, String hint, String help, int width) {

        String key() {
            return ImportColumns.key(header);
        }

        String title() {
            return header + (required ? " *" : "") + (hint != null ? " (" + hint + ")" : "");
        }
    }

    record SheetDef(String name, String help, List<Column> columns) {
    }

    // ── Clientes ────────────────────────────────────────────────────────────

    static final Column C_EMAIL = new Column("Email", true, null, "Identifica al cliente en todas las hojas. Recibirá aquí el enlace para activar la cuenta.", 30);
    static final Column C_FIRST_NAME = new Column("Nombre", true, null, null, 16);
    static final Column C_LAST_NAME = new Column("Apellidos", true, null, null, 22);
    static final Column C_PHONE = new Column("Teléfono", false, null, null, 15);
    static final Column C_BIRTH = new Column("Fecha de nacimiento", false, "dd/mm/aaaa", null, 16);
    static final Column C_SEX = new Column("Sexo", false, "Mujer, Hombre u Otro", null, 12);
    static final Column C_OBJECTIVE = new Column("Objetivo", false, null, "Lo que quiere conseguir (perder grasa, ganar músculo…).", 28);
    static final Column C_PLAN = new Column("Plan", true, null, "Nombre de uno de tus planes, tal cual aparece en Planes.", 22);
    static final Column C_PERIOD = new Column("Modalidad", false, "Mensual, Trimestral, Semestral o Anual", "Vacío = mensual.", 14);
    static final Column C_PRICE = new Column("Precio especial", false, "€", "Solo si paga distinto al precio del plan.", 12);
    static final Column C_PRICE_NOTE = new Column("Nota del precio", false, null, null, 20);
    static final Column C_FIRST_CHARGE = new Column("Próximo cobro", false, "dd/mm/aaaa",
            "Cuándo se le cobra la próxima cuota. Al importar no se genera ningún cobro; vacío = dentro de un periodo.", 15);
    static final Column C_ROUTINE = new Column("Rutina", false, "código", "Código de una rutina de la hoja Rutinas: se le asigna.", 14);
    static final Column C_DIET = new Column("Dieta", false, "código", "Código de una dieta de la hoja Dietas: se le asigna.", 14);
    static final Column C_DIET_START = new Column("Inicio de la dieta", false, "dd/mm/aaaa", "Vacío = el día que importas.", 15);
    static final Column C_TARGET_WEIGHT = new Column("Peso objetivo", false, "kg", null, 12);
    static final Column C_NOTES = new Column("Notas", false, null, "Notas privadas tuyas sobre el cliente (lesiones, alergias…).", 30);
    static final Column C_QUESTIONNAIRE = new Column("Cuestionario a enviar", false, null,
            "Se le envía junto con el enlace de activación. Vacío = ninguno (por ejemplo, si ya importas sus respuestas).", 22);

    static final SheetDef CLIENTS = new SheetDef("Clientes", "Una fila por cliente.", List.of(C_EMAIL, C_FIRST_NAME,
            C_LAST_NAME, C_PHONE, C_BIRTH, C_SEX, C_OBJECTIVE, C_PLAN, C_PERIOD, C_PRICE, C_PRICE_NOTE, C_FIRST_CHARGE,
            C_ROUTINE, C_DIET, C_DIET_START, C_TARGET_WEIGHT, C_NOTES, C_QUESTIONNAIRE));

    // ── Rutinas ─────────────────────────────────────────────────────────────

    static final Column R_CODE = new Column("Código", true, null, "Un código corto tuyo (R-LAURA, FULLBODY-1…) para asignarla en la hoja Clientes.", 14);
    static final Column R_NAME = new Column("Nombre de la rutina", true, null, "Basta con ponerlo en la primera fila de la rutina.", 26);
    static final Column R_DESCRIPTION = new Column("Descripción", false, null, null, 24);
    static final Column R_LEVEL = new Column("Nivel", false, "Principiante, Intermedio o Avanzado", null, 14);
    static final Column R_WEEKS = new Column("Semanas", false, null, "Duración de la rutina (1 a 52).", 10);
    static final Column R_DAY = new Column("Día", true, "1-7", "Número del día de entreno.", 7);
    static final Column R_DAY_NAME = new Column("Nombre del día", false, null, "Pierna, Torso…", 16);
    static final Column R_EXERCISE = new Column("Ejercicio", true, null,
            "Filas seguidas con el mismo ejercicio el mismo día son series del mismo ejercicio (p. ej. aproximaciones y luego series efectivas, o Top Set y luego Back Off).", 26);
    static final Column R_MUSCLE = new Column("Grupo muscular", false, null, null, 16);
    static final Column R_TYPE = new Column("Tipo", false, "Lineal, Aproximaciones, Top Set, Back Off, Rest-pause, Drop set, Superserie, Isométrica, AMRAP u Otro", "Vacío = Lineal.", 16);
    static final Column R_SETS = new Column("Series", false, null, null, 8);
    static final Column R_REPS = new Column("Reps", false, "12, 8-10 o 12/10/8", null, 11);
    static final Column R_RIR = new Column("RIR", false, "0-10", null, 7);
    static final Column R_REST = new Column("Descanso", false, "segundos", null, 11);
    static final Column R_DETAIL = new Column("Detalle", false, null,
            "Según el tipo: Top Set = peso objetivo en kg (100); Back Off = peso en kg (80) o cuánto baja (10 %); Rest-pause = mini-series (5+5+5); Drop set = % que baja el peso (20); Superserie = el segundo ejercicio; "
                    + "Isométrica = segundos aguantando; AMRAP = duración en segundos; Otro = cómo se hace.", 22);
    static final Column R_NOTES = new Column("Notas", false, null, null, 26);

    static final SheetDef ROUTINES = new SheetDef("Rutinas", "Una fila por ejercicio (o por cada tipo de serie de un ejercicio).",
            List.of(R_CODE, R_NAME, R_DESCRIPTION, R_LEVEL, R_WEEKS, R_DAY, R_DAY_NAME, R_EXERCISE, R_MUSCLE, R_TYPE, R_SETS,
                    R_REPS, R_RIR, R_REST, R_DETAIL, R_NOTES));

    // ── Dietas ──────────────────────────────────────────────────────────────

    static final Column D_CODE = new Column("Código", true, null, "Un código corto tuyo (D-LAURA, DEF-1800…) para asignarla en la hoja Clientes.", 14);
    static final Column D_NAME = new Column("Nombre de la dieta", true, null, "Basta con ponerlo en la primera fila de la dieta.", 26);
    static final Column D_OBJECTIVE = new Column("Objetivo", false, null, null, 16);
    static final Column D_DAY = new Column("Día", false, null, "Nombre del día (Día de entreno, Día de descanso…). Vacío = un único día.", 16);
    static final Column D_MEAL = new Column("Comida", true, null, "Desayuno, Comida, Cena…", 14);
    static final Column D_TIME = new Column("Hora", false, "08:00", null, 8);
    static final Column D_FOOD = new Column("Alimento", true, null, null, 26);
    static final Column D_QUANTITY = new Column("Cantidad", false, null, null, 10);
    static final Column D_UNIT = new Column("Unidad", false, "g, ml, ud…", "Vacío = g.", 9);
    static final Column D_UNIT_GRAMS = new Column("Peso por unidad", false, "g",
            "Solo con ud, pieza, rebanada…: cuánto pesa 1 (un huevo L = 58). Vacío = el de la base de alimentos si lo conoce.", 11);
    static final Column D_KCAL = new Column("Kcal", false, null, "Si dejas vacíos kcal y macros, la app los calcula con su base de alimentos.", 8);
    static final Column D_PROTEIN = new Column("Proteína", false, "g", null, 9);
    static final Column D_CARBS = new Column("Hidratos", false, "g", null, 9);
    static final Column D_FAT = new Column("Grasa", false, "g", null, 8);
    static final Column D_BRAND = new Column("Marca", false, null, null, 14);
    static final Column D_SUPERMARKET = new Column("Supermercado", false, null, null, 14);
    static final Column D_ALTERNATIVE = new Column("Alternativa", false, "Sí", "Sí = es una alternativa del alimento de la fila de arriba.", 11);
    static final Column D_NOTES = new Column("Notas", false, null, null, 24);

    static final SheetDef DIETS = new SheetDef("Dietas", "Una fila por alimento.", List.of(D_CODE, D_NAME, D_OBJECTIVE,
            D_DAY, D_MEAL, D_TIME, D_FOOD, D_QUANTITY, D_UNIT, D_UNIT_GRAMS, D_KCAL, D_PROTEIN, D_CARBS, D_FAT, D_BRAND, D_SUPERMARKET,
            D_ALTERNATIVE, D_NOTES));

    // ── Suplementos ─────────────────────────────────────────────────────────

    static final Column S_EMAIL = new Column("Email", true, null, "Email del cliente (de la hoja Clientes).", 30);
    static final Column S_NAME = new Column("Suplemento", true, null, null, 22);
    static final Column S_DOSE = new Column("Dosis", false, null, null, 14);
    static final Column S_TIMING = new Column("Momento", false, null, "Antes de entrenar, con el desayuno…", 20);
    static final Column S_TIME = new Column("Hora", false, "08:00", "Para recordárselo.", 8);
    static final Column S_NOTES = new Column("Notas", false, null, null, 26);

    static final SheetDef SUPPLEMENTS = new SheetDef("Suplementos", "Una fila por suplemento de cada cliente.",
            List.of(S_EMAIL, S_NAME, S_DOSE, S_TIMING, S_TIME, S_NOTES));

    // ── Cuestionarios ───────────────────────────────────────────────────────

    static final Column Q_EMAIL = new Column("Email", true, null, "Email del cliente (de la hoja Clientes).", 30);
    static final Column Q_SECTION = new Column("Sección", false, null, "Para agrupar las preguntas (Salud, Hábitos…).", 16);
    static final Column Q_QUESTION = new Column("Pregunta", true, null, null, 36);
    static final Column Q_ANSWER = new Column("Respuesta", true, null, null, 44);

    static final SheetDef QUESTIONNAIRES = new SheetDef("Cuestionarios",
            "Las respuestas que ya tienes de cada cliente: una fila por pregunta. Se ven en su ficha como su cuestionario inicial.",
            List.of(Q_EMAIL, Q_SECTION, Q_QUESTION, Q_ANSWER));

    static final List<SheetDef> SHEETS = List.of(CLIENTS, ROUTINES, DIETS, SUPPLEMENTS, QUESTIONNAIRES);

    /** Example rows use this domain and these code prefixes: they are skipped when reading. */
    static final String EXAMPLE_DOMAIN = "@ejemplo.com";
    static final String EXAMPLE_CODE = "EJEMPLO";

    /** "Fecha de nacimiento * (dd/mm/aaaa)" → "fecha de nacimiento". */
    static String key(String header) {
        if (header == null) {
            return "";
        }
        String s = header.replaceAll("\\(.*", "").replace("*", "");
        s = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
    }
}
