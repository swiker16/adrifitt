package com.adrifit.backend.clientimport;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.dto.ClientCreatedResponse;
import com.adrifit.backend.client.dto.CreateClientRequest;
import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.clientimport.ImportDtos.AnswerPreview;
import com.adrifit.backend.clientimport.ImportDtos.ClientPreview;
import com.adrifit.backend.clientimport.ImportDtos.DietDayPreview;
import com.adrifit.backend.clientimport.ImportDtos.DietPreview;
import com.adrifit.backend.clientimport.ImportDtos.ExercisePreview;
import com.adrifit.backend.clientimport.ImportDtos.FoodPreview;
import com.adrifit.backend.clientimport.ImportDtos.Issue;
import com.adrifit.backend.clientimport.ImportDtos.MealPreview;
import com.adrifit.backend.clientimport.ImportDtos.Preview;
import com.adrifit.backend.clientimport.ImportDtos.Result;
import com.adrifit.backend.clientimport.ImportDtos.RoutineDayPreview;
import com.adrifit.backend.clientimport.ImportDtos.RoutinePreview;
import com.adrifit.backend.clientimport.ImportDtos.SupplementPreview;
import com.adrifit.backend.clientimport.ImportDtos.Totals;
import com.adrifit.backend.clientimport.ImportParser.Answer;
import com.adrifit.backend.clientimport.ImportParser.ClientDraft;
import com.adrifit.backend.clientimport.ImportParser.DietDraft;
import com.adrifit.backend.clientimport.ImportParser.RoutineDraft;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.space.SpaceContext;
import com.adrifit.backend.diet.dto.AssignDietRequest;
import com.adrifit.backend.diet.dto.DietFoodRequest;
import com.adrifit.backend.diet.dto.DietMacrosResponse;
import com.adrifit.backend.diet.service.DietService;
import com.adrifit.backend.food.service.FoodMacroService;
import com.adrifit.backend.lead.domain.Lead;
import com.adrifit.backend.lead.domain.LeadStatus;
import com.adrifit.backend.lead.dto.Questionnaire;
import com.adrifit.backend.lead.questionnaire.QuestionnaireSupport;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplateService;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates;
import com.adrifit.backend.lead.repository.LeadRepository;
import com.adrifit.backend.plan.domain.Plan;
import com.adrifit.backend.plan.repository.PlanRepository;
import com.adrifit.backend.subscription.dto.AssignPlanRequest;
import com.adrifit.backend.subscription.service.SubscriptionService;
import com.adrifit.backend.supplement.dto.SupplementDtos.SupplementRequest;
import com.adrifit.backend.supplement.service.SupplementService;
import com.adrifit.backend.user.repository.UserRepository;
import com.adrifit.backend.workout.dto.AssignWorkoutRequest;
import com.adrifit.backend.workout.dto.WorkoutExerciseRequest;
import com.adrifit.backend.workout.service.BlockText;
import com.adrifit.backend.workout.service.WorkoutService;
import jakarta.validation.Validator;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/**
 * Clientes › Importar: the trainer fills the Excel template with his clients (and, if he wants, their
 * routines, diets, supplements and questionnaire answers), sees a preview with everything it would
 * create and every problem row by row, and imports it in one go (all or nothing). The clients get
 * their account without any email; {@link ImportInviteService} sends the activation links when he
 * says so.
 */
@Service
@Transactional(readOnly = true)
public class ClientImportService {

    static final long MAX_FILE_BYTES = 5L * 1024 * 1024;
    static final String IMPORTED_TEMPLATE = "IMPORTADO";

    private final ClientService clientService;
    private final ClientRepository clientRepository;
    private final UserRepository userRepository;
    private final PlanRepository planRepository;
    private final SubscriptionService subscriptionService;
    private final WorkoutService workoutService;
    private final DietService dietService;
    private final FoodMacroService foodMacros;
    private final SupplementService supplementService;
    private final QuestionnaireTemplateService questionnaireTemplates;
    private final QuestionnaireSupport questionnaires;
    private final LeadRepository leadRepository;
    private final SpaceContext space;
    private final Validator validator;
    private final Clock clock;

