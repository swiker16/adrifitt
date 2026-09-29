package com.adrifit.backend.plan.service;

import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.plan.domain.Plan;
import com.adrifit.backend.plan.dto.CreatePlanRequest;
import com.adrifit.backend.plan.dto.PlanResponse;
import com.adrifit.backend.plan.dto.UpdatePlanRequest;
import com.adrifit.backend.plan.mapper.PlanMapper;
import com.adrifit.backend.plan.repository.PlanRepository;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class PlanService {

    private final com.adrifit.backend.common.space.SpaceContext space;

    private final PlanRepository planRepository;
    private final PlanMapper planMapper;

    public PlanService(PlanRepository planRepository, PlanMapper planMapper,
            com.adrifit.backend.common.space.SpaceContext space) {
        this.space = space;
        this.planRepository = planRepository;
        this.planMapper = planMapper;
    }

    @Transactional
    public PlanResponse create(CreatePlanRequest request) {
        space.requireRealTrainer();
        if (planRepository.existsByNameIgnoreCase(request.name())) {
            throw new BusinessException("Ya existe un plan con ese nombre");
        }
        Plan plan = planRepository.save(Plan.builder()
                .name(request.name())
                .description(request.description())
                .monthlyPrice(request.monthlyPrice())
                .quarterlyPrice(request.quarterlyPrice())
                .semiannualPrice(request.semiannualPrice())
                .annualPrice(request.annualPrice())
                .features(normalizeFeatures(request.features()))
                .reviewFrequencyDays(request.reviewFrequencyDays())
                .messagingEnabled(request.messagingEnabled())
                .analyticsEnabled(request.analyticsEnabled())
                .pdfExportEnabled(request.pdfExportEnabled())
                .prioritySupport(request.prioritySupport())
                .bodyMeasurements(request.bodyMeasurements())
                .active(true)
                .build());
        return planMapper.toResponse(plan);
    }

    public List<PlanResponse> findAll(boolean activeOnly) {
        List<Plan> plans = activeOnly
                ? planRepository.findByActiveTrueOrderByMonthlyPriceAsc()
                : planRepository.findAllByOrderByMonthlyPriceAsc();
        return plans.stream().map(planMapper::toResponse).toList();
    }

    public PlanResponse findById(Long id) {
        return planMapper.toResponse(getPlanOrThrow(id));
    }

    @Transactional
    public PlanResponse update(Long id, UpdatePlanRequest request) {
        space.requireRealTrainer();
        Plan plan = getPlanOrThrow(id);
        plan.setName(request.name());
        plan.setDescription(request.description());
        plan.setMonthlyPrice(request.monthlyPrice());
        plan.setQuarterlyPrice(request.quarterlyPrice());
        plan.setSemiannualPrice(request.semiannualPrice());
        plan.setAnnualPrice(request.annualPrice());
        plan.setFeatures(normalizeFeatures(request.features()));
        plan.setReviewFrequencyDays(request.reviewFrequencyDays());
        plan.setMessagingEnabled(request.messagingEnabled());
        plan.setAnalyticsEnabled(request.analyticsEnabled());
        plan.setPdfExportEnabled(request.pdfExportEnabled());
        plan.setPrioritySupport(request.prioritySupport());
        plan.setBodyMeasurements(request.bodyMeasurements());
        plan.setActive(request.active());
        return planMapper.toResponse(planRepository.save(plan));
    }

    @Transactional
    public PlanResponse setActive(Long id, boolean active) {
        space.requireRealTrainer();
        Plan plan = getPlanOrThrow(id);
        plan.setActive(active);
        return planMapper.toResponse(planRepository.save(plan));
    }

    @Transactional
    public void deletePermanently(Long id) {
        space.requireRealTrainer();
        Plan plan = getPlanOrThrow(id);
        if (planRepository.countActiveSubscriptionsByPlanId(id) > 0) {
            throw new BusinessException("No se puede eliminar un plan con suscripciones activas");
        }
        if (planRepository.countSubscriptionsByPlanId(id) > 0) {
            // Past subscriptions (and their payments) reference the plan: keep it for the history.
            throw new BusinessException("Este plan tiene historial de suscripciones. Desactívalo en lugar de eliminarlo.");
        }
        planRepository.delete(plan);
    }

    public Plan getEntityById(Long id) {
        return getPlanOrThrow(id);
    }

    private static String normalizeFeatures(String features) {
        if (features == null) {
            return null;
        }
        String cleaned = features.lines().map(String::trim).filter(l -> !l.isEmpty())
                .map(l -> l.replaceFirst("^[·•\\-*]\\s*", ""))
                .reduce((a, b) -> a + "\n" + b).orElse("");
        return cleaned.isEmpty() ? null : cleaned;
    }

    private Plan getPlanOrThrow(Long id) {
        return planRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado el plan (puede que se haya eliminado)"));
    }
}
