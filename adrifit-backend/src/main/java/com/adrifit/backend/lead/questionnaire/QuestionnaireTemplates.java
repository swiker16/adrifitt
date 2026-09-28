package com.adrifit.backend.lead.questionnaire;

import com.adrifit.backend.measure.BodyMeasures;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;

/**
 * The trainer's initial questionnaires, one per plan level and sex (as in his PDFs):
 * <ul>
 *   <li>{@code BASICO} — "Cuestionario inicial (T.A)", plans without body measurements.</li>
 *   <li>{@code PREMIUM_MUJER} — Coaching Premium for women: measurements, hormonal cycle, symptoms…</li>
 *   <li>{@code PREMIUM_HOMBRE} — Coaching Premium for men: body circumferences, blood tests, habits…</li>
 * </ul>
 * Personal data (birth date, weight, height, sex), the plan chosen and the health-data consent are
 * common fields of every questionnaire; the rest are these questions, answered as free text or 1–10.
 */
public final class QuestionnaireTemplates {

    public enum Type { TEXT, TEXTAREA, SCALE }

    /**
     * @param health   the answer may describe a health issue (flags the request and goes to the client notes)
     * @param goal     the answer is the client's objective
     */
    public record Question(String id, String label, String hint, Type type, boolean health, boolean goal) {
    }

    public record Section(String title, String hint, List<Question> questions) {
    }

    /**
     * @param sex          fixed sex of the template (null = the client says it)
     * @param measurements body circumferences asked (empty = none)
     * @param photos       asks for front/side/back photos
     */
    public record Template(String id, String title, String subtitle, String sex, List<Section> sections,
                           List<BodyMeasures.Measure> measurements, String measurementsHint, boolean photos,
                           String photosHint, String closing) {
    }

    public static final String BASICO = "BASICO";
    public static final String PREMIUM_MUJER = "PREMIUM_MUJER";
    public static final String PREMIUM_HOMBRE = "PREMIUM_HOMBRE";

    private QuestionnaireTemplates() {
    }

    public static List<Template> all() {
        return List.of(basico(), premiumMujer(), premiumHombre());
    }

    public static Optional<Template> byId(String id) {
        return all().stream().filter(t -> t.id().equals(id)).findFirst();
    }

