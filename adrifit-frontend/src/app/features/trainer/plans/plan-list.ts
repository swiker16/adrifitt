import {
  Component,
  ElementRef,
  HostListener,
  Injector,
  LOCALE_ID,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgTemplateOutlet, formatNumber } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { PlanService } from '../../../core/services/plan.service';
import { NotifyService } from '../../../core/services/notify.service';
import {
  BILLING_PERIODS,
  BILLING_PERIOD_LABEL,
  BillingPeriod,
  Plan,
  PlanPeriodPrice,
  PlanSampleClient,
} from '../../../shared/models/plan.model';
import { PlanCard } from '../../../shared/components/plan-card';
import { BillingTabs } from '../payments/billing-tabs';

type Tone = 'brand' | 'info' | 'violet' | 'success' | 'warning' | 'danger' | 'neutral';
type FlagKey = 'messagingEnabled' | 'analyticsEnabled' | 'pdfExportEnabled' | 'prioritySupport' | 'bodyMeasurements';

interface FlagDef {
  key: FlagKey;
  icon: string;
  label: string;
}

/** What the plan includes in the app, in the order of the card icons. */
const FLAGS: FlagDef[] = [
  { key: 'messagingEnabled', icon: 'chat', label: 'Chat con el coach' },
  { key: 'analyticsEnabled', icon: 'insights', label: 'Analíticas de evolución' },
  { key: 'pdfExportEnabled', icon: 'picture_as_pdf', label: 'Informes en PDF' },
  { key: 'prioritySupport', icon: 'support_agent', label: 'Soporte prioritario' },
  { key: 'bodyMeasurements', icon: 'straighten', label: 'Medidas en cada seguimiento' },
];

const flag = (key: FlagKey) => FLAGS.find((f) => f.key === key)!;

type CompareRow = { kind: 'review' } | { kind: 'best' } | { kind: 'flag'; flag: FlagDef };

/** Rows of "Comparar planes" (mockup order). */
const COMPARE_ROWS: CompareRow[] = [
  { kind: 'review' },
  { kind: 'flag', flag: flag('messagingEnabled') },
  { kind: 'flag', flag: flag('analyticsEnabled') },
  { kind: 'flag', flag: flag('bodyMeasurements') },
  { kind: 'flag', flag: flag('pdfExportEnabled') },
  { kind: 'best' },
  { kind: 'flag', flag: flag('prioritySupport') },
];

const LONG_PERIODS: BillingPeriod[] = ['QUARTERLY', 'SEMIANNUAL', 'ANNUAL'];
const BEST_SUFFIX: Record<BillingPeriod, string> = { MONTHLY: '', QUARTERLY: 'trim.', SEMIANNUAL: 'sem.', ANNUAL: 'anual' };
/** Plan tiles: one colour per active plan, by price. */
const PLAN_TONES: Tone[] = ['info', 'brand', 'violet', 'success', 'warning'];
const AVATAR_TONES: Tone[] = ['brand', 'info', 'success', 'violet', 'warning', 'danger'];

