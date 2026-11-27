package com.adrifit.backend.diet.service;

import com.adrifit.backend.common.exception.BusinessException;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.library.TemplateAssignees;
import com.adrifit.backend.common.security.SecurityUtils;
import com.adrifit.backend.diet.domain.ClientDiet;
import com.adrifit.backend.diet.domain.Diet;
import com.adrifit.backend.diet.domain.DietAlternative;
import com.adrifit.backend.diet.domain.DietDay;
import com.adrifit.backend.diet.domain.DietFood;
import com.adrifit.backend.diet.domain.DietMeal;
import com.adrifit.backend.diet.domain.DietMealRecipe;
import com.adrifit.backend.recipe.domain.Recipe;
import com.adrifit.backend.recipe.service.RecipeService;
import com.adrifit.backend.diet.dto.ActiveDietAssignmentResponse;
import com.adrifit.backend.diet.dto.AssignDietRequest;
import com.adrifit.backend.diet.dto.ClientDietResponse;
import com.adrifit.backend.diet.dto.CreateDietRequest;
import com.adrifit.backend.diet.dto.DietAlternativeRequest;
import com.adrifit.backend.diet.dto.DietClientResponse;
import com.adrifit.backend.diet.dto.DietDayRequest;
import com.adrifit.backend.diet.dto.DietFoodRequest;
import com.adrifit.backend.diet.dto.DietMacrosResponse;
import com.adrifit.backend.food.service.FoodMacroService;
import com.adrifit.backend.diet.dto.DietMealRequest;
import com.adrifit.backend.diet.dto.DietResponse;
import com.adrifit.backend.diet.dto.DietSummaryResponse;
import com.adrifit.backend.diet.mapper.DietMapper;
import com.adrifit.backend.diet.repository.ClientDietRepository;
import com.adrifit.backend.diet.repository.DietRepository;
import com.adrifit.backend.user.service.UserService;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Consumer;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class DietService {

    private final DietRepository dietRepository;
    private final ClientDietRepository clientDietRepository;
    private final DietMapper dietMapper;
    private final ClientService clientService;
    private final UserService userService;
    private final com.adrifit.backend.common.space.SpaceGuard spaceGuard;
    private final com.adrifit.backend.common.space.SpaceContext space;
    private final Clock clock;
    private final RecipeService recipeService;

    public DietService(DietRepository dietRepository,
                       ClientDietRepository clientDietRepository,
                       DietMapper dietMapper,
                       ClientService clientService,
                       UserService userService,
                       com.adrifit.backend.common.space.SpaceGuard spaceGuard,
                       com.adrifit.backend.common.space.SpaceContext space,
                       Clock clock,
                       RecipeService recipeService) {
        this.clock = clock;
        this.recipeService = recipeService;
        this.space = space;
        this.spaceGuard = spaceGuard;
        this.dietRepository = dietRepository;
        this.clientDietRepository = clientDietRepository;
        this.dietMapper = dietMapper;
        this.clientService = clientService;
        this.userService = userService;
    }

    /** The trainer's library: every diet of his space with who follows it (first 3 and how many), one query for all. */
    public List<DietSummaryResponse> findAll() {
        Map<Long, TemplateAssignees> assignees = TemplateAssignees.byTemplate(
                clientDietRepository.findActiveAssignees(space.trainerSpace().orElse(false)));
        return dietRepository.findAllByOrderByCreatedAtDesc().stream()
                .map(d -> dietMapper.toSummary(d, assignees.getOrDefault(d.getId(), TemplateAssignees.NONE)))
                .toList();
    }

    public DietResponse findById(Long id) {
        return dietMapper.toResponse(getOrThrow(id));
    }

    @Transactional
    public DietResponse create(CreateDietRequest request) {
        Diet diet = Diet.builder()
                .name(request.name())
                .description(request.description())
                .objective(request.objective())
                .active(true)
                .build();
        applyDays(diet, request.days());
        return dietMapper.toResponse(dietRepository.save(diet));
    }

    @Transactional
    public DietResponse update(Long id, CreateDietRequest request) {
        Diet diet = getOrThrow(id);
        diet.setName(request.name());
        diet.setDescription(request.description());
        diet.setObjective(request.objective());
        diet.getDays().clear();
        applyDays(diet, request.days());
        return dietMapper.toResponse(dietRepository.save(diet));
    }

    @Transactional
    public void delete(Long id) {
        Diet diet = getOrThrow(id);
        if (clientDietRepository.existsByDiet_IdAndActiveTrue(id)) {
            throw new BusinessException("No se puede eliminar una dieta activamente asignada a un cliente.");
        }
        if (clientDietRepository.existsByDiet_Id(id)) {
            throw new BusinessException("Esta dieta tiene historial de asignaciones. Desactívala en lugar de eliminarla.");
        }
        dietRepository.delete(diet);
    }

    @Transactional
    public DietResponse duplicate(Long id) {
        Diet source = getOrThrow(id);
        Diet copy = Diet.builder()
                .name(source.getName() + " (copia)")
                .description(source.getDescription())
                .objective(source.getObjective())
                .active(true)
                .trainerId(source.getTrainerId())
                .build();

        for (DietDay srcDay : source.getDays()) {
            DietDay newDay = DietDay.builder()
                    .diet(copy)
                    .name(srcDay.getName())
                    .dayNumber(srcDay.getDayNumber())
                    .notes(srcDay.getNotes())
                    .targetKcal(srcDay.getTargetKcal())
                    .targetProteinG(srcDay.getTargetProteinG())
                    .targetCarbsG(srcDay.getTargetCarbsG())
                    .targetFatG(srcDay.getTargetFatG())
                    .orderIndex(srcDay.getOrderIndex())
                    .build();
            for (DietMeal srcMeal : srcDay.getMeals()) {
                DietMeal newMeal = DietMeal.builder()
                        .dietDay(newDay)
                        .name(srcMeal.getName())
                        .time(srcMeal.getTime())
                        .notes(srcMeal.getNotes())
                        .orderIndex(srcMeal.getOrderIndex())
                        .build();
                for (DietFood srcFood : srcMeal.getFoods()) {
                    DietFood newFood = DietFood.builder()
                            .dietMeal(newMeal)
                            .foodName(srcFood.getFoodName())
                            .brand(srcFood.getBrand())
                            .supermarket(srcFood.getSupermarket())
                            .quantity(srcFood.getQuantity())
                            .unit(srcFood.getUnit())
                            .unitGrams(srcFood.getUnitGrams())
                            .calories(srcFood.getCalories())
                            .proteinGrams(srcFood.getProteinGrams())
                            .carbsGrams(srcFood.getCarbsGrams())
                            .fatGrams(srcFood.getFatGrams())
                            .notes(srcFood.getNotes())
                            .orderIndex(srcFood.getOrderIndex())
                            .build();
                    for (DietAlternative srcAlt : srcFood.getAlternatives()) {
                        DietAlternative newAlt = DietAlternative.builder()
                                .dietFood(newFood)
                                .alternativeName(srcAlt.getAlternativeName())
                                .brand(srcAlt.getBrand())
                                .supermarket(srcAlt.getSupermarket())
                                .quantity(srcAlt.getQuantity())
                                .unit(srcAlt.getUnit())
                                .unitGrams(srcAlt.getUnitGrams())
                                .calories(srcAlt.getCalories())
                                .proteinGrams(srcAlt.getProteinGrams())
                                .carbsGrams(srcAlt.getCarbsGrams())
                                .fatGrams(srcAlt.getFatGrams())
                                .notes(srcAlt.getNotes())
                                .orderIndex(srcAlt.getOrderIndex())
                                .build();
                        newFood.getAlternatives().add(newAlt);
                    }
                    newMeal.getFoods().add(newFood);
                }
                for (DietMealRecipe srcRecipe : srcMeal.getRecipes()) {
                    newMeal.getRecipes().add(DietMealRecipe.builder()
                            .dietMeal(newMeal).recipe(srcRecipe.getRecipe()).orderIndex(srcRecipe.getOrderIndex()).build());
                }
                newDay.getMeals().add(newMeal);
            }
            copy.getDays().add(newDay);
        }
        return dietMapper.toResponse(dietRepository.save(copy));
    }

    /**
     * Names to look up in the food catalog: the foods and alternatives without macros, or all of them when
     * {@code overwrite} except the ones picked from the catalog (they carry that product's own values).
     */
    public List<String> foodNamesToFill(Long id, boolean overwrite) {
        return macroItemsOf(getOrThrow(id)).stream()
                .filter(i -> !i.hasMacros() || (overwrite && !i.picked()))
                .map(MacroItem::name).distinct().toList();
    }

    /**
     * Writes kcal and macros from the catalog matches (by name) for each food's and alternative's quantity.
     * The ones that already have macros are kept unless {@code overwrite}; a product picked from the
     * catalog (it has a brand or supermarket) is always kept: a median of similar products would put
     * other brands' values next to its brand.
     */
    @Transactional
    public DietMacrosResponse applyFoodMacros(Long id, boolean overwrite, Map<String, FoodMacroService.Match> matches,
                                              FoodMacroService calculator) {
        Diet diet = getOrThrow(id);
        List<MacroItem> items = macroItemsOf(diet);
        int calculated = 0;
        Set<String> missing = new LinkedHashSet<>();
        for (MacroItem item : items) {
            if (item.hasMacros() && (!overwrite || item.picked())) {
                calculated++;
                continue;
            }
            FoodMacroService.Result r = calculator.calculate(matches.get(item.name().trim()), item.quantity(), item.unit(),
                    item.unitGrams());
            switch (r.status()) {
                case OK -> {
                    item.write().accept(r.macros());
                    // "2 ud" calculated with the food's usual weight: kept in the row, so the next change of
                    // quantity (in the editor) still recalculates.
                    if (item.unitGrams() == null && FoodMacroService.isCountedUnit(item.unit()) && r.match().unitGrams() != null) {
                        item.writeUnitGrams().accept(r.match().unitGrams());
                    }
                    calculated++;
                }
                case NOT_FOUND -> missing.add(item.name() + " (no está en la base de alimentos)");
                case NO_QUANTITY -> missing.add(item.name() + " (sin cantidad)");
                case UNIT -> missing.add(item.name() + (FoodMacroService.isCountedUnit(item.unit())
                        ? " (indica cuánto pesa 1 " + item.unit().trim() + ")" : " (pon la cantidad en gramos)"));
            }
        }
        return new DietMacrosResponse(dietMapper.toResponse(diet), calculated, items.size(), List.copyOf(missing));
    }

    /** A diet food or one of its alternatives: both get kcal and macros the same way. */
    private record MacroItem(String name, BigDecimal quantity, String unit, BigDecimal unitGrams, boolean hasMacros,
                             boolean picked, Consumer<FoodMacroService.Macros> write, Consumer<BigDecimal> writeUnitGrams) {
    }

    /** Every food of the diet followed by its alternatives. */
    private static List<MacroItem> macroItemsOf(Diet diet) {
        List<MacroItem> items = new ArrayList<>();
        diet.getDays().stream().flatMap(d -> d.getMeals().stream()).flatMap(m -> m.getFoods().stream()).forEach(f -> {
            items.add(new MacroItem(f.getFoodName(), f.getQuantity(), f.getUnit(), f.getUnitGrams(),
                    anyMacro(f.getCalories(), f.getProteinGrams(), f.getCarbsGrams(), f.getFatGrams()),
                    f.getBrand() != null || f.getSupermarket() != null, m -> {
                f.setCalories(m.calories());
                f.setProteinGrams(m.protein());
                f.setCarbsGrams(m.carbs());
                f.setFatGrams(m.fat());
            }, f::setUnitGrams));
            for (DietAlternative a : f.getAlternatives()) {
                items.add(new MacroItem(a.getAlternativeName(), a.getQuantity(), a.getUnit(), a.getUnitGrams(),
                        anyMacro(a.getCalories(), a.getProteinGrams(), a.getCarbsGrams(), a.getFatGrams()),
                        a.getBrand() != null || a.getSupermarket() != null, m -> {
                    a.setCalories(m.calories());
                    a.setProteinGrams(m.protein());
                    a.setCarbsGrams(m.carbs());
                    a.setFatGrams(m.fat());
                }, a::setUnitGrams));
            }
        });
        return items;
    }

    private static boolean anyMacro(BigDecimal... values) {
        return Arrays.stream(values).anyMatch(Objects::nonNull);
    }

    @Transactional
    public DietResponse toggleStatus(Long id) {
        Diet diet = getOrThrow(id);
        diet.setActive(!diet.getActive());
        return dietMapper.toResponse(dietRepository.save(diet));
    }

    @Transactional
    public ClientDietResponse assignToClient(Long clientId, AssignDietRequest request) {
        Client client = clientService.getEntityById(clientId);
        Diet diet = getOrThrow(request.dietId());
        if (!diet.getActive()) {
            throw new BusinessException("No se puede asignar una dieta inactiva.");
        }

        clientDietRepository.findByClient_IdAndActiveTrue(clientId).ifPresent(cd -> {
            cd.setActive(false);
            cd.setEndDate(LocalDate.now(clock));
            clientDietRepository.save(cd);
        });

        ClientDiet cd = ClientDiet.builder()
                .client(client)
                .diet(diet)
                .assignedAt(Instant.now(clock))
                .startDate(request.startDate() != null ? request.startDate() : LocalDate.now(clock))
                .active(true)
                .trainerNotes(request.trainerNotes())
                .build();
        return dietMapper.toClientDietResponse(clientDietRepository.save(cd));
    }

    public ClientDietResponse getActiveForClient(Long clientId) {
        assertCanAccessClient(clientId);
        return clientDietRepository.findByClient_IdAndActiveTrue(clientId)
                .map(dietMapper::toClientDietResponse)
                .orElseThrow(() -> new ResourceNotFoundException("No active diet for client: " + clientId));
    }

    /** Clients who follow the diet right now ("La siguen ahora"): 404 for a diet of the other space. */
    public List<DietClientResponse> getActiveClients(Long dietId) {
        getOrThrow(dietId);
        return clientDietRepository.findActiveClientsOfDiet(dietId);
    }

    /** The active diet of every client of the trainer's space (the client picker of the diet detail). */
    public List<ActiveDietAssignmentResponse> getActiveAssignments() {
        return clientDietRepository.findActiveAssignments(space.trainerSpace().orElse(false));
    }

    public ClientDietResponse getMyDiet() {
        Long clientId = getCurrentClientId();
        return getActiveForClient(clientId);
    }

    public List<ClientDietResponse> getHistoryForClient(Long clientId) {
        assertCanAccessClient(clientId);
        return clientDietRepository.findAllByClient_IdOrderByAssignedAtDesc(clientId)
                .stream().map(dietMapper::toClientDietResponse).toList();
    }

    public Diet getEntityById(Long id) {
        return getOrThrow(id);
    }

    private void applyDays(Diet diet, List<DietDayRequest> dayRequests) {
        if (dayRequests == null) return;
        List<DietDay> days = new ArrayList<>();
        for (int di = 0; di < dayRequests.size(); di++) {
            DietDayRequest dr = dayRequests.get(di);
            DietDay day = DietDay.builder()
                    .diet(diet)
                    .name(dr.name())
                    .dayNumber(dr.dayNumber())
                    .notes(dr.notes())
                    .targetKcal(dr.targetKcal())
                    .targetProteinG(dr.targetProteinG())
                    .targetCarbsG(dr.targetCarbsG())
                    .targetFatG(dr.targetFatG())
                    .orderIndex(dr.orderIndex() != null ? dr.orderIndex() : di)
                    .build();
            applyMeals(day, dr.meals());
            days.add(day);
        }
        diet.getDays().addAll(days);
    }

    private void applyMeals(DietDay day, List<DietMealRequest> mealRequests) {
        if (mealRequests == null) return;
        for (int mi = 0; mi < mealRequests.size(); mi++) {
            DietMealRequest mr = mealRequests.get(mi);
            DietMeal meal = DietMeal.builder()
                    .dietDay(day)
                    .name(mr.name())
                    .time(mr.time())
                    .notes(mr.notes())
                    .orderIndex(mr.orderIndex() != null ? mr.orderIndex() : mi)
                    .build();
            applyFoods(meal, mr.foods());
            applyRecipes(meal, mr.recipeIds());
            day.getMeals().add(meal);
        }
    }

    private void applyFoods(DietMeal meal, List<DietFoodRequest> foodRequests) {
        if (foodRequests == null) return;
        for (int fi = 0; fi < foodRequests.size(); fi++) {
            DietFoodRequest fr = foodRequests.get(fi);
            DietFood food = DietFood.builder()
                    .dietMeal(meal)
                    .foodName(fr.foodName())
                    .brand(blankToNull(fr.brand()))
                    .supermarket(blankToNull(fr.supermarket()))
                    .quantity(fr.quantity())
                    .unit(fr.unit())
                    .unitGrams(FoodMacroService.isCountedUnit(fr.unit()) ? fr.unitGrams() : null)
                    .calories(fr.calories())
                    .proteinGrams(fr.proteinGrams())
                    .carbsGrams(fr.carbsGrams())
                    .fatGrams(fr.fatGrams())
                    .notes(fr.notes())
                    .orderIndex(fr.orderIndex() != null ? fr.orderIndex() : fi)
                    .build();
            applyAlternatives(food, fr.alternatives());
            meal.getFoods().add(food);
        }
    }

    /** Recipes suggested for the meal (each of the trainer's space, each once, in the order given). */
    private void applyRecipes(DietMeal meal, List<Long> recipeIds) {
        List<Recipe> recipes = recipeService.getForDiet(recipeIds);
        for (int ri = 0; ri < recipes.size(); ri++) {
            meal.getRecipes().add(DietMealRecipe.builder().dietMeal(meal).recipe(recipes.get(ri)).orderIndex(ri).build());
        }
    }

    private void applyAlternatives(DietFood food, List<DietAlternativeRequest> altRequests) {
        if (altRequests == null) return;
        for (int ai = 0; ai < altRequests.size(); ai++) {
            DietAlternativeRequest ar = altRequests.get(ai);
            if (ar.alternativeName() == null || ar.alternativeName().isBlank()) continue;
            DietAlternative alt = DietAlternative.builder()
                    .dietFood(food)
                    .alternativeName(ar.alternativeName())
                    .brand(blankToNull(ar.brand()))
                    .supermarket(blankToNull(ar.supermarket()))
                    .quantity(ar.quantity())
                    .unit(ar.unit())
                    .unitGrams(FoodMacroService.isCountedUnit(ar.unit()) ? ar.unitGrams() : null)
                    .calories(ar.calories())
                    .proteinGrams(ar.proteinGrams())
                    .carbsGrams(ar.carbsGrams())
                    .fatGrams(ar.fatGrams())
                    .notes(ar.notes())
                    .orderIndex(ar.orderIndex() != null ? ar.orderIndex() : ai)
                    .build();
            food.getAlternatives().add(alt);
        }
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    /** Also for ids sent in the body (assign): never a diet of the other space. */
    private Diet getOrThrow(Long id) {
        String notFound = "No se ha encontrado la dieta (puede que se haya eliminado)";
        Diet diet = dietRepository.findById(id).orElseThrow(() -> new ResourceNotFoundException(notFound));
        spaceGuard.requireSameSpace(diet.isSandbox(), notFound);
        return diet;
    }

    @org.springframework.context.event.EventListener
    @Transactional
    public void onClientDeleted(com.adrifit.backend.common.event.ClientDeletedEvent event) {
        clientDietRepository.deleteAll(clientDietRepository.findAllByClient_IdOrderByAssignedAtDesc(event.clientId()));
    }

    public void assertCanAccessClient(Long clientId) {
        if (SecurityUtils.isTrainer()) {
            clientService.getEntityById(clientId);   // exists and is in the trainer's space
            return;
        }
        if (!getCurrentClientId().equals(clientId)) {
            throw new AccessDeniedException("You can only access your own diet");
        }
    }

    private Long getCurrentClientId() {
        return clientService.getByUserId(userService.getCurrentUser().getId()).getId();
    }
}
