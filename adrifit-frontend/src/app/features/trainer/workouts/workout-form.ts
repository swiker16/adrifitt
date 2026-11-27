import { apiErrorMessage } from '../../../shared/utils/download';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { Component, DestroyRef, ElementRef, HostListener, Injector, NgZone, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DraftNotice } from '../../../shared/components/draft-notice';
import { autosaveForm, drafts, savedAgo } from '../../../shared/utils/drafts';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { WorkoutService } from '../../../core/services/workout.service';
import { ExerciseVideoService } from '../../../core/services/exercise-video.service';
import { NotifyService } from '../../../core/services/notify.service';
import { ExerciseVideo } from '../../../shared/models/video.model';
import { exerciseKey } from '../../../shared/utils/exercise-key';
import { DemoVideoButton } from '../../../shared/components/demo-video-button';
import { VideoUploadDialog } from '../../../shared/components/video-upload-dialog';
import { BlockType, ChainSegment, ExerciseBlock, Workout, WorkoutExercise, WorkoutLevel } from '../../../shared/models/workout.model';
import {
  BLOCK_TYPE_LIST,
  BlockTypeMeta,
  MAX_BLOCKS,
  MAX_SEGMENTS,
  MIN_SEGMENTS,
  MUSCLE_GROUPS,
  REPS_PATTERN,
  blockChip,
  blockDetails,
  blockLabel,
  blockMeta,
  blockSubtitle,
  blockSummary,
  cleanBlock,
  defaultBlock,
  estimatedMinutes,
  weeklySetsByMuscle,
  workSets,
} from '../../../shared/utils/blocks';
import { CatalogItem, ExerciseCatalog, fold } from './exercise-catalog';
import { MuscleVolume } from './muscle-volume';
import { ConfirmService } from '../../../core/services/confirm.service';

/** Editable stretch of a "Series encadenadas": everything but the reps can stay empty. */
interface SegmentForm {
  reps: string;
  restSeconds: number | null;
  load: string;
  rir: number | null;
  tempoUp: number | null;
  tempoDown: number | null;
  note: string;
}

/** Load of a chain: '' not said, 'same' kept in every stretch, 'varies' changes (each stretch its own). */
type LoadMode = '' | 'same' | 'varies';

/** Editable value of a block: numbers as numbers, mini-series as "5+5+5", AMRAP time in minutes. */
interface BlockForm {
  type: BlockType;
  title: string;
  subtitle: string;
  sets: number | null;
  reps: string;
  rir: number | null;
  restSeconds: number | null;
  tempoUp: number | null;
  tempoDown: number | null;
  targetWeightKg: number | null;
  miniSets: string;
  miniRestSeconds: number | null;
  sameWeight: boolean;
  rirFinal: number | null;
  dropPercent: number | null;
  drops: number | null;
  finalReps: string;
  activationReps: string;
  miniSetCount: number | null;
  miniReps: string;
  partnerExercise: string;
  partnerReps: string;
  holdSeconds: number | null;
  durationMin: number | null;
  minReps: number | null;
  segments: SegmentForm[];
  loadMode: LoadMode;
  fields: { label: string; value: string }[];
  note: string;
}

interface ExerciseForm {
  exerciseName: string;
  muscleGroup: string;
  notes: string;
  blocks: BlockForm[];
}

interface DayForm {
  dayName: string;
  dayNumber: number | null;
  exercises: ExerciseForm[];
}

interface RoutineForm {
  name: string;
  description: string;
  objective: string;
  daysPerWeek: number | null;
  level: WorkoutLevel | null;
  durationWeeks: number | null;
  days: DayForm[];
}

type FieldKind = 'int' | 'kg' | 'reps' | 'text' | 'mini' | 'switch' | 'minutes' | 'fields' | 'segments' | 'load';

/** A type-specific input of a block card. */
interface FieldSpec {
  key: keyof BlockForm;
  label: string;
  kind: FieldKind;
  unit?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  /** Takes the whole row. */
  wide?: boolean;
  /** Width on computers (px): the label fits in one line. */
  w?: number;
}

const SETS: FieldSpec = { key: 'sets', label: 'Series', kind: 'int', min: 1, max: 20, w: 64 };
const REPS: FieldSpec = { key: 'reps', label: 'Reps', kind: 'reps', placeholder: '8-10', w: 72 };
const RIR: FieldSpec = { key: 'rir', label: 'RIR', kind: 'int', min: 0, max: 10, w: 56 };
const REST: FieldSpec = { key: 'restSeconds', label: 'Descanso', kind: 'int', unit: 's', min: 0, max: 900, w: 78 };
const WEIGHT: FieldSpec = { key: 'targetWeightKg', label: 'Peso objetivo', kind: 'kg', unit: 'kg', min: 0, max: 1000, w: 100 };

const FIELDS: Record<BlockType, FieldSpec[]> = {
  WARMUP: [SETS, { ...REPS, placeholder: '12' }, RIR, REST],
  NORMAL: [
    SETS, REPS, RIR, REST,
    { key: 'tempoUp', label: 'Concéntrica ↑', kind: 'int', unit: 's', min: 0, max: 20, w: 92 },
    { key: 'tempoDown', label: 'Excéntrica ↓', kind: 'int', unit: 's', min: 0, max: 20, w: 92 },
  ],
  TOP_SET: [SETS, { ...REPS, placeholder: '5' }, WEIGHT, RIR, REST],
  BACK_OFF: [
    SETS, { ...REPS, placeholder: '8' }, WEIGHT,
    { key: 'dropPercent', label: '% menos que el Top Set', kind: 'int', unit: '%', min: 1, max: 80, w: 150 },
    RIR, REST,
  ],
  REST_PAUSE: [
    SETS,
    { key: 'miniSets', label: 'Mini-series (reps)', kind: 'mini', placeholder: '5+5+5', w: 112 },
    { key: 'miniRestSeconds', label: 'Descanso entre mini-series', kind: 'int', unit: 's', min: 0, max: 120, w: 154 },
    { key: 'rirFinal', label: 'RIR final', kind: 'int', min: 0, max: 10, w: 64 },
    REST,
    { key: 'sameWeight', label: 'Mismo peso', kind: 'switch', wide: true },
  ],
  DROP_SET: [
    SETS,
    { ...REPS, label: 'Reps iniciales', placeholder: '10', w: 86 },
    { key: 'dropPercent', label: '% de reducción', kind: 'int', unit: '%', min: 1, max: 80, w: 92 },
    { key: 'drops', label: 'Nº de bajadas', kind: 'int', min: 1, max: 5, w: 86 },
    { key: 'finalReps', label: 'Reps finales', kind: 'text', placeholder: 'al fallo', w: 96 },
    REST,
  ],
  MYO_REPS: [
    { key: 'activationReps', label: 'Activación (reps)', kind: 'reps', placeholder: '12-15', w: 106 },
    { key: 'miniSetCount', label: 'Mini-series', kind: 'int', min: 1, max: 10, w: 72 },
    { key: 'miniReps', label: 'Reps por mini-serie', kind: 'reps', placeholder: '3-5', w: 116 },
    { key: 'miniRestSeconds', label: 'Descanso', kind: 'int', unit: 's', min: 0, max: 120, w: 78 },
    SETS,
  ],
  CLUSTER: [
    SETS,
    { key: 'miniSetCount', label: 'Mini-series por serie', kind: 'int', min: 1, max: 10, w: 124 },
    { key: 'miniReps', label: 'Reps por mini-serie', kind: 'reps', placeholder: '3', w: 116 },
    { key: 'miniRestSeconds', label: 'Descanso corto', kind: 'int', unit: 's', min: 0, max: 120, w: 94 },
    { ...REST, label: 'Descanso largo', w: 94 },
  ],
  SUPERSET: [
    { key: 'partnerExercise', label: 'Ejercicio B', kind: 'text', placeholder: 'Ej. Curl martillo', wide: true },
    SETS,
    { ...REPS, label: 'Reps A', placeholder: '10' },
    { key: 'partnerReps', label: 'Reps B', kind: 'reps', placeholder: '12', w: 72 },
    REST,
  ],
  ISOMETRIC: [
    { key: 'holdSeconds', label: 'Tiempo', kind: 'int', unit: 's', min: 1, max: 600, w: 78 },
    SETS,
    REST,
  ],
  AMRAP: [
    { key: 'durationMin', label: 'Tiempo', kind: 'minutes', unit: 'min', min: 0.5, max: 60, w: 86 },
    { key: 'minReps', label: 'Reps mínimas', kind: 'int', min: 1, max: 200, w: 92 },
    REST,
  ],
  CHAINED: [
    { key: 'segments', label: 'Tramos', kind: 'segments', wide: true },
    { key: 'loadMode', label: 'Carga entre tramos', kind: 'load', w: 196 },
    { ...REST, label: 'Descanso al terminar', w: 128 },
  ],
  OTHER: [{ ...SETS, label: 'Series (opcional)', w: 104 }, { key: 'fields', label: 'Campos personalizados', kind: 'fields', wide: true }],
};

