package com.adrifit.backend.food.service;

import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.space.SpaceGuard;
import com.adrifit.backend.food.catalog.FoodCsv;
import com.adrifit.backend.food.domain.TrainerFood;
import com.adrifit.backend.food.dto.TrainerFoodDtos.TrainerFoodRequest;
import com.adrifit.backend.food.dto.TrainerFoodDtos.TrainerFoodResponse;
import com.adrifit.backend.food.repository.TrainerFoodRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The trainer's own foods (library › Alimentos): products that are not in the Open Food Facts catalog, and
 * his corrections of catalog products (deleting one brings the original back).
 * Diets copy the values of a food when it is picked, so editing or deleting one never changes a diet.
 */
@Service
@Transactional(readOnly = true)
public class TrainerFoodService {

    private static final String NOT_FOUND = "No se ha encontrado el alimento (puede que se haya eliminado)";
    private static final int SEARCH_MAX = 700;

    private final TrainerFoodRepository repository;
    private final SpaceGuard spaceGuard;
    private final JdbcTemplate jdbc;

    public TrainerFoodService(TrainerFoodRepository repository, SpaceGuard spaceGuard, JdbcTemplate jdbc) {
        this.repository = repository;
        this.spaceGuard = spaceGuard;
        this.jdbc = jdbc;
    }

    /** The foods of the trainer's space, by name. */
    public List<TrainerFoodResponse> findAll() {
        return repository.findAllByOrderByNameAscIdAsc().stream().map(TrainerFoodService::toResponse).toList();
    }

    /**
     * A new food of the trainer. With {@code replacesFoodId} it is his correction of that Open Food Facts
     * product; correcting the same product again changes the correction he already has.
     */
    @Transactional
    public TrainerFoodResponse create(TrainerFoodRequest request) {
        Long replaces = request.replacesFoodId();
        TrainerFood food = new TrainerFood();
        if (replaces != null) {
            Long found = jdbc.queryForObject("SELECT COUNT(*) FROM food_products WHERE id = ?", Long.class, replaces);
            if (found == null || found == 0) {
                throw new ResourceNotFoundException("No se ha encontrado ese producto de Open Food Facts");
            }
            food = repository.findFirstByReplacesFoodId(replaces).orElseGet(TrainerFood::new);
            food.setReplacesFoodId(replaces);
        }
        apply(food, request);
        return toResponse(repository.save(food));
    }

    @Transactional
    public TrainerFoodResponse update(Long id, TrainerFoodRequest request) {
        TrainerFood food = getOrThrow(id);
        apply(food, request);
        return toResponse(repository.save(food));
    }

    @Transactional
    public void delete(Long id) {
        repository.delete(getOrThrow(id));
    }

    private TrainerFood getOrThrow(Long id) {
        TrainerFood food = repository.findById(id).orElseThrow(() -> new ResourceNotFoundException(NOT_FOUND));
        spaceGuard.requireSameSpace(food.isSandbox(), NOT_FOUND);
        return food;
    }

    private static void apply(TrainerFood food, TrainerFoodRequest r) {
        BigDecimal protein = value(r.protein());
        BigDecimal carbs = value(r.carbs());
        BigDecimal fat = value(r.fat());
        // Grams of each macro in 100 g of product: together they can't weigh more than the product.
        if (protein.add(carbs).add(fat).compareTo(BigDecimal.valueOf(100.5)) > 0) {
            throw new BusinessException("Proteínas, hidratos y grasas suman más de 100 g por cada 100 g: revisa la etiqueta");
        }
        food.setName(r.name().strip());
        food.setBrand(blankToNull(r.brand()));
        food.setSupermarket(blankToNull(r.supermarket()));
        food.setQuantity(blankToNull(r.quantity()));
        food.setKcal(value(r.kcal()));
        food.setProtein(protein);
        food.setCarbs(carbs);
        food.setFat(fat);
        food.setUnitGrams(r.unitGrams() == null ? null : value(r.unitGrams()));
        String text = FoodSearchTerms.normalize(String.join(" ", food.getName(), nz(food.getBrand()), nz(food.getSupermarket())));
        food.setSearchText(text.length() > SEARCH_MAX ? text.substring(0, SEARCH_MAX) : text);
        food.setSupermarketKeys(FoodCsv.supermarketKeys(food.getSupermarket()));
    }

    private static BigDecimal value(BigDecimal v) {
        return v.setScale(2, RoundingMode.HALF_UP);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }

    static TrainerFoodResponse toResponse(TrainerFood f) {
        return new TrainerFoodResponse(f.getId(), f.getName(), f.getBrand(), f.getSupermarket(), f.getQuantity(), f.getKcal(),
                f.getProtein(), f.getCarbs(), f.getFat(), f.getUnitGrams(), f.getReplacesFoodId(), f.getCreatedAt(), f.getUpdatedAt());
    }
}
