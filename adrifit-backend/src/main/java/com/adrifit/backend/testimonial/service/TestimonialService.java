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

    public TestimonialService(TestimonialRepository repository,
                              ClientService clientService,
                              SubscriptionService subscriptionService,
                              com.adrifit.backend.common.space.SpaceGuard spaceGuard,
                              ApplicationEventPublisher events,
                              Clock clock) {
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
                        t.getContent(), t.getCreatedAt()))
                .toList();
    }

    public TestimonialResponse findMine() {
        Client client = clientService.getCurrentClient();
        return repository.findByClientId(client.getId()).map(this::toResponse)
                .orElseThrow(() -> new ResourceNotFoundException("Todavía no has publicado tu reseña"));
    }

    /** One review per client, ever. It stays hidden from the landing until the trainer approves it. */
    @Transactional
    public TestimonialResponse createMine(CreateTestimonialRequest request) {
        Client client = clientService.getCurrentClient();
        if (repository.existsByClientId(client.getId())) {
            throw new BusinessException("Ya has publicado tu reseña. Solo se puede publicar una vez.");
        }
        String lastInitial = client.getLastName() == null || client.getLastName().isBlank()
                ? "" : " " + client.getLastName().trim().substring(0, 1).toUpperCase() + ".";
        try {
            Testimonial saved = repository.saveAndFlush(Testimonial.builder()
                    .clientId(client.getId())
                    .authorName(client.getFirstName().trim() + lastInitial)
                    .planName(subscriptionService.findCurrent(client.getId()).map(s -> s.getPlan()).map(Plan::getName).orElse(null))
                    .rating(request.rating())
                    .content(request.content().trim())
                    .visible(false)
                    .build());
            events.publishEvent(new TestimonialSubmitted(client.getId(), saved.getRating()));
            return toResponse(saved);
        } catch (DataIntegrityViolationException ex) {
            throw new BusinessException("Ya has publicado tu reseña. Solo se puede publicar una vez.");
        }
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
        t.setReviewedAt(Instant.now(clock));
        return toResponse(repository.save(t));
    }

    @EventListener
    @Transactional
    public void onClientDeleted(ClientDeletedEvent event) {
        repository.findByClientId(event.clientId()).ifPresent(repository::delete);
    }

    private TestimonialResponse toResponse(Testimonial t) {
        return new TestimonialResponse(t.getId(), t.getClientId(), t.getAuthorName(), t.getPlanName(), t.getRating(),
                t.getContent(), t.isVisible(), t.getReviewedAt() == null, t.getCreatedAt());
    }
}
