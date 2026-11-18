import { Component, ElementRef, HostListener, computed, effect, inject, signal, viewChild } from '@angular/core';
import { DatePipe, Location } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { TestimonialService } from '../../../core/services/testimonial.service';
import { ClientService } from '../../../core/services/client.service';
import { ClientBadgesService } from '../../../core/services/client-badges.service';
import { PrivacyService } from '../../../core/services/privacy.service';
import { NotifyService } from '../../../core/services/notify.service';
import { apiErrorMessage } from '../../../shared/utils/download';
import { drafts as draftStore } from '../../../shared/utils/drafts';
import { Client } from '../../../shared/models/client.model';
import { Testimonial } from '../../../shared/models/testimonial.model';
import {
  REVIEW_IDEAS,
  ReviewIdea,
  hasIdea,
  initialsOf,
  monthsSince,
  planLabel,
  ratingQuestion,
  reviewAuthor,
  toggleIdea,
} from './testimonial-utils';

/**
 * "Mi reseña" (client): big stars, ideas to start writing, the text and a live preview of how it will
 * look on the landing. It is sent once (after a confirmation) and then shown read-only.
 */
@Component({
  selector: 'app-client-testimonial',
  imports: [DatePipe, MatIconModule],
  templateUrl: './client-testimonial.html',
  styleUrl: './client-testimonial.scss',
})
export class ClientTestimonial {
  private readonly testimonialService = inject(TestimonialService);
  private readonly clientService = inject(ClientService);
  private readonly badges = inject(ClientBadgesService).badges;
  private readonly notify = inject(NotifyService);
  private readonly privacy = inject(PrivacyService);
  private readonly location = inject(Location);
  private readonly router = inject(Router);

  private readonly textArea = viewChild<ElementRef<HTMLTextAreaElement>>('ta');
  private readonly confirmBtn = viewChild<ElementRef<HTMLButtonElement>>('confirmBtn');
  private readonly goWide = viewChild<ElementRef<HTMLButtonElement>>('goWide');
  private readonly goPhone = viewChild<ElementRef<HTMLButtonElement>>('goPhone');

  /** Opened from another screen of the app (Perfil): "back" returns there (otherwise to Perfil). */
  private readonly canGoBack = !!(this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation)?.previousNavigation;

  readonly MIN = 10;
  readonly MAX = 1000;
  readonly stars = [1, 2, 3, 4, 5];
  readonly ratingLabels = ['', 'Mala', 'Regular', 'Buena', 'Muy buena', 'Excelente'];
  readonly ideas = REVIEW_IDEAS;

  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly mine = signal<Testimonial | null>(null);
  private readonly client = signal<Client | null>(null);

  readonly rating = signal(0);
  readonly hover = signal(0);
  readonly content = signal('');
  readonly touched = signal(false);
  readonly confirming = signal(false);
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly withdrawing = signal(false);
  /** Read by screen readers when an idea adds or removes its sentence. */
  readonly announce = signal('');
  /** The last idea tapped did not fit in the maximum length. */
  readonly ideaFull = signal(false);

  readonly length = computed(() => this.content().trim().length);
  readonly shownRating = computed(() => this.hover() || this.rating());
  /** The form is on screen (not loading, no error, nothing published). */
  readonly showForm = computed(() => !this.loading() && !this.loadError() && !this.mine());
  readonly valid = computed(() => this.rating() >= 1 && this.length() >= this.MIN && this.length() <= this.MAX);

  /** "¿Cómo valoras estos 4 meses con Adri?" (months since the client joined). */
  readonly question = computed(() => {
    const c = this.client();
    return ratingQuestion(c ? monthsSince(c.createdAt) : null);
  });

  // Preview: signed as the server will sign it ("Laura M.") with the current plan.
  private readonly firstName = computed(() => this.client()?.firstName ?? this.badges()?.firstName ?? '');
  private readonly lastName = computed(() => this.client()?.lastName ?? this.badges()?.lastName ?? '');
  readonly author = computed(() => reviewAuthor(this.firstName(), this.lastName()) || 'Tú');
  readonly initials = computed(() => initialsOf(this.firstName(), this.lastName()));
  readonly plan = computed(() => planLabel(this.badges()?.planName));

