package com.adrifit.backend.schedule.service;

import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.diet.domain.ClientDiet;
import com.adrifit.backend.diet.domain.DietDay;
import com.adrifit.backend.diet.repository.ClientDietRepository;
import com.adrifit.backend.schedule.domain.ClientWeekDay;
import com.adrifit.backend.schedule.domain.ClientWeekDay.Kind;
import com.adrifit.backend.schedule.dto.WeekPlanDtos.PlanDay;
import com.adrifit.backend.schedule.dto.WeekPlanDtos.SaveWeekRequest;
import com.adrifit.backend.schedule.dto.WeekPlanDtos.Section;
import com.adrifit.backend.schedule.dto.WeekPlanDtos.WeekDayEntry;
import com.adrifit.backend.schedule.dto.WeekPlanDtos.WeekPlanResponse;
import com.adrifit.backend.schedule.repository.ClientWeekDayRepository;
import com.adrifit.backend.workout.domain.ClientWorkout;
import com.adrifit.backend.workout.repository.ClientWorkoutRepository;
import com.adrifit.backend.workoutlog.service.WorkoutLogService;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The client organises the trainer's "Día 1, Día 2…" by weekday ("los lunes espalda, los miércoles
 * descanso"), for the routine and for the diet. Until it does, the days rotate as before. A week only
 * applies to the routine / diet it was set for: assigning another one starts again from rotation.
 */
@Service
@Transactional(readOnly = true)
public class WeekPlanService {

    private final ClientWeekDayRepository repository;
    private final ClientWorkoutRepository clientWorkouts;
    private final ClientDietRepository clientDiets;
    private final WorkoutLogService workoutLogs;
    private final ClientService clientService;
    private final Clock clock;

    public WeekPlanService(ClientWeekDayRepository repository, ClientWorkoutRepository clientWorkouts,
                           ClientDietRepository clientDiets, WorkoutLogService workoutLogs, ClientService clientService,
                           Clock clock) {
        this.repository = repository;
        this.clientWorkouts = clientWorkouts;
        this.clientDiets = clientDiets;
        this.workoutLogs = workoutLogs;
        this.clientService = clientService;
        this.clock = clock;
    }

    // ── Reading ──────────────────────────────────────────────────────────────

    public WeekPlanResponse myPlan() {
        return planOf(clientService.getCurrentClientId());
    }

    /** For the trainer (client's file) or the client itself. */
    public WeekPlanResponse planFor(Long clientId) {
        clientService.assertCanAccess(clientId);
        return planOf(clientId);
    }

    private WeekPlanResponse planOf(Long clientId) {
        Section workout = clientWorkouts.findByClientIdAndActiveTrue(clientId)
                .map(cw -> section(clientId, Kind.WORKOUT, cw.getWorkout().getId(), cw.getWorkout().getName(), workoutDays(cw)))
                .orElse(null);
        Section diet = clientDiets.findByClient_IdAndActiveTrue(clientId)
                .map(cd -> section(clientId, Kind.DIET, cd.getDiet().getId(), cd.getDiet().getName(), dietDays(cd)))
                .orElse(null);
        return new WeekPlanResponse(workout, diet);
    }

    private Section section(Long clientId, Kind kind, Long planId, String planName, List<PlanDay> days) {
        Map<Integer, Integer> week = weekOf(clientId, kind, planId).orElse(null);
        List<WeekDayEntry> entries = new ArrayList<>(7);
        for (int d = 1; d <= 7; d++) {
            entries.add(new WeekDayEntry(d, week == null ? null : week.get(d)));
        }
        return new Section(planId, planName, days, entries, week != null);
    }

    /** weekday → day number (absent / null = rest) of the plan, or empty when the client didn't set it. */
    public Optional<Map<Integer, Integer>> weekOf(Long clientId, Kind kind, Long planId) {
        List<ClientWeekDay> rows = repository.findByClientIdAndKindOrderByWeekday(clientId, kind);
        if (rows.isEmpty() || rows.stream().anyMatch(r -> !r.getPlanId().equals(planId))) {
            return Optional.empty();
        }
        Map<Integer, Integer> week = new HashMap<>();
        rows.forEach(r -> week.put(r.getWeekday(), r.getDayNumber()));
        return Optional.of(week);
    }

    /**
     * Day of the diet on a date: the one of the client's week, or rotating from the start date as before
     * (same rule as "Mi dieta" and the panel). Null when the diet has no days.
     */
    public DietDay dietDayOn(Long clientId, ClientDiet assignment, LocalDate date) {
        DietDay chosen = dietDayFor(clientId, assignment, date);
        if (chosen != null) {
            return chosen;
        }
        List<DietDay> days = sortedDays(assignment);
        if (days.isEmpty()) {
            return null;
        }
        LocalDate start = assignment.getStartDate() != null ? assignment.getStartDate()
                : assignment.getAssignedAt() != null ? LocalDate.ofInstant(assignment.getAssignedAt(), clock.getZone()) : date;
        long elapsed = java.time.temporal.ChronoUnit.DAYS.between(start, date);
        return days.get(elapsed <= 0 ? 0 : (int) (elapsed % days.size()));
    }

