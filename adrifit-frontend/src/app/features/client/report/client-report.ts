import { Component, ElementRef, HostListener, LOCALE_ID, OnDestroy, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { DatePipe, DecimalPipe, Location, formatDate, formatNumber } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { ReportService } from '../../../core/services/report.service';
import { NotifyService } from '../../../core/services/notify.service';
import { SecureImg } from '../../../shared/components/secure-img';
import { REPORT_MAX_PHOTOS, REPORT_MIN_PHOTOS, ReportForm, WeeklyReport } from '../../../shared/models/report.model';
import { ProgressPhoto } from '../../../shared/models/photo.model';
import { apiErrorMessage } from '../../../shared/utils/download';
import { PhotoLightbox } from './photo-lightbox';
import { PoseCamera, liveCameraSupported } from './pose-camera';
import { PoseFigure } from './pose-figure';
import {
  PhotoSlot, PreviousPhoto, REQUIRED_SLOTS, RequiredSlot, SLOT_LABEL, SLOT_SHORT,
  fillTargets, hasLegacyMetrics, measureDeltas, parseDecimal, previousPhotos, restoreSlots, sendOrder, slotPose, weightDeltas,
} from './report-utils';
import { compressImage, MAX_UPLOAD_BYTES, UnsupportedImageError } from '../../../shared/utils/image-compress';
import { draftAge, draftFiles, drafts as draftStore } from '../../../shared/utils/drafts';

const MIN_WEIGHT = 20;
const MAX_WEIGHT = 400;
const MAX_COMMENT = 1000;
/** The see-through photo of the last check-in over the camera (on by default). */
const GHOST_KEY = 'adrifit_report_ghost';

type StepId = 'photos' | 'weight' | 'measures' | 'feelings';
type View = 'new' | 'history';
type Feeling = 'energy' | 'diet' | 'training';

const STEP_LABEL: Record<StepId, string> = { photos: 'Fotos', weight: 'Peso', measures: 'Medidas', feelings: 'Sensaciones' };
const STEP_TITLE: Record<StepId, string> = { photos: 'Fotos de hoy', weight: 'Peso de hoy', measures: 'Medidas', feelings: '¿Qué tal la semana?' };
const STEP_IDS: readonly StepId[] = ['photos', 'weight', 'measures', 'feelings'];

interface PickedPhoto {
  key: number;
  file: File;
  url: string;
  slot: PhotoSlot;
}

/** What the device keeps while the check-in is filled in (the photos go to IndexedDB, same order as `slots`). */
interface ReportDraft {
  step?: StepId;
  weight?: string;
  comments?: string;
  measures?: Record<string, string>;
  energy?: number | null;
  diet?: number | null;
  training?: number | null;
  slots?: PhotoSlot[];
}

interface CameraTarget {
  slot: PhotoSlot;
  /** Extra being taken again (a pose is replaced by its slot). */
  replace?: number;
  /** Taking a done photo again: the camera closes afterwards instead of going on to the next pose. */
  again?: boolean;
}

function readGhostPref(): boolean {
  try {
    return localStorage.getItem(GHOST_KEY) !== '0';
  } catch {
    return true;
  }
}

function validFeeling(v: unknown, min: number, max: number): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null;
}

