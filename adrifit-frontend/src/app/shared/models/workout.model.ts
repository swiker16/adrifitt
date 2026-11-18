import { AssignedClient } from './library.model';

/** Series type of a block of an exercise (see shared/utils/blocks.ts for labels, colours and defaults). */
export type BlockType =
  | 'WARMUP'
  | 'NORMAL'
  | 'TOP_SET'
  | 'BACK_OFF'
  | 'REST_PAUSE'
  | 'DROP_SET'
  | 'MYO_REPS'
  | 'CLUSTER'
  | 'SUPERSET'
  | 'ISOMETRIC'
  | 'AMRAP'
  | 'CHAINED'
  | 'OTHER';

/** Label/value pair of an "Otro" block. */
export interface CustomField {
  label: string;
  value?: string | null;
}

/**
 * One stretch ("tramo") of a "Series encadenadas" block, in the order the client does them. The rest
 * is the one after this stretch (the last one has none); everything but the reps is optional.
 */
export interface ChainSegment {
  /** "10", "8-10". */
  reps: string;
  restSeconds?: number | null;
  /** Free text: "60 kg", "−10 %"… */
  load?: string | null;
  rir?: number | null;
  tempoUp?: number | null;
  tempoDown?: number | null;
  note?: string | null;
}

/**
 * One block of an exercise ("Aproximaciones 1 × 12 RIR 3", "Rest-pause 5 + 5 + 5"…). Flat: each type
 * uses only some fields; the API omits the empty ones.
 */
export interface ExerciseBlock {
  type: BlockType;
  title?: string | null;
  subtitle?: string | null;
  sets?: number | null;
  /** "12", "8-10", "12/10/8". */
  reps?: string | null;
  rir?: number | null;
  restSeconds?: number | null;
  /** Seconds of the concentric (↑) and eccentric (↓) phases. */
  tempoUp?: number | null;
  tempoDown?: number | null;
  /** Top Set / Back Off: target weight in kg (optional). */
  targetWeightKg?: number | null;
  /** Rest-pause: reps of each mini-set (5 + 5 + 5). */
  miniSets?: number[] | null;
  /** Rest between mini-sets (rest-pause, myo-reps) or the short rest of a cluster. */
  miniRestSeconds?: number | null;
  sameWeight?: boolean | null;
  rirFinal?: number | null;
  dropPercent?: number | null;
  drops?: number | null;
  finalReps?: string | null;
  activationReps?: string | null;
  /** Myo-reps mini-sets / cluster mini-sets per series. */
  miniSetCount?: number | null;
  miniReps?: string | null;
  /** Superset: exercise B and its reps (reps = exercise A). */
  partnerExercise?: string | null;
  partnerReps?: string | null;
  holdSeconds?: number | null;
  /** AMRAP time. */
  durationSeconds?: number | null;
  minReps?: number | null;
  /** Series encadenadas: the stretches, in order (sameWeight: the load stays; null: not said). */
  segments?: ChainSegment[] | null;
  fields?: CustomField[] | null;
  note?: string | null;
}

export interface WorkoutExercise {
  id?: number;
  exerciseName: string;
  /** Series that are logged: derived from the blocks by the server (warm-ups don't count). */
  sets: number;
  reps: number | null;
  rir?: number | null;
  restSeconds?: number | null;
  notes?: string | null;
  orderIndex: number;
  dayNumber?: number | null;
  dayName?: string | null;
  warmUpSets?: string | null;
  approxReps?: string | null;
  muscleGroup?: string | null;
  /** Always present in responses (derived from the legacy fields for old exercises). */
  blocks?: ExerciseBlock[] | null;
  /** Trainer's demonstration of the exercise (responses only; null: none). Played on demand. */
  demoVideo?: DemoVideoRef | null;
}

/** What a routine exercise carries of its demonstration video: nothing is loaded until it's played. */
export interface DemoVideoRef {
  id: number;
  durationSeconds: number | null;
}

/** Level of a routine (Principiante, Intermedio, Avanzado). */
export type WorkoutLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';

export interface Workout {
  id: number;
  name: string;
  description?: string | null;
  objective?: string | null;
  daysPerWeek?: number | null;
  level?: WorkoutLevel | null;
  durationWeeks?: number | null;
  createdAt: string;
  /** Last save (the createdAt of routines saved before it existed). */
  updatedAt?: string;
  exercises: WorkoutExercise[];
  /** Library only (GET /api/workouts): the first clients with it active, newest first (at most 3). */
  assignedClients?: AssignedClient[];
  /** Library only: how many clients have it active. */
  assignedCount?: number;
}

export interface WorkoutRequest {
  name: string;
  description?: string | null;
  objective?: string | null;
  daysPerWeek?: number | null;
  level?: WorkoutLevel | null;
  durationWeeks?: number | null;
  exercises: WorkoutExercise[];
}

export interface ClientWorkout {
  id: number;
  clientId: number;
  workout: Workout;
  assignedAt: string;
  endDate: string | null;
  active: boolean;
}

/** A client who has the routine active right now (GET /api/workouts/{id}/clients). */
export interface WorkoutClient {
  clientId: number;
  firstName: string;
  lastName: string;
  assignedAt: string;
}

export interface AssignWorkoutRequest {
  workoutId: number;
}
