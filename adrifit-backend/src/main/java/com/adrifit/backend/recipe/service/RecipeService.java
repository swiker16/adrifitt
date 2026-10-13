package com.adrifit.backend.recipe.service;

import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.security.SecurityUtils;
import com.adrifit.backend.common.space.SpaceGuard;
import com.adrifit.backend.common.storage.FileStorageService;
import com.adrifit.backend.common.storage.ImageFiles;
import com.adrifit.backend.food.service.FoodMacroService;
import com.adrifit.backend.recipe.domain.Recipe;
import com.adrifit.backend.recipe.domain.RecipeIngredient;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeIngredientRequest;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeRequest;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeResponse;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeSaveResponse;
import com.adrifit.backend.recipe.dto.RecipeDtos.RecipeSummaryResponse;
import com.adrifit.backend.recipe.mapper.RecipeMapper;
import com.adrifit.backend.recipe.repository.RecipeRepository;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;

/** The trainer's recipe book; the client only reaches the recipes suggested in its active diet. */
@Service
@Transactional(readOnly = true)
public class RecipeService {

    private static final long MAX_PHOTO = 10L * 1024 * 1024;
    private static final String NOT_FOUND = "No se ha encontrado la receta (puede que se haya eliminado)";

    private final RecipeRepository repository;
    private final RecipeMapper mapper;
    private final FileStorageService storage;
    private final ClientService clientService;
    private final SpaceGuard spaceGuard;

    public RecipeService(RecipeRepository repository, RecipeMapper mapper, FileStorageService storage,
                         ClientService clientService, SpaceGuard spaceGuard) {
        this.repository = repository;
        this.mapper = mapper;
        this.storage = storage;
        this.clientService = clientService;
        this.spaceGuard = spaceGuard;
    }

    /** The library of the trainer's space, by name, with how many diets suggest each recipe. */
    public List<RecipeSummaryResponse> findAll() {
        Map<Long, Long> diets = new HashMap<>();
        for (Object[] row : repository.dietCounts()) {
            diets.put((Long) row[0], ((Number) row[1]).longValue());
        }
        return repository.findAllByOrderByNameAsc().stream()
                .map(r -> mapper.toSummary(r, diets.getOrDefault(r.getId(), 0L)))
                .toList();
    }

    public RecipeResponse findById(Long id) {
        return mapper.toResponse(getOrThrow(id));
    }

    /**
     * Names to look up in the food catalog: the ingredients sent without macros (hand-written ones; the
     * ones picked in the catalog come with their values). Looked up outside any transaction.
     */
    public static List<String> namesWithoutMacros(RecipeRequest request) {
        if (request.ingredients() == null) {
            return List.of();
        }
        return request.ingredients().stream().filter(i -> !hasMacros(i))
                .map(RecipeIngredientRequest::foodName).filter(Objects::nonNull).distinct().toList();
    }

    @Transactional
    public RecipeSaveResponse create(RecipeRequest request, Map<String, FoodMacroService.Match> matches, FoodMacroService calculator) {
        Recipe recipe = new Recipe();
        List<String> missing = apply(recipe, request, matches, calculator);
        return new RecipeSaveResponse(mapper.toResponse(repository.save(recipe)), missing);
    }

    @Transactional
    public RecipeSaveResponse update(Long id, RecipeRequest request, Map<String, FoodMacroService.Match> matches,
                                     FoodMacroService calculator) {
        Recipe recipe = getOrThrow(id);
        List<String> missing = apply(recipe, request, matches, calculator);
        return new RecipeSaveResponse(mapper.toResponse(repository.save(recipe)), missing);
    }

    /** Also removes it from the meals of the diets that suggest it. */
    @Transactional
    public void delete(Long id) {
        Recipe recipe = getOrThrow(id);
        String photo = recipe.getPhotoKey();
        repository.delete(recipe);
        deleteFileAfterCommit(photo);
    }

    @Transactional
    public RecipeResponse uploadPhoto(Long id, MultipartFile file) {
        Recipe recipe = getOrThrow(id);
        String type = ImageFiles.detectType(file, MAX_PHOTO);
        String key = "recipes/" + UUID.randomUUID() + ImageFiles.extension(type);
        try (InputStream in = file.getInputStream()) {
            storage.store(key, in, file.getSize(), type);
        } catch (IOException e) {
            throw new BusinessException("No se pudo leer la imagen");
        }
        String old = recipe.getPhotoKey();
        recipe.setPhotoKey(key);
        recipe.setPhotoContentType(type);
        deleteFileAfterCommit(old);
        return mapper.toResponse(repository.save(recipe));
    }

