import { Component, HostListener, inject, signal, computed, OnInit } from '@angular/core';
import { ThemeToggle } from '../../shared/components/theme-toggle';
import { RouterLink } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { PlanService } from '../../core/services/plan.service';
import {
  BILLING_PERIOD_LABEL,
  BILLING_PERIOD_SUFFIX,
  BILLING_PERIODS,
  BillingPeriod,
  Plan,
  PlanPeriodPrice,
  splitFeature,
} from '../../shared/models/plan.model';
import { TestimonialService } from '../../core/services/testimonial.service';
import { PublicTestimonial } from '../../shared/models/testimonial.model';
import { AvailabilityService, PublicAvailability } from '../../core/services/availability.service';
import { CONTACT_EMAIL } from '../../core/config/contact';

interface Feature {
  icon: string;
  title: string;
}

interface Step {
  icon: string;
  over: string;
  title: string;
  text: string;
}

type StarState = 'on' | 'half' | 'off';

@Component({
  selector: 'app-landing',
  imports: [RouterLink, MatIconModule, DecimalPipe, ThemeToggle],
  templateUrl: './landing.html',
  styleUrl: './landing.scss',
  host: { '(document:keydown.escape)': 'closeMenu()' },
})
export class Landing implements OnInit {
  private readonly planService = inject(PlanService);
  private readonly testimonialService = inject(TestimonialService);
  private readonly availabilityService = inject(AvailabilityService);

  readonly contactEmail = CONTACT_EMAIL;

  // ── Navigation ───────────────────────────────────────────────────────────
  readonly menuOpen = signal(false);

  toggleMenu(): void {
    this.menuOpen.update((v) => !v);
  }