@Component({
  selector: 'app-client-report',
  imports: [MatIconModule, DatePipe, DecimalPipe, RouterLink, SecureImg, PhotoLightbox, PoseCamera, PoseFigure],
  templateUrl: './client-report.html',
  styleUrl: './client-report.scss',
})
export class ClientReport implements OnDestroy {
  private readonly reportService = inject(ReportService);
  private readonly notify = inject(NotifyService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly locale = inject(LOCALE_ID);

  readonly minPhotos = REPORT_MIN_PHOTOS;
  readonly maxPhotos = REPORT_MAX_PHOTOS;
  readonly maxExtras = REPORT_MAX_PHOTOS - REQUIRED_SLOTS.length;
  readonly maxComment = MAX_COMMENT;
  readonly hasLegacy = hasLegacyMetrics;
  readonly requiredSlots = REQUIRED_SLOTS;
  readonly slotLabel = SLOT_LABEL;
  readonly slotShort = SLOT_SHORT;
  readonly stepLabel = STEP_LABEL;
  readonly poseChoices: PhotoSlot[] = [...REQUIRED_SLOTS, 'EXTRA'];

  /** Opened from another screen of the app: "back" on the first step returns there (otherwise to the panel). */
  private readonly canGoBack = !!(this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation)?.previousNavigation;

  private readonly titleEl = viewChild<ElementRef<HTMLElement>>('titleRef');
  private readonly weightInput = viewChild<ElementRef<HTMLInputElement>>('weightInput');
  private readonly slotInput = viewChild.required<ElementRef<HTMLInputElement>>('slotInput');
  private readonly draftBox = viewChild<ElementRef<HTMLElement>>('draftBox');

  /** "Nuevo" (the wizard) or "Anteriores" (the history); ?ver=anteriores opens the history. */
  readonly view = signal<View>(this.route.snapshot.queryParamMap.get('ver') === 'anteriores' ? 'history' : 'new');

  // ── Wizard ──────────────────────────────────────────────────────────────
  readonly stepId = signal<StepId>('photos');
  /** Steps the user tried to leave (their errors show from then on). */
  readonly tried = signal<Partial<Record<StepId, boolean>>>({});

  // ── Photos ──────────────────────────────────────────────────────────────
  readonly picked = signal<PickedPhoto[]>([]);
  readonly fileError = signal<string | null>(null);
  /** Phone photos are being resized before they are added. */
  readonly preparing = signal(false);
  /** Pose the next photo is for (orange border and camera button). */
  readonly currentSlot = signal<RequiredSlot>('FRONT');
  readonly camera = signal<CameraTarget | null>(null);
  /** The camera can't be shown inside the app: the phone's camera / gallery picker is used instead. */
  readonly liveFailed = signal(!liveCameraSupported());
  readonly ghost = signal(readGhostPref());
  /** Taken photo whose options are open (pose, take again, remove). */
  readonly sheetKey = signal<number | null>(null);
  readonly announce = signal('');
  private nextKey = 1;
  private inputTarget: CameraTarget | null = null;
  private returnFocus: HTMLElement | null = null;

  readonly bySlot = computed(() => {
    const map = new Map<PhotoSlot, PickedPhoto>();
    for (const p of this.picked()) if (p.slot !== 'EXTRA') map.set(p.slot, p);
    return map;
  });
  readonly extras = computed(() => this.picked().filter((p) => p.slot === 'EXTRA'));
  readonly requiredDone = computed(() => REQUIRED_SLOTS.filter((s) => this.bySlot().has(s)).length);
  readonly missingSlots = computed(() => REQUIRED_SLOTS.filter((s) => !this.bySlot().has(s)));
  readonly photosOk = computed(() => this.missingSlots().length === 0 && this.picked().length <= this.maxPhotos);
  readonly sheetPhoto = computed(() => this.picked().find((p) => p.key === this.sheetKey()) ?? null);
  readonly photoStepError = computed(() => {
    if (!this.tried().photos || this.photosOk()) return null;
    const missing = this.missingSlots().map((s) => SLOT_LABEL[s]);
    const list = missing.length > 1 ? `${missing.slice(0, -1).join(', ')} y ${missing[missing.length - 1]}` : missing[0];
    return missing.length === 1 ? `Te falta 1 foto: ${list}.` : `Te faltan ${missing.length} fotos: ${list}.`;
  });

  // ── Weight ──────────────────────────────────────────────────────────────
  readonly weightText = signal('');
  readonly weightTouched = signal(false);
  readonly weight = computed(() => parseDecimal(this.weightText()));
  readonly weightError = computed(() => {
    if (!this.weightTouched() && !this.tried().weight && !this.triedSubmit()) return null;
    return this.weightValidation(this.weightText());
  });
  readonly weightDelta = computed(() => {
    const w = this.weight();
    const last = this.lastWeight();
    if (w == null || last == null || w < MIN_WEIGHT || w > MAX_WEIGHT) return null;
    return Math.round((w - last) * 10) / 10;
  });

  // ── Body measurements (plans that include them) ──────────────────────────
  readonly form = signal<ReportForm | null>(null);
  /** /reports/form answered (or failed): the steps are known. */
  readonly formReady = signal(false);
  readonly measures = computed(() => this.form()?.measurementsRequired ? this.form()!.measurements : []);
  readonly measureText = signal<Record<string, string>>({});
  readonly measureValues = computed<Record<string, number | null>>(() => {
    const out: Record<string, number | null> = {};
    for (const m of this.measures()) out[m.key] = parseDecimal(this.measureText()[m.key]);
    return out;
  });
  readonly measuresFilled = computed(() => this.measures().filter((m) => this.measureOk(this.measureValues()[m.key])).length);
  readonly measuresOk = computed(() => this.measuresFilled() === this.measures().length);
  readonly measuresError = computed(() => {
    if ((!this.tried().measures && !this.triedSubmit()) || this.measuresOk()) return null;
    const missing = this.measures().filter((m) => !this.measureOk(this.measureValues()[m.key])).map((m) => m.label);
    return `Indica en cm (entre 15 y 250): ${missing.join(', ')}.`;
  });
  readonly lastMeasures = computed(() => {
    const last = this.history().find((r) => r.measurements?.length);
    return new Map((last?.measurements ?? []).map((m) => [m.key, m.value]));
  });

  // ── How the week went ───────────────────────────────────────────────────
  readonly energy = signal<number | null>(null);
  readonly dietAdherence = signal<number | null>(null);
  readonly trainingAdherence = signal<number | null>(null);
  readonly comments = signal('');

  // ── Steps ───────────────────────────────────────────────────────────────
  /** Fotos → Peso → (Medidas) → Sensaciones. Medidas only in plans with measurements. */
  readonly steps = computed<StepId[]>(() =>
    this.measures().length || (!this.formReady() && this.stepId() === 'measures')
      ? ['photos', 'weight', 'measures', 'feelings']
      : ['photos', 'weight', 'feelings'],
  );
  readonly stepIndex = computed(() => Math.max(0, this.steps().indexOf(this.stepId())));
  readonly isLastStep = computed(() => this.stepIndex() === this.steps().length - 1);
  readonly nextLabel = computed(() => {
    const next = this.steps()[this.stepIndex() + 1];
    return next ? `Siguiente: ${STEP_LABEL[next].toLowerCase()}` : 'Enviar seguimiento';
  });
  readonly pageTitle = computed(() => {
    if (this.view() === 'history') return 'Mis seguimientos';
    if (this.submitted()) return 'Seguimiento enviado';
    return STEP_TITLE[this.stepId()];
  });
  /** "Fotos 1 / 4", "Peso 79,5 kg"… next to the button. */
  readonly counter = computed(() => {
    switch (this.stepId()) {
      case 'photos': {
        const extra = this.extras().length;
        return { label: 'Fotos', value: `${this.requiredDone()} / ${REQUIRED_SLOTS.length}`, extra: extra ? `+${extra}` : '' };
      }
      case 'weight': {
        const w = this.weight();
        const ok = w != null && w >= MIN_WEIGHT && w <= MAX_WEIGHT;
        return { label: 'Peso', value: ok ? `${formatNumber(w, this.locale, '1.0-1')} kg` : '— kg', extra: '' };
      }
      case 'measures':
        return { label: 'Medidas', value: `${this.measuresFilled()} / ${this.measures().length}`, extra: '' };
      default: {
        const done = this.steps().filter((s) => this.stepValid(s)).length;
        return { label: 'Pasos', value: `${done} / ${this.steps().length}`, extra: '' };
      }
    }
  });

  readonly triedSubmit = signal(false);
  readonly saving = signal(false);
  readonly busy = computed(() => this.saving() || this.preparing());
  readonly submitError = signal<string | null>(null);
  readonly submitted = signal<WeeklyReport | null>(null);

  // ── Draft ───────────────────────────────────────────────────────────────
  /** Last time the draft was saved on the device (null = nothing to keep). */
  readonly draftAt = signal<number | null>(null);
  readonly draftMenu = signal(false);
  /** Photos of the draft already read back (until then the draft must not be overwritten). */
  private readonly photosReady = signal(false);
  private savedSlots: unknown = null;

  // ── History ─────────────────────────────────────────────────────────────
  readonly history = signal<WeeklyReport[]>([]);
  readonly historyLoading = signal(true);
  readonly historyError = signal<string | null>(null);
  readonly deltas = computed(() => weightDeltas(this.history()));
  readonly mDeltas = computed(() => measureDeltas(this.history()));
  readonly lastWeight = computed(() => this.history()[0]?.weight ?? null);
  readonly lastReportAt = computed(() => this.history()[0]?.createdAt ?? null);
  /** Check-in number: this one is the next after those already sent. */
  readonly weekNo = computed(() => {
    if (this.historyLoading() || this.historyError()) return null;
    return this.history().length + (this.submitted() ? 0 : 1);
  });
  readonly previous = computed(() => previousPhotos(this.history()));
  readonly currentGhost = computed<PreviousPhoto | null>(() => this.previous()[this.currentSlot()] ?? null);
  readonly ghostText = computed(() => {
    const label = SLOT_LABEL[this.currentSlot()];
    const g = this.currentGhost();
    if (!g) {
      return this.history().length
        ? `Aún no hay una foto anterior de ${label}: saldrá en tu próximo seguimiento`
        : 'Desde tu próximo seguimiento verás aquí la foto de esta semana';
    }
    return this.liveFailed()
      ? `${this.ghostLabel(this.currentSlot())}, de fondo en su hueco antes de hacer la foto`
      : `${this.ghostLabel(this.currentSlot())} en transparencia sobre la cámara`;
  });

  readonly editId = signal<number | null>(null);
  readonly editWeight = signal('');
  readonly editComments = signal('');
  readonly editError = signal<string | null>(null);
  readonly savingEdit = signal(false);

  // ── Lightbox ────────────────────────────────────────────────────────────
  readonly lbPhotos = signal<ProgressPhoto[]>([]);
  readonly lbIndex = signal<number | null>(null);
  readonly lbTitle = signal('');

  constructor() {
    const d = draftStore.load<ReportDraft>('report');
    if (d) {
      const v = d.value ?? {};
      this.weightText.set(v.weight ?? '');
      this.comments.set(v.comments ?? '');
      this.measureText.set(v.measures ?? {});
      this.energy.set(validFeeling(v.energy, 1, 10));
      this.dietAdherence.set(validFeeling(v.diet, 0, 100));
      this.trainingAdherence.set(validFeeling(v.training, 0, 100));
      if (v.step && STEP_IDS.includes(v.step)) this.stepId.set(v.step);
      this.savedSlots = v.slots ?? null;
      this.draftAt.set(d.savedAt);
    }
    draftFiles.load('report').then((files) => {
      if (files.length && !this.picked().length) {
        const kept = files.slice(0, this.maxPhotos);
        const slots = restoreSlots(kept.length, this.savedSlots, this.maxExtras);
        this.picked.set(kept.map((file, i) => ({ key: this.nextKey++, file, url: URL.createObjectURL(file), slot: slots[i] })));
      }
      this.currentSlot.set(this.missingSlots()[0] ?? 'FRONT');
      this.photosReady.set(true);
    });
    effect(() => {
      if (!this.photosReady()) return;
      const v: ReportDraft = {
        step: this.stepId(),
        weight: this.weightText(),
        comments: this.comments(),
        measures: this.measureText(),
        energy: this.energy(),
        diet: this.dietAdherence(),
        training: this.trainingAdherence(),
        slots: this.picked().map((p) => p.slot),
      };
      const any = v.slots!.length || v.weight!.trim() || v.comments!.trim()
        || Object.values(v.measures!).some((x) => (x ?? '').trim())
        || v.energy != null || v.diet != null || v.training != null;
      untracked(() => {
        if (any) {
          draftStore.save('report', v);
          this.draftAt.set(Date.now());
        } else {
          draftStore.clear('report');
          this.draftAt.set(null);
          this.draftMenu.set(false);
        }
      });
    });
    effect(() => {
      const files = this.picked().map((p) => p.file);
      if (!this.photosReady()) return;
      if (files.length) void draftFiles.save('report', files);
      else void draftFiles.clear('report');
    });
    // A recovered draft opens where it was left, but never past a step that isn't complete.
    effect(() => {
      if (this.photosReady() && this.formReady()) untracked(() => this.clampStep());
    });
    effect(() => {
      const on = this.ghost();
      try {
        localStorage.setItem(GHOST_KEY, on ? '1' : '0');
      } catch {
        // Private mode: only for this visit.
      }
    });
    this.loadHistory();
    this.reportService.form().subscribe({
      next: (f) => {
        this.form.set(f);
        this.formReady.set(true);
      },
      error: (err) => {
        this.formReady.set(true);
        this.notify.error(err, 'No se pudo preparar el formulario del seguimiento. Recarga la página antes de enviarlo.');
      },
    });
  }

  ngOnDestroy(): void {
    this.picked().forEach((p) => URL.revokeObjectURL(p.url));
  }

  loadHistory(): void {
    this.historyLoading.set(true);
    this.historyError.set(null);
    this.reportService.findMine().subscribe({
      next: (r) => {
        this.history.set([...r].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id));
        this.historyLoading.set(false);
      },
      error: (err) => {
        this.historyError.set(apiErrorMessage(err, 'No se pudieron cargar tus seguimientos.'));
        this.historyLoading.set(false);
      },
    });
  }

