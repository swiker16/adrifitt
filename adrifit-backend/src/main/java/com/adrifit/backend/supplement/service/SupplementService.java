package com.adrifit.backend.supplement.service;

import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.notification.event.NotificationEvents.ClientNotice;
import com.adrifit.backend.supplement.domain.ClientSupplement;
import com.adrifit.backend.supplement.domain.ClientSupplementNotes;
import com.adrifit.backend.supplement.dto.SupplementDtos.SupplementNotesResponse;
import com.adrifit.backend.supplement.repository.ClientSupplementNotesRepository;
import com.adrifit.backend.supplement.dto.SupplementDtos.SupplementRequest;
import com.adrifit.backend.supplement.dto.SupplementDtos.SupplementResponse;
import com.adrifit.backend.supplement.repository.ClientSupplementRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The client's supplementation: the trainer writes it, the client reads it (and sets reminders). */
@Service
@Transactional(readOnly = true)
public class SupplementService {

    /** Enough for any real plan; stops a runaway list. */
    static final int MAX_PER_CLIENT = 30;

    private final ClientSupplementRepository repository;
    private final ClientSupplementNotesRepository notesRepository;
    private final ClientService clientService;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public SupplementService(ClientSupplementRepository repository, ClientSupplementNotesRepository notesRepository,
                             ClientService clientService, ApplicationEventPublisher events, Clock clock) {
        this.repository = repository;
        this.notesRepository = notesRepository;
        this.clientService = clientService;
        this.events = events;
        this.clock = clock;
    }

    /** The trainer (any client of its space) or the client itself. */
    public List<SupplementResponse> listFor(Long clientId) {
        clientService.assertCanAccess(clientId);
        return repository.findByClientIdOrderByOrderIndexAscIdAsc(clientId).stream().map(SupplementService::toResponse).toList();
    }

    public List<SupplementResponse> mine() {
        return listFor(clientService.getCurrentClientId());
    }

    /** Trainer: adds one and tells the client. */
    @Transactional
    public SupplementResponse create(Long clientId, SupplementRequest request) {
        clientService.assertCanAccess(clientId);
        if (repository.countByClientId(clientId) >= MAX_PER_CLIENT) {
            throw new BusinessException("Como mucho " + MAX_PER_CLIENT + " suplementos por cliente");
        }
        Instant now = Instant.now(clock);
        ClientSupplement s = ClientSupplement.builder().clientId(clientId)
                .orderIndex((int) repository.countByClientId(clientId))
                .createdAt(now).build();
        apply(s, request, now);
        ClientSupplement saved = repository.save(s);
        String detail = joined(saved.getDose(), saved.getTiming());
        events.publishEvent(new ClientNotice(clientId, "Nueva suplementación de tu entrenador",
                saved.getName() + (detail.isEmpty() ? "" : " · " + detail), "/client/supplements", "supplements"));
        return toResponse(saved);
    }

    @Transactional
    public SupplementResponse update(Long clientId, Long id, SupplementRequest request) {
        clientService.assertCanAccess(clientId);
        ClientSupplement s = repository.findByIdAndClientId(id, clientId)
                .orElseThrow(() -> new ResourceNotFoundException("Ese suplemento ya no existe"));
        apply(s, request, Instant.now(clock));
        return toResponse(repository.save(s));
    }

    /** Its reminders go with it. */
    @Transactional
    public void delete(Long clientId, Long id) {
        clientService.assertCanAccess(clientId);
        repository.findByIdAndClientId(id, clientId).ifPresent(repository::delete);
    }

    // ── Description of the supplementation as a whole ─────────────────────────

    /** The trainer (any client of its space) or the client itself. */
    public SupplementNotesResponse notesFor(Long clientId) {
        clientService.assertCanAccess(clientId);
        return notesRepository.findById(clientId)
                .map(n -> new SupplementNotesResponse(n.getNotes(), n.getUpdatedAt()))
                .orElse(new SupplementNotesResponse(null, null));
    }

    public SupplementNotesResponse myNotes() {
        return notesFor(clientService.getCurrentClientId());
    }

    /** Trainer: writes it (empty removes it); the client is told when there is something new to read. */
    @Transactional
    public SupplementNotesResponse saveNotes(Long clientId, String notes) {
        clientService.assertCanAccess(clientId);
        String text = blankToNull(notes);
        java.util.Optional<ClientSupplementNotes> current = notesRepository.findById(clientId);
        if (text == null) {
            current.ifPresent(notesRepository::delete);
            return new SupplementNotesResponse(null, null);
        }
        if (current.isPresent() && text.equals(current.get().getNotes())) {
            return new SupplementNotesResponse(text, current.get().getUpdatedAt());
        }
        ClientSupplementNotes saved = notesRepository.save(ClientSupplementNotes.builder()
                .clientId(clientId).notes(text).updatedAt(Instant.now(clock)).build());
        String preview = text.length() > 120 ? text.substring(0, 117) + "…" : text;
        events.publishEvent(new ClientNotice(clientId, "Indicaciones de suplementación de tu entrenador", preview,
                "/client/supplements", "supplements"));
        return new SupplementNotesResponse(saved.getNotes(), saved.getUpdatedAt());
    }

    /** A supplement of the logged-in client (for its reminders). */
    public ClientSupplement mineById(Long clientId, Long id) {
        return repository.findByIdAndClientId(id, clientId)
                .orElseThrow(() -> new ResourceNotFoundException("Ese suplemento ya no está en tu plan"));
    }

    private static void apply(ClientSupplement s, SupplementRequest r, Instant now) {
        s.setName(r.name().strip());
        s.setDose(blankToNull(r.dose()));
        s.setTiming(blankToNull(r.timing()));
        s.setNotes(blankToNull(r.notes()));
        s.setSuggestedTime(blankToNull(r.suggestedTime()));
        s.setUpdatedAt(now);
    }

    private static String blankToNull(String v) {
        return v == null || v.isBlank() ? null : v.strip();
    }

    private static String joined(String a, String b) {
        return String.join(" · ", java.util.stream.Stream.of(a, b).filter(x -> x != null && !x.isBlank()).toList());
    }

    static SupplementResponse toResponse(ClientSupplement s) {
        return new SupplementResponse(s.getId(), s.getName(), s.getDose(), s.getTiming(), s.getNotes(), s.getSuggestedTime(),
                s.getUpdatedAt());
    }
}
