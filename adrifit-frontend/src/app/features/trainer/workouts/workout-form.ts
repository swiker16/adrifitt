import { apiErrorMessage } from '../../../shared/utils/download';
import { Component, DestroyRef, ElementRef, HostListener, inject, input, signal } from '@angular/core';
import { DraftNotice } from '../../../shared/components/draft-notice';
import { autosaveForm, drafts } from '../../../shared/utils/drafts';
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
import { BlockType, ExerciseBlock, WorkoutExercise, WorkoutLevel } from '../../../shared/models/workout.model';
import {
  BLOCK_TYPE_LIST,
  BlockTypeMeta,
  MAX_BLOCKS,
  MUSCLE_GROUPS,
  REPS_PATTERN,
  blockMeta,
  blockSubtitle,
  blockSummary,
  cleanBlock,
  defaultBlock,
  workSets,
} from '../../../shared/utils/blocks';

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
  fields: { label: string; value: string }[];
  note: string;
}

interface ExerciseForm {
  exerciseName: string;
  muscleGroup: string;
  notes: string;
  blocks: BlockForm[];
}

type FieldKind = 'int' | 'reps' | 'text' | 'mini' | 'switch' | 'minutes' | 'fields';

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
}

const SETS: FieldSpec = { key: 'sets', label: 'Series', kind: 'int', min: 1, max: 20 };
const REPS: FieldSpec = { key: 'reps', label: 'Reps', kind: 'reps', placeholder: '8-10' };
const RIR: FieldSpec = { key: 'rir', label: 'RIR', kind: 'int', min: 0, max: 10 };
const REST: FieldSpec = { key: 'restSeconds', label: 'Descanso', kind: 'int', unit: 's', min: 0, max: 900 };

const FIELDS: Record<BlockType, FieldSpec[]> = {
  WARMUP: [SETS, { ...REPS, placeholder: '12' }, RIR, REST],
  NORMAL: [
    SETS, REPS, RIR, REST,
    { key: 'tempoUp', label: 'Concéntrica ↑', kind: 'int', unit: 's', min: 0, max: 20 },
    { key: 'tempoDown', label: 'Excéntrica ↓', kind: 'int', unit: 's', min: 0, max: 20 },
  ],
  REST_PAUSE: [
    SETS,
    { key: 'miniSets', label: 'Mini-series (reps)', kind: 'mini', placeholder: '5+5+5' },
    { key: 'miniRestSeconds', label: 'Descanso entre mini-series', kind: 'int', unit: 's', min: 0, max: 120 },
    { key: 'rirFinal', label: 'RIR final', kind: 'int', min: 0, max: 10 },
    REST,
    { key: 'sameWeight', label: 'Mismo peso', kind: 'switch', wide: true },
  ],
  DROP_SET: [
    SETS,
    { ...REPS, label: 'Reps iniciales', placeholder: '10' },
    { key: 'dropPercent', label: '% de reducción', kind: 'int', unit: '%', min: 1, max: 80 },
    { key: 'drops', label: 'Nº de bajadas', kind: 'int', min: 1, max: 5 },
    { key: 'finalReps', label: 'Reps finales', kind: 'text', placeholder: 'al fallo' },
    REST,
  ],
  MYO_REPS: [
    { key: 'activationReps', label: 'Activación (reps)', kind: 'reps', placeholder: '12-15' },
    { key: 'miniSetCount', label: 'Mini-series', kind: 'int', min: 1, max: 10 },
    { key: 'miniReps', label: 'Reps por mini-serie', kind: 'reps', placeholder: '3-5' },
    { key: 'miniRestSeconds', label: 'Descanso', kind: 'int', unit: 's', min: 0, max: 120 },
    SETS,
  ],
  CLUSTER: [
    SETS,
    { key: 'miniSetCount', label: 'Mini-series por serie', kind: 'int', min: 1, max: 10 },
    { key: 'miniReps', label: 'Reps por mini-serie', kind: 'reps', placeholder: '3' },
    { key: 'miniRestSeconds', label: 'Descanso corto', kind: 'int', unit: 's', min: 0, max: 120 },
    { ...REST, label: 'Descanso largo' },
  ],
  SUPERSET: [
    { key: 'partnerExercise', label: 'Ejercicio B', kind: 'text', placeholder: 'Ej. Curl martillo', wide: true },
    SETS,
    { ...REPS, label: 'Reps A', placeholder: '10' },
    { key: 'partnerReps', label: 'Reps B', kind: 'reps', placeholder: '12' },
    REST,
  ],
  ISOMETRIC: [
    { key: 'holdSeconds', label: 'Tiempo', kind: 'int', unit: 's', min: 1, max: 600 },
    SETS,
    REST,
  ],
  AMRAP: [
    { key: 'durationMin', label: 'Tiempo', kind: 'minutes', unit: 'min', min: 0.5, max: 60 },
    { key: 'minReps', label: 'Reps mínimas', kind: 'int', min: 1, max: 200 },
    REST,
  ],
  OTHER: [{ ...SETS, label: 'Series (opcional)' }, { key: 'fields', label: 'Campos personalizados', kind: 'fields', wide: true }],
};