  // ── Header, tabs and steps ──────────────────────────────────────────────

  setView(v: View): void {
    if (this.view() === v) return;
    this.view.set(v);
    this.draftMenu.set(false);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ver: v === 'history' ? 'anteriores' : null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** Arrow keys move between the two tabs. */
  tabKey(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next: View = event.key === 'Home' ? 'new' : event.key === 'End' ? 'history' : this.view() === 'new' ? 'history' : 'new';
    this.setView(next);
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(`#rp-tab-${next}`)?.focus());
  }

  /** Back arrow: the previous step, or out of the page. */
  back(): void {
    if (this.view() === 'new' && !this.submitted() && this.stepIndex() > 0) {
      this.go(this.steps()[this.stepIndex() - 1]);
      return;
    }
    if (this.canGoBack) this.location.back();
    else void this.router.navigateByUrl('/client/dashboard');
  }

  stepValid(id: StepId): boolean {
    switch (id) {
      case 'photos':
        return this.photosOk();
      case 'weight':
        return this.weightValidation(this.weightText()) === null;
      case 'measures':
        return this.measuresOk();
      default:
        return true;
    }
  }

  /** A step can be opened when every step before it is complete. */
  reachable(index: number): boolean {
    return this.steps().slice(0, index).every((s) => this.stepValid(s));
  }

