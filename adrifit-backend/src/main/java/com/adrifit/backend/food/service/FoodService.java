package com.adrifit.backend.food.service;

import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.food.domain.Food;
import com.adrifit.backend.food.domain.FoodSource;
import com.adrifit.backend.food.dto.FoodRequest;
import com.adrifit.backend.food.dto.FoodResponse;
import com.adrifit.backend.food.dto.ImportFoodRequest;
import com.adrifit.backend.food.dto.MacroCalcRequest;
import com.adrifit.backend.food.dto.MacroCalcResponse;
import com.adrifit.backend.food.repository.FoodRepository;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class FoodService {

    private final FoodRepository foodRepository;
    private final OpenFoodFactsClient openFoodFacts;
    private final UsdaFoodDataClient usda;

    public FoodService(FoodRepository foodRepository, OpenFoodFactsClient openFoodFacts, UsdaFoodDataClient usda) {
        this.foodRepository = foodRepository;
        this.openFoodFacts = openFoodFacts;
        this.usda = usda;
    }

    /** Catalog search by name (accents and case ignored). Without a query: the whole catalog. */
    public List<FoodResponse> search(String query, int limit) {
        String q = FoodNames.normalize(query);
        List<Food> foods = q.isEmpty()
                ? foodRepository.findAllByOrderByCategoryAscNameAsc()
                : foodRepository.search(q, PageRequest.of(0, Math.max(1, Math.min(limit, 100))));
        return foods.stream().map(FoodResponse::of).toList();
    }

    public FoodResponse findById(Long id) {
        return FoodResponse.of(getOrThrow(id));
    }

    /**
     * Search in an external database: USDA FoodData Central (generic foods, English names) or Open
     * Food Facts (supermarket products). Results already imported come with their catalog id.
     */
    public List<FoodResponse> searchExternal(ImportFoodRequest.Provider provider, String query, int limit) {
        if (FoodNames.normalize(query).length() < 2) {
            return List.of();
        }
        int n = Math.max(1, Math.min(limit, 25));
        List<FoodResponse> results = provider == ImportFoodRequest.Provider.USDA
                ? usda.search(query.trim(), n)
                : openFoodFacts.search(query.trim(), n);
        return results.stream()
                .map(r -> r.externalId() == null ? r
                        : foodRepository.findBySourceAndExternalId(r.source(), r.externalId()).map(FoodResponse::of).orElse(r))
                .toList();
    }

    /** Adds a food from USDA (by fdcId) or Open Food Facts (by barcode) to the catalog. Idempotent. */
    @Transactional
    public FoodResponse importExternal(ImportFoodRequest request) {
        boolean isUsda = request.provider() == ImportFoodRequest.Provider.USDA;
        FoodSource source = isUsda ? FoodSource.USDA : FoodSource.OPEN_FOOD_FACTS;
        String id = request.externalId();
        return foodRepository.findBySourceAndExternalId(source, id)
                .or(() -> isUsda ? java.util.Optional.empty() : foodRepository.findByBarcode(id))
                .map(FoodResponse::of)
                .orElseGet(() -> {
                    FoodResponse p = (isUsda ? usda.findById(id) : openFoodFacts.findByBarcode(id))
                            .orElseThrow(() -> new ResourceNotFoundException(isUsda
                                    ? "USDA no tiene el alimento " + id + " (o le faltan kcal o macros)."
                                    : "No hay ningún producto con el código " + id + " (o no tiene la tabla nutricional completa)."));
                    Food food = Food.builder()
                            .name(p.name())
                            .searchName(FoodNames.normalize(p.name()))
                            .brand(p.brand())
                            .category(p.category())
                            .kcal(p.kcal())
                            .protein(p.protein())
                            .carbs(p.carbs())
                            .fat(p.fat())
                            .fiber(p.fiber())
                            .barcode(isUsda ? null : id)
                            .externalId(id)
                            .source(source)
                            .build();
                    return FoodResponse.of(foodRepository.save(food));
                });
    }

    @Transactional
    public FoodResponse create(FoodRequest request) {
        Food food = new Food();
        apply(food, request);
        food.setSource(FoodSource.CUSTOM);
        return FoodResponse.of(foodRepository.save(food));
    }

    /** Editing a reference food turns it into the trainer's own version. */
    @Transactional
    public FoodResponse update(Long id, FoodRequest request) {
        Food food = getOrThrow(id);
        apply(food, request);
        if (food.getSource() == FoodSource.REFERENCE) {
            food.setSource(FoodSource.CUSTOM);
        }
        return FoodResponse.of(food);
    }

    @Transactional
    public void delete(Long id) {
        foodRepository.delete(getOrThrow(id));
    }

    /** Macros of each item for its quantity; items that can't be calculated say why. */
    public MacroCalcResponse calculate(MacroCalcRequest request) {
        List<MacroCalcRequest.Item> items = request.items();
        Map<Long, Food> byId = foodRepository.findAllById(items.stream().map(MacroCalcRequest.Item::foodId)
                .filter(Objects::nonNull).distinct().toList()).stream().collect(Collectors.toMap(Food::getId, Function.identity()));
        Map<String, Food> byName = resolveByNames(items.stream().map(MacroCalcRequest.Item::foodName).toList());

        List<MacroCalcResponse.Result> results = new ArrayList<>();
        for (int i = 0; i < items.size(); i++) {
            MacroCalcRequest.Item item = items.get(i);
            Food food = item.foodId() != null ? byId.get(item.foodId()) : null;
            if (food == null) {
                food = byName.get(FoodNames.normalize(item.foodName()));
            }
            results.add(result(i, food, item.quantity(), item.unit()));
        }
        List<MacroCalcResponse.Result> ok = results.stream().filter(MacroCalcResponse.Result::ok).toList();
        return new MacroCalcResponse(results, ok.size(),
                sum(ok, MacroCalcResponse.Result::calories), sum(ok, MacroCalcResponse.Result::protein),
                sum(ok, MacroCalcResponse.Result::carbs), sum(ok, MacroCalcResponse.Result::fat));
    }

    /**
     * Catalog food for each name. When several share a name the trainer's own wins, then the
     * reference one, then imported products.
     */
    public Map<String, Food> resolveByNames(Collection<String> names) {
        List<String> keys = names.stream().filter(Objects::nonNull).map(FoodNames::normalize)
                .filter(s -> !s.isEmpty()).distinct().toList();
        if (keys.isEmpty()) {
            return Map.of();
        }
        Map<String, Food> result = new HashMap<>();
        foodRepository.findBySearchNameIn(keys).stream()
                .sorted(Comparator.comparingInt((Food f) -> priority(f.getSource())).thenComparing(Food::getId))
                .forEach(f -> result.putIfAbsent(f.getSearchName(), f));
        return result;
    }

    static MacroCalcResponse.Result result(int index, Food food, BigDecimal quantity, String unit) {
        if (food == null) {
            return new MacroCalcResponse.Result(index, "NOT_FOUND", null, null, null, null, null, null, null, null);
        }
        if (quantity == null || quantity.signum() <= 0) {
            return new MacroCalcResponse.Result(index, "NO_QUANTITY", food.getId(), food.getName(), null, null, null, null, null, FoodResponse.of(food));
        }
        return MacroCalculator.calculate(food, quantity, unit)
                .map(m -> new MacroCalcResponse.Result(index, "OK", food.getId(), food.getName(), m.grams(),
                        m.calories(), m.protein(), m.carbs(), m.fat(), FoodResponse.of(food)))
                .orElseGet(() -> new MacroCalcResponse.Result(index, "UNIT", food.getId(), food.getName(), null, null, null, null, null, FoodResponse.of(food)));
    }

    private static int priority(FoodSource source) {
        return switch (source) {
            case CUSTOM -> 0;
            case REFERENCE -> 1;
            case USDA -> 2;
            case OPEN_FOOD_FACTS -> 3;
        };
    }

    private static BigDecimal sum(List<MacroCalcResponse.Result> results, Function<MacroCalcResponse.Result, BigDecimal> f) {
        return results.stream().map(f).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private void apply(Food food, FoodRequest r) {
        String searchName = FoodNames.normalize(r.name());
        String brand = blankToNull(r.brand());
        Long id = food.getId() == null ? -1L : food.getId();
        boolean duplicate = brand == null
                ? foodRepository.existsBySearchNameAndBrandIsNullAndIdNot(searchName, id)
                : foodRepository.existsBySearchNameAndBrandIgnoreCaseAndIdNot(searchName, brand, id);
        if (duplicate) {
            throw new BusinessException("Ya hay un alimento llamado \"" + r.name().trim() + "\"" + (brand == null ? "" : " de " + brand) + ".");
        }
        String barcode = blankToNull(r.barcode());
        if (barcode != null && foodRepository.findByBarcode(barcode).filter(f -> !f.getId().equals(id)).isPresent()) {
            throw new BusinessException("Ese código de barras ya está en otro alimento.");
        }
        food.setName(r.name().trim());
        food.setSearchName(searchName);
        food.setBrand(brand);
        food.setCategory(blankToNull(r.category()));
        food.setKcal(r.kcal());
        food.setProtein(r.protein());
        food.setCarbs(r.carbs());
        food.setFat(r.fat());
        food.setFiber(r.fiber());
        food.setUnitGrams(r.unitGrams());
        food.setBarcode(barcode);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private Food getOrThrow(Long id) {
        return foodRepository.findById(id).orElseThrow(() -> new ResourceNotFoundException("Alimento no encontrado"));
    }
}