/** Fields kept when the type of a block changes (when both types use them). */
const SHARED: (keyof BlockForm)[] = ['sets', 'reps', 'rir', 'restSeconds'];

/** Two columns (editor + side panel) from this width; the block-type picker is then a side panel. */
const WIDE = '(min-width: 1240px)';

const blank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

function parseMini(v: string): number[] {
  return String(v ?? '').split(/[+,\s]+/).filter(Boolean).map(Number);
}

function segmentToForm(s: Partial<ChainSegment>): SegmentForm {
  return {
    reps: s.reps ?? '',
    restSeconds: s.restSeconds ?? null,
    load: s.load ?? '',
    rir: s.rir ?? null,
    tempoUp: s.tempoUp ?? null,
    tempoDown: s.tempoDown ?? null,
    note: s.note ?? '',
  };
}

function toForm(b: ExerciseBlock): BlockForm {
  return {
    type: b.type,
    title: b.title ?? '',
    subtitle: b.subtitle ?? '',
    sets: b.sets ?? null,
    reps: b.reps ?? '',
    rir: b.rir ?? null,
    restSeconds: b.restSeconds ?? null,
    tempoUp: b.tempoUp ?? null,
    tempoDown: b.tempoDown ?? null,
    targetWeightKg: b.targetWeightKg ?? null,
    miniSets: (b.miniSets ?? []).join('+'),
    miniRestSeconds: b.miniRestSeconds ?? null,
    sameWeight: !!b.sameWeight,
    rirFinal: b.rirFinal ?? null,
    dropPercent: b.dropPercent ?? null,
    drops: b.drops ?? null,
    finalReps: b.finalReps ?? '',
    activationReps: b.activationReps ?? '',
    miniSetCount: b.miniSetCount ?? null,
    miniReps: b.miniReps ?? '',
    partnerExercise: b.partnerExercise ?? '',
    partnerReps: b.partnerReps ?? '',
    holdSeconds: b.holdSeconds ?? null,
    durationMin: b.durationSeconds != null ? Math.round((b.durationSeconds / 60) * 100) / 100 : null,
    minReps: b.minReps ?? null,
    segments: (b.segments ?? []).map(segmentToForm),
    loadMode: b.type !== 'CHAINED' || b.sameWeight == null ? '' : b.sameWeight ? 'same' : 'varies',
    fields: (b.fields ?? []).map((f) => ({ label: f.label ?? '', value: f.value ?? '' })),
    note: b.note ?? '',
  };
}

/** What the API gets: numbers parsed, empty → absent, only the fields of the block's type. */
function fromForm(v: BlockForm): ExerciseBlock {
  const num = (x: unknown) => (blank(x) ? null : Number(x));
  const mini = parseMini(v.miniSets);
  return cleanBlock({
    type: v.type,
    title: v.title,
    subtitle: v.subtitle,
    sets: num(v.sets),
    reps: v.reps?.replace(/\s+/g, ''),
    rir: num(v.rir),
    restSeconds: num(v.restSeconds),
    tempoUp: num(v.tempoUp),
    tempoDown: num(v.tempoDown),
    targetWeightKg: num(v.targetWeightKg),
    miniSets: mini.length ? mini : null,
    miniRestSeconds: num(v.miniRestSeconds),
    sameWeight: v.type === 'REST_PAUSE' ? !!v.sameWeight
      : v.type === 'CHAINED' && v.loadMode ? v.loadMode === 'same' : null,
    rirFinal: num(v.rirFinal),
    dropPercent: num(v.dropPercent),
    drops: num(v.drops),
    finalReps: v.finalReps,
    activationReps: v.activationReps?.replace(/\s+/g, ''),
    miniSetCount: num(v.miniSetCount),
    miniReps: v.miniReps?.replace(/\s+/g, ''),
    partnerExercise: v.partnerExercise,
    partnerReps: v.partnerReps?.replace(/\s+/g, ''),
    holdSeconds: num(v.holdSeconds),
    durationSeconds: blank(v.durationMin) ? null : Math.round(Number(v.durationMin) * 60),
    minReps: num(v.minReps),
    segments: v.type === 'CHAINED'
      ? (v.segments ?? []).map((sg) => ({
          reps: sg.reps ?? '', restSeconds: num(sg.restSeconds), load: sg.load, rir: num(sg.rir),
          tempoUp: num(sg.tempoUp), tempoDown: num(sg.tempoDown), note: sg.note,
        }))
      : null,
    fields: v.fields,
    note: v.note,
  });
}

/** Errors of a block by field (Spanish, short: they show under small inputs). Same rules as the API. */
function blockValidator(ctrl: AbstractControl): ValidationErrors | null {
  const v = ctrl.getRawValue() as BlockForm;
  const e: Record<string, string> = {};
  const required = (f: keyof BlockForm, msg = 'Obligatorio') => {
    if (blank(v[f])) e[f] = msg;
  };
  for (const spec of FIELDS[v.type] ?? []) {
    const val = v[spec.key];
    if (blank(val)) continue;
    if (spec.kind === 'int') {
      const n = Number(val);
      if (!Number.isInteger(n) || n < spec.min! || n > spec.max!) e[spec.key] = `Entre ${spec.min} y ${spec.max}`;
    } else if (spec.kind === 'kg') {
      const n = Number(val);
      if (!Number.isFinite(n) || n < spec.min! || n > spec.max!) e[spec.key] = `Entre ${spec.min} y ${spec.max} kg`;
      else if (Math.round(n * 100) !== n * 100) e[spec.key] = 'Máx. 2 decimales';
    } else if (spec.kind === 'minutes') {
      const n = Number(val);
      if (!Number.isFinite(n) || n * 60 < 10 || n > 60) e[spec.key] = 'Entre 0,5 y 60 min';
    } else if (spec.kind === 'reps') {
      if (!REPS_PATTERN.test(String(val))) e[spec.key] = 'Ej. 12, 8-10 o 12/10/8';
      else if (String(val).length > 30) e[spec.key] = 'Máx. 30 caracteres';
    } else if (spec.kind === 'mini') {
      const mini = parseMini(String(val));
      if (mini.some((n) => !Number.isInteger(n) || n < 1 || n > 100)) e[spec.key] = 'Números de 1 a 100, ej. 5+5+5';
      else if (mini.length > 10) e[spec.key] = 'Máximo 10 mini-series';
    }
  }
  switch (v.type) {
    case 'WARMUP': case 'NORMAL': case 'TOP_SET': case 'BACK_OFF': case 'DROP_SET': case 'SUPERSET': case 'CLUSTER': case 'ISOMETRIC':
      required('sets');
  }
  switch (v.type) {
    case 'TOP_SET': case 'BACK_OFF': required('reps'); break;
    case 'REST_PAUSE':
      if (!e['miniSets'] && parseMini(v.miniSets).length < 2) e['miniSets'] = 'Al menos dos, ej. 5+5+5';
      break;
    case 'DROP_SET': required('dropPercent'); break;
    case 'MYO_REPS': required('activationReps'); break;
    case 'CLUSTER': required('miniSetCount'); required('miniReps'); break;
    case 'SUPERSET': required('partnerExercise', 'Indica el ejercicio B'); break;
    case 'ISOMETRIC': required('holdSeconds'); break;
    case 'AMRAP': required('durationMin'); break;
    case 'CHAINED': {
      const segs = v.segments ?? [];
      if (segs.length < MIN_SEGMENTS) e['segments'] = `Añade al menos ${MIN_SEGMENTS} tramos`;
      const int = (key: string, val: unknown, min: number, max: number) => {
        if (blank(val)) return;
        const n = Number(val);
        if (!Number.isInteger(n) || n < min || n > max) e[key] = `Entre ${min} y ${max}`;
      };
      segs.forEach((sg, i) => {
        const at = `segments.${i}.`;
        if (blank(sg.reps)) e[at + 'reps'] = 'Obligatorio';
        else if (!REPS_PATTERN.test(String(sg.reps)) || String(sg.reps).length > 30) e[at + 'reps'] = 'Ej. 10 u 8-10';
        // The last stretch has no rest after it (its value, if any, is not saved).
        if (i < segs.length - 1) int(at + 'restSeconds', sg.restSeconds, 0, 900);
        int(at + 'rir', sg.rir, 0, 10);
        int(at + 'tempoUp', sg.tempoUp, 0, 20);
        int(at + 'tempoDown', sg.tempoDown, 0, 20);
      });
      break;
    }
    case 'OTHER':
      if (blank(v.title) && !(v.fields ?? []).some((f) => !blank(f.label))) e['fields'] = 'Pon un título o añade al menos un campo';
      if ((v.fields ?? []).some((f) => blank(f.label) && !blank(f.value))) e['fields'] = 'Cada valor necesita su nombre';
      break;
  }
  return Object.keys(e).length ? { block: e } : null;
}