/** Fields kept when the type of a block changes (when both types use them). */
const SHARED: (keyof BlockForm)[] = ['sets', 'reps', 'rir', 'restSeconds'];

const blank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

function parseMini(v: string): number[] {
  return String(v ?? '').split(/[+,\s]+/).filter(Boolean).map(Number);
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
    miniSets: mini.length ? mini : null,
    miniRestSeconds: num(v.miniRestSeconds),
    sameWeight: v.type === 'REST_PAUSE' ? !!v.sameWeight : null,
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
    case 'WARMUP': case 'NORMAL': case 'DROP_SET': case 'SUPERSET': case 'CLUSTER': case 'ISOMETRIC':
      required('sets');
  }
  switch (v.type) {
    case 'REST_PAUSE':
      if (!e['miniSets'] && parseMini(v.miniSets).length < 2) e['miniSets'] = 'Al menos dos, ej. 5+5+5';
      break;
    case 'DROP_SET': required('dropPercent'); break;
    case 'MYO_REPS': required('activationReps'); break;
    case 'CLUSTER': required('miniSetCount'); required('miniReps'); break;
    case 'SUPERSET': required('partnerExercise', 'Indica el ejercicio B'); break;
    case 'ISOMETRIC': required('holdSeconds'); break;
    case 'AMRAP': required('durationMin'); break;
    case 'OTHER':
      if (blank(v.title) && !(v.fields ?? []).some((f) => !blank(f.label))) e['fields'] = 'Pon un título o añade al menos un campo';
      if ((v.fields ?? []).some((f) => blank(f.label) && !blank(f.value))) e['fields'] = 'Cada valor necesita su nombre';
      break;
  }
  return Object.keys(e).length ? { block: e } : null;
}

/** Some block, and one that is logged: warm-ups alone would leave nothing to log (as the API checks). */
const atLeastOneBlock = (ctrl: AbstractControl): ValidationErrors | null => {
  const blocks = (ctrl as FormArray).controls;
  if (blocks.length === 0) return { noBlocks: true };
  return blocks.some((b) => b.get('type')?.value !== 'WARMUP') ? null : { noWorkBlock: true };
};

@Component({
  selector: 'app-workout-form',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, DraftNotice],
  templateUrl: './workout-form.html',
  styleUrl: './workout-form.scss',
})
export class WorkoutForm {
  private readonly fb = inject(FormBuilder);
  private readonly workoutService = inject(WorkoutService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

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
  /** Exercise names used in all the routines (suggestions of the name inputs). */
  readonly exerciseNames = signal<string[]>([]);
  /** Exercise the type picker adds a block to. */
  readonly picker = signal<{ day: number; ex: number } | null>(null);
  /** Block whose "⋮" menu is open. */
  readonly openMenu = signal<AbstractControl | null>(null);
  private readonly draftName = () => `workout-${this.id() ?? 'new'}`;

  /** Unique ids for the labels of the block inputs (blocks move around: ids follow the control). */
  private readonly ids = new WeakMap<AbstractControl, number>();
  private nextId = 1;
  /** Exercises whose notes are unfolded. */
  private readonly notesOpen = new WeakSet<AbstractControl>();
  /** Button that opened the picker / a menu, to give the focus back. */
  private returnFocus: HTMLElement | null = null;

  readonly form: FormGroup = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    description: [''],
    objective: [''],
    daysPerWeek: [null],
    level: [null as WorkoutLevel | null],
    durationWeeks: [null as number | null, [Validators.min(1), Validators.max(52)]],
    days: this.fb.array([]),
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

  ctrl(group: AbstractControl, key: string): FormControl {
    return group.get(key) as FormControl;
  }

  get isEdit(): boolean {
    return !!this.id();
  }

  constructor() {
    queueMicrotask(() => {
      if (this.isEdit) {
        this.loadForEdit(Number(this.id()));
      } else if (!this.restoreDraft()) {
        this.addDay();
      }
    });
    autosaveForm(this.form, this.draftName, inject(DestroyRef));
    this.workoutService.findAll().subscribe({
      next: (list) => {
        const seen = new Map<string, string>();
        for (const w of list) {
          for (const e of w.exercises) {
            for (const n of [e.exerciseName, ...(e.blocks ?? []).map((b) => b.partnerExercise ?? '')]) {
              const name = (n ?? '').trim();
              if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
            }
          }
        }
        this.exerciseNames.set([...seen.values()].sort((a, b) => a.localeCompare(b, 'es')));
      },
      // Only suggestions: the form works without them.
      error: () => this.exerciseNames.set([]),
    });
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
    this.days.clear();
    this.form.reset();
    if (this.isEdit) {
      this.loadForEdit(Number(this.id()), false);
    } else {
      this.addDay();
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
          this.addDay();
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
      dayName: [dayName, Validators.required],
      dayNumber: [dayNumber],
      exercises: this.fb.array([]),
    });
  }