  goTo(id: StepId): void {
    const i = this.steps().indexOf(id);
    if (i < 0 || this.busy() || !this.reachable(i) || id === this.stepId()) return;
    this.go(id);
  }

  /** "Siguiente" (or Enter in a field): checks this step and moves on; on the last one, sends. */
  next(): void {
    if (this.busy()) return;
    const id = this.stepId();
    this.tried.update((t) => ({ ...t, [id]: true }));
    if (!this.stepValid(id)) {
      this.focusProblem(id);
      return;
    }
    if (this.isLastStep()) {
      this.submit();
      return;
    }
    this.go(this.steps()[this.stepIndex() + 1]);
  }

  private go(id: StepId): void {
    this.stepId.set(id);
    this.submitError.set(null);
    this.draftMenu.set(false);
    this.scrollToTop();
    setTimeout(() => {
      if (id === 'weight') this.weightInput()?.nativeElement.focus({ preventScroll: true });
      else this.titleEl()?.nativeElement.focus({ preventScroll: true });
    });
  }

  /**
   * Back to the top of the page. Scrolls the page's own scroller: scrollIntoView() would also move the
   * app layer under the fixed phone header (it scrolls overflow: hidden ancestors too).
   */
  private scrollToTop(smooth = false): void {
    this.scroller()?.scrollTo?.({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
  }

  private scroller(): HTMLElement | null {
    let el: HTMLElement | null = this.host.nativeElement.parentElement;
    while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    return el;
  }

  /** Scrolls the page just enough to show an element above the floating footer. */
  private reveal(target: HTMLElement | null): void {
    const box = this.scroller();
    if (!target || !box) return;
    const r = target.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const bottom = b.bottom - 96; // floating footer and bottom menu
    const delta = r.top < b.top ? r.top - b.top - 16 : r.bottom > bottom ? r.bottom - bottom : 0;
    if (delta) box.scrollBy?.({ top: delta, behavior: 'smooth' });
  }

  private focusProblem(id: StepId): void {
    setTimeout(() => {
      const root = this.host.nativeElement;
      const field = id === 'weight' ? this.weightInput()?.nativeElement
        : id === 'measures' ? root.querySelector<HTMLInputElement>('.m-input input[aria-invalid="true"]') : null;
      field?.focus({ preventScroll: true });
      this.reveal(field ?? root.querySelector<HTMLElement>('.step-err'));
    });
  }

  private clampStep(): void {
    const ids = this.steps();
    let target = this.stepId();
    if (!ids.includes(target)) target = target === 'measures' ? 'feelings' : 'photos';
    const index = ids.indexOf(target);
    for (let i = 0; i < index; i++) {
      if (!this.stepValid(ids[i])) {
        target = ids[i];
        break;
      }
    }
    this.stepId.set(target);
  }

  // ── Draft pill ──────────────────────────────────────────────────────────

  draftSaved(): string {
    const at = this.draftAt();
    return at ? draftAge(at) : '';
  }

  /** "Descartar" in the draft pill: start again from scratch. */
  discardDraft(): void {
    this.clearForm();
    this.draftMenu.set(false);
    this.announce.set('Borrador descartado');
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.draftMenu() && !this.draftBox()?.nativeElement.contains(event.target as Node)) this.draftMenu.set(false);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.camera()) return; // the camera closes itself
    if (this.sheetKey() !== null) this.closeSheet();
    else if (this.draftMenu()) this.draftMenu.set(false);
  }