/**
 * Some block, and one that is logged: aproximaciones alone would leave nothing to log; and a Back Off only
 * after a Top Set (same rules as the API).
 */
const atLeastOneBlock = (ctrl: AbstractControl): ValidationErrors | null => {
  const blocks = (ctrl as FormArray).controls;
  if (blocks.length === 0) return { noBlocks: true };
  if (!blocks.some((b) => b.get('type')?.value !== 'WARMUP')) return { noWorkBlock: true };
  return backOffBeforeTopSet(blocks.map((b) => b.get('type')?.value as BlockType)) ? { backOffFirst: true } : null;
};

/** A Back Off with no Top Set before it in the exercise. */
export function backOffBeforeTopSet(types: BlockType[]): boolean {
  let top = false;
  for (const t of types) {
    if (t === 'TOP_SET') top = true;
    else if (t === 'BACK_OFF' && !top) return true;
  }
  return false;
}

/** A coloured chip of a folded exercise: "RP" + "2 · 5+5+5". */
interface ChipView {
  code: string;
  text: string;
  cls: string;
  /** Whole line (same as the PDF), as a tooltip. */
  title: string;
}

/** What a folded exercise shows, from the form's current value. */
interface ExerciseView {
  name: string;
  muscle: string;
  sets: number;
  blocks: ExerciseBlock[];
  chips: ChipView[];
}

/** Day tab, footer and side panel figures. */
interface DayView {
  name: string;
  sets: number;
  minutes: number;
  exercises: ExerciseView[];
}

const CHECK_FIELDS = 'Revisa los campos marcados en rojo.';