    @Transactional
    public RecipeResponse deletePhoto(Long id) {
        Recipe recipe = getOrThrow(id);
        String old = recipe.getPhotoKey();
        recipe.setPhotoKey(null);
        recipe.setPhotoContentType(null);
        deleteFileAfterCommit(old);
        return mapper.toResponse(repository.save(recipe));
    }

    /** The recipe if the current user may see its photo: the trainer, or a client whose active diet suggests it. */
    public Recipe getViewable(Long id) {
        Recipe recipe = getOrThrow(id);
        if (!SecurityUtils.isTrainer() && !repository.inActiveDietOf(id, clientService.getCurrentClientId())) {
            throw new ResourceNotFoundException(NOT_FOUND);
        }
        if (recipe.getPhotoKey() == null) {
            throw new ResourceNotFoundException("La receta no tiene foto");
        }
        return recipe;
    }

    public InputStream openPhoto(Recipe recipe) {
        return storage.load(recipe.getPhotoKey());
    }

    /** Recipes for a diet's meals, by id and in the given order: each must exist in the trainer's space. */
    public List<Recipe> getForDiet(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return List.of();
        }
        Set<Long> distinct = new LinkedHashSet<>(ids.stream().filter(Objects::nonNull).toList());
        Map<Long, Recipe> found = new HashMap<>();
        for (Long id : distinct) {
            found.put(id, getOrThrow(id));
        }
        return distinct.stream().map(found::get).toList();
    }

    private List<String> apply(Recipe recipe, RecipeRequest request, Map<String, FoodMacroService.Match> matches,
                               FoodMacroService calculator) {
        recipe.setName(request.name().strip());
        recipe.setDescription(blankToNull(request.description()));
        recipe.setCategory(blankToNull(request.category()));
        recipe.setServings(request.servings() != null ? request.servings() : 1);
        recipe.setPrepMinutes(request.prepMinutes());
        recipe.setSteps(joinSteps(request.steps()));
        recipe.getIngredients().clear();
        Set<String> missing = new LinkedHashSet<>();
        List<RecipeIngredientRequest> ingredients = request.ingredients() == null ? List.of() : request.ingredients();
        for (int i = 0; i < ingredients.size(); i++) {
            RecipeIngredientRequest ir = ingredients.get(i);
            RecipeIngredient ingredient = RecipeIngredient.builder()
                    .recipe(recipe)
                    .foodName(ir.foodName().strip())
                    .brand(blankToNull(ir.brand()))
                    .supermarket(blankToNull(ir.supermarket()))
                    .quantity(ir.quantity())
                    .unit(blankToNull(ir.unit()))
                    .calories(ir.calories())
                    .proteinGrams(ir.proteinGrams())
                    .carbsGrams(ir.carbsGrams())
                    .fatGrams(ir.fatGrams())
                    .orderIndex(i)
                    .build();
            if (!hasMacros(ir)) {
                FoodMacroService.Result r = calculator.calculate(matches.get(ir.foodName().trim()), ir.quantity(), ir.unit());
                switch (r.status()) {
                    case OK -> {
                        ingredient.setCalories(r.macros().calories());
                        ingredient.setProteinGrams(r.macros().protein());
                        ingredient.setCarbsGrams(r.macros().carbs());
                        ingredient.setFatGrams(r.macros().fat());
                    }
                    case NOT_FOUND -> missing.add(ir.foodName().strip() + " (no está en la base de alimentos)");
                    case NO_QUANTITY -> missing.add(ir.foodName().strip() + " (sin cantidad)");
                    case UNIT -> missing.add(ir.foodName().strip() + " (pon la cantidad en gramos)");
                }
            }
            recipe.getIngredients().add(ingredient);
        }
        return new ArrayList<>(missing);
    }

    private static boolean hasMacros(RecipeIngredientRequest i) {
        return Stream.of(i.calories(), i.proteinGrams(), i.carbsGrams(), i.fatGrams()).anyMatch(Objects::nonNull);
    }

    /** One step per line: line breaks inside a step become spaces. */
    private static String joinSteps(List<String> steps) {
        if (steps == null) {
            return null;
        }
        List<String> clean = steps.stream().filter(Objects::nonNull)
                .map(s -> s.replaceAll("\\s*[\\r\\n]+\\s*", " ").strip()).filter(s -> !s.isEmpty()).toList();
        return clean.isEmpty() ? null : String.join("\n", clean);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    /** The old photo goes only once the change is saved (a failed save keeps the recipe with its photo). */
    private void deleteFileAfterCommit(String key) {
        if (key == null) {
            return;
        }
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            storage.delete(key);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                storage.delete(key);
            }
        });
    }

    private Recipe getOrThrow(Long id) {
        Recipe recipe = repository.findById(id).orElseThrow(() -> new ResourceNotFoundException(NOT_FOUND));
        spaceGuard.requireSameSpace(recipe.isSandbox(), NOT_FOUND);
        return recipe;
    }
}