/** Screen 32 · "Planes": catalogue with prices per period, what each plan includes, clients and income. */
@Component({
  selector: 'app-plan-list',
  imports: [RouterLink, NgTemplateOutlet, MatIconModule, BillingTabs, PlanCard],
  templateUrl: './plan-list.html',
  styleUrl: './plan-list.scss',
})
export class PlanList {
  private readonly planService = inject(PlanService);
  private readonly notify = inject(NotifyService);
  private readonly locale = inject(LOCALE_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly flags = FLAGS;
  readonly compareRows = COMPARE_ROWS;
  readonly longPeriods = LONG_PERIODS;
  readonly periodLabel = BILLING_PERIOD_LABEL;

  readonly plans = signal<Plan[]>([]);
  readonly loading = signal(true);
  readonly error = signal(false);
  /** Plan with a request on the way (its buttons wait). */
  readonly busyId = signal<number | null>(null);
  /** Plan whose ⋯ menu is open. */
  readonly menuFor = signal<number | null>(null);

  readonly previewOpen = signal(false);
  readonly previewPeriod = signal<BillingPeriod>('MONTHLY');
  private readonly previewEl = viewChild<ElementRef<HTMLElement>>('previewEl');
  private previewTrigger: HTMLElement | null = null;

  /** Active plans by monthly price, then the inactive ones. */
  readonly sorted = computed(() =>
    [...this.plans()].sort(
      (a, b) => Number(b.active) - Number(a.active) || a.monthlyPrice - b.monthlyPrice || a.name.localeCompare(b.name, 'es'),
    ),
  );
  readonly activePlans = computed(() => this.sorted().filter((p) => p.active));

  readonly totals = computed(() => {
    const plans = this.plans();
    return {
      active: plans.filter((p) => p.active).length,
      clients: plans.reduce((n, p) => n + (p.stats?.activeClients ?? 0), 0),
      mrr: plans.reduce((n, p) => n + (p.stats?.mrr ?? 0), 0),
    };
  });

  /** "El más contratado": the active plan with most active clients (none on a tie or with a single plan). */
  readonly topId = computed<number | null>(() => {
    const active = this.activePlans();
    if (active.length < 2) return null;
    const ranked = [...active].sort(
      (a, b) =>
        (b.stats?.activeClients ?? 0) - (a.stats?.activeClients ?? 0) || (b.stats?.mrr ?? 0) - (a.stats?.mrr ?? 0),
    );
    const [first, second] = ranked;
    const n = first.stats?.activeClients ?? 0;
    if (n === 0) return null;
    if (n === (second.stats?.activeClients ?? 0) && (first.stats?.mrr ?? 0) === (second.stats?.mrr ?? 0)) return null;
    return first.id;
  });

  /** Periods offered by some active plan (the client's period selector). */
  readonly previewPeriods = computed<BillingPeriod[]>(() => {
    const offered = new Set<BillingPeriod>(['MONTHLY']);
    this.activePlans().forEach((p) => (p.prices ?? []).forEach((pp) => offered.add(pp.period)));
    return BILLING_PERIODS.filter((b) => offered.has(b));
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.planService.findAll(false).subscribe({
      next: (data) => {
        this.plans.set(data);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  // ── Card helpers ────────────────────────────────────────────────────────

  tone(plan: Plan): Tone {
    if (!plan.active) return 'neutral';
    const i = this.activePlans().findIndex((p) => p.id === plan.id);
    return PLAN_TONES[Math.max(i, 0) % PLAN_TONES.length];
  }

  /** Icon from the plan's name (there is no icon field); a premium badge by default. */
  icon(plan: Plan): string {
    const n = plan.name.toLowerCase();
    if (!plan.active) return 'inventory_2';
    if (/online|remot|distancia/.test(n)) return 'wifi';
    if (/presencial|gimnasio|personal/.test(n)) return 'sports_gymnastics';
    if (/b[aá]sic|esencial|start|inicio/.test(n)) return 'fitness_center';
    if (/nutri|dieta/.test(n)) return 'restaurant';
    return 'workspace_premium';
  }

  priceOf(plan: Plan, period: BillingPeriod): PlanPeriodPrice | null {
    return (plan.prices ?? []).find((pp) => pp.period === period) ?? null;
  }

  /** Lowest monthly equivalent among the periods offered (what the client pays at best per month). */
  best(plan: Plan): { amount: number; suffix: string } {
    let best: PlanPeriodPrice | null = null;
    for (const pp of plan.prices ?? []) {
      if (!best || pp.monthlyEquivalent < best.monthlyEquivalent) best = pp;
    }
    return best ? { amount: best.monthlyEquivalent, suffix: BEST_SUFFIX[best.period] } : { amount: plan.monthlyPrice, suffix: '' };
  }

  /** Two avatars and "+N" when there are more than three clients; up to three otherwise. */
  avatars(plan: Plan): PlanSampleClient[] {
    const s = plan.stats;
    if (!s) return [];
    return s.activeClients > 3 ? s.sampleClients.slice(0, 2) : s.sampleClients;
  }

  moreClients(plan: Plan): number {
    return Math.max(0, (plan.stats?.activeClients ?? 0) - this.avatars(plan).length);
  }

  avatarTone(clientId: number): Tone {
    return AVATAR_TONES[clientId % AVATAR_TONES.length];
  }

  clientsLabel(plan: Plan): string {
    const s = plan.stats;
    if (!s) return '';
    const names = s.sampleClients.map((c) => c.name).join(', ');
    const n = s.activeClients;
    return `${n} ${n === 1 ? 'cliente activo' : 'clientes activos'}${names ? ` (${names}${n > s.sampleClients.length ? '…' : ''})` : ''} · ${this.money(s.mrr)} al mes`;
  }

  inactiveText(plan: Plan): string {
    const s = plan.stats;
    if (!s) return 'Ya no se ofrece a clientes nuevos';
    const active = `${s.activeClients} ${s.activeClients === 1 ? 'cliente activo' : 'clientes activos'}`;
    return `${active} · ${s.subscriptionsCount} en el historial`;
  }

  /** Why "Eliminar" is not possible (null = it is). */
  deleteBlock(plan: Plan): string | null {
    const s = plan.stats;
    if (!s || s.deletable) return null;
    if (s.activeClients + s.pausedClients > 0) return 'Tiene clientes: desactívalo';
    if (s.subscriptionsCount > 0) return 'Tiene historial: desactívalo';
    return 'Lo usa el espacio de pruebas: desactívalo';
  }

  money(n: number): string {
    return formatNumber(n, this.locale, Number.isInteger(n) ? '1.0-0' : '1.2-2') + ' €';
  }

  // ── Actions ─────────────────────────────────────────────────────────────

  toggleActive(plan: Plan): void {
    if (this.busyId() != null) return;
    this.menuFor.set(null);
    this.busyId.set(plan.id);
    const request = plan.active ? this.planService.deactivate(plan.id) : this.planService.activate(plan.id);
    request.subscribe({
      next: (updated) => {
        this.replace(updated);
        this.busyId.set(null);
        this.notify.success(
          updated.active
            ? `«${updated.name}» ya se ofrece a los clientes.`
            : `«${updated.name}» ya no se ofrece a clientes nuevos; quien lo tiene lo conserva.`,
        );
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, plan.active ? 'No se pudo desactivar el plan.' : 'No se pudo activar el plan.');
      },
    });
  }

  duplicate(plan: Plan): void {
    if (this.busyId() != null) return;
    this.menuFor.set(null);
    this.busyId.set(plan.id);
    this.planService.duplicate(plan.id).subscribe({
      next: (copy) => {
        this.plans.update((list) => [...list, copy]);
        this.busyId.set(null);
        this.notify.success(`Copia creada: «${copy.name}», inactiva hasta que la actives.`);
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo duplicar el plan.');
      },
    });
  }

  deletePlan(plan: Plan): void {
    if (this.deleteBlock(plan) || this.busyId() != null) return;
    this.menuFor.set(null);
    if (!confirm(`¿Eliminar permanentemente el plan "${plan.name}"? Esta acción no se puede deshacer.`)) return;
    this.busyId.set(plan.id);
    this.planService.deletePermanently(plan.id).subscribe({
      next: () => {
        this.plans.update((list) => list.filter((p) => p.id !== plan.id));
        this.busyId.set(null);
        this.notify.success(`Plan «${plan.name}» eliminado.`);
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo eliminar el plan.');
      },
    });
  }

  private replace(updated: Plan): void {
    this.plans.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
  }

  // ── Menu ⋯ ──────────────────────────────────────────────────────────────

  toggleMenu(plan: Plan): void {
    const open = this.menuFor() !== plan.id;
    this.menuFor.set(open ? plan.id : null);
    if (open) {
      afterNextRender(
        () => this.host.nativeElement.querySelector<HTMLElement>(`#plan-menu-${plan.id} [role="menuitem"]`)?.focus(),
        { injector: this.injector },
      );
    }
  }

  menuKey(event: KeyboardEvent): void {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const items = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
      : event.key === 'ArrowDown' ? (i + 1) % items.length
      : (i - 1 + items.length) % items.length;
    items[next]?.focus();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    const id = this.menuFor();
    if (id != null) {
      this.menuFor.set(null);
      this.host.nativeElement.querySelector<HTMLElement>(`[data-menu-trigger="${id}"]`)?.focus();
      return;
    }
    if (this.previewOpen()) this.closePreview();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (!target?.closest('.menu-wrap')) this.menuFor.set(null);
  }

  // ── "Ver como cliente" ──────────────────────────────────────────────────

  openPreview(event: Event): void {
    this.previewTrigger = event.currentTarget as HTMLElement;
    if (!this.previewPeriods().includes(this.previewPeriod())) this.previewPeriod.set('MONTHLY');
    this.previewOpen.set(true);
    afterNextRender(() => this.previewEl()?.nativeElement.querySelector<HTMLElement>('.modal-close')?.focus(), {
      injector: this.injector,
    });
  }

  closePreview(): void {
    this.previewOpen.set(false);
    this.previewTrigger?.focus();
    this.previewTrigger = null;
  }

  /** Keeps Tab inside the dialog. */
  trapFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const box = this.previewEl()?.nativeElement;
    if (!box) return;
    const focusable = Array.from(
      box.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
    ).filter((el) => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