    public ClientImportService(ClientService clientService, ClientRepository clientRepository, UserRepository userRepository,
                               PlanRepository planRepository, SubscriptionService subscriptionService,
                               WorkoutService workoutService, DietService dietService, FoodMacroService foodMacros,
                               SupplementService supplementService, QuestionnaireTemplateService questionnaireTemplates,
                               QuestionnaireSupport questionnaires, LeadRepository leadRepository, SpaceContext space,
                               Validator validator, Clock clock) {
        this.clientService = clientService;
        this.clientRepository = clientRepository;
        this.userRepository = userRepository;
        this.planRepository = planRepository;
        this.subscriptionService = subscriptionService;
        this.workoutService = workoutService;
        this.dietService = dietService;
        this.foodMacros = foodMacros;
        this.supplementService = supplementService;
        this.questionnaireTemplates = questionnaireTemplates;
        this.questionnaires = questionnaires;
        this.leadRepository = leadRepository;
        this.space = space;
        this.validator = validator;
        this.clock = clock;
    }

    /** The empty template, with the trainer's plans and questionnaires in its drop-downs. */
    public byte[] template() {
        try {
            return ImportTemplate.build(plans().stream().map(Plan::getName).toList(),
                    questionnaireTemplates.all().stream().map(ImportParser::titleWithSex).toList(), LocalDate.now(clock));
        } catch (IOException e) {
            throw new IllegalStateException("No se pudo generar la plantilla", e);
        }
    }

    /** What the file would import, without saving anything. */
    public Preview preview(MultipartFile file) {
        return toPreview(parse(file));
    }

    /** Imports the file: everything or, if something fails, nothing. */
    @Transactional
    public Result importFile(MultipartFile file) {
        ImportParser p = parse(file);
        if (p.hasErrors()) {
            throw new BusinessException("El archivo tiene errores: revisa la vista previa, corrígelos y vuelve a subirlo.");
        }
        Instant now = Instant.now(clock);

        Map<String, Long> routineIds = new HashMap<>();
        for (RoutineDraft r : p.routines.values()) {
            routineIds.put(r.code(), workoutService.create(r.request()).id());
        }
        Map<String, Long> dietIds = new HashMap<>();
        List<String> macrosNotFound = new ArrayList<>();
        for (DietDraft d : p.diets.values()) {
            Long id = dietService.create(d.request()).id();
            dietIds.put(d.code(), id);
            // Foods without kcal or macros get them from the food catalog, as with «Calcular macros» in the editor.
            List<String> names = dietService.foodNamesToFill(id, false);
            if (!names.isEmpty()) {
                DietMacrosResponse filled = dietService.applyFoodMacros(id, false, foodMacros.resolve(names), foodMacros);
                filled.missing().forEach(m -> macrosNotFound.add(d.request().name() + ": " + m));
            }
        }

        int clients = 0;
        int supplements = 0;
        int answered = 0;
        for (ClientDraft c : p.clients.values()) {
            if (c.skipped) continue;
            ClientCreatedResponse created = clientService.create(new CreateClientRequest(c.firstName, c.lastName, c.phone,
                    c.birthDate, c.objective, c.email, c.plan.getId(), null, c.period, c.customPrice, c.customPriceNote,
                    c.notes, null, c.sex));
            Long clientId = created.client().id();
            Client client = clientService.getEntityById(clientId);
            client.setSex(c.sex);
            client.setImportedAt(now);
            client.setInvitePending(true);
            client.setInviteQuestionnaire(c.questionnaire != null ? c.questionnaire.id() : null);
            clientRepository.save(client);

            subscriptionService.importPlan(clientId, new AssignPlanRequest(c.plan.getId(), c.period, c.customPrice,
                    c.customPriceNote), c.firstCharge);
            if (c.targetWeightKg != null) {
                clientService.setTargetWeight(clientId, c.targetWeightKg);
            }
            if (c.routineCode != null) {
                workoutService.assignToClient(clientId, new AssignWorkoutRequest(routineIds.get(c.routineCode)));
            }
            if (c.dietCode != null) {
                dietService.assignToClient(clientId, new AssignDietRequest(dietIds.get(c.dietCode), c.dietStart, null));
            }
            for (SupplementRequest s : c.supplements) {
                supplementService.create(clientId, s);
                supplements++;
            }
            if (!c.answers.isEmpty()) {
                saveAnswers(client, c, now);
                answered++;
            }
            clients++;
        }
        return new Result(clients, p.routines.size(), p.diets.size(), supplements, answered,
                (int) clientRepository.countByInvitePendingTrue(), macrosNotFound);
    }

