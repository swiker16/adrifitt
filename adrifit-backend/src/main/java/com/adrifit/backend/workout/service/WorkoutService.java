package com.adrifit.backend.workout.service;

import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.event.ClientDeletedEvent;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.library.TemplateAssignees;
import com.adrifit.backend.plan.domain.Plan;
import com.adrifit.backend.subscription.service.SubscriptionService;
import com.adrifit.backend.common.security.SecurityUtils;
import com.adrifit.backend.user.service.UserService;
import com.adrifit.backend.workout.domain.ClientWorkout;
import com.adrifit.backend.workout.domain.Workout;
import com.adrifit.backend.workout.domain.WorkoutExercise;
import com.adrifit.backend.workout.domain.WorkoutLevel;
import com.adrifit.backend.workout.dto.AssignWorkoutRequest;
import com.adrifit.backend.workout.dto.ClientWorkoutResponse;
import com.adrifit.backend.workout.dto.CreateWorkoutRequest;
import com.adrifit.backend.workout.dto.WorkoutClientResponse;
import com.adrifit.backend.workout.dto.WorkoutExerciseRequest;
import com.adrifit.backend.workout.dto.WorkoutResponse;
import com.adrifit.backend.workout.mapper.WorkoutMapper;
import com.adrifit.backend.workout.repository.ClientWorkoutRepository;
import com.adrifit.backend.workout.repository.WorkoutRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.context.event.EventListener;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class WorkoutService {

    private final WorkoutRepository workoutRepository;
    private final ClientWorkoutRepository clientWorkoutRepository;
    private final WorkoutMapper workoutMapper;
    private final ClientService clientService;
    private final UserService userService;
    private final SubscriptionService subscriptionService;
    private final com.adrifit.backend.common.space.SpaceGuard spaceGuard;
    private final com.adrifit.backend.common.space.SpaceContext space;
    private final Clock clock;

    public WorkoutService(WorkoutRepository workoutRepository,
                          ClientWorkoutRepository clientWorkoutRepository,
                          WorkoutMapper workoutMapper,
                          ClientService clientService,
                          UserService userService,
                          SubscriptionService subscriptionService,
                          com.adrifit.backend.common.space.SpaceGuard spaceGuard,
                          com.adrifit.backend.common.space.SpaceContext space,
                          Clock clock) {
        this.clock = clock;
        this.spaceGuard = spaceGuard;
        this.space = space;
        this.workoutRepository = workoutRepository;
        this.clientWorkoutRepository = clientWorkoutRepository;
        this.workoutMapper = workoutMapper;
        this.clientService = clientService;
        this.userService = userService;
        this.subscriptionService = subscriptionService;
    }

    /**
     * The trainer's library: every routine of his space with who has it active (first 3 and how many),
     * from one query for all the routines.
     */
    public List<WorkoutResponse> findAll() {
        Map<Long, TemplateAssignees> assignees = TemplateAssignees.byTemplate(
                clientWorkoutRepository.findActiveAssignees(space.trainerSpace().orElse(false)));
        return workoutRepository.findAllByOrderByCreatedAtDesc().stream()
                .map(w -> workoutMapper.toResponse(w, assignees.getOrDefault(w.getId(), TemplateAssignees.NONE)))
                .toList();
    }

    public WorkoutResponse findById(Long id) {
        Workout workout = getOrThrow(id);
        if (!SecurityUtils.isTrainer()) {
            Long clientId = getCurrentClientId();
            boolean assigned = clientWorkoutRepository.findAllByClientIdOrderByAssignedAtDesc(clientId).stream()
                    .anyMatch(cw -> cw.getWorkout().getId().equals(id));
            if (!assigned) {
                throw new ResourceNotFoundException("No se ha encontrado la rutina (puede que se haya eliminado)");
            }
        }
        return workoutMapper.toResponse(workout);
    }

    /**
     * Trainer: any workout/client. Client: only its own active workout and only if its plan
     * includes PDF export.
     */
    public void assertCanExportPdf(Long workoutId, Long clientId) {
        clientService.assertCanAccess(clientId);
        if (SecurityUtils.isTrainer()) {
            return;
        }
        boolean isActive = clientWorkoutRepository.findByClientIdAndActiveTrue(clientId)
                .map(cw -> cw.getWorkout().getId().equals(workoutId))
                .orElse(false);
        if (!isActive) {
            throw new ResourceNotFoundException("No se ha encontrado la rutina (puede que se haya eliminado)");
        }
        subscriptionService.requireFeature(clientId, Plan::isPdfExportEnabled,
                "Tu plan actual no incluye la exportación a PDF");
    }

    @EventListener
    @Transactional
    public void onClientDeleted(ClientDeletedEvent event) {
        clientWorkoutRepository.deleteAll(clientWorkoutRepository.findAllByClientIdOrderByAssignedAtDesc(event.clientId()));
    }

    @Transactional
    public WorkoutResponse create(CreateWorkoutRequest request) {
        Workout workout = Workout.builder()
                .name(request.name())
                .description(request.description())
                .objective(request.objective())
                .daysPerWeek(request.daysPerWeek())
                .level(level(request.level()))
                .durationWeeks(request.durationWeeks())
                .build();
        applyExercises(workout, request.exercises());
        return workoutMapper.toResponse(workoutRepository.save(workout));
    }

    @Transactional
    public WorkoutResponse update(Long id, CreateWorkoutRequest request) {
        Workout workout = getOrThrow(id);
        rejectSaveWithoutBlocks(workout, request);
        workout.setName(request.name());
        workout.setDescription(request.description());
        workout.setObjective(request.objective());
        workout.setDaysPerWeek(request.daysPerWeek());
        workout.setLevel(level(request.level()));
        workout.setDurationWeeks(request.durationWeeks());
        // Also when only the exercises change (the routine row itself would not be written).
        workout.setUpdatedAt(Instant.now(clock));
        workout.getExercises().clear();
        applyExercises(workout, request.exercises());
        return workoutMapper.toResponse(workoutRepository.save(workout));
    }

    /**
     * The current editor always sends blocks. A save without any block for a routine that has them comes
     * from an app still on the previous version (an open tab, an installed app not updated yet): saving
     * it would silently turn every rest-pause, drop set, tempo... into plain series, so it is refused.
     */
    private static void rejectSaveWithoutBlocks(Workout workout, CreateWorkoutRequest request) {
        if (request.exercises() == null || request.exercises().isEmpty()
                || request.exercises().stream().anyMatch(WorkoutExerciseRequest::hasBlocks)) {
            return;
        }
        if (workout.getExercises().stream().anyMatch(e -> e.getBlocksJson() != null && !e.getBlocksJson().isBlank())) {
            throw new com.adrifit.backend.common.exception.BusinessException(
                    "Esta rutina usa tipos de serie (bloques): recarga la página para actualizar la app y vuelve a guardarla.");
        }
    }

    @Transactional
    public void delete(Long id) {
        Workout workout = getOrThrow(id);
        List<ClientWorkout> assignments = clientWorkoutRepository.findAllByWorkoutId(id);
        if (assignments.stream().anyMatch(ClientWorkout::isActive)) {
            throw new com.adrifit.backend.common.exception.BusinessException(
                    "Esta rutina está asignada a algún cliente. Asígnale otra antes de eliminarla.");
        }
        // Past assignments are removed; logged sessions keep a snapshot of the routine name.
        clientWorkoutRepository.deleteAll(assignments);
        workoutRepository.delete(workout);
    }

    @Transactional
    public WorkoutResponse duplicate(Long id) {
        Workout source = getOrThrow(id);
        Workout copy = Workout.builder()
                .name(source.getName() + " (copia)")
                .description(source.getDescription())
                .objective(source.getObjective())
                .daysPerWeek(source.getDaysPerWeek())
                .level(source.getLevel())
                .durationWeeks(source.getDurationWeeks())
                .build();
        source.getExercises().forEach(e -> {
            WorkoutExercise ex = WorkoutExercise.builder()
                    .workout(copy)
                    .exerciseName(e.getExerciseName())
                    .sets(e.getSets())
                    .reps(e.getReps())
                    .rir(e.getRir())
                    .restSeconds(e.getRestSeconds())
                    .notes(e.getNotes())
                    .orderIndex(e.getOrderIndex())
                    .dayNumber(e.getDayNumber())
                    .dayName(e.getDayName())
                    .warmUpSets(e.getWarmUpSets())
                    .approxReps(e.getApproxReps())
                    .blocksJson(e.getBlocksJson())
                    .muscleGroup(e.getMuscleGroup())
                    .build();
            copy.getExercises().add(ex);
        });
        return workoutMapper.toResponse(workoutRepository.save(copy));
    }

    @Transactional
    public ClientWorkoutResponse assignToClient(Long clientId, AssignWorkoutRequest request) {
        clientService.getEntityById(clientId);
        Workout workout = getOrThrow(request.workoutId());

        clientWorkoutRepository.findByClientIdAndActiveTrue(clientId).ifPresent(cw -> {
            cw.setActive(false);
            cw.setEndDate(LocalDate.now(clock));
            clientWorkoutRepository.save(cw);
        });

        ClientWorkout cw = ClientWorkout.builder()
                .clientId(clientId)
                .workout(workout)
                .active(true)
                .build();
        return workoutMapper.toClientWorkoutResponse(clientWorkoutRepository.save(cw));
    }

    public ClientWorkoutResponse getActiveForClient(Long clientId) {
        assertCanAccessClient(clientId);
        return clientWorkoutRepository.findByClientIdAndActiveTrue(clientId)
                .map(workoutMapper::toClientWorkoutResponse)
                .orElseThrow(() -> new ResourceNotFoundException("No active workout for client: " + clientId));
    }

    public ClientWorkoutResponse getMyWorkout() {
        Long clientId = getCurrentClientId();
        return getActiveForClient(clientId);
    }

    /** Clients who have the routine as their active one ("La usan ahora"): 404 for a routine of the other space. */
    public List<WorkoutClientResponse> getActiveClients(Long workoutId) {
        getOrThrow(workoutId);
        return clientWorkoutRepository.findActiveClientsOfWorkout(workoutId);
    }

    public List<ClientWorkoutResponse> getHistoryForClient(Long clientId) {
        clientService.assertCanAccess(clientId);
        return clientWorkoutRepository.findAllByClientIdOrderByAssignedAtDesc(clientId)
                .stream().map(workoutMapper::toClientWorkoutResponse).toList();
    }

    public Workout getEntityById(Long id) {
        return getOrThrow(id);
    }

    /**
     * Exercises with blocks store them and get the legacy columns derived from them (the sets sent are
     * ignored); exercises without blocks (older app versions) are stored as sent.
     */
    private void applyExercises(Workout workout, List<WorkoutExerciseRequest> requests) {
        if (requests == null) return;
        List<WorkoutExercise> list = new ArrayList<>();
        for (int i = 0; i < requests.size(); i++) {
            WorkoutExerciseRequest r = requests.get(i);
            WorkoutExercise exercise = WorkoutExercise.builder()
                    .workout(workout)
                    .exerciseName(r.exerciseName().trim())
                    .muscleGroup(r.muscleGroup() == null || r.muscleGroup().isBlank() ? null : r.muscleGroup().trim())
                    .notes(r.notes())
                    .orderIndex(r.orderIndex() != null ? r.orderIndex() : i)
                    .dayNumber(r.dayNumber())
                    .dayName(r.dayName())
                    .build();
            if (r.hasBlocks()) {
                workoutMapper.applyBlocks(exercise, r.blocks());
            } else {
                exercise.setSets(r.sets());
                exercise.setReps(r.reps());
                exercise.setRir(r.rir());
                exercise.setRestSeconds(r.restSeconds());
                exercise.setWarmUpSets(r.warmUpSets());
                exercise.setApproxReps(r.approxReps());
            }
            list.add(exercise);
        }
        workout.getExercises().addAll(list);
    }

    /** Validated by the request ({@code @Pattern}); blank = no level. */
    private static WorkoutLevel level(String value) {
        return value == null || value.isBlank() ? null : WorkoutLevel.valueOf(value);
    }

    /** Also for ids sent in the body (assign) and the routine of the PDF: never one of the other space. */
    private Workout getOrThrow(Long id) {
        String notFound = "No se ha encontrado la rutina (puede que se haya eliminado)";
        Workout workout = workoutRepository.findById(id).orElseThrow(() -> new ResourceNotFoundException(notFound));
        spaceGuard.requireSameSpace(workout.isSandbox(), notFound);
        return workout;
    }

    private void assertCanAccessClient(Long clientId) {
        if (SecurityUtils.isTrainer()) {
            clientService.getEntityById(clientId);   // exists and is in the trainer's space
            return;
        }
        if (!getCurrentClientId().equals(clientId)) {
            throw new AccessDeniedException("You can only access your own workout");
        }
    }

    private Long getCurrentClientId() {
        return clientService.getByUserId(userService.getCurrentUser().getId()).getId();
    }
}
