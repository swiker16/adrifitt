package com.adrifit.backend.lead.questionnaire;

import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.settings.AppSetting;
import com.adrifit.backend.common.settings.AppSettingRepository;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates.Question;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates.Section;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates.Template;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates.Type;
import com.adrifit.backend.measure.BodyMeasures;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The questionnaires as the trainer has them: his own edited version (stored as JSON in
 * {@code app_settings}) or, until he edits one, the default from his PDFs
 * ({@link QuestionnaireTemplates}), plus the extra ones he creates (only in {@code app_settings},
 * ids starting with {@code C_}).
 *
 * <p>Answers keep the question ids, and every answered questionnaire stores a copy of the form it
 * was answered with, so editing a template never breaks questionnaires already sent back.
 */
@Service
@Transactional(readOnly = true)
public class QuestionnaireTemplateService {

    private final com.adrifit.backend.common.space.SpaceContext space;

    private static final String KEY = "questionnaire.template.";
    /** Extra questionnaires created by the trainer (whole template as JSON). */
    private static final String CUSTOM_KEY = "questionnaire.custom.";
    private static final String CUSTOM_PREFIX = "C_";
    private static final int MAX_CUSTOM = 30;
    private static final SecureRandom RANDOM = new SecureRandom();

    /**
     * Template for the trainer's editor: is it his own version, which zones can it ask for, and is it
     * one of the three original ones (false = created by the trainer, it can be deleted).
     */
    public record TemplateAdmin(Template template, boolean customized, List<BodyMeasures.Measure> availableMeasurements,
                                boolean builtIn) {
    }

    /** New questionnaire: a copy of {@code copyOf} (or of the basic one) with its own title. */
    public record CreateRequest(String title, String copyOf) {
    }

    /** Edited template sent by the trainer (id and sex are fixed per template). */
    public record TemplateRequest(String title, String subtitle, List<SectionRequest> sections, List<String> measurements,
                                  String measurementsHint, boolean photos, String photosHint, String closing) {
    }

    public record SectionRequest(String title, String hint, List<QuestionRequest> questions) {
    }

    /** {@code id} empty = new question (the server gives it one). */
    public record QuestionRequest(String id, String label, String hint, Type type, boolean health, boolean goal) {
    }

    private final AppSettingRepository settings;
    private final ObjectMapper json;
    private final Clock clock;
    private final com.adrifit.backend.lead.repository.LeadRepository leads;

    public QuestionnaireTemplateService(AppSettingRepository settings, ObjectMapper json,
            com.adrifit.backend.common.space.SpaceContext space, Clock clock,
            com.adrifit.backend.lead.repository.LeadRepository leads) {
        this.leads = leads;
        this.clock = clock;
        this.space = space;
        this.settings = settings;
        this.json = json;
    }

    /** The three original questionnaires first, then the ones the trainer created (by title). */
    public List<Template> all() {
        List<Template> list = new ArrayList<>(QuestionnaireTemplates.all().stream().map(t -> byId(t.id()).orElse(t)).toList());
        list.addAll(customs());
        return list;
    }

    public Optional<Template> byId(String id) {
        if (id == null) {
            return Optional.empty();
        }
        Optional<Template> base = QuestionnaireTemplates.byId(id);
        if (base.isEmpty()) {
            return id.startsWith(CUSTOM_PREFIX)
                    ? settings.findById(CUSTOM_KEY + id).map(s -> parse(s.getValue()))
                    : Optional.empty();
        }
        return Optional.of(settings.findById(KEY + id).map(s -> parse(s.getValue())).orElse(base.get()));
    }

    public List<TemplateAdmin> admin() {
        return all().stream().map(t -> admin(t.id())).toList();
    }

    public TemplateAdmin admin(String id) {
        Template template = byId(id).orElseThrow(() -> new ResourceNotFoundException("Cuestionario no encontrado"));
        boolean builtIn = QuestionnaireTemplates.byId(id).isPresent();
        return new TemplateAdmin(template, builtIn ? settings.existsById(KEY + id) : true, available(template), builtIn);
    }

    @Transactional
    public TemplateAdmin update(String id, TemplateRequest request) {
        space.requireRealTrainer();
        Optional<Template> builtIn = QuestionnaireTemplates.byId(id);
        Template current = byId(id).orElseThrow(() -> new ResourceNotFoundException("Cuestionario no encontrado"));
        Template edited = build(builtIn.orElse(current), current, request);
        save((builtIn.isPresent() ? KEY : CUSTOM_KEY) + id, edited);
        return admin(id);
    }

    /** A new questionnaire, copied from another one (the basic one by default) so it starts filled in. */
    @Transactional
    public TemplateAdmin create(CreateRequest request) {
        space.requireRealTrainer();
        String title = required(request == null ? null : request.title(), 120, "Ponle un título al cuestionario");
        if (customs().size() >= MAX_CUSTOM) {
            throw new BusinessException("Máximo " + MAX_CUSTOM + " cuestionarios propios");
        }
        String from = request.copyOf() == null || request.copyOf().isBlank() ? QuestionnaireTemplates.BASICO : request.copyOf();
        Template source = byId(from).orElseThrow(() -> new ResourceNotFoundException("Cuestionario no encontrado"));
        String id;
        do {
            id = CUSTOM_PREFIX + Integer.toString(RANDOM.nextInt(Integer.MAX_VALUE), 36).toUpperCase();
        } while (settings.existsById(CUSTOM_KEY + id));
        save(CUSTOM_KEY + id, new Template(id, title, source.subtitle(), source.sex(), source.sections(), source.measurements(),
                source.measurementsHint(), source.photos(), source.photosHint(), source.closing()));
        return admin(id);
    }

