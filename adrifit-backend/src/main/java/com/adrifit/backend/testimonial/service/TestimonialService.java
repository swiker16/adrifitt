package com.adrifit.backend.testimonial.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.event.ClientDeletedEvent;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.notification.event.NotificationEvents.TestimonialSubmitted;
import com.adrifit.backend.plan.domain.Plan;
import com.adrifit.backend.subscription.service.SubscriptionService;
import com.adrifit.backend.testimonial.domain.Testimonial;
import com.adrifit.backend.testimonial.dto.TestimonialDtos.CreateTestimonialRequest;
import com.adrifit.backend.testimonial.dto.TestimonialDtos.PublicTestimonial;
import com.adrifit.backend.testimonial.dto.TestimonialDtos.TestimonialResponse;
import com.adrifit.backend.testimonial.dto.TestimonialDtos.TestimonialSettings;
import com.adrifit.backend.common.settings.AppSetting;
import com.adrifit.backend.common.settings.AppSettingRepository;
import com.adrifit.backend.common.space.SpaceContext;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import com.adrifit.backend.testimonial.repository.TestimonialRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class TestimonialService {

    private final TestimonialRepository repository;
    private final ClientService clientService;
    private final SubscriptionService subscriptionService;
    private final com.adrifit.backend.common.space.SpaceGuard spaceGuard;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    private final AppSettingRepository settings;
    private final SpaceContext space;

    /** "Revisar antes de publicar", one value per space (the test trainer only changes his own). */
    static final String REQUIRE_APPROVAL = "testimonials.requireApproval";

    public TestimonialService(TestimonialRepository repository,
                              ClientService clientService,
                              SubscriptionService subscriptionService,
                              com.adrifit.backend.common.space.SpaceGuard spaceGuard,
                              ApplicationEventPublisher events,
                              Clock clock,
                              AppSettingRepository settings,
                              SpaceContext space) {
        this.settings = settings;
        this.space = space;
        this.spaceGuard = spaceGuard;
        this.events = events;
        this.clock = clock;
        this.repository = repository;
        this.clientService = clientService;
        this.subscriptionService = subscriptionService;
    }

    public List<PublicTestimonial> findPublic() {
        return repository.findPublicReal().stream()
                .map(t -> new PublicTestimonial(t.getId(), t.getAuthorName(), t.getPlanName(), t.getRating(),
                        t.getContent(), t.isPinned(), t.getCreatedAt()))
                .toList();
    }

    public TestimonialResponse findMine() {
        Client client = clientService.getCurrentClient();
        return repository.findByClientId(client.getId()).map(this::toResponse)
                .orElseThrow(() -> new ResourceNotFoundException("Todavía no has publicado tu reseña"));
    }

    /**
     * One review per client, ever. It stays hidden from the landing until the trainer approves it,
     * unless the trainer turned off "Revisar antes de publicar" (then it is published at once).
     */
    @Transactional
    public TestimonialResponse createMine(CreateTestimonialRequest request) {
        Client client = clientService.getCurrentClient();
        if (repository.existsByClientId(client.getId())) {
            throw new BusinessException("Ya has publicado tu reseña. Solo se puede publicar una vez.");
        }
        String lastInitial = client.getLastName() == null || client.getLastName().isBlank()
                ? "" : " " + client.getLastName().trim().substring(0, 1).toUpperCase() + ".";
        boolean publishNow = !requiresApproval(client.isSandbox());
        try {
            Testimonial saved = repository.saveAndFlush(Testimonial.builder()
                    .clientId(client.getId())
                    .authorName(client.getFirstName().trim() + lastInitial)
                    .planName(subscriptionService.findCurrent(client.getId()).map(s -> s.getPlan()).map(Plan::getName).orElse(null))
                    .rating(request.rating())
                    .content(request.content().trim())
                    .visible(publishNow)
                    .reviewedAt(publishNow ? Instant.now(clock) : null)
                    .build());
            events.publishEvent(new TestimonialSubmitted(client.getId(), saved.getRating(), publishNow));
            return toResponse(saved);
        } catch (DataIntegrityViolationException ex) {
            throw new BusinessException("Ya has publicado tu reseña. Solo se puede publicar una vez.");
        }
    }

    /** GDPR: withdrawn by the client (consent for publishing it can be withdrawn at any time, art. 7.3). */
    @Transactional
    public void deleteMine() {
        Client client = clientService.getCurrentClient();
        Testimonial t = repository.findByClientId(client.getId())
                .orElseThrow(() -> new ResourceNotFoundException("No tienes ninguna reseña publicada"));
        repository.delete(t);
    }

    public List<TestimonialResponse> findAll() {
        return repository.findAllByOrderByCreatedAtDesc().stream().map(this::toResponse).toList();
    }

    @Transactional
    public TestimonialResponse setVisibility(Long id, boolean visible) {
        Testimonial t = repository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado la reseña"));
        spaceGuard.requireClientSpace(t.getClientId(), "No se ha encontrado la reseña");
        t.setVisible(visible);
        if (!visible) {
            // A hidden review can't stay featured.
            t.setPinned(false);
        }
        t.setReviewedAt(Instant.now(clock));
        return toResponse(repository.save(t));
    }

    /** Features a visible review (the first on the landing; only one at a time) or stops featuring it. */
    @Transactional
    public List<TestimonialResponse> setPinned(Long id, boolean pinned) {
        Testimonial t = repository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado la reseña"));
        spaceGuard.requireClientSpace(t.getClientId(), "No se ha encontrado la reseña");
        if (pinned && !t.isVisible()) {
            throw new BusinessException("Solo puedes destacar una reseña que se ve en la web.");
        }
        if (pinned) {
            repository.unpinOthers(t.getId(), Boolean.TRUE.equals(spaceGuard.clientSandbox(t.getClientId())));
            t = repository.findById(id).orElseThrow();
        }
        t.setPinned(pinned);
        repository.saveAndFlush(t);
        return findAll();
    }

    /**
     * New order on the landing: the given ids get 1, 2, 3... The rest keep theirs. Every id must be a
     * review of the trainer's space (otherwise 404, like any other lookup by id).
     */
    @Transactional
    public List<TestimonialResponse> reorder(List<Long> ids) {
        List<Long> unique = ids.stream().distinct().toList();
        if (unique.isEmpty()) {
            return findAll();
        }
        Map<Long, Testimonial> found = repository.findAllInSpace(unique, currentSpace()).stream()
                .collect(Collectors.toMap(Testimonial::getId, Function.identity()));
        if (found.size() != unique.size()) {
            throw new ResourceNotFoundException("No se ha encontrado la reseña");
        }
        for (int i = 0; i < unique.size(); i++) {
            found.get(unique.get(i)).setDisplayOrder(i + 1);
        }
        repository.saveAllAndFlush(found.values());
        return findAll();
    }

    public TestimonialSettings getSettings() {
        return new TestimonialSettings(requiresApproval(currentSpace()));
    }

    @Transactional
    public TestimonialSettings updateSettings(TestimonialSettings request) {
        String key = settingKey(currentSpace());
        AppSetting s = settings.findById(key).orElseGet(AppSetting::new);
        s.setKey(key);
        s.setValue(String.valueOf(Boolean.TRUE.equals(request.requireApproval())));
        s.setUpdatedAt(Instant.now(clock));
        settings.save(s);
        return getSettings();
    }

    /** New reviews wait for the trainer (the default) unless he turned it off for that space. */
    boolean requiresApproval(boolean sandbox) {
        return settings.findById(settingKey(sandbox)).map(AppSetting::getValue)
                .map(v -> !"false".equalsIgnoreCase(v.trim()))
                .orElse(true);
    }

    private static String settingKey(boolean sandbox) {
        return sandbox ? REQUIRE_APPROVAL + ".sandbox" : REQUIRE_APPROVAL;
    }

    /** Space of the trainer making the request (the real one when there is none). */
    private boolean currentSpace() {
        return space.trainerSpace().orElse(false);
    }

    @EventListener
    @Transactional
    public void onClientDeleted(ClientDeletedEvent event) {
        repository.findByClientId(event.clientId()).ifPresent(repository::delete);
    }

    private TestimonialResponse toResponse(Testimonial t) {
        return new TestimonialResponse(t.getId(), t.getClientId(), t.getAuthorName(), t.getPlanName(), t.getRating(),
                t.getContent(), t.isVisible(), t.getReviewedAt() == null, t.isPinned(), t.getDisplayOrder(), t.getCreatedAt());
    }
}
