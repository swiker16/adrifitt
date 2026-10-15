import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { EMPTY, catchError, filter, interval, map, merge, startWith, switchMap } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { DashboardService } from '../../core/services/dashboard.service';
import { DeviceSetupPrompt } from '../../shared/components/device-setup-prompt';
import { BugReportDialog } from '../../shared/components/bug-report-dialog';
import { BugReportService } from '../../core/services/bug-report.service';
import { ThemeToggle } from '../../shared/components/theme-toggle';
import { InstallButton } from '../../shared/components/install-button';
import { InstallService } from '../../core/services/install.service';
import { MessageStreamService } from '../../core/services/message-stream.service';
import { TrainerDashboard } from '../../shared/models/dashboard.model';
import { inboxCounts } from '../../features/trainer/dashboard/today-inbox';
import { QuickSearch } from './quick-search';

/** Address of the current page, without query or fragment. */
const path = (url: string) => url.split(/[?#]/)[0];
const under = (url: string, ...prefixes: string[]) => prefixes.some((p) => path(url) === p || path(url).startsWith(p + '/'));

@Component({
  selector: 'app-trainer-layout',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, MatIconModule, DeviceSetupPrompt, BugReportDialog, ThemeToggle, InstallButton, QuickSearch],
  templateUrl: './trainer-layout.html',
  styleUrl: './trainer-layout.scss',
})
export class TrainerLayout {
  private readonly auth = inject(AuthService);
  /** Chat in real time (new messages, read receipts, "escribiendo…", who is connected) while the area is open. */
  readonly chatStream = inject(MessageStreamService).start(inject(DestroyRef));
  readonly install = inject(InstallService);
  readonly bugReports = inject(BugReportService);
  private readonly dashboardService = inject(DashboardService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly username = computed(() => this.auth.user()?.username ?? 'Entrenador');
  /** Test trainer: sees only test clients (and the real trainer never sees them). */
  readonly isTest = this.auth.isTestAccount;
  readonly initials = computed(() => (this.auth.user()?.username ?? 'T').slice(0, 2));
  readonly menuOpen = signal(false);
  /** "Ctrl K" or "⌘ K" in the search box. */
  readonly searchKeys = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘ K' : 'Ctrl K';

  /** Current address: each entry stays lit in its whole section (detail pages, editors, subsections). */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  readonly inHoy = computed(() => under(this.url(), '/trainer/hoy', '/trainer/dashboard', '/trainer/tasks') || path(this.url()) === '/trainer');
  readonly inClients = computed(() => under(this.url(), '/trainer/clients', '/trainer/reports', '/trainer/analyses'));
  readonly inWorkouts = computed(() => under(this.url(), '/trainer/biblioteca/rutinas', '/trainer/workouts'));
  readonly inDiets = computed(() => under(this.url(), '/trainer/biblioteca/dietas', '/trainer/biblioteca/alimentos', '/trainer/diets'));
  readonly inRecipes = computed(() => under(this.url(), '/trainer/biblioteca/recetas', '/trainer/recipes'));
  readonly inVideos = computed(() =>
    under(this.url(), '/trainer/biblioteca/videos', '/trainer/biblioteca/cuestionarios', '/trainer/videos', '/trainer/questionnaires'));
  readonly inPayments = computed(() => under(this.url(), '/trainer/payments', '/trainer/plans'));
  readonly inMore = computed(() => under(this.url(), '/trainer/emails', '/trainer/testimonials', '/trainer/settings'));
  /** "Emails, testimonios…": opened by hand, and always while in one of its pages. */
  readonly moreOpen = signal(false);

  readonly hoyCount = signal(0);
  readonly activeClients = signal<number | null>(null);
  readonly reportsPending = signal(0);
  readonly unreadMessages = signal(0);
  readonly tasksDue = signal(0);
  readonly pendingAnalyses = signal(0);
  readonly overduePayments = signal(0);
  readonly pendingVideos = signal(0);
  readonly pendingLeads = signal(0);
  readonly pendingTestimonials = signal(0);
  /** Dot on the phone's menu button: something waits in "Hoy" or in a subsection. */
  readonly totalBadges = computed(
    () => this.hoyCount() + this.tasksDue() + this.pendingAnalyses() + this.pendingTestimonials()
  );

  constructor() {
    effect(() => {
      if (this.inMore()) this.moreOpen.set(true);
    });
    // Sidebar badges: refreshed every minute and after each navigation. A failed request (offline,
    // server restarting) is skipped inside the switchMap, so the next tick tries again.
    const navigations = this.router.events.pipe(filter((e) => e instanceof NavigationEnd));
    const counts = () => this.dashboardService.getTrainerDashboard().pipe(catchError(() => EMPTY));
    interval(60000)
      .pipe(
        startWith(0),
        switchMap(counts),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((d) => this.applyCounts(d));
    merge(navigations, this.dashboardService.changed$)
      .pipe(
        switchMap(counts),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((d) => this.applyCounts(d));
  }

  private applyCounts(d: TrainerDashboard): void {
    this.hoyCount.set(inboxCounts(d).all);
    this.activeClients.set(d.activeClients ?? null);
    this.reportsPending.set(d.reportsPendingFeedback ?? 0);
    this.unreadMessages.set(d.unreadMessages ?? 0);
    this.tasksDue.set(d.tasksDue ?? 0);
    this.pendingAnalyses.set(d.pendingAnalyses ?? 0);
    this.overduePayments.set(d.overduePaymentsCount ?? 0);
    this.pendingVideos.set(d.pendingVideos ?? 0);
    this.pendingLeads.set(d.pendingLeads ?? 0);
    this.pendingTestimonials.set(d.pendingTestimonials ?? 0);
  }

  toggleMenu(): void { this.menuOpen.update(v => !v); }
  closeMenu(): void  { this.menuOpen.set(false); }
  toggleMore(): void { this.moreOpen.update((v) => !v); }

  logout(): void {
    this.auth.logout();
  }
}