  // ── Photos ──────────────────────────────────────────────────────────────

  ghostLabel(slot: PhotoSlot): string {
    const g = slot === 'EXTRA' ? null : this.previous()[slot];
    return g ? `${SLOT_LABEL[slot]} del ${formatDate(g.at, 'd MMM', this.locale).replace('.', '')}` : '';
  }

  slotAria(slot: RequiredSlot): string {
    return this.bySlot().has(slot)
      ? `${SLOT_LABEL[slot]}: foto hecha. Ver opciones`
      : `${SLOT_LABEL[slot]}: falta la foto. Hacerla`;
  }

  /** In the fallback (no camera inside the app) the last photo of the pose shows in its empty slot. */
  slotGhost(slot: RequiredSlot): string | null {
    if (!this.liveFailed() || !this.ghost() || this.currentSlot() !== slot) return null;
    return this.previous()[slot]?.photo.contentUrl ?? null;
  }

  onSlot(slot: RequiredSlot, event: Event): void {
    const p = this.bySlot().get(slot);
    if (p) this.openSheet(p.key, event);
    else this.openCapture({ slot }, event);
  }

  openCapture(target: CameraTarget, event?: Event): void {
    if (this.busy()) return;
    this.returnFocus = (event?.currentTarget as HTMLElement | null) ?? (document.activeElement as HTMLElement | null);
    if (target.slot !== 'EXTRA') this.currentSlot.set(target.slot);
    this.fileError.set(null);
    if (!this.liveFailed()) {
      this.camera.set(target);
      return;
    }
    // No camera inside the app: the phone offers its camera or the gallery (no "capture", so both).
    this.inputTarget = target;
    this.slotInput().nativeElement.click();
  }

  cameraHint(target: CameraTarget): string {
    if (target.slot === 'EXTRA') return `Foto extra · hasta ${this.maxExtras}`;
    return `Foto ${REQUIRED_SLOTS.indexOf(target.slot) + 1} de ${REQUIRED_SLOTS.length}`;
  }