    /** Deletes a questionnaire the trainer created (answered ones keep their own copy of the form). */
    @Transactional
    public void delete(String id) {
        space.requireRealTrainer();
        if (QuestionnaireTemplates.byId(id).isPresent()) {
            throw new BusinessException("Los tres cuestionarios originales no se pueden eliminar; puedes editarlos o restaurarlos.");
        }
        AppSetting stored = settings.findById(CUSTOM_KEY + id)
                .orElseThrow(() -> new ResourceNotFoundException("Cuestionario no encontrado"));
        if (leads.existsByQuestionnaireTemplateAndStatus(id, com.adrifit.backend.lead.domain.LeadStatus.QUESTIONNAIRE_SENT)) {
            throw new BusinessException("Hay solicitudes con este cuestionario pendiente de responder: espera a que lo contesten.");
        }
        settings.delete(stored);
    }

    /** Back to the questionnaire of the PDFs. */
    @Transactional
    public TemplateAdmin reset(String id) {
        space.requireRealTrainer();
        if (QuestionnaireTemplates.byId(id).isEmpty()) {
            throw new BusinessException("Este cuestionario lo creaste tú: no tiene versión original.");
        }
        settings.findById(KEY + id).ifPresent(settings::delete);
        return admin(id);
    }

    private List<Template> customs() {
        return settings.findByKeyStartingWith(CUSTOM_KEY).stream()
                .map(s -> parse(s.getValue()))
                .filter(java.util.Objects::nonNull)
                .sorted(java.util.Comparator.comparing(Template::title, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    private void save(String key, Template template) {
        try {
            settings.save(new AppSetting(key, json.writeValueAsString(template), Instant.now(clock)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private Template build(Template base, Template current, TemplateRequest r) {
        String title = required(r.title(), 120, "Ponle un título al cuestionario");
        if (r.sections() == null || r.sections().isEmpty()) {
            throw new BusinessException("El cuestionario necesita al menos una sección");
        }
        if (r.sections().size() > 30) {
            throw new BusinessException("Máximo 30 secciones");
        }
        Set<String> knownIds = new HashSet<>();
        current.sections().forEach(s -> s.questions().forEach(q -> knownIds.add(q.id())));
        base.sections().forEach(s -> s.questions().forEach(q -> knownIds.add(q.id())));
        Set<String> used = new HashSet<>();
        List<Section> sections = new ArrayList<>();
        int goals = 0;
        for (SectionRequest s : r.sections()) {
            String sectionTitle = required(s.title(), 120, "Todas las secciones necesitan un título");
            if (s.questions() == null || s.questions().isEmpty()) {
                throw new BusinessException("La sección «" + sectionTitle + "» no tiene preguntas");
            }
            if (s.questions().size() > 40) {
                throw new BusinessException("Máximo 40 preguntas por sección");
            }
            List<Question> questions = new ArrayList<>();
            for (QuestionRequest q : s.questions()) {
                String label = required(q.label(), 300, "Hay una pregunta vacía en «" + sectionTitle + "»");
                String qid = q.id() != null && knownIds.contains(q.id()) && !used.contains(q.id()) ? q.id() : newId(knownIds, used);
                used.add(qid);
                if (q.goal()) {
                    goals++;
                }
                questions.add(new Question(qid, label, optional(q.hint(), 500), q.type() == null ? Type.TEXT : q.type(),
                        q.health(), q.goal()));
            }
            sections.add(new Section(sectionTitle, optional(s.hint(), 500), questions));
        }
        if (goals != 1) {
            throw new BusinessException("Marca una (y solo una) pregunta como «objetivo del cliente»");
        }
        List<BodyMeasures.Measure> available = available(base);
        Map<String, BodyMeasures.Measure> byKey = BodyMeasures.byKey(available);
        List<String> wanted = r.measurements() == null ? List.of() : r.measurements();
        List<BodyMeasures.Measure> measurements = available.stream().filter(m -> wanted.contains(m.key())).toList();
        for (String key : wanted) {
            if (!byKey.containsKey(key)) {
                throw new BusinessException("Esta medida no está disponible en este cuestionario: " + key);
            }
        }
        return new Template(base.id(), title, optional(r.subtitle(), 300), base.sex(), sections, measurements,
                optional(r.measurementsHint(), 500), r.photos(), optional(r.photosHint(), 500), optional(r.closing(), 1000));
    }

    /** Body zones a template can ask for (by its sex; the basic one has no fixed sex, so none). */
    private static List<BodyMeasures.Measure> available(Template t) {
        return t.sex() == null ? List.of() : BodyMeasures.forSex(t.sex());
    }

    private static String newId(Set<String> known, Set<String> used) {
        String id;
        do {
            id = "p" + Integer.toString(RANDOM.nextInt(1 << 30), 36);
        } while (known.contains(id) || used.contains(id));
        return id;
    }

    private static String required(String value, int max, String message) {
        String v = value == null ? "" : value.trim();
        if (v.isEmpty()) {
            throw new BusinessException(message);
        }
        if (v.length() > max) {
            throw new BusinessException("Texto demasiado largo (máx. " + max + " caracteres): «" + v.substring(0, 40) + "…»");
        }
        return v;
    }

    private static String optional(String value, int max) {
        String v = value == null ? "" : value.trim();
        if (v.length() > max) {
            throw new BusinessException("Texto demasiado largo (máx. " + max + " caracteres): «" + v.substring(0, 40) + "…»");
        }
        return v.isEmpty() ? null : v;
    }

    /** The stored template, or null if it cannot be read. */
    private Template parse(String value) {
        try {
            return json.readValue(value, Template.class);
        } catch (Exception e) {
            return null; // unreadable → the default questionnaire is used
        }
    }
}