  private buildExerciseGroup(data?: ExerciseForm): FormGroup {
    const blocks = data?.blocks?.length ? data.blocks : [toForm(defaultBlock('NORMAL'))];
    const group = this.fb.group({
      exerciseName: [data?.exerciseName ?? '', [Validators.required, Validators.maxLength(255)]],
      muscleGroup: [data?.muscleGroup ?? ''],
      notes: [data?.notes ?? '', Validators.maxLength(1000)],
      blocks: this.fb.array(blocks.map((b) => this.buildBlockGroup(b)), atLeastOneBlock),
    });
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
        fields: this.fb.array((b.fields ?? []).map((f) => this.buildFieldGroup(f.label, f.value))),
        note: [b.note ?? '', Validators.maxLength(300)],
      },
      { validators: blockValidator },
    );
    this.ids.set(group, this.nextId++);
    return group;
  }

  private buildFieldGroup(label = '', value = ''): FormGroup {
    return this.fb.group({ label: [label, Validators.maxLength(40)], value: [value, Validators.maxLength(80)] });
  }

  // ── Days and exercises ──────────────────────────────────────────────────

  addDay(): void {
    const dayGroup = this.buildDayGroup();
    const exArr = dayGroup.get('exercises') as FormArray;
    exArr.push(this.buildExerciseGroup());
    this.days.push(dayGroup);
  }

  removeDay(i: number): void {
    if (this.days.length <= 1) return;
    this.days.removeAt(i);
  }

  addExerciseToDay(dayIndex: number): void {
    this.dayExercises(dayIndex).push(this.buildExerciseGroup());
  }

  removeExerciseFromDay(dayIndex: number, exIndex: number): void {
    this.dayExercises(dayIndex).removeAt(exIndex);
  }

  moveUp(dayIndex: number, i: number): void {
    this.swap(this.dayExercises(dayIndex), i, i - 1);
  }

  moveDown(dayIndex: number, i: number): void {
    this.swap(this.dayExercises(dayIndex), i, i + 1);
  }

  private swap(arr: FormArray, i: number, j: number): void {
    if (j < 0 || j >= arr.length) return;
    const a = arr.at(i);
    const b = arr.at(j);
    arr.setControl(i, b);
    arr.setControl(j, a);
    arr.markAsDirty();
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

  // ── Blocks ──────────────────────────────────────────────────────────────

  openPicker(day: number, ex: number, event: Event): void {
    this.returnFocus = event.currentTarget as HTMLElement;
    this.openMenu.set(null);
    this.picker.set({ day, ex });
    // Focus the first type for keyboard users (once the dialog is rendered).
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.type-option')?.focus());
  }

  closePicker(): void {
    this.picker.set(null);
    this.returnFocus?.focus();
  }

  /** Tab stays inside the picker while it is open (it is a modal dialog). */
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
    const target = this.picker();
    if (!target) return;
    const blocks = this.blocksOf(this.dayExercises(target.day).at(target.ex));
    if (blocks.length < MAX_BLOCKS) {
      blocks.push(this.buildBlockGroup(toForm(defaultBlock(type))));
      blocks.markAsDirty();
    }
    this.picker.set(null);
    // Take the trainer to the new block.
    setTimeout(() => {
      const cards = this.host.nativeElement.querySelectorAll<HTMLElement>(
        `[data-ex="${target.day}-${target.ex}"] .bk`,
      );
      const last = cards[cards.length - 1];
      last?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      last?.querySelector<HTMLElement>('.bk-title')?.focus({ preventScroll: true });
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
    block.patchValue({ ...next, fields: next.fields });
    block.markAsDirty();
  }

  toggleMenu(block: AbstractControl, event: Event): void {
    event.stopPropagation();
    if (this.openMenu() === block) {
      this.openMenu.set(null);
      return;
    }
    this.returnFocus = event.currentTarget as HTMLElement;
    this.openMenu.set(block);
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.bk-menu [role="menuitem"]:not([disabled])')?.focus());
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
    return blockSubtitle({ type: v.type, sameWeight: v.sameWeight });
  }

  /** What the client will read for this block (same line as the PDF). */
  preview(block: AbstractControl): string {
    return blockSummary(fromForm(block.getRawValue() as BlockForm));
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

  submit(): void {
    if (this.form.invalid) {
      this.attempted.set(true);
      this.form.markAllAsTouched();
      this.serverError.set('Revisa los campos marcados en rojo.');
      setTimeout(() => {
        const bad = this.host.nativeElement.querySelector<HTMLElement>('.invalid, .err');
        bad?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      return;
    }
    this.saving.set(true);
    this.serverError.set(null);
    const raw = this.form.getRawValue();
    // Flatten days → exercises with dayNumber + dayName
    const exercises: WorkoutExercise[] = [];
    let globalOrder = 0;
    // Keep the loaded day numbers; new days take the next free number.
    const used = new Set<number>();
    let next = Math.max(0, ...raw.days.map((d: { dayNumber: number | null }) => d.dayNumber ?? 0)) + 1;
    raw.days.forEach((day: { dayName: string; dayNumber: number | null; exercises: ExerciseForm[] }) => {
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
}
