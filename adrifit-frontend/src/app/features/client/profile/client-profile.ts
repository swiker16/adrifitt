import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe, Location } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth/auth.service';
import { ClientService } from '../../../core/services/client.service';
import { ClientBadgesService } from '../../../core/services/client-badges.service';
import { BugReportService } from '../../../core/services/bug-report.service';
import { apiErrorMessage } from '../../../shared/utils/download';
import { Client } from '../../../shared/models/client.model';
import { MeResponse } from '../../../shared/models/auth.model';

/** A personal detail the trainer keeps (tapping it explains how to change it). */
type Fact = 'email' | 'phone' | 'birthDate';

/** Name of each detail and its pronoun ("lo cambie" / "la cambie"). */
const FACTS: Record<Fact, { name: string; it: 'lo' | 'la'; wrong: string }> = {
  email: { name: 'tu email', it: 'lo', wrong: 'correcto' },
  phone: { name: 'tu teléfono', it: 'lo', wrong: 'correcto' },
  birthDate: { name: 'tu fecha de nacimiento', it: 'la', wrong: 'correcta' },
};

/**
 * Perfil: the client's details in one card and, on phones, everything that is not in the bottom bar
 * (follow-up and account), with what is pending. On wide screens the sidebar has those links, so only
 * the card is shown. The details are read-only: the trainer changes them.
 */
@Component({
  selector: 'app-client-profile',
  imports: [DatePipe, MatIconModule, RouterLink],
  templateUrl: './client-profile.html',
  styleUrl: './client-profile.scss',
})
export class ClientProfile {
  private readonly auth = inject(AuthService);
  private readonly clientService = inject(ClientService);
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly badgesService = inject(ClientBadgesService);
  readonly bugReports = inject(BugReportService);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly client = signal<Client | null>(null);
  readonly me = signal<MeResponse | null>(null);
  /** The detail whose "ask your trainer" note is shown. */
  readonly hint = signal<Fact | null>(null);

  /** Counters of the menu (payments, new videos, photos, last check-in) shared with the layout. */
  readonly badges = this.badgesService.badges;

  /** Opened from another screen of the app: "back" returns there (otherwise to the panel). */
  private readonly canGoBack = !!(this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation)?.previousNavigation;

  readonly fullName = computed(() => {
    const c = this.client();
    if (c) return `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim();
    const m = this.me();
    return m ? `${m.firstName ?? ''} ${m.lastName ?? ''}`.trim() || m.username : '';
  });
  readonly initials = computed(() =>
    this.fullName()
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase()
  );
  readonly username = computed(() => this.client()?.username || this.me()?.username || '');
  readonly email = computed(() => this.client()?.email || this.me()?.email || '');
  /** Spanish numbers grouped like the mockup ("612 345 678", "+34 612 345 678"); anything else as typed. */
  readonly phone = computed(() => {
    const raw = this.client()?.phone?.trim() ?? '';
    const m = raw.replace(/[\s.-]/g, '').match(/^(\+34)?(\d{3})(\d{3})(\d{3})$/);
    return m ? [m[1], m[2], m[3], m[4]].filter(Boolean).join(' ') : raw;
  });

  /** "Plan Premium" (plan names are usually just "Premium", "Básica"…). */
  readonly planLabel = computed(() => {
    const name = this.badges()?.planName?.trim();
    if (!name) return null;
    return /^plan\b/i.test(name) ? name : `Plan ${name}`;
  });

  /** Date of the last weekly check-in ("último 1 oct"; with the year when it is not this one). */
  readonly lastReport = computed(() => {
    const at = this.badges()?.lastReportAt;
    if (!at) return null;
    const date = new Date(at);
    if (Number.isNaN(date.getTime())) return null;
    return { date, format: date.getFullYear() === new Date().getFullYear() ? 'd MMM' : 'd MMM y' };
  });

  /** "¿Tu teléfono no es correcto? Pídele a tu entrenador que lo cambie." (or "que lo añada" when missing). */
  readonly hintText = computed(() => {
    const fact = this.hint();
    if (!fact) return '';
    const f = FACTS[fact];
    const value = fact === 'email' ? this.email() : this.client()?.[fact];
    const name = f.name[0].toUpperCase() + f.name.slice(1);
    // "Falta" only when the details did load (after an error the dash means "unknown").
    return value || !this.client()
      ? `¿${name} no es ${f.wrong}? Pídele a tu entrenador que ${f.it} cambie.`
      : `¿Falta ${f.name}? Pídele a tu entrenador que ${f.it} añada.`;
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    let pending = 2;
    const done = () => {
      if (--pending === 0) this.loading.set(false);
    };
    this.clientService.findMe().subscribe({
      next: (c) => {
        this.client.set(c);
        done();
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'No se pudieron cargar tus datos.'));
        done();
      },
    });
    this.auth.me().subscribe({
      next: (m) => {
        this.me.set(m);
        done();
      },
      error: () => done(),
    });
  }

  back(): void {
    if (this.canGoBack) this.location.back();
    else this.router.navigateByUrl('/client/dashboard');
  }

  toggleHint(fact: Fact): void {
    this.hint.update((h) => (h === fact ? null : fact));
  }
}