    /** The questionnaire that fits a plan (with or without measurements) and the client's sex. */
    public static String choose(boolean planWithMeasurements, String sex) {
        if (!planWithMeasurements) {
            return BASICO;
        }
        return "MUJER".equalsIgnoreCase(sex) ? PREMIUM_MUJER : PREMIUM_HOMBRE;
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private static Question text(String id, String label) {
        return new Question(id, label, null, Type.TEXT, false, false);
    }

    private static Question text(String id, String label, String hint) {
        return new Question(id, label, hint, Type.TEXT, false, false);
    }

    private static Question area(String id, String label) {
        return new Question(id, label, null, Type.TEXTAREA, false, false);
    }

    private static Question area(String id, String label, String hint) {
        return new Question(id, label, hint, Type.TEXTAREA, false, false);
    }

    private static Question health(String id, String label) {
        return new Question(id, label, null, Type.TEXTAREA, true, false);
    }

    private static Question health(String id, String label, String hint) {
        return new Question(id, label, hint, Type.TEXTAREA, true, false);
    }

    private static Question goal(String id, String label) {
        return new Question(id, label, null, Type.TEXT, false, true);
    }

    private static Question scale(String id, String label) {
        return new Question(id, label, null, Type.SCALE, false, false);
    }

    private static Section section(String title, Question... questions) {
        return new Section(title, null, Arrays.asList(questions));
    }

    private static Section section(String title, String hint, Question... questions) {
        return new Section(title, hint, Arrays.asList(questions));
    }

    private static final String NO_LO_QUE_ME_MANDES = "Por favor, especifica — no respondas simplemente «lo que me mandes».";
    private static final String FOTOS = "Fotos de perfil, de frente y de espalda, de cuerpo entero (incluyendo piernas).";

    // ── Básico: "Cuestionario inicial (T.A)" ────────────────────────────────

    private static Template basico() {
        return new Template(BASICO, "Cuestionario inicial", "Tu punto de partida: salud, hábitos y entrenamiento", null, List.of(
                section("Salud",
                        text("presion_arterial", "Presión arterial"),
                        health("alergias", "Intolerancias o alergias"),
                        health("enfermedades", "Enfermedades u otras patologías, y si estás tomando algún medicamento",
                                "En caso de mujeres, cita también si sigues algún tratamiento anticonceptivo."),
                        text("analitica", "¿Dispones de una analítica reciente? De no ser así, ¿podrías realizarte una?")),
                section("Nutrición y objetivos",
                        area("plan_actual", "Plan alimenticio actual", "Si ya tienes un plan de alimentación distribuido, cuéntamelo o pégalo aquí."),
                        goal("objetivo", "¿Cuál es tu objetivo?"),
                        text("saltos_dieta", "¿Ves necesario hacer saltos de dieta? Si la respuesta es sí, ¿por qué?")),
                section("Suplementación",
                        area("suplementos", "¿Estás utilizando algún suplemento?",
                                "Si es así, dime el qué y cómo lo estás utilizando. Si no, ¿estarías dispuesto/a a utilizarlo?")),
                section("Trabajo y estilo de vida",
                        scale("trabajo_fisico", "En una escala del 1 al 10, ¿cuánto de físico es tu trabajo?"),
                        text("sueno", "Horas de sueño, ¿dificultad para conciliarlo?"),
                        text("alcohol_tabaco", "Alcohol / tabaco"),
                        text("cafeina_sensible", "¿Eres sensible a la cafeína?"),
                        text("cafeina_creatina", "¿Te sientan bien la cafeína y la creatina en cuanto a digestiones? ¿pH en rango?"),
                        text("fisio", "¿Con qué frecuencia acudes al fisio / osteópata?"),
                        health("lesiones", "¿Tienes algún historial de lesiones?"),
                        text("sangre", "¿Has donado sangre / te han hecho extracciones de sangre? ¿Cuántas veces? ¿Detox con sueroterapia I.V.?")),
                section("Entrenamiento",
                        area("entrenamiento_actual", "Tu plan de entrenamiento actual",
                                "Días que entrenas, si haces cardio (tipo y duración), si sigues alguna rutina y cómo la haces: sistemas de entrenamiento, técnicas…"),
                        area("horarios", "Horarios de comidas / trabajo / nº de comidas con las que te gustaría estar"),
                        text("tiempo_gimnasio", "Tiempo del que dispones para entrenar y hora aproximada a la que vas al gimnasio"),
                        text("dias_entreno", "Días que puedes entrenar")),
                section("Alimentos",
                        area("alimentos_no", "Alimentos que no te gusten o que te sienten mal en cuanto a digestiones", NO_LO_QUE_ME_MANDES))),
                List.of(), null, true, FOTOS, "¡Gracias! Ya tenemos la primera piedra quitada. ¡A por ello!");
    }

    // ── Premium mujer ───────────────────────────────────────────────────────

    private static Template premiumMujer() {
        return new Template(PREMIUM_MUJER, "Cuestionario inicial · Coaching Premium",
                "Valoración inicial de salud, hábitos, ciclo hormonal y composición corporal", "MUJER", List.of(
                section("Constantes y salud general",
                        text("presion_arterial", "Presión arterial"),
                        health("alergias", "Intolerancias o alergias"),
                        text("analitica", "¿Dispones de una analítica reciente? De no ser así, ¿podrías realizarte una?")),
                section("Nutrición y objetivos",
                        area("plan_actual", "Plan alimenticio actual", "Si ya tienes un plan de alimentación distribuido, cuéntamelo o pégalo aquí."),
                        goal("objetivo", "¿Cuál es tu objetivo? ¿Objetivo competitivo?"),
                        text("frecuencia_saltos", "¿Con qué frecuencia haces saltos de dieta?"),
                        text("bascula", "¿Problemas con los números de la báscula? ¿Miras mucho el peso? ¿Con qué frecuencia?")),
                section("Salud y antecedentes médicos",
                        health("enfermedades", "Enfermedades u otras patologías, y si estás tomando algún medicamento",
                                "Cita también si sigues algún tratamiento anticonceptivo."),
                        text("anticonceptivos", "¿Cuántos años llevas usando anticonceptivos (si aplica) y de qué tipo has probado a lo largo de tu vida?"),
                        health("alteracion_hormonal", "¿Te han diagnosticado SOP, endometriosis, hipotiroidismo/hipertiroidismo u otra alteración hormonal?"),
                        text("menopausia", "¿Diagnóstico de perimenopausia o menopausia confirmado por ginecólogo? ¿Hace cuánto?"),
                        text("ths", "¿Tomas o has tomado terapia hormonal sustitutiva (THS)?"),
                        text("osteoporosis_familia", "Antecedentes familiares de osteoporosis")),
                section("Ciclo menstrual",
                        text("periodo_regulado", "¿Tienes el periodo regulado? ¿Viene 2 veces al mes?"),
                        scale("dolor_colicos", "Del 1 al 10, ¿cuánto de dolorosos son los cólicos?"),
                        text("dias_sangrado", "¿Cuántos días de sangrado y manchado?"),
                        text("ultimas_reglas", "Fecha de tus 3 últimas reglas (cita los días de sangrado)")),
                section("Síntomas", "Valora del 1 al 10 según intensidad y frecuencia semanal aproximada.",
                        scale("insomnio", "Insomnio"),
                        scale("palpitaciones", "Palpitaciones"),
                        scale("sofocos", "Sofocos"),
                        scale("memoria", "Problemas de memoria"),
                        scale("despertares", "Despertares nocturnos"),
                        scale("ronquidos", "¿Presentas ronquidos mientras duermes?"),
                        scale("ansiedad", "Sensación repentina de ansiedad")),
                section("Otros síntomas",
                        text("masa_muscular", "¿Descenso de masa muscular?"),
                        health("dolor_articular", "¿Dolor articular o de huesos? En caso afirmativo, ¿dónde y desde cuándo?"),
                        text("inflamacion", "¿Inflamación después de comer?"),
                        text("digestivo", "¿Hinchazón abdominal, estreñimiento o tránsito irregular?"),
                        text("sequedad", "¿Sequedad vaginal?"),
                        text("incontinencia", "¿Incontinencia urinaria?"),
                        text("libido", "¿Reducción de libido?")),
                section("Relación con la alimentación",
                        health("tca", "¿Antecedentes de trastornos de la conducta alimentaria o restricciones extremas en el pasado?"),
                        text("relacion_comida", "¿Cómo describirías tu relación actual con la comida (ansiedad, culpa, restricción-atracón)?"),
                        text("agua", "Ingesta de agua diaria aproximada"),
                        text("saltos_dieta", "¿Ves necesario hacer un salto de dieta? Si la respuesta es sí, ¿por qué?")),
                section("Piel, cabello y marcadores hormonales",
                        text("cabello", "¿Caída de cabello o cambios en su textura?"),
                        text("piel", "¿Piel más seca de lo habitual, uñas quebradizas?"),
                        text("humor", "¿Cambios de humor marcados asociados al ciclo o últimamente en general?")),
                section("Suplementación y ayudas ergogénicas",
                        area("suplementos", "¿Estás utilizando algún suplemento?",
                                "Si es así, dime el qué y cómo lo estás utilizando. Si no, ¿estarías dispuesta a utilizarlo?"),
                        text("antibiotico", "¿Has tomado antibiótico recientemente?"),
                        text("ayudas_exogenas", "¿Has hecho uso de ayudas exógenas? Si es así, ¿cuáles? (PCT incluidos)"),
                        text("sangre", "¿Has donado sangre / te han hecho extracciones de sangre? ¿Cuántas veces? ¿Detox con sueroterapia I.V.?")),
                section("Trabajo y estilo de vida",
                        scale("trabajo_fisico", "En una escala del 1 al 10, ¿cuánto de físico es tu trabajo?"),
                        text("sueno", "Horas de sueño, ¿dificultad para conciliarlo?"),
                        text("cafeina_sensible", "¿Eres sensible a la cafeína?"),
                        text("alcohol_tabaco", "¿Consumes alcohol, tabaco o drogas?"),
                        text("cafeina_creatina", "¿Te sientan bien la cafeína y la creatina en cuanto a digestiones?"),
                        text("fisio", "¿Con qué frecuencia acudes al fisioterapeuta / osteópata?"),
                        health("lesiones", "¿Tienes algún historial de lesiones?")),
                section("Entrenamiento y actividad física",
                        area("entrenamiento_actual", "Tu plan de entrenamiento actual",
                                "Días que entrenas, si haces cardio (tipo y duración), si sigues alguna rutina y cómo la haces: sistemas de entrenamiento, técnicas…"),
                        area("horarios", "Horarios de comidas / trabajo / número de comidas con las que te gustaría estar"),
                        text("tiempo_gimnasio", "Tiempo del que dispones para entrenar y hora aproximada a la que vas al gimnasio",
                                "¿Podrías hacer alguna comida en el trabajo?"),
                        text("dias_entreno", "Días que puedes entrenar")),
                section("Alimentos",
                        area("alimentos_no", "Alimentos que no te gusten o que te sienten mal en cuanto a digestiones", NO_LO_QUE_ME_MANDES))),
                BodyMeasures.WOMEN, "Toma las medidas por la mañana, en ayunas y relajada. Anota el valor en centímetros.",
                true, FOTOS,
                "Gracias por confiar en mí, ya tenemos la primera piedra quitada, nos quedan unas cuantas… así que ¡a por ello, CAMPEONA!");
    }

    // ── Premium hombre ──────────────────────────────────────────────────────

    private static Template premiumHombre() {
        return new Template(PREMIUM_HOMBRE, "Cuestionario inicial · Coaching Premium",
                "Valoración inicial de salud, hábitos y composición corporal", "HOMBRE", List.of(
                section("Constantes y analíticas",
                        area("presion_arterial", "Presión arterial y pulsaciones",
                                "Haz 2 tomas seguidas (en ayunas y por la noche). Evita medirla justo después de comer."),
                        area("glucosa", "Glucosa",
                                "En ayunas tras beber 350 ml de agua; haz otra toma tras tomar 50 g de glucosa líquida (espera 50 min tras la glucosa)."),
                        text("analitica", "¿Dispones de una analítica reciente? De no ser así, ¿podrías realizarte una?")),
                section("Salud y antecedentes médicos",
                        health("alergias", "Intolerancias o alergias"),
                        health("digestivo", "Historial digestivo reciente (SIBO, Helicobacter…)"),
                        health("enfermedades", "Enfermedades u otras patologías, y si estás tomando algún medicamento"),
                        health("antecedentes", "¿Antecedentes personales o familiares de enfermedades cardiovasculares, metabólicas o autoinmunes?"),
                        health("cirugias", "¿Has sufrido cirugías mayores o traumatismos que aún afecten a tu movilidad?"),
                        text("migranas", "¿Padeces migrañas o dolores de cabeza recurrentes?"),
                        text("apnea", "¿Presentas apnea del sueño, ronquidos frecuentes o te despiertas cansado?"),
                        text("libido", "¿Has notado algún cambio en tu libido o función sexual?"),
                        text("erecciones", "¿Presentas erecciones matutinas con frecuencia?"),
                        text("diureticos", "En los últimos 2 años, ¿has hecho uso de diuréticos?"),
                        text("sangre", "¿Has donado sangre / te han hecho extracciones de sangre? ¿Cuántas veces? ¿Detox con sueroterapia I.V.?"),
                        text("bajones", "¿Notas bajones de energía después de comer?")),
                section("Hábitos de vida",
                        text("alcohol_tabaco", "Consumo de tabaco, alcohol o drogas"),
                        text("postura_dia", "¿Pasas la mayor parte del día sentado, de pie o caminando?"),
                        text("pasos", "¿Cuántos pasos das aproximadamente al día?"),
                        text("sueno", "Horas de sueño y dificultad para conciliarlo"),
                        text("cafeina_sensible", "¿Eres sensible a la cafeína?"),
                        text("cafeina_creatina", "¿Te sientan bien la cafeína y la creatina en cuanto a digestiones?"),
                        text("cafeina_dia", "Cantidad de cafeína que tomas al día"),
                        text("edulcorantes", "¿Con qué frecuencia tomas edulcorantes?",
                                "Chicles, siropes, salsas, bebidas carbonatadas zero, saborizantes, polialcoholes, etc."),
                        text("frecuencia_saltos", "¿Con qué frecuencia haces saltos de dieta?")),
                section("Trabajo y actividad diaria",
                        scale("trabajo_fisico", "En una escala del 1 al 10, ¿cuánto de físico es tu trabajo?"),
                        scale("trabajo_mental", "En una escala del 1 al 10, ¿cuánto de mental es tu trabajo?"),
                        area("horario_laboral", "Horario laboral", "Incluye descansos y si puedes comer durante la jornada.")),
                section("Entrenamiento y actividad física",
                        area("entrenamiento_actual", "Describe tu plan de entrenamiento actual",
                                "Días que entrenas, si haces cardio (tipo y duración), si sigues alguna rutina y cómo la haces: sistemas de entrenamiento, técnicas…"),
                        text("dias_entreno", "Días de la semana en los que puedes entrenar"),
                        text("tiempo_gimnasio", "Tiempo del que dispones para entrenar y hora aproximada a la que vas al gimnasio"),
                        text("fisio", "¿Con qué frecuencia acudes al fisioterapeuta u osteópata?"),
                        health("lesiones", "Historial de lesiones")),
                section("Nutrición y alimentación",
                        goal("objetivo", "¿Cuál es tu objetivo?"),
                        area("plan_actual", "Plan alimenticio actual", "Si ya tienes un plan de alimentación distribuido, cuéntamelo o pégalo aquí."),
                        text("horarios", "Horarios de comidas"),
                        text("num_comidas", "Número de comidas con las que te gustaría estar"),
                        area("alimentos_no", "Alimentos que no te gusten o que te sienten mal a nivel digestivo", NO_LO_QUE_ME_MANDES)),
                section("Suplementación y ayudas ergogénicas",
                        area("suplementos", "¿Estás utilizando algún suplemento?",
                                "Indica cuál y cómo lo estás utilizando. Si no, ¿estarías dispuesto a utilizarlo?"),
                        text("ayudas_exogenas", "¿Has hecho uso de ayudas exógenas? Si es así, ¿cuáles?", "¿Actualmente estás en terapia? (PCT incluida)"),
                        text("seguro_privado", "¿Dispones de seguro privado?"))),
                BodyMeasures.MEN, "Toma las medidas por la mañana, en ayunas y relajado. Anota el valor en centímetros.",
                true, FOTOS + " Puedes adjuntar también un vídeo si lo prefieres (mándamelo por el chat de la app).",
                "¡Gracias por confiar en mí! Ya tenemos la primera piedra quitada. ¡A por ello!");
    }
}