  cameraGhost(target: CameraTarget): string | null {
    return target.slot === 'EXTRA' ? null : (this.previous()[target.slot]?.photo.contentUrl ?? null);
  }

  /** A photo from the camera (or its "Galería"): placed in its pose; the camera goes on to the next empty one. */
  async onCameraPhoto(file: File): Promise<void> {
    const target = this.camera();
    if (!target) return;
    const ok = await this.addOne(file, target);
    if (!ok) {
      this.closeCamera();
      return;
    }
    const next = target.slot === 'EXTRA' || target.again ? null : this.missingSlots()[0];
    if (next && this.camera()) this.camera.set({ slot: next });
    else this.closeCamera();
  }

  onCameraUnavailable(): void {
    this.liveFailed.set(true);
  }

  closeCamera(): void {
    this.camera.set(null);
    this.restoreFocus();
  }

  /** The phone's own camera / gallery picker for one pose (when the camera can't be shown in the app). */
  async onSlotInput(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const target = this.inputTarget;
    this.inputTarget = null;
    if (!file || !target) return;
    await this.addOne(file, target);
    this.restoreFocus();
  }

  /** "De la galería": several photos at once, into the empty poses (the chosen one first) and then extras. */
  async onGallery(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = ''; // allow picking the same file again after removing it
    if (!files.length || this.busy()) return;
    this.submitError.set(null);
    const targets = fillTargets(new Set(this.bySlot().keys()), this.extras().length, this.currentSlot(), this.maxExtras);
    const { valid, problems } = await this.prepare(files, targets.length + 2);
    if (valid.length > targets.length) {
      problems.push(
        targets.length === 0
          ? `Ya tienes ${this.maxPhotos} fotos, el máximo. Quita alguna para añadir otra.`
          : `Solo caben ${targets.length} ${targets.length === 1 ? 'foto más' : 'fotos más'} (máximo ${this.maxPhotos}); se han ignorado ${valid.length - targets.length}.`,
      );
    }
    const placed = valid.slice(0, targets.length);
    placed.forEach((file, i) => this.place(file, { slot: targets[i] }));
    this.fileError.set(problems.length ? problems.join(' ') : null);
    if (placed.length) {
      this.currentSlot.set(this.missingSlots()[0] ?? this.currentSlot());
      this.announce.set(
        placed.length === 1
          ? `Foto añadida: ${SLOT_LABEL[targets[0]]}.`
          : `${placed.length} fotos añadidas: ${targets.slice(0, placed.length).map((t) => SLOT_LABEL[t]).join(', ')}. Tócalas para cambiar la pose.`,
      );
    }
  }

  private async addOne(file: File, target: CameraTarget): Promise<boolean> {
    const { valid, problems } = await this.prepare([file], 1);
    this.fileError.set(problems.length ? problems.join(' ') : null);
    if (!valid.length) return false;
    this.place(valid[0], target);
    if (target.slot !== 'EXTRA') this.currentSlot.set(this.missingSlots()[0] ?? target.slot);
    this.announce.set(`Foto ${target.slot === 'EXTRA' ? 'extra' : 'de ' + SLOT_LABEL[target.slot]} añadida.`);
    return true;
  }

  /** Resizes the photos one at a time (several 12-48 MP photos at once can run a phone out of memory). */
  private async prepare(files: File[], limit: number): Promise<{ valid: File[]; problems: string[] }> {
    const problems: string[] = [];
    const valid: File[] = [];
    this.preparing.set(true);
    try {
      for (const f of files.slice(0, Math.max(limit, 1))) {
        if (f.type && !f.type.startsWith('image/')) {
          problems.push(`"${f.name}" no es una imagen.`);
          continue;
        }
        try {
          const optimized = await compressImage(f);
          if (optimized.size > MAX_UPLOAD_BYTES) problems.push(`"${f.name}" sigue pesando demasiado (máx. 10 MB).`);
          else valid.push(optimized);
        } catch (e) {
          problems.push(e instanceof UnsupportedImageError ? e.message : `No se pudo preparar "${f.name}".`);
        }
      }
    } finally {
      this.preparing.set(false);
    }
    return { valid, problems };
  }

  private place(file: File, target: CameraTarget): void {
    const photo: PickedPhoto = { key: this.nextKey++, file, url: URL.createObjectURL(file), slot: target.slot };
    const list = this.picked();
    const old = target.replace != null
      ? list.find((p) => p.key === target.replace)
      : target.slot !== 'EXTRA' ? list.find((p) => p.slot === target.slot) : undefined;
    if (old) {
      URL.revokeObjectURL(old.url);
      this.picked.set(list.map((p) => (p === old ? { ...photo, slot: old.slot } : p)));
    } else if (target.slot !== 'EXTRA' || this.extras().length < this.maxExtras) {
      this.picked.set([...list, photo]);
    } else {
      URL.revokeObjectURL(photo.url);
    }
  }

