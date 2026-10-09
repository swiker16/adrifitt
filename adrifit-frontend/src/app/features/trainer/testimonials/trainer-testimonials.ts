import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { TestimonialService } from '../../../core/services/testimonial.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { NotifyService } from '../../../core/services/notify.service';
import { AuthService } from '../../../core/auth/auth.service';
import { Testimonial } from '../../../shared/models/testimonial.model';
import { TestimonialRequestDialog } from './testimonial-request-dialog';

type Filter = 'all' | 'new' | 'pending' | 'visible' | 'hidden';
type Sort = 'recent' | 'best' | 'worst';
type Tone = 'brand' | 'success' | 'info' | 'violet' | 'warning' | 'danger';

const DAY = 86_400_000;
const TONES: Tone[] = ['brand', 'success', 'info', 'violet', 'warning', 'danger'];

@Component({
  selector: 'app-trainer-testimonials',
  imports: [MatIconModule, DatePipe, DecimalPipe, RouterLink, RouterLinkActive, CdkDropList, CdkDrag, CdkDragHandle, TestimonialRequestDialog],
  templateUrl: './trainer-testimonials.html',
  styleUrl: './trainer-testimonials.scss',
})
export class TrainerTestimonials {
  private readonly testimonialService = inject(TestimonialService);
  private readonly notify = inject(NotifyService);
  private readonly dashboardService = inject(DashboardService);
  private readonly auth = inject(AuthService);

  readonly stars = [1, 2, 3, 4, 5];
  readonly tabs = [
    { link: '/trainer/emails', label: 'Emails' },
    { link: '/trainer/testimonials', label: 'Testimonios' },
  ];

  readonly loading = signal(true);
  readonly error = signal(false);
  readonly testimonials = signal<Testimonial[]>([]);
  readonly filter = signal<Filter>('all');
  readonly sort = signal<Sort>('recent');
  readonly busyId = signal<number | null>(null);
  readonly expanded = signal<Set<number>>(new Set());
  readonly requestOpen = signal(false);
  readonly ordering = signal(false);

  /** "Revisar antes de publicar" (null until loaded). */
  readonly requireApproval = signal<boolean | null>(null);
  readonly savingSetting = signal(false);

  /** Previous visit to this screen: newer testimonials are "Nuevos". Null = first visit (none are new). */
  readonly lastSeen = signal<number | null>(null);

  readonly sorted = computed(() => {
    const s = this.sort();
    return [...this.testimonials()].sort((a, b) => {
      if (s === 'best') return b.rating - a.rating || b.createdAt.localeCompare(a.createdAt);
      if (s === 'worst') return a.rating - b.rating || b.createdAt.localeCompare(a.createdAt);
      // Waiting for approval first, then newest first.
      return Number(b.pending) - Number(a.pending) || b.createdAt.localeCompare(a.createdAt);
    });
  });

  readonly filtered = computed(() => {
    const f = this.filter();
    return this.sorted().filter((t) => {
      if (f === 'new') return this.isNew(t);
      if (f === 'pending') return t.pending;
      if (f === 'visible') return t.visible;
      if (f === 'hidden') return !t.visible && !t.pending;
      return true;
    });
  });

  readonly average = computed(() => {
    const list = this.testimonials();
    return list.length ? list.reduce((acc, t) => acc + t.rating, 0) / list.length : 0;
  });

  /** Count and share of testimonials per star rating (5 to 1). */
  readonly distribution = computed(() => {
    const list = this.testimonials();
    return [5, 4, 3, 2, 1].map((star) => {
      const count = list.filter((t) => Math.round(t.rating) === star).length;
      return { star, count, pct: list.length ? (count / list.length) * 100 : 0 };
    });
  });

  readonly visibleCount = computed(() => this.testimonials().filter((t) => t.visible).length);
  readonly pendingCount = computed(() => this.testimonials().filter((t) => t.pending).length);
  readonly hiddenCount = computed(() => this.testimonials().filter((t) => !t.visible && !t.pending).length);
  readonly newCount = computed(() => this.testimonials().filter((t) => this.isNew(t)).length);

