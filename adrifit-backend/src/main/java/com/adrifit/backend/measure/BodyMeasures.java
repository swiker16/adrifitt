package com.adrifit.backend.measure;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Body circumferences (cm) asked in the Premium initial questionnaire and in every check-in of plans
 * with measurements. Women and men measure different zones (as in the trainer's questionnaires).
 */
public final class BodyMeasures {

    /** One measurement: stable key (stored), label and how to take it. */
    public record Measure(String key, String label, String howTo) {
    }

    public static final List<Measure> WOMEN = List.of(
            new Measure("pecho", "Pecho (circunferencia)", null),
            new Measure("cintura", "Cintura", null),
            new Measure("brazo", "Brazo", null),
            new Measure("muslo_d", "Muslo (D)", null),
            new Measure("muslo_i", "Muslo (I)", null),
            new Measure("gluteo", "Glúteo", null),
            new Measure("gemelo_d", "Gemelo (D)", null),
            new Measure("gemelo_i", "Gemelo (I)", null));

    public static final List<Measure> MEN = List.of(
            new Measure("cuello", "Cuello", "Justo por debajo de la nuez."),
            new Measure("hombros", "Hombros", "Circunferencia máxima alrededor de los deltoides."),
            new Measure("pecho", "Pecho / Tórax", "A la altura de los pezones, relajado y tras una espiración normal."),
            new Measure("brazo_relajado", "Brazo relajado", "Punto medio entre hombro y codo."),
            new Measure("brazo_contraido", "Brazo contraído", "Bíceps en máxima contracción."),
            new Measure("antebrazo", "Antebrazo", "Zona de mayor circunferencia."),
            new Measure("cintura", "Cintura", "A la altura del ombligo (la medida más importante para salud y seguimiento)."),
            new Measure("abdomen", "Abdomen", "Punto de máxima protrusión abdominal (si difiere del ombligo)."),
            new Measure("cadera", "Cadera / Glúteos", "Zona de mayor circunferencia glútea."),
            new Measure("muslo_proximal", "Muslo proximal", "Justo debajo del pliegue glúteo."),
            new Measure("muslo_medio", "Muslo medio", "Mitad exacta entre cadera y rodilla."),
            new Measure("pantorrilla", "Pantorrilla", "Zona de mayor circunferencia."));

    public static final String INSTRUCTIONS = "Toma las medidas por la mañana, en ayunas y relajado/a. Anota el valor en centímetros.";

    private BodyMeasures() {
    }

    /** Zones for a client: the women's list for MUJER, the men's list otherwise. */
    public static List<Measure> forSex(String sex) {
        return "MUJER".equalsIgnoreCase(sex) ? WOMEN : MEN;
    }

    /** Label of any known key (both lists). */
    public static String label(String key) {
        return LABELS.getOrDefault(key, key);
    }

    private static final Map<String, String> LABELS = java.util.stream.Stream.concat(MEN.stream(), WOMEN.stream())
            .collect(Collectors.toMap(Measure::key, Measure::label, (a, b) -> a));

    public static Map<String, Measure> byKey(List<Measure> list) {
        return list.stream().collect(Collectors.toMap(Measure::key, Function.identity()));
    }
}
