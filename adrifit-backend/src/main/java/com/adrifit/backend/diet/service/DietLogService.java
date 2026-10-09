package com.adrifit.backend.diet.service;

import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.event.ClientDeletedEvent;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.diet.domain.DietAlternative;
import com.adrifit.backend.diet.domain.DietFood;
import com.adrifit.backend.diet.domain.DietFoodSwap;
import com.adrifit.backend.diet.domain.DietMeal;
import com.adrifit.backend.diet.domain.DietMealLog;
import com.adrifit.backend.diet.dto.DietLogDtos.DietLogDayResponse;
import com.adrifit.backend.diet.dto.DietLogDtos.DietLogResponse;
import com.adrifit.backend.diet.dto.DietLogDtos.FoodSwap;
import com.adrifit.backend.diet.dto.DietLogDtos.LoggedMeal;
import com.adrifit.backend.diet.dto.DietLogDtos.LoggedSwap;
import com.adrifit.backend.diet.dto.DietLogDtos.MealDone;
import com.adrifit.backend.diet.dto.DietLogDtos.UpdateDietLogRequest;
import com.adrifit.backend.diet.repository.ClientDietRepository;
import com.adrifit.backend.diet.repository.DietFoodSwapRepository;
import com.adrifit.backend.diet.repository.DietMealLogRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.TreeMap;
import java.util.TreeSet;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The client's diet day by day: meals marked as done and foods swapped for one of their alternatives,
 * each one only for its date. The client changes its own; the trainer reads them (adherence).
 */
@Service
@Transactional(readOnly = true)
public class DietLogService {

    /** The client can still fix the last week (a meal forgotten yesterday). */
    static final int DAYS_BACK = 7;
    /** Longest range the trainer can ask for at once. */
    static final int MAX_RANGE_DAYS = 366;

    private final DietMealLogRepository mealLogs;
    private final DietFoodSwapRepository swaps;
    private final ClientDietRepository clientDiets;
    private final ClientService clientService;
    private final Clock clock;

    public DietLogService(DietMealLogRepository mealLogs, DietFoodSwapRepository swaps, ClientDietRepository clientDiets,
                          ClientService clientService, Clock clock) {
        this.mealLogs = mealLogs;
        this.swaps = swaps;
        this.clientDiets = clientDiets;
        this.clientService = clientService;
        this.clock = clock;
    }

    // ── Client ───────────────────────────────────────────────────────────────

    /** The client's log of a date (today when none is given). */
    public DietLogResponse myLog(LocalDate date) {
        Long clientId = clientService.getCurrentClientId();
        return logOf(clientId, date != null ? date : LocalDate.now(clock));
    }

    /** Marks or unmarks a meal, or swaps a food (or puts it back), for that date only. */
    @Transactional
    public DietLogResponse updateMyLog(UpdateDietLogRequest request) {
        Long clientId = clientService.getCurrentClientId();
        LocalDate date = request.date();
        LocalDate today = LocalDate.now(clock);
        // One day ahead: a phone in another time zone may already be on the next day.
        if (date.isAfter(today.plusDays(1)) || date.isBefore(today.minusDays(DAYS_BACK))) {
            throw new BusinessException("Solo puedes apuntar las comidas de hoy y de los últimos " + DAYS_BACK + " días.");
        }
        boolean meal = request.mealId() != null;
        if (meal == (request.foodId() != null)) {
            throw new BusinessException("Indica una comida o un alimento de tu dieta.");
        }
        Long dietId = clientDiets.findByClient_IdAndActiveTrue(clientId)
                .orElseThrow(() -> new ResourceNotFoundException("Todavía no tienes una dieta asignada"))
                .getDiet().getId();
        if (meal) {
            markMeal(clientId, date, dietId, request.mealId(), request.done());
        } else {
            swapFood(clientId, date, dietId, request.foodId(), request.alternativeId());
        }
        return logOf(clientId, date);
    }

    /** A meal of the client's diet eaten on that date ("Hecho" in its reminder). */
    @Transactional
    public void markMealDone(Long clientId, LocalDate date, Long mealId) {
        clientDiets.findByClient_IdAndActiveTrue(clientId)
                .ifPresent(cd -> markMeal(clientId, date, cd.getDiet().getId(), mealId, true));
    }

    private void markMeal(Long clientId, LocalDate date, Long dietId, Long mealId, Boolean done) {
        if (done == null) {
            throw new BusinessException("Indica si la comida está hecha.");
        }
        DietMeal meal = mealLogs.findMealOfDiet(mealId, dietId).orElseThrow(() ->
                new ResourceNotFoundException("Esa comida ya no está en tu dieta. Vuelve a cargar la página."));
        Optional<DietMealLog> existing = mealLogs.findByClientIdAndLogDateAndDietMealId(clientId, date, mealId);
        if (!done) {
            existing.ifPresent(mealLogs::delete);
            return;
        }
        if (existing.isPresent()) {
            return;   // already marked (a second tap, or another phone)
        }
        mealLogs.save(DietMealLog.builder()
                .clientId(clientId)
                .logDate(date)
                .dietMealId(meal.getId())
                .mealName(meal.getName())
                .dayName(meal.getDietDay().getName())
                .dayMealCount((int) mealLogs.countMealsOfDay(meal.getDietDay().getId()))
                .doneAt(Instant.now(clock))
                .build());
    }

