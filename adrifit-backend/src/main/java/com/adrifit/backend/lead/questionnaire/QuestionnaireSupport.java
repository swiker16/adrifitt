package com.adrifit.backend.lead.questionnaire;

import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.lead.dto.Questionnaire;
import com.adrifit.backend.lead.dto.QuestionnaireView;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates.Question;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates.Template;
import com.adrifit.backend.measure.BodyMeasures;
import com.adrifit.backend.plan.domain.BillingPeriod;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.Period;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * Validation, storage and display of the initial questionnaires. Also reads the questionnaires
 * answered before the templates existed ("legacy" format) so no answer is lost.
 */
@Component
public class QuestionnaireSupport {

    public static final String LEGACY = "LEGACY";
    private static final int MAX_ANSWER = 2000;
    private static final Set<String> NOTHING = Set.of("", "no", "no.", "ninguna", "ninguno", "nada", "-", "ningun", "ninguna.", "ninguno.", "n/a", "na");
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private final ObjectMapper json;
    private final QuestionnaireTemplateService templates;
    private final Clock clock;
    private final com.adrifit.backend.privacy.LegalProperties legal;

    public QuestionnaireSupport(ObjectMapper json, QuestionnaireTemplateService templates, Clock clock,
                                com.adrifit.backend.privacy.LegalProperties legal) {
        this.legal = legal;
        this.clock = clock;
        this.json = json;
        this.templates = templates;
    }

    /**
     * Checks the answers against the template the trainer sent and returns them cleaned (trimmed,
     * unknown keys dropped, template and sex fixed).
     */
    public Questionnaire validate(Template template, Questionnaire q) {
        // Health data and a contract: only adults (GDPR art. 8 / LOPDGDD art. 7, Civil Code art. 1263).
        if (q.birthDate() != null && Period.between(q.birthDate(), LocalDate.now(clock)).getYears() < legal.minimumAge()) {
            throw new BusinessException("Para entrenar con AdriFitt tienes que tener al menos " + legal.minimumAge() + " años");
        }
        String sex = template.sex() != null ? template.sex() : q.sex();
        if (sex == null || sex.isBlank()) {
            throw new BusinessException("Indica tu sexo");
        }
        Map<String, String> answers = new LinkedHashMap<>();
        Map<String, String> given = q.answers() == null ? Map.of() : q.answers();
        for (var section : template.sections()) {
            for (Question question : section.questions()) {
                String value = given.get(question.id());
                value = value == null ? "" : value.trim();
                if (value.length() > MAX_ANSWER) {
                    throw new BusinessException("La respuesta a «" + question.label() + "» es demasiado larga");
                }
                if (question.type() == QuestionnaireTemplates.Type.SCALE && !value.isEmpty()) {
                    try {
                        int n = Integer.parseInt(value);
                        if (n < 1 || n > 10) {
                            throw new NumberFormatException();
                        }
                    } catch (NumberFormatException e) {
                        throw new BusinessException("«" + question.label() + "»: valora del 1 al 10");
                    }
                }
                if (question.goal() && value.isEmpty()) {
                    throw new BusinessException("Cuéntanos tu objetivo");
                }
                // Health questions are answered "No" or "Sí: …" (the form asks yes/no): a "Sí" needs to say which.
                if (question.health() && saysYes(value) && yesDetail(value).isEmpty()) {
                    throw new BusinessException("«" + question.label() + "»: indica cuál");
                }
                if (!value.isEmpty()) {
                    answers.put(question.id(), value);
                }
            }
        }
        Map<String, BigDecimal> measurements = new LinkedHashMap<>();
        Map<String, BigDecimal> givenMeasures = q.measurements() == null ? Map.of() : q.measurements();
        for (BodyMeasures.Measure m : template.measurements()) {
            BigDecimal cm = givenMeasures.get(m.key());
            if (cm == null) {
                throw new BusinessException("Indica la medida «" + m.label() + "» en cm");
            }
            if (cm.compareTo(BigDecimal.valueOf(15)) < 0 || cm.compareTo(BigDecimal.valueOf(250)) > 0) {
                throw new BusinessException("«" + m.label() + "»: revisa la medida (en cm)");
            }
            measurements.put(m.key(), cm.stripTrailingZeros());
        }
        return new Questionnaire(template.id(), q.birthDate(), sex, q.heightCm(), q.weightKg(), answers, measurements,
                q.planId(), q.billingPeriod(), q.healthConsent(), template);
    }