  constructor() {
    // The review being written survives leaving the page.
    const d = draftStore.load<{ rating: number; content: string }>('testimonial');
    if (d) {
      this.rating.set(d.value.rating ?? 0);
      this.content.set(d.value.content ?? '');
    }
    effect(() => {
      const v = { rating: this.rating(), content: this.content() };
      if (v.rating || v.content.trim()) draftStore.save('testimonial', v);
      else draftStore.clear('testimonial');
    });
    // The confirmation takes the focus when it opens.
    effect(() => this.confirmBtn()?.nativeElement.focus());
    this.load();
    // Name and start date for the question and the preview (the page works without them).
    this.clientService.findMe().subscribe({ next: (c) => this.client.set(c), error: () => undefined });
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.testimonialService.findMine().subscribe({
      next: (t) => {
        this.mine.set(t);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        if (err?.status === 404) {
          this.mine.set(null);
        } else {
          this.loadError.set(apiErrorMessage(err, 'No se pudo cargar tu reseña.'));
        }
      },
    });
  }

  back(): void {
    if (this.canGoBack) this.location.back();
    else void this.router.navigateByUrl('/client/profile');
  }

  /** "Plan Premium" for a stored plan name. */
  planLabelOf(name: string | null): string | null {
    return planLabel(name);
  }

  setRating(n: number): void {
    this.rating.set(n);
  }

  onStarKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.rating.update((r) => Math.min(5, r + 1));
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      this.rating.update((r) => Math.max(1, r - 1));
    } else {
      return;
    }
    // Roving focus: move the focus to the selected star
    const group = (event.target as HTMLElement).closest('[role="radiogroup"]');
    const buttons = group?.querySelectorAll<HTMLButtonElement>('button.star');
    buttons?.[this.rating() - 1]?.focus();
  }

  ideaOn(idea: ReviewIdea): boolean {
    return hasIdea(this.content(), idea);
  }

  /** Adds the idea's sentence to the text (or takes it out when it is already there). */
  toggleIdea(idea: ReviewIdea): void {
    const was = this.ideaOn(idea);
    const next = toggleIdea(this.content(), idea, this.MAX);
    if (next === null) {
      this.ideaFull.set(true);
      this.announce.set('No cabe: el texto ya está casi en el máximo de caracteres.');
      return;
    }
    this.ideaFull.set(false);
    this.content.set(next);
    this.announce.set(was ? `Quitada la frase de ${idea.label}.` : `Añadida una frase de ${idea.label}. Puedes editarla.`);
    if (!was) {
      // Keep writing after the new sentence.
      const ta = this.textArea()?.nativeElement;
      if (ta && typeof matchMedia === 'function' && matchMedia('(hover: hover)').matches) {
        setTimeout(() => {
          ta.focus({ preventScroll: true });
          ta.setSelectionRange(ta.value.length, ta.value.length);
        });
      }
    }
  }

  onInput(event: Event): void {
    this.ideaFull.set(false);
    this.content.set((event.target as HTMLTextAreaElement).value);
  }

  askPublish(): void {
    this.touched.set(true);
    if (!this.valid()) {
      // Take the client to what is missing.
      if (this.rating() === 0) {
        document.querySelector<HTMLElement>('app-client-testimonial button.star')?.focus();
      } else {
        this.textArea()?.nativeElement.focus();
      }
      return;
    }
    this.saveError.set(null);
    this.confirming.set(true);
  }

  @HostListener('document:keydown.escape')
  closeConfirm(): void {
    if (!this.confirming() || this.saving()) return;
    this.confirming.set(false);
    // Back to the button that is shown (one for phones, one for wide screens).
    const btn = [this.goPhone(), this.goWide()].map((b) => b?.nativeElement).find((b) => b && b.offsetParent !== null);
    btn?.focus();
  }

  publish(): void {
    if (this.saving() || !this.valid()) return;
    this.saving.set(true);
    this.saveError.set(null);
    this.testimonialService.create({ rating: this.rating(), content: this.content().trim() }).subscribe({
      next: (t) => {
        this.saving.set(false);
        this.confirming.set(false);
        draftStore.clear('testimonial');
        this.mine.set(t);
        this.notify.success(t.visible ? '¡Gracias! Tu reseña se ha publicado.' : '¡Gracias! Tu reseña saldrá en la web cuando tu entrenador la apruebe.');
      },
      error: (err) => {
        this.saving.set(false);
        this.confirming.set(false);
        this.saveError.set(apiErrorMessage(err, 'No se pudo publicar la reseña.'));
        if (err?.status === 409) this.load();
      },
    });
  }

  /** GDPR art. 7.3: consent to publish it can be withdrawn at any time. */
  withdraw(): void {
    if (this.withdrawing() || !confirm('¿Retirar tu reseña? Dejará de aparecer en la web con tu nombre.')) return;
    this.withdrawing.set(true);
    this.privacy.withdrawTestimonial().subscribe({
      next: () => {
        this.withdrawing.set(false);
        this.mine.set(null);
        this.notify.success('Reseña retirada');
      },
      error: (err) => {
        this.withdrawing.set(false);
        this.notify.error(err, 'No se ha podido retirar la reseña.');
      },
    });
  }
}
