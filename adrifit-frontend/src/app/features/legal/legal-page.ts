import { Component, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../core/auth/auth.service';
import { LegalInfo, PrivacyService } from '../../core/services/privacy.service';
import { PublicFrame } from '../public/public-frame';

export type LegalKind = 'privacy' | 'notice' | 'cookies';

/** Date of the current texts (shown at the top). Change it with LEGAL_PRIVACY_VERSION in the backend. */
export const LEGAL_TEXTS_DATE = '18 de noviembre de 2026';

/**
 * /privacidad (GDPR art. 13), /aviso-legal (LSSI art. 10 and terms) and /cookies. Public. The controller's details
 * come from the backend (adrifit.legal.*); while they are missing the page says so in a banner.
 */
@Component({
  selector: 'app-legal-page',
  imports: [RouterLink, MatIconModule, PublicFrame],
  templateUrl: './legal-page.html',
  styleUrl: './legal-page.scss',
})
export class LegalPage {
  private readonly privacy = inject(PrivacyService);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);

  readonly kind = signal<LegalKind>((this.route.snapshot.data['kind'] as LegalKind) ?? 'privacy');
  readonly info = signal<LegalInfo | null>(null);
  readonly failed = signal(false);
  readonly textsDate = LEGAL_TEXTS_DATE;

  private readonly previous = (this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation)?.previousNavigation;
  readonly canGoBack = !!this.previous;
  readonly homeLink = computed(() => {
    if (!this.auth.isAuthenticated()) return '/';
    return this.auth.role() === 'TRAINER' ? '/trainer' : this.auth.role() === 'CLIENT' ? '/client' : '/';
  });

  readonly title = computed(() =>
    ({ privacy: 'Política de privacidad', notice: 'Aviso legal y condiciones', cookies: 'Política de cookies' })[this.kind()],
  );

  /** "[pendiente]" placeholders while the controller is not configured. */
  readonly owner = computed(() => this.info()?.ownerName ?? '[pendiente: nombre del responsable]');
  readonly taxId = computed(() => this.info()?.taxId ?? '[pendiente: NIF]');
  readonly address = computed(() => this.info()?.address ?? '[pendiente: domicilio]');
  readonly email = computed(() => this.info()?.email ?? null);

  constructor() {
    this.route.data.subscribe((d) => this.kind.set((d['kind'] as LegalKind) ?? 'privacy'));
    this.privacy.legalInfo().subscribe({
      next: (i) => this.info.set(i),
      error: () => this.failed.set(true),
    });
  }

  /** "se borran automáticamente 12 meses después de…" or, with the period turned off (0), that it's done on request. */
  retention(months: number | undefined, verb: string, after: string): string {
    const m = months ?? 12;
    return m > 0 ? `${verb} ${m} ${m === 1 ? 'mes' : 'meses'} ${after}` : 'se borran cuando lo pides o cuando se borra la cuenta';
  }

  back(): void {
    this.location.back();
  }
}
