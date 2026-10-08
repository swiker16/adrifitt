import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { TestimonialService } from '../../../core/services/testimonial.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { NotifyService } from '../../../core/services/notify.service';
import { Testimonial } from '../../../shared/models/testimonial.model';

type VisibilityFilter = 'all' | 'pending' | 'visible' | 'hidden';

@Component({
  selector: 'app-trainer-testimonials',
  imports: [MatIconModule, DatePipe, DecimalPipe],
  templateUrl: './trainer-testimonials.html',
  styleUrl: './trainer-testimonials.scss',
})
export class TrainerTestimonials {
  private readonly testimonialService = inject(TestimonialService);
  private readonly notify = inject(NotifyService);
  private readonly dashboardService = inject(DashboardService);

  readonly stars = [1, 2, 3, 4, 5];

  readonly loading = signal(true);
  readonly error = signal(false);
  readonly testimonials = signal<Testimonial[]>([]);
  readonly filter = signal<VisibilityFilter>('all');
  readonly busyId = signal<number | null>(null);

  /** Pending approval first, then newest first. */
  readonly sorted = computed(() =>
    [...this.testimonials()].sort((a, b) => Number(b.pending) - Number(a.pending) || b.createdAt.localeCompare(a.createdAt)),
  );

  readonly filtered = computed(() => {
    const f = this.filter();
    return this.sorted().filter((t) => {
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

  /** Count and share of reviews per star rating (5 to 1). */
  readonly distribution = computed(() => {
    const list = this.testimonials();
    return [5, 4, 3, 2, 1].map((star) => {
      const count = list.filter((t) => Math.round(t.rating) === star).length;
      return { star, count, pct: list.length ? (count / list.length) * 100 : 0 };
    });
  });

  readonly visibleCount = computed(() => this.testimonials().filter((t) => t.visible).length);
  readonly pendingCount = computed(() => this.testimonials().filter((t) => t.pending).length);

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.testimonialService.findAll().subscribe({
      next: (t) => {
        this.testimonials.set(t);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  initials(name: string): string {
    return (name ?? '?')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }

  toggle(t: Testimonial): void {
    this.setVisible(t, !t.visible);
  }

  /** Publishes it on the landing or hides it (for a pending one, hiding it is rejecting it). */
  setVisible(t: Testimonial, visible: boolean): void {
    const wasPending = t.pending;
    this.busyId.set(t.id);
    this.testimonialService.setVisibility(t.id, visible).subscribe({
      next: (updated) => {
        this.testimonials.update((list) => list.map((x) => (x.id === updated.id ? updated : x)));
        this.busyId.set(null);
        if (this.filter() === 'pending' && this.pendingCount() === 0) this.filter.set('all');
        // The menu badge counts the pending ones.
        if (wasPending) this.dashboardService.notifyChanged();
        this.notify.success(visible ? 'Reseña publicada en la web' : wasPending ? 'Reseña rechazada: no saldrá en la web' : 'Reseña ocultada');
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo cambiar la visibilidad.');
      },
    });
  }
}