    private void swapFood(Long clientId, LocalDate date, Long dietId, Long foodId, Long alternativeId) {
        DietFood food = mealLogs.findFoodOfDiet(foodId, dietId).orElseThrow(() ->
                new ResourceNotFoundException("Ese alimento ya no está en tu dieta. Vuelve a cargar la página."));
        Optional<DietFoodSwap> existing = swaps.findByClientIdAndLogDateAndDietFoodId(clientId, date, foodId);
        if (alternativeId == null) {
            existing.ifPresent(swaps::delete);
            return;
        }
        DietAlternative alternative = mealLogs.findAlternativeOfFood(alternativeId, foodId).orElseThrow(() ->
                new ResourceNotFoundException("Esa alternativa ya no está en tu dieta. Vuelve a cargar la página."));
        DietFoodSwap swap = existing.orElseGet(() -> DietFoodSwap.builder()
                .clientId(clientId)
                .logDate(date)
                .dietFoodId(food.getId())
                .createdAt(Instant.now(clock))
                .build());
        swap.setDietAlternativeId(alternative.getId());
        swap.setFoodName(food.getFoodName());
        swap.setAlternativeName(alternative.getAlternativeName());
        swaps.save(swap);
    }

    /** Only the rows still linked to the diet (an edited diet recreates its meals and foods). */
    private DietLogResponse logOf(Long clientId, LocalDate date) {
        List<MealDone> meals = mealLogs.findAllByClientIdAndLogDateOrderByDoneAtAsc(clientId, date).stream()
                .filter(l -> l.getDietMealId() != null)
                .map(l -> new MealDone(l.getDietMealId(), l.getDoneAt()))
                .toList();
        List<FoodSwap> foodSwaps = swaps.findAllByClientIdAndLogDateOrderByIdAsc(clientId, date).stream()
                .filter(s -> s.getDietFoodId() != null && s.getDietAlternativeId() != null)
                .map(s -> new FoodSwap(s.getDietFoodId(), s.getDietAlternativeId()))
                .toList();
        return new DietLogResponse(date, meals, foodSwaps);
    }

    // ── Trainer ──────────────────────────────────────────────────────────────

    /**
     * The client's log between two dates (the last 7 days by default), one entry per date with something
     * logged. Two queries for the whole range.
     */
    public List<DietLogDayResponse> forClient(Long clientId, LocalDate from, LocalDate to) {
        clientService.getEntityById(clientId);   // exists and is in the trainer's space
        LocalDate end = to != null ? to : LocalDate.now(clock);
        LocalDate start = from != null ? from : end.minusDays(6);
        if (start.isAfter(end)) {
            throw new BusinessException("La fecha de inicio no puede ir después de la de fin.");
        }
        if (ChronoUnit.DAYS.between(start, end) >= MAX_RANGE_DAYS) {
            throw new BusinessException("Elige como mucho un año.");
        }
        Map<LocalDate, List<DietMealLog>> mealsByDate = new TreeMap<>();
        for (DietMealLog l : mealLogs.findAllByClientIdAndLogDateBetweenOrderByLogDateAscDoneAtAsc(clientId, start, end)) {
            mealsByDate.computeIfAbsent(l.getLogDate(), d -> new ArrayList<>()).add(l);
        }
        Map<LocalDate, List<DietFoodSwap>> swapsByDate = new TreeMap<>();
        for (DietFoodSwap s : swaps.findAllByClientIdAndLogDateBetweenOrderByLogDateAscIdAsc(clientId, start, end)) {
            swapsByDate.computeIfAbsent(s.getLogDate(), d -> new ArrayList<>()).add(s);
        }
        TreeSet<LocalDate> dates = new TreeSet<>(mealsByDate.keySet());
        dates.addAll(swapsByDate.keySet());

        List<DietLogDayResponse> out = new ArrayList<>();
        for (LocalDate date : dates) {
            List<DietMealLog> meals = mealsByDate.getOrDefault(date, List.of());
            Integer dayMealCount = meals.stream().map(DietMealLog::getDayMealCount).filter(Objects::nonNull)
                    .max(Integer::compare).orElse(null);
            out.add(new DietLogDayResponse(
                    date,
                    meals.size(),
                    dayMealCount,
                    meals.stream().map(l -> new LoggedMeal(l.getDietMealId(), l.getMealName(), l.getDayName(), l.getDoneAt()))
                            .toList(),
                    swapsByDate.getOrDefault(date, List.of()).stream()
                            .map(s -> new LoggedSwap(s.getDietFoodId(), s.getFoodName(), s.getDietAlternativeId(), s.getAlternativeName()))
                            .toList()));
        }
        return out;
    }

    // ── Client deleted ───────────────────────────────────────────────────────

    @EventListener
    @Transactional
    public void onClientDeleted(ClientDeletedEvent event) {
        mealLogs.deleteAllByClient(event.clientId());
        swaps.deleteAllByClient(event.clientId());
    }
}
