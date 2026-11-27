package com.adrifit.backend.clientimport;

import static com.adrifit.backend.clientimport.ImportColumns.*;

import com.adrifit.backend.clientimport.ImportDtos.Issue;
import com.adrifit.backend.clientimport.ImportWorkbook.Line;
import com.adrifit.backend.diet.dto.CreateDietRequest;
import com.adrifit.backend.diet.dto.DietAlternativeRequest;
import com.adrifit.backend.diet.dto.DietDayRequest;
import com.adrifit.backend.diet.dto.DietFoodRequest;
import com.adrifit.backend.diet.dto.DietMealRequest;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates.Template;
import com.adrifit.backend.plan.domain.BillingPeriod;
import com.adrifit.backend.plan.domain.Plan;
import com.adrifit.backend.supplement.dto.SupplementDtos;
import com.adrifit.backend.supplement.dto.SupplementDtos.SupplementRequest;
import com.adrifit.backend.food.service.FoodMacroService;
import com.adrifit.backend.workout.dto.BlockType;
import com.adrifit.backend.workout.dto.CreateWorkoutRequest;
import com.adrifit.backend.workout.dto.ExerciseBlock;
import com.adrifit.backend.workout.dto.WorkoutExerciseRequest;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validator;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Turns the rows of the template into what the app creates: the requests its own services take
 * (routine, diet, supplement…), so an imported routine is checked by the same rules as one made in the
 * editor. Every problem goes to {@link #issues} with its sheet, row and column; nothing is saved here.
 */
final class ImportParser {

    /** What the parser needs from the app: the trainer's plans and questionnaires, who already exists… */
    record Context(List<Plan> plans, List<Template> questionnaires, Predicate<String> emailTaken,
                   Set<String> workoutNames, Set<String> dietNames, LocalDate today, Validator validator) {
    }

    record Answer(String section, String question, String answer) {
    }

    static final class ClientDraft {
        int row;
        String email;
        String firstName;
        String lastName;
        String phone;
        LocalDate birthDate;
        String sex;
        String objective;
        Plan plan;
        BillingPeriod period;
        BigDecimal customPrice;
        String customPriceNote;
        LocalDate firstCharge;
        String routineCode;
        String dietCode;
        LocalDate dietStart;
        BigDecimal targetWeightKg;
        String notes;
        Template questionnaire;
        /** Already in the app: left out. */
        boolean skipped;
        final List<SupplementRequest> supplements = new ArrayList<>();
        final List<Answer> answers = new ArrayList<>();

        String fullName() {
            return ((firstName != null ? firstName : "") + " " + (lastName != null ? lastName : "")).trim();
        }
    }

    record RoutineDraft(String code, int row, CreateWorkoutRequest request) {
    }

    record DietDraft(String code, int row, CreateDietRequest request) {
    }

    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");
    private static final Pattern REPS = Pattern.compile(ExerciseBlock.REPS);
    private static final Pattern PERCENT = Pattern.compile("^-?\\s*(\\d{1,2})\\s*%$");
    private static final Pattern KILOS = Pattern.compile("^(\\d{1,4}(?:\\.\\d{1,2})?)\\s*(?:kg|kilos?)?$");
    private static final Pattern TIME = Pattern.compile(SupplementDtos.TIME);

    final List<Issue> issues;
    final Map<String, ClientDraft> clients = new LinkedHashMap<>();
    final Map<String, RoutineDraft> routines = new LinkedHashMap<>();
    final Map<String, DietDraft> diets = new LinkedHashMap<>();
    int examplesSkipped;

    private final Context ctx;

    private ImportParser(Context ctx, List<Issue> issues) {
        this.ctx = ctx;
        this.issues = issues;
    }

    static ImportParser parse(ImportWorkbook book, Context ctx) {
        ImportParser p = new ImportParser(ctx, book.issues);
        // Routines and diets first: the clients sheet points at their codes.
        p.readRoutines(book.lines(ROUTINES));
        p.readDiets(book.lines(DIETS));
        p.readClients(book.lines(CLIENTS));
        p.dropRoutinesAndDietsOfSkippedClients();
        p.readSupplements(book.lines(SUPPLEMENTS));
        p.readQuestionnaires(book.lines(QUESTIONNAIRES));
        if (p.examplesSkipped > 0) {
            p.issues.add(Issue.warning(null, null, null, "Se han ignorado " + p.examplesSkipped
                    + (p.examplesSkipped == 1 ? " fila de ejemplo" : " filas de ejemplo") + " de la plantilla (las de @ejemplo.com y los códigos EJEMPLO)."));
        }
        if (p.clients.isEmpty() && p.routines.isEmpty() && p.diets.isEmpty() && p.issues.stream().noneMatch(i -> !i.warning())) {
            p.issues.add(Issue.error(null, null, null, "El archivo no tiene nada que importar: rellena al menos la hoja Clientes."));
        }
        return p;
    }

    boolean hasErrors() {
        return issues.stream().anyMatch(i -> !i.warning());
    }

    // ── Clientes ────────────────────────────────────────────────────────────

    private void readClients(List<Line> lines) {
        for (Line l : lines) {
            String email = l.text(C_EMAIL);
            if (email != null && email.toLowerCase().endsWith(EXAMPLE_DOMAIN)) {
                examplesSkipped++;
                continue;
            }
            ClientDraft c = new ClientDraft();
            c.row = l.row;
            if (email == null) {
                l.error(C_EMAIL, "Falta el email: es lo que identifica al cliente y donde recibe la activación.");
            } else if (!EMAIL.matcher(email).matches() || email.length() > 254) {
                l.error(C_EMAIL, "«" + email + "» no es un email válido.");
            } else {
                c.email = email.toLowerCase();
                if (clients.containsKey(c.email)) {
                    l.error(C_EMAIL, c.email + " está repetido (ya en la fila " + clients.get(c.email).row + ").");
                    continue;
                }
                if (ctx.emailTaken().test(c.email)) {
                    c.skipped = true;
                    l.warn(C_EMAIL, c.email + " ya está en la app: no se importa esta fila.");
                }
            }
            c.firstName = l.required(C_FIRST_NAME, 100, "Falta el nombre.");
            c.lastName = l.required(C_LAST_NAME, 100, "Faltan los apellidos.");
            c.phone = l.text(C_PHONE, 30);
            c.birthDate = l.date(C_BIRTH);
            if (c.birthDate != null && !c.birthDate.isBefore(ctx.today())) {
                l.error(C_BIRTH, "La fecha de nacimiento tiene que ser anterior a hoy.");
            }
            c.sex = sex(l);
            c.objective = l.text(C_OBJECTIVE, 255);
            c.plan = plan(l);
            c.period = period(l);
            c.customPrice = l.decimal(C_PRICE);
            if (c.customPrice != null && c.customPrice.signum() < 0) {
                l.error(C_PRICE, "El precio especial no puede ser negativo.");
            }
            c.customPriceNote = l.text(C_PRICE_NOTE, 200);
            if (c.plan != null && c.period != null && c.customPrice == null && c.plan.priceFor(c.period) == null) {
                l.error(C_PERIOD, "El plan " + c.plan.getName() + " no tiene modalidad " + c.period.label() + ".");
            }
            c.firstCharge = l.date(C_FIRST_CHARGE);
            if (c.firstCharge != null && c.firstCharge.isBefore(ctx.today())) {
                l.error(C_FIRST_CHARGE, "El próximo cobro no puede ser anterior a hoy.");
            }
            c.routineCode = code(l.text(C_ROUTINE));
            if (c.routineCode != null && !routines.containsKey(c.routineCode)) {
                l.error(C_ROUTINE, "No hay ninguna rutina con el código «" + l.text(C_ROUTINE) + "» en la hoja Rutinas.");
            }
            c.dietCode = code(l.text(C_DIET));
            if (c.dietCode != null && !diets.containsKey(c.dietCode)) {
                l.error(C_DIET, "No hay ninguna dieta con el código «" + l.text(C_DIET) + "» en la hoja Dietas.");
            }
            c.dietStart = l.date(C_DIET_START);
            c.targetWeightKg = l.decimal(C_TARGET_WEIGHT);
            if (c.targetWeightKg != null && (c.targetWeightKg.compareTo(BigDecimal.valueOf(20)) < 0
                    || c.targetWeightKg.compareTo(BigDecimal.valueOf(400)) > 0)) {
                l.error(C_TARGET_WEIGHT, "El peso objetivo va de 20 a 400 kg.");
            }
            c.notes = l.text(C_NOTES, 4000);
            c.questionnaire = questionnaire(l);
            if (c.email != null) {
                clients.put(c.email, c);
            }
        }
    }

    /**
     * Uploading the same file again must not duplicate the library: a routine or diet that only clients
     * already in the app use is left out (one nobody uses is still created, for the library).
     */
    private void dropRoutinesAndDietsOfSkippedClients() {
        for (String code : List.copyOf(routines.keySet())) {
            if (onlySkipped(c -> code.equals(c.routineCode))) {
                RoutineDraft r = routines.remove(code);
                dropNameWarning(ROUTINES, r.row(), R_NAME);
                issues.add(Issue.warning(ROUTINES.name(), r.row(), R_CODE.header(), "La rutina " + code
                        + " solo es de clientes que ya están en la app: no se importa."));
            }
        }
        for (String code : List.copyOf(diets.keySet())) {
            if (onlySkipped(c -> code.equals(c.dietCode))) {
                DietDraft d = diets.remove(code);
                dropNameWarning(DIETS, d.row(), D_NAME);
                issues.add(Issue.warning(DIETS.name(), d.row(), D_CODE.header(), "La dieta " + code
                        + " solo es de clientes que ya están en la app: no se importa."));
            }
        }
    }

    /** "Ya tienes una rutina llamada…" no longer applies to one that isn't imported. */
    private void dropNameWarning(SheetDef sheet, int row, Column column) {
        issues.removeIf(i -> i.warning() && sheet.name().equals(i.sheet()) && Integer.valueOf(row).equals(i.row())
                && column.header().equals(i.column()));
    }

    private boolean onlySkipped(Predicate<ClientDraft> uses) {
        List<ClientDraft> users = clients.values().stream().filter(uses).toList();
        return !users.isEmpty() && users.stream().allMatch(c -> c.skipped);
    }

    private String sex(Line l) {
        String s = l.text(C_SEX);
        if (s == null) return null;
        return switch (ImportColumns.key(s)) {
            case "mujer", "m", "f", "femenino", "chica" -> "MUJER";
            case "hombre", "h", "masculino", "chico", "varon" -> "HOMBRE";
            case "otro", "otra", "o" -> "OTRO";
            default -> {
                l.error(C_SEX, "«" + s + "»: usa Mujer, Hombre u Otro.");
                yield null;
            }
        };
    }

    private Plan plan(Line l) {
        String s = l.text(C_PLAN);
        if (s == null) {
            l.error(C_PLAN, "Falta el plan. Tus planes: " + planNames() + ".");
            return null;
        }
        String k = ImportColumns.key(s);
        for (Plan p : ctx.plans()) {
            if (ImportColumns.key(p.getName()).equals(k)) return p;
        }
        l.error(C_PLAN, "No tienes ningún plan activo llamado «" + s + "». Tus planes: " + planNames() + ".");
        return null;
    }

    private String planNames() {
        return ctx.plans().isEmpty() ? "ninguno (crea uno en Planes)" : ctx.plans().stream().map(Plan::getName).collect(Collectors.joining(", "));
    }

    private BillingPeriod period(Line l) {
        String s = l.text(C_PERIOD);
        if (s == null) return BillingPeriod.MONTHLY;
        String k = ImportColumns.key(s);
        for (BillingPeriod p : BillingPeriod.values()) {
            if (p.label().equals(k) || p.name().equalsIgnoreCase(k)) return p;
        }
        if (k.startsWith("mes")) return BillingPeriod.MONTHLY;
        if (k.startsWith("trim")) return BillingPeriod.QUARTERLY;
        if (k.startsWith("sem")) return BillingPeriod.SEMIANNUAL;
        if (k.startsWith("an")) return BillingPeriod.ANNUAL;
        l.error(C_PERIOD, "«" + s + "»: usa Mensual, Trimestral, Semestral o Anual.");
        return null;
    }

    private Template questionnaire(Line l) {
        String s = l.text(C_QUESTIONNAIRE);
        if (s == null) return null;
        String k = ImportColumns.key(s);
        for (Template t : ctx.questionnaires()) {
            if (ImportColumns.key(t.id()).equals(k) || ImportColumns.key(t.title()).equals(k)
                    || ImportColumns.key(titleWithSex(t)).equals(k)) {
                return t;
            }
        }
        l.error(C_QUESTIONNAIRE, "No tienes ningún cuestionario llamado «" + s + "». Tus cuestionarios: "
                + ctx.questionnaires().stream().map(ImportParser::titleWithSex).collect(Collectors.joining(", ")) + ".");
        return null;
    }

    /** "Coaching Premium · Mujer": how the template lists it (two of them share the title). */
    static String titleWithSex(Template t) {
        return t.title() + (t.sex() != null ? " · " + (t.sex().equals("MUJER") ? "Mujer" : "Hombre") : "");
    }

    /** Codes are matched without case or spaces around. */
    private static String code(String s) {
        return s == null ? null : s.trim().toUpperCase();
    }

    private static boolean example(String code) {
        return code != null && code.startsWith(EXAMPLE_CODE);
    }

    // ── Rutinas ─────────────────────────────────────────────────────────────

    private void readRoutines(List<Line> lines) {
        Map<String, List<Line>> byCode = new LinkedHashMap<>();
        for (Line l : lines) {
            String code = code(l.text(R_CODE));
            if (code == null) {
                l.error(R_CODE, "Falta el código de la rutina.");
                continue;
            }
            if (example(code)) {
                examplesSkipped++;
                continue;
            }
            byCode.computeIfAbsent(code, k -> new ArrayList<>()).add(l);
        }
        byCode.forEach((code, rows) -> {
            RoutineDraft d = routine(code, rows);
            if (d != null) routines.put(code, d);
        });
    }

    private RoutineDraft routine(String code, List<Line> rows) {
        Line first = rows.get(0);
        String name = null;
        String description = null;
        String level = null;
        Integer weeks = null;
        for (Line l : rows) {
            if (name == null) name = l.text(R_NAME, 200);
            if (description == null) description = l.text(R_DESCRIPTION, 2000);
            if (level == null) level = level(l);
            if (weeks == null) weeks = l.integer(R_WEEKS, 1, 52);
        }
        if (name == null) {
            first.error(R_NAME, "Falta el nombre de la rutina " + code + " (basta en su primera fila).");
        } else if (ctx.workoutNames().contains(ImportColumns.key(name))) {
            first.warn(R_NAME, "Ya tienes una rutina llamada «" + name + "»: se creará otra con el mismo nombre.");
        }

        List<WorkoutExerciseRequest> exercises = new ArrayList<>();
        Set<Integer> days = new LinkedHashSet<>();
        // Consecutive rows of the same exercise on the same day are blocks of one exercise.
        String currentKey = null;
        String exName = null;
        String muscle = null;
        Integer day = null;
        String dayName = null;
        List<ExerciseBlock> blocks = new ArrayList<>();
        List<String> notes = new ArrayList<>();
        Line exLine = null;
        boolean blockFailed = false;
        int errorsBefore = errorCount();
        for (Line l : rows) {
            Integer d = l.integer(R_DAY, 1, 7);
            if (d == null && l.text(R_DAY) == null) l.error(R_DAY, "Falta el día (1 a 7).");
            String ex = l.required(R_EXERCISE, 200, "Falta el ejercicio.");
            // Every row's series are checked, even when the row can't be used, so all its problems show at once.
            int before = errorCount();
            ExerciseBlock b = block(l);
            boolean failed = errorCount() > before;
            if (ex == null || d == null) continue;
            String key = d + "|" + ImportColumns.key(ex);
            if (!key.equals(currentKey)) {
                if (currentKey != null) {
                    addExercise(exercises, exercise(exLine, exName, muscle, day, dayName, blocks, notes, exercises.size(), blockFailed));
                }
                blockFailed = false;
                currentKey = key;
                exName = ex;
                muscle = l.text(R_MUSCLE, 40);
                day = d;
                dayName = l.text(R_DAY_NAME, 100);
                blocks = new ArrayList<>();
                notes = new ArrayList<>();
                exLine = l;
            }
            if (dayName == null) dayName = l.text(R_DAY_NAME, 100);
            if (muscle == null) muscle = l.text(R_MUSCLE, 40);
            days.add(d);
            if (b != null) blocks.add(b);
            blockFailed |= failed;
            String n = l.text(R_NOTES);
            if (n != null) notes.add(n);
        }
        if (currentKey != null) {
            addExercise(exercises, exercise(exLine, exName, muscle, day, dayName, blocks, notes, exercises.size(), blockFailed));
        }
        // Each day keeps the name of its first row that has one.
        Map<Integer, String> dayNames = new LinkedHashMap<>();
        for (WorkoutExerciseRequest e : exercises) {
            if (e.dayName() != null) dayNames.putIfAbsent(e.dayNumber(), e.dayName());
        }
        List<WorkoutExerciseRequest> named = exercises.stream().map(e -> new WorkoutExerciseRequest(null, e.exerciseName(),
                e.sets(), e.reps(), e.rir(), e.restSeconds(), e.notes(), e.orderIndex(), e.dayNumber(),
                dayNames.getOrDefault(e.dayNumber(), "Día " + e.dayNumber()), null, null, e.muscleGroup(), e.blocks())).toList();
        if (named.isEmpty()) {
            if (errorCount() == errorsBefore) first.error(R_EXERCISE, "La rutina " + code + " no tiene ningún ejercicio.");
            return null;
        }
        if (named.size() > 200) {
            first.error(R_EXERCISE, "La rutina " + code + " tiene más de 200 ejercicios.");
        }
        CreateWorkoutRequest request = new CreateWorkoutRequest(name != null ? name : code, description, null,
                days.size(), level, weeks, named);
        for (ConstraintViolation<CreateWorkoutRequest> v : ctx.validator().validate(request)) {
            first.error(null, "Rutina " + code + ": " + v.getMessage());
        }
        return new RoutineDraft(code, first.row, request);
    }

    private String level(Line l) {
        String s = l.text(R_LEVEL);
        if (s == null) return null;
        String k = ImportColumns.key(s);
        if (k.startsWith("princ") || k.startsWith("inic") || k.startsWith("bas")) return "BEGINNER";
        if (k.startsWith("inter") || k.startsWith("med")) return "INTERMEDIATE";
        if (k.startsWith("avan") || k.startsWith("exp")) return "ADVANCED";
        l.error(R_LEVEL, "«" + s + "»: usa Principiante, Intermedio o Avanzado.");
        return null;
    }

    private int errorCount() {
        return (int) issues.stream().filter(i -> !i.warning()).count();
    }

    private static void addExercise(List<WorkoutExerciseRequest> list, WorkoutExerciseRequest e) {
        if (e != null) list.add(e);
    }

    /** Null when it has no usable series (the reason is already recorded unless {@code blockFailed} said it). */
    private static WorkoutExerciseRequest exercise(Line line, String name, String muscle, Integer day, String dayName,
                                                   List<ExerciseBlock> blocks, List<String> notes, int order, boolean blockFailed) {
        if (blocks.isEmpty()) {
            if (!blockFailed) line.error(R_SETS, "«" + name + "» no tiene ninguna serie válida.");
            return null;
        } else if (blocks.stream().allMatch(b -> b.type() == BlockType.WARMUP)) {
            line.error(R_TYPE, "«" + name + "» solo tiene aproximaciones: añade al menos una fila de series de trabajo.");
        } else if (backOffBeforeTopSet(blocks)) {
            line.error(R_TYPE, "«" + name + "»: las series Back Off van después de una Top Set (pon antes la fila Top Set).");
        } else if (blocks.size() > 8) {
            line.error(R_TYPE, "«" + name + "» tiene más de 8 filas de series (máximo 8 por ejercicio).");
        }
        String note = notes.isEmpty() ? null : String.join(" · ", notes);
        if (note != null && note.length() > 1000) {
            line.error(R_NOTES, "Las notas de «" + name + "» admiten 1000 caracteres como máximo.");
            note = note.substring(0, 1000);
        }
        return new WorkoutExerciseRequest(null, name, null, null, null, null, note, order, day, dayName, null, null,
                muscle, List.copyOf(blocks.size() > 8 ? blocks.subList(0, 8) : blocks));
    }

    /** Same rule as the routine editor: a Back Off is the lighter work after a Top Set of the same exercise. */
    private static boolean backOffBeforeTopSet(List<ExerciseBlock> blocks) {
        boolean topSet = false;
        for (ExerciseBlock b : blocks) {
            if (b.type() == BlockType.TOP_SET) topSet = true;
            else if (b.type() == BlockType.BACK_OFF && !topSet) return true;
        }
        return false;
    }

    private ExerciseBlock block(Line l) {
        BlockType type = blockType(l);
        if (type == null) return null;
        Integer sets = l.integer(R_SETS, 1, 20);
        String reps = l.text(R_REPS);
        if (reps != null && !REPS.matcher(reps).matches()) {
            l.error(R_REPS, "«" + reps + "»: usa números separados por - o / (12, 8-10 o 12/10/8).");
            reps = null;
        }
        Integer rir = l.integer(R_RIR, 0, 10);
        Integer rest = l.integer(R_REST, 0, 900);
        String detail = l.text(R_DETAIL);
        ExerciseBlock.ExerciseBlockBuilder b = ExerciseBlock.builder().type(type).restSeconds(rest);
        switch (type) {
            case WARMUP, NORMAL -> {
                if (sets == null) {
                    l.error(R_SETS, "Indica las series.");
                    return null;
                }
                b.sets(sets).reps(reps).rir(rir);
                if (detail != null) b.note(cut(detail, 300));
            }
            case TOP_SET, BACK_OFF -> {
                if (reps == null) {
                    l.error(R_REPS, type.label() + ": indica las repeticiones.");
                    return null;
                }
                b.sets(sets != null ? sets : 1).reps(reps).rir(rir);
                if (detail != null) {
                    // Detalle: target weight ("100", "92,5 kg") or, for a Back Off, how much lighter than the Top Set ("10 %").
                    String d = detail.replace(',', '.').toLowerCase(java.util.Locale.ROOT).trim();
                    java.util.regex.Matcher pct = PERCENT.matcher(d);
                    java.util.regex.Matcher kg = KILOS.matcher(d);
                    if (type == BlockType.BACK_OFF && pct.matches() && Integer.parseInt(pct.group(1)) >= 1 && Integer.parseInt(pct.group(1)) <= 80) {
                        b.dropPercent(Integer.parseInt(pct.group(1)));
                    } else if (kg.matches() && new java.math.BigDecimal(kg.group(1)).compareTo(java.math.BigDecimal.ZERO) > 0
                            && new java.math.BigDecimal(kg.group(1)).compareTo(new java.math.BigDecimal("1000")) <= 0) {
                        b.targetWeightKg(new java.math.BigDecimal(kg.group(1)));
                    } else {
                        l.error(R_DETAIL, type == BlockType.BACK_OFF
                                ? "Back Off: pon en Detalle el peso objetivo en kg (80) o cuánto baja respecto a la Top Set (10 %)."
                                : "Top Set: pon en Detalle el peso objetivo en kg (p. ej. 100) o déjalo vacío.");
                        return null;
                    }
                }
            }
            case REST_PAUSE -> {
                List<Integer> minis = numbers(detail);
                if (minis.size() < 2) {
                    l.error(R_DETAIL, "Rest-pause: pon las mini-series en Detalle (p. ej. 8+4+3).");
                    return null;
                }
                b.sets(sets != null ? sets : 1).miniSets(minis).rirFinal(rir);
            }
            case DROP_SET -> {
                List<Integer> n = numbers(detail);
                if (n.isEmpty() || n.get(0) < 1 || n.get(0) > 80) {
                    l.error(R_DETAIL, "Drop set: pon en Detalle el % que baja el peso (1 a 80, p. ej. 20).");
                    return null;
                }
                b.sets(sets != null ? sets : 1).reps(reps).dropPercent(n.get(0)).drops(n.size() > 1 && n.get(1) <= 5 ? n.get(1) : null);
            }
            case SUPERSET -> {
                if (detail == null) {
                    l.error(R_DETAIL, "Superserie: pon en Detalle el segundo ejercicio.");
                    return null;
                }
                b.sets(sets != null ? sets : 1).reps(reps).partnerExercise(cut(detail, 200));
            }
            case ISOMETRIC -> {
                List<Integer> n = numbers(detail);
                if (n.isEmpty() || n.get(0) < 1 || n.get(0) > 600) {
                    l.error(R_DETAIL, "Isométrica: pon en Detalle los segundos que se aguanta (1 a 600).");
                    return null;
                }
                b.sets(sets != null ? sets : 1).holdSeconds(n.get(0));
            }
            case AMRAP -> {
                List<Integer> n = numbers(detail);
                if (n.isEmpty() || n.get(0) < 10 || n.get(0) > 3600) {
                    l.error(R_DETAIL, "AMRAP: pon en Detalle la duración en segundos (10 a 3600).");
                    return null;
                }
                b.durationSeconds(n.get(0));
            }
            default -> b.sets(sets != null ? sets : 1).title(cut(detail != null ? detail : "Otro", 60))
                    .note(detail != null && detail.length() > 60 ? cut(detail, 300) : null);
        }
        ExerciseBlock block = b.build();
        Set<ConstraintViolation<ExerciseBlock>> violations = ctx.validator().validate(block);
        for (ConstraintViolation<ExerciseBlock> v : violations) {
            l.error(null, v.getMessage());
        }
        return violations.isEmpty() ? block : null;
    }

    private BlockType blockType(Line l) {
        String s = l.text(R_TYPE);
        if (s == null) return BlockType.NORMAL;
        String k = ImportColumns.key(s).replace(" ", "");
        return switch (k) {
            // Old names (Normal, Calentamiento) still accepted: templates filled in before the renaming.
            case "lineal", "serielineal", "normal", "serienormal", "efectiva", "efectivas", "trabajo" -> BlockType.NORMAL;
            case "topset", "top" -> BlockType.TOP_SET;
            case "backoff", "back" -> BlockType.BACK_OFF;
            case "aproximaciones", "aproximacion", "calentamiento", "warmup" -> BlockType.WARMUP;
            case "restpause", "rp" -> BlockType.REST_PAUSE;
            case "dropset", "drop", "descendente", "descendentes" -> BlockType.DROP_SET;
            case "superserie", "superset", "biserie" -> BlockType.SUPERSET;
            case "isometrica", "isometrico", "isometria" -> BlockType.ISOMETRIC;
            case "amrap" -> BlockType.AMRAP;
            case "otro", "otra" -> BlockType.OTHER;
            default -> {
                l.error(R_TYPE, "«" + s + "»: usa Lineal, Aproximaciones, Top Set, Back Off, Rest-pause, Drop set, Superserie, Isométrica, AMRAP u Otro.");
                yield null;
            }
        };
    }

    private static List<Integer> numbers(String s) {
        List<Integer> out = new ArrayList<>();
        if (s == null) return out;
        var m = Pattern.compile("\\d{1,4}").matcher(s);
        while (m.find()) out.add(Integer.parseInt(m.group()));
        return out;
    }

    private static String cut(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }

    // ── Dietas ──────────────────────────────────────────────────────────────

    private static final class FoodAcc {
        DietFoodRequest food;
        final List<DietAlternativeRequest> alternatives = new ArrayList<>();
    }

    private static final class MealAcc {
        String name;
        String time;
        final List<FoodAcc> foods = new ArrayList<>();
    }

    private void readDiets(List<Line> lines) {
        Map<String, List<Line>> byCode = new LinkedHashMap<>();
        for (Line l : lines) {
            String code = code(l.text(D_CODE));
            if (code == null) {
                l.error(D_CODE, "Falta el código de la dieta.");
                continue;
            }
            if (example(code)) {
                examplesSkipped++;
                continue;
            }
            byCode.computeIfAbsent(code, k -> new ArrayList<>()).add(l);
        }
        byCode.forEach((code, rows) -> {
            DietDraft d = diet(code, rows);
            if (d != null) diets.put(code, d);
        });
    }

    private DietDraft diet(String code, List<Line> rows) {
        Line first = rows.get(0);
        String name = null;
        String objective = null;
        for (Line l : rows) {
            if (name == null) name = l.text(D_NAME, 200);
            if (objective == null) objective = l.text(D_OBJECTIVE, 200);
        }
        if (name == null) {
            first.error(D_NAME, "Falta el nombre de la dieta " + code + " (basta en su primera fila).");
        } else if (ctx.dietNames().contains(ImportColumns.key(name))) {
            first.warn(D_NAME, "Ya tienes una dieta llamada «" + name + "»: se creará otra con el mismo nombre.");
        }
        // day name → meal name → foods, in the order they appear.
        Map<String, String> dayNames = new LinkedHashMap<>();
        Map<String, Map<String, MealAcc>> days = new LinkedHashMap<>();
        FoodAcc last = null;
        String lastMealKey = null;
        int foods = 0;
        for (Line l : rows) {
            String day = l.text(D_DAY, 200);
            String dayKey = day == null ? "" : ImportColumns.key(day);
            dayNames.putIfAbsent(dayKey, day);
            String meal = l.required(D_MEAL, 200, "Falta la comida (Desayuno, Comida…).");
            String foodName = l.required(D_FOOD, 200, "Falta el alimento.");
            if (meal == null || foodName == null) continue;
            MealAcc m = days.computeIfAbsent(dayKey, k -> new LinkedHashMap<>()).computeIfAbsent(ImportColumns.key(meal), k -> {
                MealAcc acc = new MealAcc();
                acc.name = meal;
                return acc;
            });
            if (m.time == null) {
                m.time = l.time(D_TIME);
                if (m.time == null && l.text(D_TIME) != null) m.time = cut(l.text(D_TIME), 50);
            }
            String mealKey = dayKey + "|" + ImportColumns.key(meal);
            BigDecimal qty = nonNegative(l, D_QUANTITY);
            String unit = l.text(D_UNIT, 50);
            if (unit == null && qty != null) unit = "g";
            BigDecimal unitGrams = unitGrams(l, unit);
            BigDecimal kcal = nonNegative(l, D_KCAL);
            BigDecimal protein = nonNegative(l, D_PROTEIN);
            BigDecimal carbs = nonNegative(l, D_CARBS);
            BigDecimal fat = nonNegative(l, D_FAT);
            String brand = l.text(D_BRAND, 200);
            String supermarket = l.text(D_SUPERMARKET, 200);
            String notes = l.text(D_NOTES, 500);
            if (l.yes(D_ALTERNATIVE)) {
                if (last == null || !mealKey.equals(lastMealKey)) {
                    l.error(D_ALTERNATIVE, "Es una alternativa, pero no hay un alimento encima en la misma comida.");
                    continue;
                }
                last.alternatives.add(new DietAlternativeRequest(null, foodName, brand, supermarket, qty, unit, unitGrams, kcal, protein,
                        carbs, fat, notes, last.alternatives.size()));
                continue;
            }
            FoodAcc f = new FoodAcc();
            f.food = new DietFoodRequest(null, foodName, brand, supermarket, qty, unit, unitGrams, kcal, protein, carbs, fat, notes,
                    m.foods.size(), null);
            m.foods.add(f);
            last = f;
            lastMealKey = mealKey;
            foods++;
        }
        if (foods == 0) {
            if (rows.stream().allMatch(l -> l.text(D_MEAL) != null && l.text(D_FOOD) != null)) {
                first.error(D_FOOD, "La dieta " + code + " no tiene ningún alimento.");
            }
            return null;
        }
        List<DietDayRequest> dayRequests = new ArrayList<>();
        int i = 0;
        for (var day : days.entrySet()) {
            List<DietMealRequest> meals = new ArrayList<>();
            int j = 0;
            for (MealAcc m : day.getValue().values()) {
                List<DietFoodRequest> fs = new ArrayList<>();
                for (FoodAcc f : m.foods) {
                    DietFoodRequest x = f.food;
                    fs.add(new DietFoodRequest(null, x.foodName(), x.brand(), x.supermarket(), x.quantity(), x.unit(),
                            x.unitGrams(), x.calories(), x.proteinGrams(), x.carbsGrams(), x.fatGrams(), x.notes(), x.orderIndex(),
                            f.alternatives.isEmpty() ? null : List.copyOf(f.alternatives)));
                }
                meals.add(new DietMealRequest(null, m.name, m.time, null, j++, fs, null));
            }
            String dayName = dayNames.get(day.getKey());
            dayRequests.add(new DietDayRequest(null, dayName != null ? dayName : days.size() == 1 ? "Todos los días" : "Día " + (i + 1),
                    i + 1, null, i, null, null, null, null, meals));
            i++;
        }
        CreateDietRequest request = new CreateDietRequest(name != null ? name : code, null, objective, dayRequests);
        for (ConstraintViolation<CreateDietRequest> v : ctx.validator().validate(request)) {
            first.error(null, "Dieta " + code + ": " + v.getMessage());
        }
        return new DietDraft(code, first.row, request);
    }

    /** Weight of one unit ("2 ud" of 58 g), only for counted units; ignored with a warning for grams, ml… */
    private static BigDecimal unitGrams(Line l, String unit) {
        BigDecimal g = l.decimal(D_UNIT_GRAMS);
        if (g == null) return null;
        if (!FoodMacroService.isCountedUnit(unit)) {
            l.warn(D_UNIT_GRAMS, "El peso por unidad solo se usa con ud, pieza, rebanada…: se ignora con «" + unit + "».");
            return null;
        }
        if (g.compareTo(new BigDecimal("0.1")) < 0 || g.compareTo(BigDecimal.valueOf(5000)) > 0) {
            l.error(D_UNIT_GRAMS, "El peso por unidad va de 0,1 a 5000 g.");
            return null;
        }
        return g;
    }

    private static BigDecimal nonNegative(Line l, Column c) {
        BigDecimal d = l.decimal(c);
        if (d != null && d.signum() < 0) {
            l.error(c, "No puede ser negativo.");
            return null;
        }
        if (d != null && d.compareTo(BigDecimal.valueOf(100000)) > 0) {
            l.error(c, "Valor demasiado grande.");
            return null;
        }
        return d;
    }

    // ── Suplementos y cuestionarios ─────────────────────────────────────────

    /** The client of a row of another sheet, or null (with the reason recorded) when it can't be used. */
    private ClientDraft clientOf(Line l, Column emailColumn) {
        String email = l.text(emailColumn);
        if (email == null) {
            l.error(emailColumn, "Falta el email del cliente.");
            return null;
        }
        if (email.toLowerCase().endsWith(EXAMPLE_DOMAIN)) {
            examplesSkipped++;
            return null;
        }
        ClientDraft c = clients.get(email.trim().toLowerCase());
        if (c == null) {
            l.error(emailColumn, email + " no está en la hoja Clientes.");
            return null;
        }
        if (c.skipped) {
            l.warn(emailColumn, email + " ya está en la app: esta fila no se importa.");
            return null;
        }
        return c;
    }

    private void readSupplements(List<Line> lines) {
        for (Line l : lines) {
            ClientDraft c = clientOf(l, S_EMAIL);
            String name = l.required(S_NAME, 120, "Falta el suplemento.");
            String dose = l.text(S_DOSE, 120);
            String timing = l.text(S_TIMING, 120);
            String notes = l.text(S_NOTES, 1000);
            String time = l.time(S_TIME);
            if (time == null && l.text(S_TIME) != null) {
                l.error(S_TIME, "«" + l.text(S_TIME) + "» no es una hora (usa 08:00).");
            }
            if (c == null || name == null) continue;
            if (time != null && !TIME.matcher(time).matches()) time = null;
            if (c.supplements.size() >= 30) {
                l.error(S_NAME, "Como mucho 30 suplementos por cliente.");
                continue;
            }
            c.supplements.add(new SupplementRequest(name, dose, timing, notes, time));
        }
    }

    private void readQuestionnaires(List<Line> lines) {
        for (Line l : lines) {
            ClientDraft c = clientOf(l, Q_EMAIL);
            String section = l.text(Q_SECTION, 120);
            String question = l.required(Q_QUESTION, 300, "Falta la pregunta.");
            String answer = l.text(Q_ANSWER);
            if (answer != null && answer.length() > 4000) {
                l.error(Q_ANSWER, "La respuesta admite 4000 caracteres como máximo.");
                continue;
            }
            if (c == null || question == null) continue;
            if (answer == null) {
                l.warn(Q_ANSWER, "Pregunta sin respuesta: no se importa.");
                continue;
            }
            if (c.answers.size() >= 200) {
                l.error(Q_QUESTION, "Como mucho 200 respuestas por cliente.");
                continue;
            }
            c.answers.add(new Answer(section, question, answer));
        }
    }
}