    /** Number of the diet day for a date by the client's week; null when the week isn't set (the days rotate). */
    public Integer dietDayNumberFor(Long clientId, ClientDiet assignment, LocalDate date) {
        DietDay day = dietDayFor(clientId, assignment, date);
        if (day == null) {
            return null;
        }
        List<DietDay> days = sortedDays(assignment);
        return dayNumber(day, days.indexOf(day));
    }

    /**
     * Day of the diet for a date by the client's week; null when the week isn't set (the days rotate) or that
     * day is no longer in the diet.
     */
    public DietDay dietDayFor(Long clientId, ClientDiet assignment, LocalDate date) {
        List<DietDay> days = sortedDays(assignment);
        Integer number = weekOf(clientId, Kind.DIET, assignment.getDiet().getId())
                .map(w -> w.get(date.getDayOfWeek().getValue())).orElse(null);
        if (number == null) {
            return null;
        }
        for (int i = 0; i < days.size(); i++) {
            if (number.equals(dayNumber(days.get(i), i))) {
                return days.get(i);
            }
        }
        return null;
    }

    // ── Saving ───────────────────────────────────────────────────────────────

    /** The client's week for its routine or diet (empty = back to rotating the days). */
    @Transactional
    public WeekPlanResponse saveMine(Kind kind, SaveWeekRequest request) {
        Long clientId = clientService.getCurrentClientId();
        Long planId;
        Set<Integer> valid = new HashSet<>();
        if (kind == Kind.WORKOUT) {
            ClientWorkout cw = clientWorkouts.findByClientIdAndActiveTrue(clientId)
                    .orElseThrow(() -> new ResourceNotFoundException("Todavía no tienes una rutina asignada"));
            planId = cw.getWorkout().getId();
            workoutDays(cw).forEach(d -> valid.add(d.dayNumber()));
        } else {
            ClientDiet cd = clientDiets.findByClient_IdAndActiveTrue(clientId)
                    .orElseThrow(() -> new ResourceNotFoundException("Todavía no tienes una dieta asignada"));
            planId = cd.getDiet().getId();
            dietDays(cd).forEach(d -> valid.add(d.dayNumber()));
        }
        repository.deleteByClientAndKind(clientId, kind);
        repository.flush();
        List<WeekDayEntry> week = request.week();
        if (week.isEmpty()) {
            return planOf(clientId);
        }
        Set<Integer> seen = new HashSet<>();
        for (WeekDayEntry e : week) {
            if (!seen.add(e.weekday())) {
                throw new BusinessException("Cada día de la semana solo puede aparecer una vez");
            }
            if (e.dayNumber() != null && !valid.contains(e.dayNumber())) {
                throw new BusinessException("Ese día ya no está en tu " + (kind == Kind.WORKOUT ? "rutina" : "dieta")
                        + ". Vuelve a cargar la página.");
            }
        }
        if (kind == Kind.DIET && (week.size() < 7 || week.stream().anyMatch(e -> e.dayNumber() == null))) {
            throw new BusinessException("Elige un día de tu dieta para cada día de la semana");
        }
        if (kind == Kind.WORKOUT && week.stream().allMatch(e -> e.dayNumber() == null)) {
            throw new BusinessException("Elige al menos un día para entrenar");
        }
        Instant now = Instant.now(clock);
        Map<Integer, Integer> byWeekday = new HashMap<>();
        week.forEach(e -> byWeekday.put(e.weekday(), e.dayNumber()));
        for (int d = 1; d <= 7; d++) {
            repository.save(ClientWeekDay.builder().clientId(clientId).kind(kind).planId(planId).weekday(d)
                    .dayNumber(byWeekday.get(d)).updatedAt(now).build());
        }
        return planOf(clientId);
    }

    // ── Days of the plans ────────────────────────────────────────────────────

    private List<PlanDay> workoutDays(ClientWorkout cw) {
        return workoutLogs.daysOf(cw.getWorkout()).stream().map(d -> new PlanDay(d.dayNumber(), d.dayName())).toList();
    }

    private List<PlanDay> dietDays(ClientDiet cd) {
        List<DietDay> days = sortedDays(cd);
        List<PlanDay> out = new ArrayList<>(days.size());
        for (int i = 0; i < days.size(); i++) {
            int number = dayNumber(days.get(i), i);
            String name = days.get(i).getName();
            out.add(new PlanDay(number, name != null && !name.isBlank() ? name : "Día " + number));
        }
        return out;
    }

    private static List<DietDay> sortedDays(ClientDiet cd) {
        List<DietDay> days = new ArrayList<>(cd.getDiet().getDays());
        days.sort(java.util.Comparator.comparing((DietDay d) -> d.getOrderIndex() != null ? d.getOrderIndex() : 0)
                .thenComparing(DietDay::getId, java.util.Comparator.nullsLast(Long::compare)));
        return days;
    }

    /** Day number of a diet day (its position when it has none, as the dashboard does). */
    private static int dayNumber(DietDay day, int index) {
        return day.getDayNumber() != null ? day.getDayNumber() : index + 1;
    }
}