  /** Same order as the landing: featured first, then the trainer's order (0 = not ordered, first), newest first. */
  readonly webOrder = computed(() =>
    this.testimonials()
      .filter((t) => t.visible)
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.position - b.position || b.createdAt.localeCompare(a.createdAt)),
  );

  readonly webAverage = computed(() => {
    const list = this.webOrder();
    return list.length ? list.reduce((acc, t) => acc + t.rating, 0) / list.length : 0;
  });

  readonly hasPinned = computed(() => this.webOrder().some((t) => t.pinned));
  readonly clientIdsWithTestimonial = computed(() => this.testimonials().map((t) => t.clientId));

  constructor() {
    this.lastSeen.set(this.readLastSeen());
    this.load();
    this.testimonialService.getSettings().subscribe({
      next: (s) => this.requireApproval.set(s.requireApproval),
      error: () => this.requireApproval.set(null),
    });
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.testimonialService.findAll().subscribe({
      next: (t) => {
        this.testimonials.set(t);
        this.loading.set(false);
        this.writeLastSeen();
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  // ── Helpers for the template ────────────────────────────────────────────

  isNew(t: Testimonial): boolean {
    const seen = this.lastSeen();
    return seen != null && Date.parse(t.createdAt) > seen;
  }

  initials(name: string): string {
    return (name ?? '?')
      .replace(/\./g, '')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }

  tone(t: Testimonial): Tone {
    return TONES[Math.abs(t.clientId ?? t.id) % TONES.length];
  }

  /** "hoy", "ayer", "hace 3 días", "hace 2 semanas", "hace 1 mes", "hace 4 meses", "hace 1 año". */
  ago(iso: string): string {
    const days = Math.floor((startOfDay(Date.now()) - startOfDay(Date.parse(iso))) / DAY);
    if (days <= 0) return 'hoy';
    if (days === 1) return 'ayer';
    if (days < 7) return `hace ${days} días`;
    if (days < 30) {
      const w = Math.floor(days / 7);
      return w === 1 ? 'hace 1 semana' : `hace ${w} semanas`;
    }
    if (days < 365) {
      const m = Math.floor(days / 30);
      return m === 1 ? 'hace 1 mes' : `hace ${m} meses`;
    }
    const y = Math.floor(days / 365);
    return y === 1 ? 'hace 1 año' : `hace ${y} años`;
  }

  /** Short quote for the web preview. */
  excerpt(text: string, max = 90): string {
    const t = (text ?? '').replace(/\s+/g, ' ').trim();
    return t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, '')}…`;
  }

  toggleExpanded(id: number): void {
    this.expanded.update((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  setFilter(f: Filter): void {
    this.filter.set(f);
  }

  setSort(value: string): void {
    this.sort.set(value === 'best' || value === 'worst' ? value : 'recent');
  }

  // ── Actions ─────────────────────────────────────────────────────────────

  toggle(t: Testimonial): void {
    this.setVisible(t, !t.visible);
  }

  /** Publishes it on the landing or hides it (for a pending one, hiding it is rejecting it). Hiding takes off the featured mark. */
  setVisible(t: Testimonial, visible: boolean): void {
    const wasPending = t.pending;
    this.busyId.set(t.id);
    this.testimonialService.setVisibility(t.id, visible).subscribe({
      next: (updated) => {
        this.replace(updated);
        this.busyId.set(null);
        if (this.filter() === 'pending' && this.pendingCount() === 0) this.filter.set('all');
        // The menu badge counts the pending ones.
        if (wasPending) this.dashboardService.notifyChanged();
        this.notify.success(
          visible ? 'Testimonio publicado en la web' : wasPending ? 'Testimonio rechazado: no saldrá en la web' : 'Testimonio ocultado',
        );
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo cambiar la visibilidad.');
      },
    });
  }

  togglePinned(t: Testimonial): void {
    const pinned = !t.pinned;
    this.busyId.set(t.id);
    this.testimonialService.setPinned(t.id, pinned).subscribe({
      next: (list) => {
        this.testimonials.set(list);
        this.busyId.set(null);
        this.notify.success(pinned ? `${t.authorName} sale el primero en la web` : 'Ya no está destacado');
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo destacar el testimonio.');
      },
    });
  }

  setRequireApproval(value: boolean): void {
    const before = this.requireApproval();
    this.requireApproval.set(value);
    this.savingSetting.set(true);
    this.testimonialService.updateSettings({ requireApproval: value }).subscribe({
      next: (s) => {
        this.requireApproval.set(s.requireApproval);
        this.savingSetting.set(false);
        this.notify.success(s.requireApproval ? 'Los nuevos esperarán a que los publiques' : 'Los nuevos se publicarán solos al llegar');
      },
      error: (err) => {
        this.requireApproval.set(before);
        this.savingSetting.set(false);
        this.notify.error(err, 'No se pudo guardar el ajuste.');
      },
    });
  }

  /** The featured one always goes first: nothing can be dropped above it. */
  readonly canDropAt = (index: number): boolean => !this.hasPinned() || index > 0;

  drop(e: CdkDragDrop<Testimonial[]>): void {
    if (e.previousIndex === e.currentIndex) return;
    this.move(e.previousIndex, e.currentIndex);
  }

  /** Arrow keys on the handle move it one place up or down. */
  onHandleKey(e: KeyboardEvent, index: number): void {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const to = index + (e.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= this.webOrder().length || !this.canDropAt(to)) return;
    this.move(index, to);
    // Keep the focus on the moved row's handle.
    setTimeout(() => document.getElementById(`ord-h-${to}`)?.focus());
  }

  private move(from: number, to: number): void {
    const list = [...this.webOrder()];
    if (list[from]?.pinned || !this.canDropAt(to)) return;
    moveItemInArray(list, from, to);
    const ids = list.map((t) => t.id);
    const previous = this.testimonials();
    // Optimistic: same numbers the server will give (1, 2, 3…).
    const pos = new Map(ids.map((id, i) => [id, i + 1]));
    this.testimonials.update((all) => all.map((t) => (pos.has(t.id) ? { ...t, position: pos.get(t.id)! } : t)));
    this.ordering.set(true);
    this.testimonialService.reorder(ids).subscribe({
      next: (fresh) => {
        this.testimonials.set(fresh);
        this.ordering.set(false);
      },
      error: (err) => {
        this.testimonials.set(previous);
        this.ordering.set(false);
        this.notify.error(err, 'No se pudo guardar el orden.');
      },
    });
  }

  onRequestSent(n: number): void {
    this.requestOpen.set(false);
    this.notify.success(n === 1 ? 'Email enviado a 1 cliente' : `Email enviado a ${n} clientes`);
  }

  private replace(updated: Testimonial): void {
    this.testimonials.update((list) => list.map((x) => (x.id === updated.id ? updated : x)));
  }

  // ── Last visit (per user, in this browser) ──────────────────────────────

  private seenKey(): string {
    return `adrifit_testimonials_seen_${this.auth.user()?.userId ?? 'anon'}`;
  }

  private readLastSeen(): number | null {
    try {
      const v = Number(localStorage.getItem(this.seenKey()));
      return Number.isFinite(v) && v > 0 ? v : null;
    } catch {
      return null;
    }
  }

  private writeLastSeen(): void {
    try {
      localStorage.setItem(this.seenKey(), String(Date.now()));
    } catch {
      /* private mode: every visit is the first one */
    }
  }
}

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
