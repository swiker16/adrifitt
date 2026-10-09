import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { EMPTY, catchError, filter, interval, merge, startWith, switchMap } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { DashboardService } from './dashboard.service';
import { ClientDashboard } from '../../shared/models/dashboard.model';

/** What the client's menus show next to their links (menu badges, Perfil). */
export interface ClientBadges {
  unreadMessages: number;
  pendingPayments: number;
  newVideos: number;
  totalPhotos: number;
  /** When the last weekly check-in was sent (ISO); null without any. */
  lastReportAt: string | null;
  /** Plan of the active subscription; null without one. */
  planName: string | null;
  /** The plan includes the PDF export of the routine and the diet. */
  pdfExportEnabled: boolean;
  firstName: string | null;
  lastName: string | null;
}

/**
 * Counters and a few facts of the client's own area, shared by the layout (menu badges, avatar dot)
 * and Perfil (the secondary menu on phones). They come from the client's summary
 * (GET /api/dashboard/client): one request instead of one per counter.
 */
@Injectable({ providedIn: 'root' })
export class ClientBadgesService {
  private readonly auth = inject(AuthService);
  private readonly dashboards = inject(DashboardService);
  private readonly router = inject(Router);

  private readonly _badges = signal<ClientBadges | null>(null);
  /** null until the first answer arrives. */
  readonly badges = this._badges.asReadonly();
  readonly unreadMessages = computed(() => this._badges()?.unreadMessages ?? 0);
  readonly pendingPayments = computed(() => this._badges()?.pendingPayments ?? 0);
  readonly newVideos = computed(() => this._badges()?.newVideos ?? 0);

  /**
   * Keeps the badges fresh while the client area is open: every minute, after each navigation and when
   * a page says something changed (DashboardService.notifyChanged). Skipped while the temporary password
   * has not been changed. A failed request (offline, server restarting) is skipped inside the switchMap,
   * so the next tick tries again. Forgotten when the area closes (log out), so another account signing
   * in on this device never sees them.
   */
  watch(destroyRef: DestroyRef): void {
    merge(
      interval(60000).pipe(startWith(0)),
      this.router.events.pipe(filter((e) => e instanceof NavigationEnd)),
      this.dashboards.changed$
    )
      .pipe(
        filter(() => !this.auth.mustChangePassword()),
        switchMap(() => this.dashboards.getClientDashboard().pipe(catchError(() => EMPTY))),
        takeUntilDestroyed(destroyRef)
      )
      .subscribe((d) => this._badges.set(toBadges(d)));
    destroyRef.onDestroy(() => this._badges.set(null));
  }
}

function toBadges(d: ClientDashboard): ClientBadges {
  return {
    unreadMessages: d.unreadMessages ?? 0,
    pendingPayments: d.pendingPayments ?? 0,
    newVideos: d.newVideos ?? 0,
    totalPhotos: d.totalPhotos ?? 0,
    lastReportAt: d.latestReport?.createdAt ?? null,
    planName: d.subscription?.planName ?? null,
    pdfExportEnabled: !!d.pdfExportEnabled,
    firstName: d.profile?.firstName ?? null,
    lastName: d.profile?.lastName ?? null,
  };
}