  removePhoto(key: number): void {
    const p = this.picked().find((x) => x.key === key);
    if (!p) return;
    URL.revokeObjectURL(p.url);
    this.picked.update((list) => list.filter((x) => x.key !== key));
    if (p.slot !== 'EXTRA') this.currentSlot.set(p.slot);
    this.fileError.set(null);
    this.announce.set(`Foto ${p.slot === 'EXTRA' ? 'extra' : 'de ' + SLOT_LABEL[p.slot]} quitada.`);
  }

  // ── Options of a taken photo ────────────────────────────────────────────

  openSheet(key: number, event?: Event): void {
    if (this.busy()) return;
    this.returnFocus = (event?.currentTarget as HTMLElement | null) ?? null;
    this.sheetKey.set(key);
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.photo-sheet .chip.on')?.focus({ preventScroll: true }));
  }

  closeSheet(): void {
    this.sheetKey.set(null);
    this.restoreFocus();
  }

  /** Can the photo go to this pose? (Extra only while there is room.) */
  canMoveTo(p: PickedPhoto, slot: PhotoSlot): boolean {
    return p.slot === slot || slot !== 'EXTRA' || p.slot === 'EXTRA' || this.extras().length < this.maxExtras;
  }

  /** Changes the pose of a photo; when the pose already has one, they swap. */
  moveTo(slot: PhotoSlot): void {
    const p = this.sheetPhoto();
    if (!p || p.slot === slot || !this.canMoveTo(p, slot)) return;
    const other = slot === 'EXTRA' ? undefined : this.bySlot().get(slot);
    this.picked.update((list) =>
      list.map((x) => (x.key === p.key ? { ...x, slot } : other && x.key === other.key ? { ...x, slot: p.slot } : x)),
    );
    this.currentSlot.set(this.missingSlots()[0] ?? this.currentSlot());
    this.announce.set(other ? `Fotos cambiadas: ${SLOT_LABEL[slot]} y ${SLOT_LABEL[p.slot]}.` : `La foto ahora es ${SLOT_LABEL[slot]}.`);
  }

  retakeFromSheet(): void {
    const p = this.sheetPhoto();
    if (!p) return;
    const opener = this.returnFocus;
    this.sheetKey.set(null);
    this.openCapture(p.slot === 'EXTRA' ? { slot: 'EXTRA', replace: p.key, again: true } : { slot: p.slot, again: true });
    this.returnFocus = opener;
  }

  removeFromSheet(): void {
    const p = this.sheetPhoto();
    if (!p) return;
    this.sheetKey.set(null);
    this.removePhoto(p.key);
    this.restoreFocus();
  }

  private restoreFocus(): void {
    const el = this.returnFocus;
    this.returnFocus = null;
    if (el) setTimeout(() => el.isConnected && el.focus({ preventScroll: true }));
  }

  openPrevious(): void {
    const g = this.currentGhost();
    if (!g) return;
    this.lbPhotos.set([g.photo]);
    this.lbTitle.set(`${SLOT_LABEL[this.currentSlot()]} · seguimiento anterior`);
    this.lbIndex.set(0);
  }

  // ── Fields ──────────────────────────────────────────────────────────────

  onWeight(event: Event): void {
    this.weightText.set((event.target as HTMLInputElement).value);
  }

  onMeasure(key: string, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.measureText.update((m) => ({ ...m, [key]: value }));
  }

  measureOk(v: number | null | undefined): boolean {
    return v != null && v >= 15 && v <= 250;
  }

  measureInvalid(key: string): boolean {
    return !!this.measuresError() && !this.measureOk(this.measureValues()[key]);
  }

  measureDelta(key: string): number | null {
    const now = this.measureValues()[key];
    const before = this.lastMeasures().get(key);
    return now != null && before != null ? Math.round((now - before) * 10) / 10 : null;
  }

  onComments(event: Event): void {
    this.comments.set((event.target as HTMLTextAreaElement).value);
  }

  feeling(which: Feeling): number | null {
    return which === 'energy' ? this.energy() : which === 'diet' ? this.dietAdherence() : this.trainingAdherence();
  }