@Component({
  selector: 'app-workout-form',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, DraftNotice, CdkDropList, CdkDrag, CdkDragHandle, ExerciseCatalog, MuscleVolume,
    DemoVideoButton, VideoUploadDialog],
  templateUrl: './workout-form.html',
  styleUrl: './workout-form.scss',
})
export class WorkoutForm {
  private readonly fb = inject(FormBuilder);
  private readonly confirmer = inject(ConfirmService);
  private readonly workoutService = inject(WorkoutService);
  private readonly exerciseVideos = inject(ExerciseVideoService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private clock: ReturnType<typeof setTimeout> | undefined;

  readonly id = input<string | undefined>(undefined);

  readonly blockTypes = BLOCK_TYPE_LIST;
  readonly muscleGroups = MUSCLE_GROUPS;
  readonly maxBlocks = MAX_BLOCKS;

  readonly saving = signal(false);
  readonly loadingEdit = signal(false);
  readonly serverError = signal<string | null>(null);
  /** Set by a submit with errors: from then on every error is shown, not only touched ones. */
  readonly attempted = signal(false);
  /** When the form was recovered from a draft (notice with "Descartar"). */
  readonly draftAt = signal<number | null>(null);
  /** Last time the draft was kept on this device (indicator in the header). */
  readonly draftSavedAt = signal<number | null>(null);
  /** The device didn't keep the draft (storage full or blocked). */
  readonly draftFailed = signal(false);
  private readonly now = signal(Date.now());
  /** Exercise names used in all the routines (suggestions of the name inputs). */
  readonly exerciseNames = signal<string[]>([]);
  /** Exercise catalogue: the exercises of the trainer's routines. */
  readonly catalog = signal<CatalogItem[]>([]);
  readonly catalogLoaded = signal(false);
  /** Day shown (tabs). */
  readonly sel = signal(0);
  /** The one exercise unfolded (null: all folded). */
  readonly openEx = signal<AbstractControl | null>(null);
  /** Exercise the type picker adds a block to. */
  readonly picker = signal<AbstractControl | null>(null);
  /** Block whose "⋮" menu is open, and whether it opens upwards (no room below). */
  readonly openMenu = signal<AbstractControl | null>(null);
  readonly menuUp = signal(false);
  /** Two columns: the type picker is a side panel instead of a dialog. */
  readonly wide = signal(false);
  /** Trainer's demonstration videos by exercise key (one per exercise, shown in every routine with it). */
  readonly demoVideos = signal<Map<string, ExerciseVideo>>(new Map());
  /** Exercise whose video is being recorded / uploaded (dialog open). */
  readonly demoTarget = signal<string | null>(null);
  readonly demoBusy = signal(false);
  private readonly draftName = () => `workout-${this.id() ?? 'new'}`;

  /** Unique ids for the labels of the inputs (blocks and exercises move around: ids follow the control). */
  private readonly ids = new WeakMap<AbstractControl, number>();
  private nextId = 1;
  /** Exercises whose notes are unfolded. */
  private readonly notesOpen = new WeakSet<AbstractControl>();
  /** Stretches of a chain with their RIR, tempo and note unfolded. */
  private readonly segMore = new WeakSet<AbstractControl>();
  /** Button that opened the picker / a menu, to give the focus back. */
  private returnFocus: HTMLElement | null = null;

  readonly form: FormGroup = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    description: ['', Validators.maxLength(2000)],
    objective: ['', Validators.maxLength(500)],
    daysPerWeek: [null],
    level: [null as WorkoutLevel | null],
    durationWeeks: [null as number | null, [Validators.min(1), Validators.max(52)]],
    days: this.fb.array([]),
  });

  /** The form's value, kept up to date: tabs, chips, totals and the side panel are computed from it. */
  private readonly value = signal<RoutineForm>(this.form.getRawValue());

  readonly dayViews = computed<DayView[]>(() =>
    (this.value().days ?? []).map((d) => {
      const exercises = (d.exercises ?? []).map((e): ExerciseView => {
        const blocks = (e.blocks ?? []).map(fromForm);
        return {
          name: (e.exerciseName ?? '').trim(),
          muscle: (e.muscleGroup ?? '').trim(),
          sets: workSets(blocks),
          blocks,
          chips: blocks.map((b) => {
            const meta = blockMeta(b.type);
            return { code: meta.code, text: blockChip(b), cls: meta.cls, title: blockSummary(b) };
          }),
        };
      });
      return {
        name: (d.dayName ?? '').trim(),
        sets: exercises.reduce((s, e) => s + e.sets, 0),
        minutes: estimatedMinutes(exercises),
        exercises,
      };
    }),
  );
  readonly dayView = computed<DayView | null>(() => this.dayViews()[this.sel()] ?? null);
  readonly weekSets = computed(() => this.dayViews().reduce((s, d) => s + d.sets, 0));
  readonly muscles = computed(() =>
    weeklySetsByMuscle(this.dayViews().flatMap((d) => d.exercises.map((e) => ({ muscleGroup: e.muscle, blocks: e.blocks })))),
  );
  /** "Día 2 · Pierna A": where the catalogue adds. */
  readonly dayLabel = computed(() => {
    const d = this.dayView();
    return `Día ${this.sel() + 1}${d?.name ? ' · ' + d.name : ''}`;
  });
  /** Header indicator: the draft kept on this device while editing. */
  readonly draftStatus = computed(() => {
    if (this.draftFailed()) {
      return { icon: 'cloud_off', tone: 'warn', text: 'Sin borrador: este navegador no deja guardarlo', age: null, title: null };
    }
    const at = this.draftSavedAt();
    if (at) {
      const when = new Date(at).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      return { icon: 'cloud_done', tone: 'ok', text: 'Borrador guardado en este equipo', age: savedAgo(at, this.now()), title: `Guardado el ${when}. Se borra al guardar la rutina.` };
    }
    return {
      icon: 'cloud_queue', tone: 'idle', age: null,
      text: this.isEdit ? 'Sin cambios' : 'Borrador automático en este equipo',
      title: 'Lo que cambies se guarda solo en este equipo hasta que guardes la rutina.',
    };
  });

  get days(): FormArray {
    return this.form.get('days') as FormArray;
  }

  dayExercises(dayIndex: number): FormArray {
    return this.days.at(dayIndex).get('exercises') as FormArray;
  }

  blocksOf(ex: AbstractControl): FormArray {
    return ex.get('blocks') as FormArray;
  }

  fieldsOf(block: AbstractControl): FormArray {
    return block.get('fields') as FormArray;
  }

  segmentsOf(block: AbstractControl): FormArray {
    return block.get('segments') as FormArray;
  }

  ctrl(group: AbstractControl, key: string): FormControl {
    return group.get(key) as FormControl;
  }

  g(ctrl: AbstractControl): FormGroup {
    return ctrl as FormGroup;
  }

  get isEdit(): boolean {
    return !!this.id();
  }

  constructor() {
    this.exerciseVideos.findAll().pipe(takeUntilDestroyed()).subscribe({
      next: (list) => this.demoVideos.set(new Map(list.map((v) => [exerciseKey(v.exerciseName), v]))),
      error: () => undefined, // the editor works without them; the buttons just don't show
    });
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.value.set(this.form.getRawValue());
      // Everything fixed: the "check the fields" message goes.
      if (this.serverError() === CHECK_FIELDS && this.form.valid) this.serverError.set(null);
    });
    queueMicrotask(() => {
      if (this.isEdit) {
        this.loadForEdit(Number(this.id()));
      } else if (!this.restoreDraft()) {
        this.addDay(false);
      }
    });
    autosaveForm(this.form, this.draftName, this.destroyRef, (at) => {
      this.draftFailed.set(at === null);
      if (at !== null) {
        this.draftSavedAt.set(at);
        this.tick();
      }
    });
    this.startClock();
    this.watchWidth();
    this.workoutService.findAll().subscribe({
      next: (list) => this.buildCatalog(list),
      // Only suggestions: the form works without them.
      error: () => {
        this.exerciseNames.set([]);
        this.catalogLoaded.set(true);
      },
    });
  }

  /** "hace 4 s" keeps counting: every second for the first minute, then every 20 s (restarted on each save). */
  private startClock(): void {
    this.destroyRef.onDestroy(() => clearTimeout(this.clock));
    this.tick();
  }

  private tick(): void {
    clearTimeout(this.clock);
    if (document.visibilityState !== 'hidden') this.now.set(Date.now());
    const at = this.draftSavedAt();
    const delay = at && Date.now() - at < 60_000 ? 1000 : 20_000;
    this.zone.runOutsideAngular(() => (this.clock = setTimeout(() => this.tick(), delay)));
  }

  private watchWidth(): void {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia(WIDE);
    this.wide.set(mq.matches);
    const onChange = (e: MediaQueryListEvent) => this.wide.set(e.matches);
    mq.addEventListener?.('change', onChange);
    this.destroyRef.onDestroy(() => mq.removeEventListener?.('change', onChange));
  }

  /** Exercise names (with the superset partners) and the catalogue: usual muscle group and how many routines use each. */
  private buildCatalog(list: Workout[]): void {
    const names = new Map<string, string>();
    const items = new Map<string, { name: string; muscles: Map<string, number>; routines: Set<number> }>();
    for (const w of list) {
      for (const e of w.exercises ?? []) {
        for (const n of [e.exerciseName, ...(e.blocks ?? []).map((b) => b.partnerExercise ?? '')]) {
          const name = (n ?? '').trim();
          if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
        }
        const name = (e.exerciseName ?? '').trim();
        if (!name) continue;
        const key = fold(name);
        let item = items.get(key);
        if (!item) items.set(key, (item = { name, muscles: new Map(), routines: new Set() }));
        item.routines.add(w.id);
        const muscle = (e.muscleGroup ?? '').trim();
        if (muscle) item.muscles.set(muscle, (item.muscles.get(muscle) ?? 0) + 1);
      }
    }
    this.exerciseNames.set([...names.values()].sort((a, b) => a.localeCompare(b, 'es')));
    this.catalog.set(
      [...items.entries()]
        .map(([key, it]) => ({
          key,
          name: it.name,
          muscleGroup: [...it.muscles.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
          uses: it.routines.size,
        }))
        .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name, 'es')),
    );
    this.catalogLoaded.set(true);
  }

  // ── Loading / drafts ────────────────────────────────────────────────────

  /** Unsaved changes from a previous visit (the form keeps saving them while you type). */
  private restoreDraft(): boolean {
    type RawDay = { dayName: string; dayNumber: number | null; exercises: (Partial<ExerciseForm> & Partial<WorkoutExercise>)[] };
    const d = drafts.load<{
      name: string; description: string; objective: string; daysPerWeek: number | null;
      level?: WorkoutLevel | null; durationWeeks?: number | null; days: RawDay[];
    }>(this.draftName());
    if (!d || !d.value.days?.length) return false;
    this.days.clear();
    for (const day of d.value.days) {
      const dayGroup = this.buildDayGroup(day.dayName, day.dayNumber);
      const exArray = dayGroup.get('exercises') as FormArray;
      (day.exercises ?? []).forEach((e) => exArray.push(this.buildExerciseGroup(this.draftExercise(e))));
      this.days.push(dayGroup);
    }
    this.form.patchValue({
      name: d.value.name, description: d.value.description, objective: d.value.objective, daysPerWeek: d.value.daysPerWeek,
      level: d.value.level ?? null, durationWeeks: d.value.durationWeeks ?? null,
    });
    this.form.markAsDirty();
    this.draftAt.set(d.savedAt);
    this.draftSavedAt.set(d.savedAt);
    this.sel.set(0);
    this.openEx.set(null);
    return true;
  }

  /** A drafted exercise; drafts saved before blocks existed only have the old columns. */
  private draftExercise(e: Partial<ExerciseForm> & Partial<WorkoutExercise>): ExerciseForm {
    if ('muscleGroup' in e && Array.isArray(e.blocks)) {
      return { exerciseName: e.exerciseName ?? '', muscleGroup: e.muscleGroup ?? '', notes: e.notes ?? '', blocks: e.blocks as BlockForm[] };
    }
    return this.fromExercise(e as Partial<WorkoutExercise>);
  }

  discardDraft(): void {
    drafts.clear(this.draftName());
    this.draftAt.set(null);
    this.draftSavedAt.set(null);
    this.draftFailed.set(false);
    this.picker.set(null);
    this.openEx.set(null);
    this.sel.set(0);
    this.days.clear();
    this.form.reset();
    if (this.isEdit) {
      this.loadForEdit(Number(this.id()), false);
    } else {
      this.addDay(false);
    }
    this.form.markAsPristine();
  }

  private loadForEdit(id: number, withDraft = true): void {
    this.loadingEdit.set(true);
    this.workoutService.findById(id).subscribe({
      next: (w) => {
        this.form.patchValue({
          name: w.name, description: w.description, objective: w.objective, daysPerWeek: w.daysPerWeek,
          level: w.level ?? null, durationWeeks: w.durationWeeks ?? null,
        });
        if (w.exercises.length > 0) {
          // Group by dayNumber
          const grouped = new Map<number, WorkoutExercise[]>();
          for (const ex of w.exercises) {
            const day = ex.dayNumber ?? 1;
            if (!grouped.has(day)) grouped.set(day, []);
            grouped.get(day)!.push(ex);
          }
          const sorted = Array.from(grouped.entries()).sort((a, b) => a[0] - b[0]);
          for (const [dayNum, exs] of sorted) {
            const dayName = exs[0].dayName ?? `Día ${dayNum}`;
            const dayGroup = this.buildDayGroup(dayName, dayNum);
            const exArray = dayGroup.get('exercises') as FormArray;
            exs.forEach((e) => exArray.push(this.buildExerciseGroup(this.fromExercise(e))));
            this.days.push(dayGroup);
          }
        } else {
          this.addDay(false);
        }
        this.form.markAsPristine();
        if (withDraft) this.restoreDraft();
        this.loadingEdit.set(false);
      },
      error: () => { this.loadingEdit.set(false); this.serverError.set('No se pudo cargar la rutina.'); },
    });
  }

  /** Exercise from the API (always with blocks) or from an old draft (only sets, reps…). */
  private fromExercise(e: Partial<WorkoutExercise>): ExerciseForm {
    let blocks = e.blocks ?? [];
    if (!blocks.length) {
      blocks = [];
      if (!blank(e.warmUpSets)) blocks.push({ type: 'WARMUP', sets: 1, note: e.warmUpSets });
      const approx = (e.approxReps ?? '').trim();
      const ok = approx && REPS_PATTERN.test(approx);
      blocks.push({
        type: 'NORMAL', sets: e.sets ?? 3, reps: ok ? approx : e.reps != null ? String(e.reps) : null,
        rir: e.rir ?? null, restSeconds: e.restSeconds ?? null, note: approx && !ok ? `Reps: ${approx}` : null,
      });
    }
    return { exerciseName: e.exerciseName ?? '', muscleGroup: e.muscleGroup ?? '', notes: e.notes ?? '', blocks: blocks.map(toForm) };
  }

  // ── Builders ────────────────────────────────────────────────────────────

  /** dayNumber is kept as loaded (e.g. days 1, 2, 3, 5, 6 with day 4 off); new days get the next free number. */
  private buildDayGroup(dayName = '', dayNumber: number | null = null): FormGroup {
    return this.fb.group({
      dayName: [dayName, [Validators.required, Validators.maxLength(100)]],
      dayNumber: [dayNumber],
      exercises: this.fb.array([]),
    });
  }

  private buildExerciseGroup(data?: Partial<ExerciseForm>): FormGroup {
    const blocks = data?.blocks?.length ? data.blocks : [toForm(defaultBlock('NORMAL'))];
    const group = this.fb.group({
      exerciseName: [data?.exerciseName ?? '', [Validators.required, Validators.maxLength(255)]],
      muscleGroup: [data?.muscleGroup ?? '', Validators.maxLength(40)],
      notes: [data?.notes ?? '', Validators.maxLength(1000)],
      blocks: this.fb.array(blocks.map((b) => this.buildBlockGroup(b)), atLeastOneBlock),
    });
    this.ids.set(group, this.nextId++);
    if (!blank(data?.notes)) this.notesOpen.add(group);
    return group;
  }

  private buildBlockGroup(b: BlockForm): FormGroup {
    const group = this.fb.group(
      {
        type: [b.type],
        title: [b.title ?? '', Validators.maxLength(60)],
        subtitle: [b.subtitle ?? '', Validators.maxLength(120)],
        sets: [b.sets ?? null],
        reps: [b.reps ?? ''],
        rir: [b.rir ?? null],
        restSeconds: [b.restSeconds ?? null],
        tempoUp: [b.tempoUp ?? null],
        tempoDown: [b.tempoDown ?? null],
        targetWeightKg: [b.targetWeightKg ?? null],
        miniSets: [b.miniSets ?? ''],
        miniRestSeconds: [b.miniRestSeconds ?? null],
        sameWeight: [!!b.sameWeight],
        rirFinal: [b.rirFinal ?? null],
        dropPercent: [b.dropPercent ?? null],
        drops: [b.drops ?? null],
        finalReps: [b.finalReps ?? '', Validators.maxLength(30)],
        activationReps: [b.activationReps ?? ''],
        miniSetCount: [b.miniSetCount ?? null],
        miniReps: [b.miniReps ?? ''],
        partnerExercise: [b.partnerExercise ?? '', Validators.maxLength(200)],
        partnerReps: [b.partnerReps ?? ''],
        holdSeconds: [b.holdSeconds ?? null],
        durationMin: [b.durationMin ?? null],
        minReps: [b.minReps ?? null],
        segments: this.fb.array((b.segments ?? []).map((sg) => this.buildSegmentGroup(sg))),
        loadMode: [b.loadMode ?? ''],
        fields: this.fb.array((b.fields ?? []).map((f) => this.buildFieldGroup(f.label, f.value))),
        note: [b.note ?? '', Validators.maxLength(300)],
      },
      { validators: blockValidator },
    );
    this.ids.set(group, this.nextId++);
    return group;
  }

  private buildSegmentGroup(sg: Partial<SegmentForm> = {}): FormGroup {
    const v = segmentToForm(sg as Partial<ChainSegment>);
    const group = this.fb.group({
      reps: [v.reps],
      restSeconds: [v.restSeconds],
      load: [v.load, Validators.maxLength(30)],
      rir: [v.rir],
      tempoUp: [v.tempoUp],
      tempoDown: [v.tempoDown],
      note: [v.note, Validators.maxLength(200)],
    });
    this.ids.set(group, this.nextId++);
    // RIR, tempo and note stay folded unless the stretch already has some.
    if (v.rir != null || v.tempoUp != null || v.tempoDown != null || !blank(v.note)) this.segMore.add(group);
    return group;
  }

  private buildFieldGroup(label = '', value = ''): FormGroup {
    return this.fb.group({ label: [label, Validators.maxLength(40)], value: [value, Validators.maxLength(80)] });
  }

  // ── Days ────────────────────────────────────────────────────────────────

  selectDay(i: number): void {
    if (i < 0 || i >= this.days.length) return;
    if (i !== this.sel()) {
      this.picker.set(null);
      this.openMenu.set(null);
    }
    this.sel.set(i);
  }

  /** Arrow keys, Home and End move between the day tabs. */
  onTabKey(event: KeyboardEvent, i: number): void {
    const n = this.days.length;
    let next: number;
    switch (event.key) {
      case 'ArrowRight': next = (i + 1) % n; break;
      case 'ArrowLeft': next = (i - 1 + n) % n; break;
      case 'Home': next = 0; break;
      case 'End': next = n - 1; break;
      default: return;
    }
    event.preventDefault();
    this.selectDay(next);
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>(`#day-tab-${next}`)?.focus());
  }

  /** A new day with one empty exercise, shown and with its name to fill in. */
  addDay(focus = true): void {
    const dayGroup = this.buildDayGroup();
    const ex = this.buildExerciseGroup();
    (dayGroup.get('exercises') as FormArray).push(ex);
    this.days.push(dayGroup);
    this.selectDay(this.days.length - 1);
    this.openEx.set(ex);
    if (focus) {
      this.days.markAsDirty();
      this.focusDayName();
    }
  }

  /** Copy of a day (its exercises and blocks) right after it. */
  duplicateDay(i: number): void {
    const src = this.days.at(i).getRawValue() as DayForm;
    const name = `${(src.dayName ?? '').trim() || 'Día ' + (i + 1)} (copia)`.slice(0, 100);
    const copy = this.buildDayGroup(name, null);
    const arr = copy.get('exercises') as FormArray;
    (src.exercises ?? []).forEach((e) => arr.push(this.buildExerciseGroup(e)));
    this.days.insert(i + 1, copy);
    this.days.markAsDirty();
    this.selectDay(i + 1);
    this.openEx.set(null);
    this.focusDayName();
  }

  async removeDay(i: number): Promise<void> {
    if (this.days.length <= 1) return;
    const view = this.dayViews()[i];
    const named = view?.exercises.filter((e) => e.name).length ?? 0;
    if (named > 0) {
      const what = `el día ${i + 1}${view?.name ? ' «' + view.name + '»' : ''}`;
      if (!await this.confirmer.ask(`¿Eliminar ${what} y ${named === 1 ? 'su ejercicio' : 'sus ' + named + ' ejercicios'}?`)) return;
    }
    this.days.removeAt(i);
    this.days.markAsDirty();
    this.picker.set(null);
    // The day before it (or the first one).
    this.sel.set(Math.min(Math.max(0, i - 1), this.days.length - 1));
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>(`#day-tab-${this.sel()}`)?.focus());
  }

  private focusDayName(): void {
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>('.day-in')?.focus());
  }

  dayInvalid(day: AbstractControl): boolean {
    return this.attempted() && day.invalid;
  }

  // ── Exercises ───────────────────────────────────────────────────────────

  isOpen(ex: AbstractControl): boolean {
    return this.openEx() === ex;
  }

  /** Unfolds one exercise (the one open before folds). */
  openExercise(ex: AbstractControl, focus: 'card' | 'name' | null = 'card'): void {
    if (this.picker() && this.picker() !== ex) this.picker.set(null);
    this.openMenu.set(null);
    this.openEx.set(ex);
    this.afterRender(() => {
      const card = this.host.nativeElement.querySelector<HTMLElement>(`[data-ex="${this.exId(ex)}"] .xe`);
      this.reveal(card, 'head');
      if (focus === 'name') card?.querySelector<HTMLElement>('.ex-name')?.focus({ preventScroll: true });
      else if (focus === 'card') card?.focus({ preventScroll: true });
    });
  }

  collapse(ex: AbstractControl): void {
    if (this.picker() === ex) this.picker.set(null);
    this.openEx.set(null);
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-ex="${this.exId(ex)}"] .xr-btn`)?.focus());
  }

  /** New exercise in the open day (at the end or where it was dropped), unfolded. */
  addExercise(data?: Partial<ExerciseForm>, at?: number): void {
    const arr = this.dayExercises(this.sel());
    const ex = this.buildExerciseGroup(data);
    if (at == null || at >= arr.length) arr.push(ex);
    else arr.insert(Math.max(0, at), ex);
    arr.markAsDirty();
    this.openExercise(ex, data?.exerciseName ? 'card' : 'name');
  }

  addFromCatalog(item: CatalogItem, at?: number): void {
    this.addExercise({ exerciseName: item.name, muscleGroup: item.muscleGroup ?? '' }, at);
  }

  removeExercise(dayIndex: number, exIndex: number): void {
    const arr = this.dayExercises(dayIndex);
    const ex = arr.at(exIndex);
    if (this.picker() === ex) this.picker.set(null);
    if (this.openEx() === ex) this.openEx.set(null);
    arr.removeAt(exIndex);
    arr.markAsDirty();
  }

  /** Up/down buttons (the keyboard and screen-reader alternative to dragging). */
  moveExercise(dayIndex: number, i: number, delta: number): void {
    const arr = this.dayExercises(dayIndex);
    const ex = arr.at(i);
    this.swap(arr, i, i + delta);
    this.afterRender(() => {
      const card = this.host.nativeElement.querySelector<HTMLElement>(`[data-ex="${this.exId(ex)}"]`);
      const btn = card?.querySelector<HTMLButtonElement>(delta < 0 ? '.mv-up' : '.mv-down');
      (btn && !btn.disabled ? btn : card?.querySelector<HTMLElement>(delta < 0 ? '.mv-down' : '.mv-up'))?.focus({ preventScroll: true });
      this.reveal(card, 'head');
    });
  }

  /** Drag and drop: reorder the day, or add from the catalogue where it was dropped. */
  drop(event: CdkDragDrop<unknown>): void {
    if (event.previousContainer !== event.container) {
      const item = event.item.data as CatalogItem | undefined;
      if (item?.name) this.addFromCatalog(item, event.currentIndex);
      return;
    }
    if (event.previousIndex === event.currentIndex) return;
    const arr = this.dayExercises(this.sel());
    const ex = arr.at(event.previousIndex);
    arr.removeAt(event.previousIndex, { emitEvent: false });
    arr.insert(event.currentIndex, ex);
    arr.markAsDirty();
  }

  private swap(arr: FormArray, i: number, j: number): void {
    if (j < 0 || j >= arr.length) return;
    const a = arr.at(i);
    const b = arr.at(j);
    arr.setControl(i, b);
    arr.setControl(j, a);
    arr.markAsDirty();
  }

  /** Name picked from the suggestions: its usual muscle group, if none is set. */
  fillMuscle(ex: AbstractControl): void {
    const muscle = ex.get('muscleGroup');
    const name = String(ex.get('exerciseName')?.value ?? '').trim();
    if (!muscle || !blank(muscle.value) || !name) return;
    const found = this.catalog().find((c) => c.key === fold(name));
    if (found?.muscleGroup) {
      muscle.setValue(found.muscleGroup);
      muscle.markAsDirty();
    }
  }

  exInvalid(ex: AbstractControl): boolean {
    return ex.invalid && (this.attempted() || ex.touched);
  }

  isNotesOpen(ex: AbstractControl): boolean {
    return this.notesOpen.has(ex);
  }

  toggleNotes(ex: AbstractControl): void {
    if (this.notesOpen.has(ex)) this.notesOpen.delete(ex);
    else this.notesOpen.add(ex);
  }

  /** Logged series of an exercise (warm-ups don't count). */
  exerciseSets(ex: AbstractControl): number {
    return workSets(this.blocksOf(ex).getRawValue().map((b: BlockForm) => fromForm(b)));
  }

  exId(ctrl: AbstractControl): string {
    return `ex${this.ids.get(ctrl) ?? 0}`;
  }

  // ── Blocks ──────────────────────────────────────────────────────────────

  openPicker(ex: AbstractControl, event: Event): void {
    this.returnFocus = event.currentTarget as HTMLElement;
    this.openMenu.set(null);
    this.picker.set(ex);
    // Focus the first type for keyboard users (once the panel / dialog is rendered).
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>('.opt2, .type-option')?.focus());
  }

  closePicker(): void {
    this.picker.set(null);
    this.returnFocus?.focus();
  }

  /** Name of the exercise the picker adds to. */
  pickerTarget(): string {
    return String(this.picker()?.get('exerciseName')?.value ?? '').trim() || 'este ejercicio';
  }

  /** Tab stays inside the picker while it is a dialog (phones and tablets). */
  trapFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const items = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not([disabled])'));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  pickType(type: BlockType): void {
    const ex = this.picker();
    if (!ex) return;
    const blocks = this.blocksOf(ex);
    // A Back Off goes after a Top Set: if the exercise has none, the Top Set comes first.
    const needsTop = type === 'BACK_OFF' && !blocks.controls.some((b) => b.get('type')?.value === 'TOP_SET');
    if (needsTop && blocks.length + 2 <= MAX_BLOCKS) {
      blocks.push(this.buildBlockGroup(toForm(defaultBlock('TOP_SET'))));
    }
    if (blocks.length < MAX_BLOCKS) {
      blocks.push(this.buildBlockGroup(this.newBlock(type, blocks)));
      blocks.markAsDirty();
    }
    this.picker.set(null);
    this.openEx.set(ex);
    // Take the trainer to the new block.
    this.afterRender(() => {
      const cards = this.host.nativeElement.querySelectorAll<HTMLElement>(`[data-ex="${this.exId(ex)}"] .bk`);
      const last = cards[cards.length - 1];
      this.reveal(last, 'nearest');
      last?.querySelector<HTMLElement>('.bk-title, .ts select')?.focus({ preventScroll: true });
    });
  }

  /** A new block of that type; a Back Off starts 10 % under the last Top Set's weight when it has one. */
  private newBlock(type: BlockType, blocks: FormArray): BlockForm {
    const form = toForm(defaultBlock(type));
    if (type === 'BACK_OFF') {
      const top = [...blocks.controls].reverse().find((b) => b.get('type')?.value === 'TOP_SET');
      const kg = Number(top?.get('targetWeightKg')?.value);
      if (top && !blank(top.get('targetWeightKg')?.value) && Number.isFinite(kg) && kg > 0) {
        form.targetWeightKg = Math.round(kg * 0.9 * 2) / 2; // to the half kilo
      }
    }
    return form;
  }

  /** The Top Set at {@code index} is already followed by a Back Off. */
  hasBackOffAfter(ex: AbstractControl, index: number): boolean {
    return this.blocksOf(ex).at(index + 1)?.get('type')?.value === 'BACK_OFF';
  }

  /** "Añadir Back Off" right after a Top Set block. */
  addBackOffAfter(ex: AbstractControl, index: number): void {
    const blocks = this.blocksOf(ex);
    if (blocks.length >= MAX_BLOCKS) return;
    blocks.insert(index + 1, this.buildBlockGroup(this.newBlock('BACK_OFF', blocks)));
    blocks.markAsDirty();
    this.afterRender(() => {
      const cards = this.host.nativeElement.querySelectorAll<HTMLElement>(`[data-ex="${this.exId(ex)}"] .bk`);
      this.reveal(cards[index + 1], 'nearest');
    });
  }

  /**
   * New type for a block: series, reps, RIR and rest are kept when both types use them; the rest takes
   * the new type's defaults. Title, subtitle and note are the trainer's own text and stay.
   */
  setType(block: AbstractControl, event: Event): void {
    const type = (event.target as HTMLSelectElement).value as BlockType;
    const old = block.getRawValue() as BlockForm;
    if (type === old.type) return;
    const next = toForm(defaultBlock(type));
    const oldMeta = blockMeta(old.type).fields as string[];
    const newMeta = blockMeta(type).fields as string[];
    for (const f of SHARED) {
      if (oldMeta.includes(f) && newMeta.includes(f) && !blank(old[f])) (next as unknown as Record<string, unknown>)[f] = old[f];
    }
    next.title = old.title;
    next.subtitle = old.subtitle;
    next.note = old.note;
    const fields = this.fieldsOf(block);
    fields.clear();
    next.fields.forEach((f) => fields.push(this.buildFieldGroup(f.label, f.value)));
    const segments = this.segmentsOf(block);
    segments.clear();
    next.segments.forEach((sg) => segments.push(this.buildSegmentGroup(sg)));
    block.patchValue({ ...next, fields: next.fields, segments: next.segments });
    block.markAsDirty();
  }

  toggleMenu(block: AbstractControl, event: Event): void {
    event.stopPropagation();
    if (this.openMenu() === block) {
      this.openMenu.set(null);
      return;
    }
    const btn = event.currentTarget as HTMLElement;
    this.returnFocus = btn;
    // Upwards when there is no room below (bottom of the scrolling list, or the save bar on phones).
    const list = btn.closest<HTMLElement>('.list');
    const scrolls = !!list && getComputedStyle(list).overflowY !== 'visible';
    const bottom = scrolls ? list!.getBoundingClientRect().bottom : window.innerHeight - (this.wide() ? 0 : 76);
    const r = btn.getBoundingClientRect();
    const top = scrolls ? list!.getBoundingClientRect().top : 0;
    this.menuUp.set(r.bottom + 200 > bottom && r.top - 200 > top);
    this.openMenu.set(block);
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>('.bk-menu [role="menuitem"]:not([disabled])')?.focus());
  }

  closeMenu(focusBack = false): void {
    if (!this.openMenu()) return;
    this.openMenu.set(null);
    if (focusBack) this.returnFocus?.focus();
  }

  /** Arrow keys, Home and End move between the menu's (enabled) items; Tab leaves it. */
  onMenuKey(event: KeyboardEvent): void {
    const menu = event.currentTarget as HTMLElement;
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
    if (!items.length) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    let next: number;
    switch (event.key) {
      case 'ArrowDown': next = (at + 1) % items.length; break;
      case 'ArrowUp': next = (at - 1 + items.length) % items.length; break;
      case 'Home': next = 0; break;
      case 'End': next = items.length - 1; break;
      case 'Tab': this.closeMenu(); return;
      default: return;
    }
    event.preventDefault();
    items[next].focus();
  }

  moveBlock(ex: AbstractControl, i: number, delta: number): void {
    this.swap(this.blocksOf(ex), i, i + delta);
    this.closeMenu();
  }

  duplicateBlock(ex: AbstractControl, i: number): void {
    const blocks = this.blocksOf(ex);
    if (blocks.length >= MAX_BLOCKS) return;
    blocks.insert(i + 1, this.buildBlockGroup(blocks.at(i).getRawValue() as BlockForm));
    blocks.markAsDirty();
    this.closeMenu();
  }

  removeBlock(ex: AbstractControl, i: number): void {
    const blocks = this.blocksOf(ex);
    blocks.removeAt(i);
    blocks.markAsDirty();
    this.closeMenu();
  }

  addField(block: AbstractControl): void {
    const fields = this.fieldsOf(block);
    if (fields.length >= 6) return;
    fields.push(this.buildFieldGroup());
    fields.markAsDirty();
  }

  removeField(block: AbstractControl, i: number): void {
    this.fieldsOf(block).removeAt(i);
    block.markAsDirty();
  }

  // ── Series encadenadas: stretches ───────────────────────────────────────

  /** New stretch at the end, its reps input focused. */
  addSegment(block: AbstractControl): void {
    const segs = this.segmentsOf(block);
    if (segs.length >= MAX_SEGMENTS) return;
    segs.push(this.buildSegmentGroup());
    segs.markAsDirty();
    const added = segs.at(segs.length - 1);
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>(`#${this.fid(added, 'reps')}`)?.focus());
  }

  removeSegment(block: AbstractControl, i: number): void {
    const segs = this.segmentsOf(block);
    if (segs.length <= MIN_SEGMENTS) return;
    segs.removeAt(i);
    segs.markAsDirty();
  }

  /** Up/down: the stretch moves with its own reps, load and rest after it. */
  moveSegment(block: AbstractControl, i: number, delta: number): void {
    const segs = this.segmentsOf(block);
    const moved = segs.at(i);
    this.swap(segs, i, i + delta);
    this.afterRender(() => {
      const row = this.host.nativeElement.querySelector<HTMLElement>(`[data-seg="${this.fid(moved, 'row')}"]`);
      const btn = row?.querySelector<HTMLButtonElement>(delta < 0 ? '.sg-up' : '.sg-down');
      (btn && !btn.disabled ? btn : row?.querySelector<HTMLElement>(delta < 0 ? '.sg-down' : '.sg-up'))?.focus({ preventScroll: true });
    });
  }

  isSegMore(seg: AbstractControl): boolean {
    return this.segMore.has(seg);
  }

  toggleSegMore(seg: AbstractControl): void {
    if (this.segMore.has(seg)) this.segMore.delete(seg);
    else this.segMore.add(seg);
  }

  readonly maxSegments = MAX_SEGMENTS;
  readonly minSegments = MIN_SEGMENTS;

  // ── Template helpers ────────────────────────────────────────────────────

  meta(block: AbstractControl): BlockTypeMeta {
    return blockMeta(block.get('type')!.value);
  }

  specs(block: AbstractControl): FieldSpec[] {
    return FIELDS[block.get('type')!.value as BlockType] ?? [];
  }

  /** Placeholder of the subtitle input: the type's own subtitle. */
  defaultSubtitle(block: AbstractControl): string {
    const v = block.getRawValue() as BlockForm;
    return blockSubtitle({ type: v.type, sameWeight: fromForm(v).sameWeight });
  }

  /** What the client will read for this block (same line as the PDF): "Drop final:" + "2 × 10 · −20 % × 2…". */
  preview(block: AbstractControl): { label: string; details: string } {
    const b = fromForm(block.getRawValue() as BlockForm);
    return { label: blockLabel(b), details: blockDetails(b) };
  }

  fid(block: AbstractControl, key: string): string {
    return `bk${this.ids.get(block) ?? 0}-${key}`;
  }

  /** Error of a block field, once touched or after a submit attempt. */
  err(block: AbstractControl, key: string): string | null {
    const msg = (block.errors?.['block'] as Record<string, string> | undefined)?.[key];
    if (!msg) return null;
    const c = block.get(key);
    return this.attempted() || c?.touched || (key === 'fields' && block.touched) ? msg : null;
  }

  shown(ctrl: AbstractControl | null | undefined): boolean {
    return !!ctrl && ctrl.invalid && (ctrl.touched || this.attempted());
  }

  saveLabel(): string {
    return this.saving() ? 'Guardando…' : this.isEdit ? 'Guardar cambios' : 'Crear rutina';
  }

  /** Runs once the view shows the last change (focus and scroll need the new elements). */
  private afterRender(fn: () => void): void {
    afterNextRender(fn, { injector: this.injector });
  }

  /**
   * Scrolls the closest box that really scrolls (the day list on computers, the page on phones) to show
   * `el`. Not scrollIntoView: it also scrolls the app frame (overflow hidden) and moves the whole app.
   * 'head' only scrolls when the top of `el` is out of view or near the bottom.
   */
  private reveal(el: Element | null | undefined, where: 'head' | 'nearest' | 'center'): void {
    if (!el) return;
    let box = el.parentElement;
    while (box && box !== document.body) {
      const oy = getComputedStyle(box).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && box.scrollHeight > box.clientHeight + 1) break;
      box = box.parentElement;
    }
    if (!box || box === document.body) return;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const top = b.top + 12;
    // The save bar covers the bottom of the page on phones and tablets.
    const bottom = b.bottom - (box.classList.contains('list') ? 12 : 90);
    let delta = 0;
    if (where === 'center') delta = r.top + r.height / 2 - (b.top + b.bottom) / 2;
    else if (r.top < top) delta = r.top - top;
    else if (where === 'head' && r.top > bottom - 160) delta = r.top - top;
    else if (where === 'nearest' && r.bottom > bottom) delta = Math.min(r.bottom - bottom, r.top - top);
    if (Math.abs(delta) > 1) box.scrollBy({ top: delta, behavior: 'smooth' });
  }

  // ── Menus and dialog: keyboard and outside clicks ───────────────────────

  @HostListener('document:click')
  onDocumentClick(): void {
    this.closeMenu();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.picker()) this.closePicker();
    else this.closeMenu(true);
  }

  // ── Save ────────────────────────────────────────────────────────────────

  /** Shows the first error: name, objective or description, or the day and the exercise where it is. */
  private revealFirstError(): void {
    const di = this.days.controls.findIndex((d) => d.invalid);
    const basicsBad = ['name', 'objective', 'description'].some((k) => this.form.get(k)?.invalid);
    if (di >= 0 && !basicsBad) {
      this.selectDay(di);
      const bad = this.dayExercises(di).controls.find((e) => e.invalid);
      if (bad && this.days.at(di).get('dayName')!.valid) this.openEx.set(bad);
    }
    this.afterRender(() => {
      const el = this.host.nativeElement.querySelector<HTMLElement>('.basics .invalid, .ed2 .invalid, .ed2 .err');
      this.reveal(el, 'center');
    });
  }

  submit(): void {
    if (this.form.invalid) {
      this.attempted.set(true);
      this.form.markAllAsTouched();
      this.serverError.set(CHECK_FIELDS);
      this.revealFirstError();
      return;
    }
    this.saving.set(true);
    this.serverError.set(null);
    const raw = this.form.getRawValue() as RoutineForm;
    // Flatten days → exercises with dayNumber + dayName
    const exercises: WorkoutExercise[] = [];
    let globalOrder = 0;
    // Keep the loaded day numbers; new days take the next free number.
    const used = new Set<number>();
    let next = Math.max(0, ...raw.days.map((d) => d.dayNumber ?? 0)) + 1;
    raw.days.forEach((day) => {
      let dayNumber = day.dayNumber;
      if (dayNumber == null || used.has(dayNumber)) dayNumber = next++;
      used.add(dayNumber);
      day.exercises.forEach((ex) => {
        const blocks = ex.blocks.map(fromForm);
        exercises.push({
          exerciseName: (ex.exerciseName ?? '').trim(),
          muscleGroup: blank(ex.muscleGroup) ? null : ex.muscleGroup,
          notes: blank(ex.notes) ? null : ex.notes.trim(),
          blocks,
          // Derived again by the server from the blocks; sent for safety.
          sets: workSets(blocks),
          reps: null,
          dayNumber,
          dayName: day.dayName,
          orderIndex: globalOrder++,
        });
      });
    });
    const payload = {
      name: raw.name, description: raw.description, objective: raw.objective, daysPerWeek: raw.days.length,
      level: raw.level || null, durationWeeks: raw.durationWeeks || null, exercises,
    };
    const obs = this.isEdit
      ? this.workoutService.update(Number(this.id()), payload)
      : this.workoutService.create(payload);
    obs.subscribe({
      next: (w) => {
        drafts.clear(this.draftName());
        this.router.navigate(['/trainer/workouts', w.id]);
      },
      error: (err) => { this.saving.set(false); this.serverError.set(apiErrorMessage(err, 'No se pudo guardar la rutina.')); },
    });
  }

  // ── Demonstration videos ────────────────────────────────────────────────

  /** The exercise's demonstration (by name: the same video for every routine with it). */
  demoOf(ex: AbstractControl): ExerciseVideo | null {
    const key = exerciseKey(ex.get('exerciseName')?.value);
    return key ? this.demoVideos().get(key) ?? null : null;
  }

  openDemoUpload(ex: AbstractControl): void {
    const name = String(ex.get('exerciseName')?.value ?? '').trim();
    if (name) this.demoTarget.set(name);
  }

  onDemoSaved(video: ExerciseVideo): void {
    const map = new Map(this.demoVideos());
    map.set(exerciseKey(video.exerciseName), video);
    this.demoVideos.set(map);
    this.demoTarget.set(null);
    this.notify.success(`Vídeo guardado: tus clientes lo verán en «${video.exerciseName}»`);
  }

  removeDemo(video: ExerciseVideo): void {
    if (this.demoBusy()) return;
    if (!confirm(`¿Quitar el vídeo de «${video.exerciseName}»? Dejará de verse en todas las rutinas con este ejercicio.`)) return;
    this.demoBusy.set(true);
    this.exerciseVideos.delete(video.id).subscribe({
      next: () => {
        const map = new Map(this.demoVideos());
        map.delete(exerciseKey(video.exerciseName));
        this.demoVideos.set(map);
        this.demoBusy.set(false);
        this.notify.success('Vídeo quitado');
      },
      error: (err) => {
        this.demoBusy.set(false);
        this.notify.error(err, 'No se ha podido quitar el vídeo.');
      },
    });
  }

  durationText(seconds: number | null): string {
    if (!seconds) return '';
    const s = Math.round(seconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
}