    /**
     * The answers the trainer already had, as the client's initial questionnaire (seen in his file like
     * one answered in the app): a form made of the imported questions, grouped by section.
     */
    private void saveAnswers(Client client, ClientDraft c, Instant now) {
        Map<String, List<QuestionnaireTemplates.Question>> sections = new LinkedHashMap<>();
        Map<String, String> answers = new LinkedHashMap<>();
        int n = 1;
        for (Answer a : c.answers) {
            String id = "q" + n++;
            QuestionnaireTemplates.Type type = a.answer().length() > 80 ? QuestionnaireTemplates.Type.TEXTAREA : QuestionnaireTemplates.Type.TEXT;
            sections.computeIfAbsent(a.section() != null ? a.section() : "Respuestas", k -> new ArrayList<>())
                    .add(new QuestionnaireTemplates.Question(id, a.question(), null, type, false, false));
            answers.put(id, a.answer());
        }
        QuestionnaireTemplates.Template form = new QuestionnaireTemplates.Template(IMPORTED_TEMPLATE, "Cuestionario importado",
                null, null, sections.entrySet().stream().map(e -> new QuestionnaireTemplates.Section(e.getKey(), null, e.getValue())).toList(),
                List.of(), null, false, null, null);
        Questionnaire q = new Questionnaire(IMPORTED_TEMPLATE, c.birthDate, c.sex, null, null, answers, Map.of(), c.plan.getId(),
                c.period, false, form);
        leadRepository.save(Lead.builder()
                .firstName(cut(c.firstName, 100))
                .lastName(cut(c.lastName, 100))
                .email(c.email)
                .phone(c.phone)
                .objective(c.objective != null ? cut(c.objective, 1500) : "Cliente importado")
                .preferredPlanId(c.plan.getId())
                .sex(c.sex)
                .status(LeadStatus.ACCEPTED)
                .questionnaireJson(questionnaires.write(q))
                .questionnaireCompletedAt(now)
                .decidedAt(now)
                .clientId(client.getId())
                .forClient(true)
                .consentAt(now)
                .sandbox(client.isSandbox())
                .build());
    }

    private static String cut(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }

    // ── Reading ─────────────────────────────────────────────────────────────