  /**
   * In-page links ("Ver planes", the menu): the page scrolls inside the app's own container, where the
   * browser's jump to "#planes" does nothing, so the section is scrolled into view by hand.
   */
  @HostListener('click', ['$event'])
  onAnchor(event: MouseEvent): void {
    const link = (event.target as HTMLElement | null)?.closest('a[href^="#"]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const id = link.getAttribute('href')!.slice(1);
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    event.preventDefault();
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    history.replaceState(history.state, '', '#' + id);
  }

  closeMenu(): void {
    this.menuOpen.set(false);
  }

  // ── Open spots of the month (pill in the hero) and payment methods ──────
  readonly availability = signal<PublicAvailability | null>(null);

  /** Current and next month in Spain, e.g. "octubre" / "noviembre" (computed on the device). */
  private readonly monthFormat = new Intl.DateTimeFormat('es-ES', { month: 'long', timeZone: 'Europe/Madrid' });
  readonly monthName = this.monthFormat.format(new Date());
  private readonly nextMonthName = (() => {
    const [y, m] = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'Europe/Madrid' })
      .format(new Date()).split('-').map(Number);
    return this.monthFormat.format(new Date(Date.UTC(y, m, 15)));
  })();

  readonly openSpots = computed(() => this.availability()?.openSpots ?? null);

  readonly spotsText = computed(() => {
    const n = this.openSpots();
    if (n === null) return 'Plazas abiertas este mes';
    if (n === 0) return `${this.capitalize(this.monthName)} completo · solicita plaza para ${this.nextMonthName}`;
    return `Plazas abiertas en ${this.monthName} · ${n === 1 ? 'queda 1' : 'quedan ' + n}`;
  });

  /** Card / Bizum only when the backend really charges them (without a gateway: bank transfer). */
  readonly payWith = computed(() => {
    const methods = this.availability()?.paymentMethods;
    if (!methods) return null;
    return { card: methods.includes('CARD'), bizum: methods.includes('BIZUM'), transfer: methods.includes('TRANSFER') };
  });

  readonly paymentLabel = computed(() => {
    const p = this.payWith();
    if (!p) return null;
    if (p.card && p.bizum) return 'Tarjeta o Bizum';
    if (p.card) return 'Pago con tarjeta';
    if (p.bizum) return 'Pago con Bizum';
    return p.transfer ? 'Pago por transferencia' : null;
  });

  // ── Reviews ──────────────────────────────────────────────────────────────
  readonly testimonials = signal<PublicTestimonial[]>([]);
  readonly reviewPreview = 3;
  readonly showAllReviews = signal(false);
  readonly starSlots = [1, 2, 3, 4, 5];

  readonly visibleReviews = computed(() => {
    const list = this.testimonials();
    return this.showAllReviews() ? list : list.slice(0, this.reviewPreview);
  });

  readonly averageRating = computed(() => {
    const list = this.testimonials();
    if (list.length === 0) return null;
    return list.reduce((sum, t) => sum + t.rating, 0) / list.length;
  });

  readonly averageStars = computed<StarState[]>(() => {
    const avg = this.averageRating() ?? 0;
    return this.starSlots.map((s) => (s <= avg + 0.25 ? 'on' : s - 0.5 <= avg + 0.25 ? 'half' : 'off'));
  });

  // ── How it works ────────────────────────────────────────────────────────
  /** "cada semana o quincena", from the review frequency of the plans on sale. */
  readonly reviewCadence = computed(() => {
    const words: Record<number, string> = { 7: 'semana', 14: 'quincena', 15: 'quincena', 30: 'mes' };
    const days = [...new Set(this.apiPlans().map((p) => p.reviewFrequencyDays))].sort((a, b) => a - b);
    if (days.length === 0 || days.some((d) => !words[d])) return null;
    const names = [...new Set(days.map((d) => words[d]))];
    return 'cada ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' o ' + names[names.length - 1] : names[0]);
  });

  readonly steps = computed<Step[]>(() => {
    const cadence = this.reviewCadence();
    return [
      { icon: 'edit_note', over: 'Paso 1 · 2 min', title: 'Solicita tu plaza', text: 'Cuéntanos quién eres y qué quieres conseguir.' },
      { icon: 'assignment', over: 'Paso 2', title: 'Rellena el cuestionario', text: 'Salud, hábitos, medidas y fotos de inicio.' },
      { icon: 'fitness_center', over: 'Paso 3', title: 'Recibe tu plan', text: 'Rutina y dieta a medida en la app.' },
      { icon: 'event_repeat', over: cadence ? `Paso 4 · ${cadence}` : 'Paso 4', title: 'Revisión y ajustes', text: 'Envías fotos y peso; Adri ajusta tu plan.' },
    ];
  });

  readonly features: Feature[] = [
    { icon: 'fitness_center', title: 'Rutinas con RIR y récords' },
    { icon: 'restaurant', title: 'Dieta a medida con alternativas' },
    { icon: 'event_repeat', title: 'Revisiones con feedback' },
    { icon: 'forum', title: 'Chat directo con Adri' },
    { icon: 'photo_camera', title: 'Fotos y progreso' },
  ];

  // ── Plans ────────────────────────────────────────────────────────────────
  readonly apiPlans = signal<Plan[]>([]);
  readonly plansLoading = signal(true);

  /** Highlighted plan: the one called "Premium", otherwise the most expensive. */
  readonly featuredPlanId = computed(() => {
    const plans = this.apiPlans();
    if (plans.length === 0) return null;
    const premium = plans.find((p) => p.name.toLowerCase().includes('premium'));
    if (premium) return premium.id;
    return [...plans].sort((a, b) => b.monthlyPrice - a.monthlyPrice)[0].id;
  });

  readonly periodLabel = BILLING_PERIOD_LABEL;
  readonly periodSuffix = BILLING_PERIOD_SUFFIX;
  readonly period = signal<BillingPeriod>('MONTHLY');

  /** Periods offered by at least one plan (always includes monthly). */
  readonly periods = computed<BillingPeriod[]>(() => {
    const offered = new Set<BillingPeriod>(['MONTHLY']);
    this.apiPlans().forEach((p) => (p.prices ?? []).forEach((pp) => offered.add(pp.period)));
    return BILLING_PERIODS.filter((b) => offered.has(b));
  });

  /** Best saving % of each period across plans (for the toggle hint). */
  readonly bestSaving = computed<Partial<Record<BillingPeriod, number>>>(() => {
    const out: Partial<Record<BillingPeriod, number>> = {};
    this.apiPlans().forEach((p) =>
      (p.prices ?? []).forEach((pp) => {
        if (pp.savingPercent > (out[pp.period] ?? 0)) out[pp.period] = pp.savingPercent;
      })
    );
    return out;
  });

  /** Plans whose whole feature list is open. */
  readonly expanded = signal<ReadonlySet<number>>(new Set());
  readonly featurePreview = 3;

  ngOnInit(): void {
    // Opened with a section in the address (e.g. a shared /#planes link): go there once it is drawn.
    const hash = location.hash.slice(1);
    if (hash) setTimeout(() => document.getElementById(hash)?.scrollIntoView({ block: 'start' }), 400);
    this.planService.findAll(true).subscribe({
      next: (plans) => {
        this.apiPlans.set(plans);
        this.plansLoading.set(false);
      },
      error: () => this.plansLoading.set(false),
    });
    this.testimonialService.findPublic().subscribe({
      next: (list) => this.testimonials.set(list),
      error: () => this.testimonials.set([]),
    });
    // Without it the pill just says the spots are open and no payment method is announced.
    this.availabilityService.findPublic().subscribe({
      next: (a) => this.availability.set(a),
      error: () => this.availability.set(null),
    });
  }

  private capitalize(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  initials(name: string): string {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase();
  }

  /** Price of the selected period (null when this plan doesn't offer it). */
  priceFor(plan: Plan): PlanPeriodPrice | null {
    return (plan.prices ?? []).find((pp) => pp.period === this.period()) ?? null;
  }

  monthlyOption(plan: Plan): PlanPeriodPrice {
    return (
      (plan.prices ?? []).find((pp) => pp.period === 'MONTHLY') ?? {
        period: 'MONTHLY',
        months: 1,
        price: plan.monthlyPrice,
        monthlyEquivalent: plan.monthlyPrice,
        savingPercent: 0,
      }
    );
  }

  /** Whole euros without decimals ("667 €"), otherwise two ("117,50 €"). */
  digits(price: number): string {
    return Number.isInteger(price) ? '1.0-0' : '1.2-2';
  }

  featureItems(plan: Plan): { title: string; detail: string }[] {
    return (plan.features ?? []).map(splitFeature);
  }

  reviewLabel(plan: Plan): string {
    const d = plan.reviewFrequencyDays;
    if (d === 7) return 'Revisión semanal';
    if (d === 14 || d === 15) return 'Revisión quincenal';
    if (d === 30) return 'Revisión mensual';
    return `Revisión cada ${d} días`;
  }

  isExpanded(plan: Plan): boolean {
    return this.expanded().has(plan.id);
  }

  toggleExpanded(plan: Plan): void {
    this.expanded.update((set) => {
      const next = new Set(set);
      if (next.has(plan.id)) next.delete(plan.id);
      else next.add(plan.id);
      return next;
    });
  }

  isFeatured(plan: Plan): boolean {
    return plan.id === this.featuredPlanId();
  }
}