    public String write(Questionnaire q) {
        try {
            return json.writeValueAsString(q);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** Reads a stored questionnaire (current or legacy format); null if there is none. */
    public Questionnaire read(String stored) {
        if (stored == null || stored.isBlank()) {
            return null;
        }
        try {
            JsonNode node = json.readTree(stored);
            if (node.hasNonNull("template")) {
                return json.treeToValue(node, Questionnaire.class);
            }
            return legacy(node);
        } catch (Exception e) {
            return null;
        }
    }

    /** Any answer to a health question that is not "no / nada / ninguna". */
    public boolean healthFlag(Questionnaire q) {
        return q != null && !healthItems(q).isEmpty();
    }

    /** The client's objective as answered (null if not answered). */
    public String objective(Questionnaire q) {
        if (q == null || q.answers() == null) {
            return null;
        }
        return Optional.ofNullable(formOf(q)).flatMap(t -> t.sections().stream()
                        .flatMap(s -> s.questions().stream()).filter(Question::goal).findFirst())
                .map(g -> q.answers().get(g.id()))
                .orElse(q.answers().get("objetivo"));
    }

    /** Health-related answers copied to the client's private notes. */
    public String clientNotes(Questionnaire q) {
        if (q == null) {
            return null;
        }
        StringBuilder sb = new StringBuilder("Alta desde solicitud web (ver cuestionario inicial).");
        for (QuestionnaireView.Item item : healthItems(q)) {
            sb.append("\n").append(item.label()).append(": ").append(item.value());
        }
        String notes = sb.toString();
        return notes.length() > 2000 ? notes.substring(0, 2000) : notes;
    }

    /** The answered questionnaire as the trainer reads it. */
    public QuestionnaireView view(Questionnaire q, String planName, List<QuestionnaireView.Photo> photos) {
        Template template = formOf(q);
        List<QuestionnaireView.Item> personal = new ArrayList<>();
        if (q.birthDate() != null) {
            personal.add(item("Edad", Period.between(q.birthDate(), LocalDate.now(clock)).getYears() + " años (" + q.birthDate().format(DATE) + ")"));
        }
        if (q.sex() != null) {
            personal.add(item("Sexo", switch (q.sex()) {
                case "MUJER" -> "Mujer";
                case "HOMBRE" -> "Hombre";
                default -> "Otro";
            }));
        }
        if (q.weightKg() != null) personal.add(item("Peso actual", q.weightKg().stripTrailingZeros().toPlainString() + " kg"));
        if (q.heightCm() != null) personal.add(item("Altura", q.heightCm().stripTrailingZeros().toPlainString() + " cm"));

        List<QuestionnaireView.Section> sections = new ArrayList<>();
        Map<String, String> answers = q.answers() == null ? Map.of() : q.answers();
        if (template != null) {
            for (var section : template.sections()) {
                List<QuestionnaireView.Item> items = new ArrayList<>();
                for (Question question : section.questions()) {
                    String value = answers.get(question.id());
                    if (value != null && !value.isBlank()) {
                        String shown = question.type() == QuestionnaireTemplates.Type.SCALE ? value + " / 10" : value;
                        items.add(new QuestionnaireView.Item(question.label(), shown, question.health() && healthIssue(value)));
                    }
                }
                if (!items.isEmpty()) {
                    sections.add(new QuestionnaireView.Section(section.title(), items));
                }
            }
        } else if (!answers.isEmpty()) {
            List<QuestionnaireView.Item> items = new ArrayList<>();
            answers.forEach((k, v) -> items.add(new QuestionnaireView.Item(LEGACY_LABELS.getOrDefault(k, k), v, LEGACY_HEALTH.contains(k) && healthIssue(v))));
            sections.add(new QuestionnaireView.Section("Respuestas", items));
        }

        List<QuestionnaireView.Item> measurements = new ArrayList<>();
        if (q.measurements() != null && !q.measurements().isEmpty()) {
            List<BodyMeasures.Measure> order = template != null && !template.measurements().isEmpty()
                    ? template.measurements() : BodyMeasures.forSex(q.sex());
            for (BodyMeasures.Measure m : order) {
                BigDecimal cm = q.measurements().get(m.key());
                if (cm != null) {
                    measurements.add(item(m.label(), cm.stripTrailingZeros().toPlainString() + " cm"));
                }
            }
        }
        String title = template != null ? template.title() + (template.sex() != null ? " · " + (template.sex().equals("MUJER") ? "Mujer" : "Hombre") : "")
                : "Cuestionario inicial";
        return new QuestionnaireView(q.template(), title, healthFlag(q), personal, sections, measurements,
                photos == null ? List.of() : photos, q.planId(), planName, q.billingPeriod() != null ? q.billingPeriod().name() : null);
    }

    private List<QuestionnaireView.Item> healthItems(Questionnaire q) {
        List<QuestionnaireView.Item> out = new ArrayList<>();
        Map<String, String> answers = q.answers() == null ? Map.of() : q.answers();
        Template template = formOf(q);
        if (template != null) {
            template.sections().forEach(s -> s.questions().stream().filter(Question::health).forEach(question -> {
                String v = answers.get(question.id());
                if (healthIssue(v)) {
                    out.add(item(question.label(), v));
                }
            }));
        } else {
            answers.forEach((k, v) -> {
                if (LEGACY_HEALTH.contains(k) && healthIssue(v)) {
                    out.add(item(LEGACY_LABELS.getOrDefault(k, k), v));
                }
            });
        }
        return out;
    }

    /** The form the questionnaire was answered with (older answers: the current version of the template). */
    private Template formOf(Questionnaire q) {
        if (q.form() != null) {
            return q.form();
        }
        return q.template() == null ? null : templates.byId(q.template()).orElse(null);
    }

    /**
     * The answer to a health question reports something: "Sí: …" yes, "No" no. Answers written before
     * the yes/no buttons (free text) still go by the words that mean "nothing".
     */
    static boolean healthIssue(String value) {
        if (value == null || value.isBlank()) {
            return false;
        }
        String n = plain(value);
        if (n.equals("no")) {
            return false;
        }
        return saysYes(value) || meaningful(value);
    }

    /** "Sí", "Sí: …", "Si, …" (accents and case don't matter). */
    static boolean saysYes(String value) {
        String n = plain(value);
        return n.equals("si") || n.startsWith("si:") || n.startsWith("si,") || n.startsWith("si ");
    }

    /** What comes after "Sí:" (empty if nothing). */
    static String yesDetail(String value) {
        String t = value.trim();
        int cut = 2;
        while (cut < t.length() && (t.charAt(cut) == ':' || t.charAt(cut) == ',' || Character.isWhitespace(t.charAt(cut)))) {
            cut++;
        }
        return cut >= t.length() ? "" : t.substring(cut).trim();
    }

    private static String plain(String value) {
        return java.text.Normalizer.normalize(value.trim(), java.text.Normalizer.Form.NFD).replaceAll("\\p{M}", "")
                .toLowerCase(Locale.ROOT);
    }

    private static boolean meaningful(String value) {
        return value != null && !NOTHING.contains(value.trim().toLowerCase(Locale.ROOT));
    }

    private static QuestionnaireView.Item item(String label, String value) {
        return new QuestionnaireView.Item(label, value, false);
    }

    // ── Legacy format (before the trainer's templates) ──────────────────────

    private static final Map<String, String> LEGACY_LABELS = Map.ofEntries(
            Map.entry("occupation", "Ocupación"), Map.entry("activityLevel", "Actividad diaria"),
            Map.entry("mainGoal", "Objetivo"), Map.entry("goalDetails", "Detalles del objetivo"),
            Map.entry("experience", "Experiencia"), Map.entry("currentTraining", "Entrenamiento actual"),
            Map.entry("injuries", "Lesiones"), Map.entry("medicalConditions", "Condiciones médicas"),
            Map.entry("medication", "Medicación"), Map.entry("surgeries", "Cirugías"),
            Map.entry("recentBloodTest", "Analítica reciente"), Map.entry("daysPerWeek", "Días por semana"),
            Map.entry("minutesPerSession", "Minutos por sesión"), Map.entry("trainingPlace", "Dónde entrena"),
            Map.entry("equipment", "Material"), Map.entry("dietType", "Tipo de alimentación"),
            Map.entry("allergies", "Alergias / intolerancias"), Map.entry("mealsPerDay", "Comidas al día"),
            Map.entry("dislikedFoods", "Alimentos que no le gustan"), Map.entry("sleepHours", "Horas de sueño"),
            Map.entry("stressLevel", "Estrés (1-5)"), Map.entry("alcoholTobacco", "Alcohol / tabaco"),
            Map.entry("howFound", "Cómo nos conoció"), Map.entry("comments", "Comentarios"));
    private static final Set<String> LEGACY_HEALTH = Set.of("injuries", "medicalConditions", "medication", "allergies", "surgeries");
    private static final Set<String> LEGACY_COMMON = Set.of("birthDate", "sex", "heightCm", "weightKg", "planId", "billingPeriod",
            "healthConsent", "hasInjuries", "hasMedicalConditions");

    private Questionnaire legacy(JsonNode n) {
        Map<String, String> answers = new LinkedHashMap<>();
        Iterator<Map.Entry<String, JsonNode>> it = n.fields();
        while (it.hasNext()) {
            var e = it.next();
            if (!LEGACY_COMMON.contains(e.getKey()) && !e.getValue().isNull() && !e.getValue().asText().isBlank()) {
                answers.put(e.getKey(), e.getValue().asText());
            }
        }
        return new Questionnaire(LEGACY,
                n.hasNonNull("birthDate") ? LocalDate.parse(n.get("birthDate").asText()) : null,
                n.hasNonNull("sex") ? n.get("sex").asText() : null,
                n.hasNonNull("heightCm") ? n.get("heightCm").decimalValue() : null,
                n.hasNonNull("weightKg") ? n.get("weightKg").decimalValue() : null,
                answers, Map.of(),
                n.hasNonNull("planId") ? n.get("planId").asLong() : null,
                n.hasNonNull("billingPeriod") ? BillingPeriod.valueOf(n.get("billingPeriod").asText()) : null,
                n.path("healthConsent").asBoolean(false), null);
    }
}