    private ImportParser parse(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new BusinessException("El archivo está vacío.");
        }
        if (file.getSize() > MAX_FILE_BYTES) {
            throw new BusinessException("El archivo no puede superar los 5 MB.");
        }
        String name = file.getOriginalFilename() != null ? file.getOriginalFilename().toLowerCase() : "";
        if (!name.isEmpty() && !name.endsWith(".xlsx") && !name.endsWith(".xls")) {
            throw new BusinessException("Sube la plantilla en formato Excel (.xlsx).");
        }
        ImportWorkbook book;
        try (InputStream in = file.getInputStream()) {
            book = ImportWorkbook.read(in);
        } catch (IOException e) {
            throw new BusinessException("No se ha podido leer el archivo. Sube la plantilla en formato Excel (.xlsx).");
        }
        boolean testTrainer = space.isTestTrainer();
        Set<String> workoutNames = workoutService.findAll().stream().map(w -> ImportColumns.key(w.name())).collect(Collectors.toSet());
        Set<String> dietNames = dietService.findAll().stream().map(d -> ImportColumns.key(d.name())).collect(Collectors.toSet());
        ImportParser.Context ctx = new ImportParser.Context(plans(), questionnaireTemplates.all(),
                // As when creating a client by hand: from the real space, an e-mail used only by a test account is free.
                email -> userRepository.findByEmailIgnoreCase(email).filter(u -> testTrainer || !u.isSandbox()).isPresent(),
                workoutNames, dietNames, LocalDate.now(clock), validator);
        return ImportParser.parse(book, ctx);
    }

    private List<Plan> plans() {
        return planRepository.findByActiveTrueOrderByMonthlyPriceAsc();
    }

    // ── Preview ─────────────────────────────────────────────────────────────

    private Preview toPreview(ImportParser p) {
        List<Issue> errors = p.issues.stream().filter(i -> !i.warning()).toList();
        List<Issue> warnings = p.issues.stream().filter(Issue::warning).toList();

        Map<String, List<String>> routineClients = new HashMap<>();
        Map<String, List<String>> dietClients = new HashMap<>();
        List<ClientPreview> clients = new ArrayList<>();
        int skipped = 0;
        int supplements = 0;
        int answered = 0;
        for (ClientDraft c : p.clients.values()) {
            if (c.skipped) {
                skipped++;
            } else {
                if (c.routineCode != null) routineClients.computeIfAbsent(c.routineCode, k -> new ArrayList<>()).add(c.fullName());
                if (c.dietCode != null) dietClients.computeIfAbsent(c.dietCode, k -> new ArrayList<>()).add(c.fullName());
                supplements += c.supplements.size();
                if (!c.answers.isEmpty()) answered++;
            }
            RoutineDraft r = c.routineCode != null ? p.routines.get(c.routineCode) : null;
            DietDraft d = c.dietCode != null ? p.diets.get(c.dietCode) : null;
            clients.add(new ClientPreview(c.row, c.fullName(), c.email, c.phone, c.birthDate, c.sex, c.objective,
                    c.plan != null ? c.plan.getName() : null, c.period != null ? c.period.label() : null, price(c),
                    c.firstCharge, r != null ? r.request().name() : null, d != null ? d.request().name() : null,
                    c.dietStart, c.targetWeightKg, c.notes,
                    c.questionnaire != null ? ImportParser.titleWithSex(c.questionnaire) : null,
                    c.supplements.stream().map(s -> new SupplementPreview(s.name(), s.dose(), s.timing(), s.suggestedTime())).toList(),
                    c.answers.stream().map(a -> new AnswerPreview(a.section(), a.question(), a.answer())).toList(),
                    c.skipped));
        }

        List<RoutinePreview> routines = p.routines.values().stream().map(r -> {
            Map<Integer, List<ExercisePreview>> days = new LinkedHashMap<>();
            Map<Integer, String> dayNames = new HashMap<>();
            for (WorkoutExerciseRequest e : r.request().exercises()) {
                dayNames.putIfAbsent(e.dayNumber(), e.dayName());
                days.computeIfAbsent(e.dayNumber(), k -> new ArrayList<>()).add(new ExercisePreview(e.exerciseName(),
                        e.muscleGroup(), e.blocks().stream().map(BlockText::describe).toList(), e.notes()));
            }
            List<RoutineDayPreview> dayList = days.entrySet().stream().sorted(Map.Entry.comparingByKey())
                    .map(e -> new RoutineDayPreview(e.getKey(), dayNames.get(e.getKey()), e.getValue())).toList();
            return new RoutinePreview(r.code(), r.request().name(), levelLabel(r.request().level()), r.request().durationWeeks(),
                    r.request().exercises().size(), dayList, routineClients.getOrDefault(r.code(), List.of()));
        }).toList();

        List<DietPreview> diets = p.diets.values().stream().map(d -> {
            int foods = 0;
            List<DietDayPreview> days = new ArrayList<>();
            for (var day : d.request().days()) {
                BigDecimal kcal = BigDecimal.ZERO;
                boolean complete = true;
                List<MealPreview> meals = new ArrayList<>();
                for (var meal : day.meals()) {
                    List<FoodPreview> fs = new ArrayList<>();
                    for (DietFoodRequest f : meal.foods()) {
                        foods++;
                        if (f.calories() != null) kcal = kcal.add(f.calories());
                        else complete = false;
                        fs.add(new FoodPreview(f.foodName(), quantity(f.quantity(), f.unit()),
                                f.calories() != null ? f.calories().setScale(0, RoundingMode.HALF_UP).intValue() : null,
                                f.alternatives() == null ? List.of() : f.alternatives().stream()
                                        .map(a -> a.alternativeName() + (a.quantity() != null ? " (" + quantity(a.quantity(), a.unit()) + ")" : ""))
                                        .toList()));
                    }
                    meals.add(new MealPreview(meal.name(), meal.time(), fs));
                }
                days.add(new DietDayPreview(day.name(), complete ? kcal.setScale(0, RoundingMode.HALF_UP).intValue() : null, meals));
            }
            return new DietPreview(d.code(), d.request().name(), d.request().objective(), foods, days,
                    dietClients.getOrDefault(d.code(), List.of()));
        }).toList();

        int toImport = clients.size() - skipped;
        Totals totals = new Totals(toImport, skipped, routines.size(), diets.size(), supplements, answered);
        boolean canImport = errors.isEmpty() && (toImport > 0 || !routines.isEmpty() || !diets.isEmpty());
        return new Preview(canImport, errors, warnings, totals, clients, routines, diets);
    }

    private static String price(ClientDraft c) {
        BigDecimal value = c.customPrice != null ? c.customPrice : c.plan != null && c.period != null ? c.plan.priceFor(c.period) : null;
        if (value == null) return null;
        return value.setScale(2, RoundingMode.HALF_UP).toPlainString().replace('.', ',') + " €" + (c.customPrice != null ? " (especial)" : "");
    }

    private static String quantity(BigDecimal qty, String unit) {
        if (qty == null) return null;
        return qty.stripTrailingZeros().toPlainString().replace('.', ',') + (unit != null ? " " + unit : "");
    }

    private static String levelLabel(String level) {
        if (level == null) return null;
        return switch (level) {
            case "BEGINNER" -> "Principiante";
            case "INTERMEDIATE" -> "Intermedio";
            default -> "Avanzado";
        };
    }
}