  onFeeling(which: Feeling, event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(value)) return;
    (which === 'energy' ? this.energy : which === 'diet' ? this.dietAdherence : this.trainingAdherence).set(value);
  }

  clearFeeling(which: Feeling): void {
    (which === 'energy' ? this.energy : which === 'diet' ? this.dietAdherence : this.trainingAdherence).set(null);
  }

  /** Where the thumb is (for the filled part of the track). Not answered yet: in the middle, grey. */
  feelingPct(which: Feeling): number {
    const v = this.feeling(which);
    if (v == null) return 50;
    return which === 'energy' ? ((v - 1) / 9) * 100 : v;
  }

  energyWord(v: number): string {
    return v <= 3 ? 'Baja' : v <= 6 ? 'Normal' : v <= 8 ? 'Buena' : 'Muy buena';
  }

  private weightValidation(text: string): string | null {
    if (!text.trim()) return 'Indica tu peso de hoy.';
    const w = parseDecimal(text);
    if (w == null) return 'Escribe un número, por ejemplo 79,5.';
    if (w < MIN_WEIGHT || w > MAX_WEIGHT) return `El peso debe estar entre ${MIN_WEIGHT} y ${MAX_WEIGHT} kg.`;
    return null;
  }

  // ── Submit ──────────────────────────────────────────────────────────────

  submit(): void {
    this.triedSubmit.set(true);
    if (this.saving()) return;
    const bad = this.steps().find((s) => !this.stepValid(s));
    if (bad) {
      this.tried.update((t) => ({ ...t, [bad]: true }));
      if (bad !== this.stepId()) this.go(bad);
      this.focusProblem(bad);
      return;
    }
    this.saving.set(true);
    this.submitError.set(null);
    const measurements: Record<string, number> = {};
    for (const m of this.measures()) measurements[m.key] = this.measureValues()[m.key]!;
    const ordered = sendOrder(this.picked());
    this.reportService
      .submitMine(this.weight()!, this.comments().trim() || null, ordered.map((p) => p.file), measurements, {
        poses: ordered.map((p) => slotPose(p.slot)),
        energyLevel: this.energy(),
        dietAdherence: this.dietAdherence(),
        trainingAdherence: this.trainingAdherence(),
      })
      .subscribe({
        next: (r) => {
          this.saving.set(false);
          this.history.update((h) => [r, ...h.filter((x) => x.id !== r.id)]);
          this.submitted.set(r);
          this.clearForm();
          this.scrollToTop(true);
          setTimeout(() => this.titleEl()?.nativeElement.focus({ preventScroll: true }));
        },
        error: (err) => {
          this.saving.set(false);
          this.submitError.set(
            err?.status === 0
              ? 'Se ha cortado la conexión al enviar. Comprueba tu cobertura o wifi e inténtalo de nuevo: no se ha perdido nada.'
              : err?.status === 413
                ? 'Las fotos pesan demasiado para el servidor. Quita alguna o inténtalo con otras fotos.'
                : apiErrorMessage(err, 'No se pudo enviar el seguimiento. Inténtalo de nuevo.'),
          );
        },
      });
  }

  private clearForm(): void {
    draftStore.clear('report');
    void draftFiles.clear('report');
    this.draftAt.set(null);
    this.picked().forEach((p) => URL.revokeObjectURL(p.url));
    this.picked.set([]);
    this.weightText.set('');
    this.measureText.set({});
    this.comments.set('');
    this.energy.set(null);
    this.dietAdherence.set(null);
    this.trainingAdherence.set(null);
    this.stepId.set('photos');
    this.currentSlot.set('FRONT');
    this.sheetKey.set(null);
    this.tried.set({});
    this.triedSubmit.set(false);
    this.weightTouched.set(false);
    this.fileError.set(null);
    this.submitError.set(null);
  }

  newCheckIn(): void {
    this.submitted.set(null);
  }

  // ── Edit a pending check-in ─────────────────────────────────────────────

  startEdit(r: WeeklyReport): void {
    this.editId.set(r.id);
    this.editWeight.set(String(r.weight).replace('.', ','));
    this.editComments.set(r.comments ?? '');
    this.editError.set(null);
  }

  cancelEdit(): void {
    this.editId.set(null);
    this.editError.set(null);
  }

  onEditWeight(event: Event): void {
    this.editWeight.set((event.target as HTMLInputElement).value);
  }

  onEditComments(event: Event): void {
    this.editComments.set((event.target as HTMLTextAreaElement).value);
  }

  saveEdit(r: WeeklyReport): void {
    const problem = this.weightValidation(this.editWeight());
    if (problem) {
      this.editError.set(problem);
      return;
    }
    if (this.savingEdit()) return;
    this.savingEdit.set(true);
    this.editError.set(null);
    this.reportService.updateMine(r, parseDecimal(this.editWeight())!, this.editComments().trim() || null).subscribe({
      next: (updated) => {
        this.savingEdit.set(false);
        this.history.update((h) => h.map((x) => (x.id === updated.id ? updated : x)));
        if (this.submitted()?.id === updated.id) this.submitted.set(updated);
        this.editId.set(null);
        this.notify.success('Seguimiento actualizado');
      },
      error: (err) => {
        this.savingEdit.set(false);
        this.editError.set(apiErrorMessage(err, 'No se pudo guardar el cambio.'));
      },
    });
  }

  // ── Lightbox ────────────────────────────────────────────────────────────

  openPhotos(r: WeeklyReport, index: number): void {
    this.lbPhotos.set(r.photos ?? []);
    this.lbTitle.set('Seguimiento');
    this.lbIndex.set(index);
  }
}
