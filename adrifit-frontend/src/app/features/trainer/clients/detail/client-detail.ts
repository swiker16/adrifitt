import {
  Component, DestroyRef, ElementRef, OnInit, afterNextRender, computed, effect, inject, input, signal, untracked, viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { A11yModule } from '@angular/cdk/a11y';
import { ClientService } from '../../../../core/services/client.service';
import { NotifyService } from '../../../../core/services/notify.service';
import { SecureImg } from '../../../../shared/components/secure-img';
import { LibraryMenu, MenuAction } from '../../library/library-menu';
import { parseDecimal } from '../../../client/report/report-utils';
import { ClientDetailStore, DetailTab, TABS } from './client-detail.store';
import { dayOf, longDay, num, reviewDayLabel, shortDay, signed } from './client-file.utils';
import { SummaryTab } from './summary-tab';
import { PlanTab } from './plan-tab';
import { ProgressTab } from './progress-tab';
import { EntrenosTab } from './entrenos-tab';
import { PaymentsTab } from './payments-tab';
import { NotesTab } from './notes-tab';
import { ConfirmService } from '../../../../core/services/confirm.service';

const TAB_LABEL: Record<DetailTab, string> = {
  resumen: 'Resumen', plan: 'Plan', entrenos: 'Entrenos', progreso: 'Progreso', pagos: 'Pagos', notas: 'Notas',
};

/**
 * Client's file (trainer, mockup 06): breadcrumb, header that stays on top while scrolling (status,
 * actions and the 4 facts: plan, adherence, weight, next review), 6 tabs and one component per tab.
 * The state lives in {@link ClientDetailStore}, one per client shown.
 */
@Component({
  selector: 'app-client-detail',
  imports: [DatePipe, RouterLink, FormsModule, MatIconModule, A11yModule, SecureImg, LibraryMenu, SummaryTab, PlanTab, EntrenosTab, ProgressTab, PaymentsTab, NotesTab],
  providers: [ClientDetailStore],
  templateUrl: './client-detail.html',
  styleUrl: './client-detail.scss',
})
export class ClientDetail implements OnInit {
  readonly s = inject(ClientDetailStore);
  private readonly confirmer = inject(ConfirmService);
  private readonly clientService = inject(ClientService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly clientId = input.required<string>();
  /** ?tab= and ?asignar=rutina of the link (see ClientDetailStore.openTabFromLink). */
  readonly tab = input<string | undefined>();
  readonly asignar = input<string | undefined>();

  readonly tabs = TABS;
  readonly tabLabel = TAB_LABEL;

  /** The header is stuck at the top (page scrolled): it gets smaller. */
  readonly stuck = signal(false);
  private readonly sentinel = viewChild<ElementRef<HTMLElement>>('sentinel');
  private readonly stickyHead = viewChild<ElementRef<HTMLElement>>('stickyHead');

  // Edit profile
  readonly editOpen = signal(false);
  /** "Eliminar cliente" confirmation (the trainer types the client's name). */
  readonly deleteOpen = signal(false);
  readonly deleting = signal(false);
  deleteConfirm = '';
  readonly savingEdit = signal(false);
  editForm: { firstName: string; lastName: string; phone: string; birthDate: string; objective: string; sex: 'MUJER' | 'HOMBRE' | 'OTRO' | '' } =
    { firstName: '', lastName: '', phone: '', birthDate: '', objective: '', sex: '' };

  // Reset password
  readonly resettingPassword = signal(false);
  readonly tempPassword = signal<string | null>(null);

  // Target weight
  readonly targetOpen = signal(false);
  readonly savingTarget = signal(false);
  readonly targetError = signal<string | null>(null);
  targetText = '';

  // ── Header facts ──

  readonly meta = computed(() => {
    const c = this.s.client();
    if (!c) return '';
    const parts: string[] = [];
    const age = this.s.age();
    if (age !== null) parts.push(`${age} años`);
    if (c.objective?.trim()) parts.push(`Objetivo: ${c.objective.trim()}`);
    parts.push(`Cliente desde el ${longDay(c.createdAt, this.s.today)}`);
    return parts.join(' · ');
  });

  readonly planFact = computed(() => {
    const sub = this.s.subscription();
    if (!sub) return null;
    const price = `${num(sub.effectivePrice, 2)} €${this.s.periodSuffix[sub.billingPeriod]}`;
    let sub2: string;
    if (sub.status === 'PAUSED') sub2 = 'Pausado: sin cobros';
    else if (sub.cancelAtPeriodEnd) sub2 = `Termina el ${shortDay(sub.renewalDate, this.s.today)}`;
    else sub2 = `Próximo cobro ${shortDay(sub.renewalDate, this.s.today)}`;
    return { value: `${sub.planName} · ${price}`, sub: sub2, special: sub.customPrice !== null };
  });

  readonly weightFact = computed(() => {
    const latest = this.s.latestReport();
    const target = this.s.client()?.targetWeightKg ?? null;
    const targetText = target !== null ? num(target) : null;
    if (!latest) return { value: '—', delta: null, tone: 'muted', targetText };
    const first = this.s.firstReport()!;
    const delta = this.s.weightDelta();
    let tone = 'muted';
    if (delta !== null && delta !== 0 && target !== null) {
      tone = Math.abs(latest.weight - target) < Math.abs(first.weight - target) ? 'success' : 'warning';
    }
    return { value: `${num(latest.weight)} kg`, delta: delta === null || delta === 0 ? null : signed(delta), tone, targetText };
  });

  readonly reviewFact = computed(() => {
    const sch = this.s.schedule();
    if (!sch || !this.s.subscription()) return null;
    const every = `cada ${sch.frequencyDays} días`;
    if (sch.pendingReportAt) {
      const sent = dayOf(sch.pendingReportAt);
      const next = new Date(sent + 'T00:00:00');
      next.setDate(next.getDate() + sch.frequencyDays);
      const iso = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
      return { value: reviewDayLabel(iso, this.s.today), sub: every, tone: '' };
    }
    if (sch.state === 'OVERDUE') {
      return { value: 'Vencida', sub: `desde el ${shortDay(sch.nextReviewDate, this.s.today)} · ${every}`, tone: 'danger' };
    }
    return { value: reviewDayLabel(sch.nextReviewDate, this.s.today), sub: every, tone: '' };
  });

  readonly adherenceTone = computed(() => {
    const a = this.s.adherence();
    if (!a) return '';
    return a.pct >= 80 ? 'success' : a.pct >= 50 ? 'warning' : 'danger';
  });

  readonly menuActions = computed<MenuAction[]>(() => {
    const actions: MenuAction[] = [
      { key: 'edit', label: 'Editar datos', icon: 'edit' },
      { key: 'plan', label: this.s.subscription() ? 'Cambiar plan' : 'Asignar plan', icon: 'swap_horiz' },
      { key: 'routine', label: this.s.clientWorkout() ? 'Cambiar rutina' : 'Asignar rutina', icon: 'fitness_center' },
    ];
    if (this.s.clientWorkout()) actions.push({ key: 'pdf', label: 'PDF de la rutina', icon: 'picture_as_pdf' });
    actions.push(
      { key: 'target', label: 'Peso objetivo', icon: 'flag' },
      { key: 'password', label: 'Restablecer contraseña', icon: 'lock_reset', disabled: this.resettingPassword() },
      { key: 'delete', label: 'Eliminar cliente', icon: 'delete_forever', danger: true },
    );
    return actions;
  });

  constructor() {
    // A link with another ?tab= while the file is open (e.g. from the search) opens that tab.
    effect(() => {
      const tab = this.tab();
      const asignar = this.asignar();
      untracked(() => this.s.openTabFromLink(tab, asignar));
    });
    afterNextRender(() => {
      // New file (also after "Enviar y siguiente"): from the top.
      this.scroller()?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    });
    // Watch the sentinel above the header once it exists (after loading).
    const destroyRef = inject(DestroyRef);
    let observer: IntersectionObserver | null = null;
    effect(() => {
      const el = this.sentinel()?.nativeElement;
      observer?.disconnect();
      observer = null;
      if (!el || typeof IntersectionObserver === 'undefined') return;
      observer = new IntersectionObserver(([entry]) => {
        const stuck = !entry.isIntersecting;
        // Before the header gets compact (shorter), the file keeps its height: a page only a bit taller
        // than the screen would otherwise lose its scroll, the header would grow again… and loop.
        const box = this.host.nativeElement.querySelector<HTMLElement>('.detail');
        if (box) box.style.minHeight = stuck ? `${box.offsetHeight}px` : '';
        this.stuck.set(stuck);
      }, {
        root: this.scroller(),
        threshold: 0,
      });
      observer.observe(el);
    });
    destroyRef.onDestroy(() => observer?.disconnect());

    // The compact header is shorter: the space it leaves is kept (margin below it), so the content
    // doesn't move. Otherwise the browser moves the scroll back to keep it in place, the header grows
    // again… and with a mouse wheel or a touchpad the file can't be scrolled down (it loops).
    let full = 0;
    let resizer: ResizeObserver | null = null;
    effect(() => {
      const el = this.stickyHead()?.nativeElement;
      resizer?.disconnect();
      resizer = null;
      if (!el || typeof ResizeObserver === 'undefined') return;
      resizer = new ResizeObserver(() => {
        if (!this.stuck()) {
          full = el.offsetHeight;
          el.style.marginBottom = '';
        } else if (full) {
          el.style.marginBottom = `${Math.max(0, full - el.offsetHeight)}px`;
        }
      });
      resizer.observe(el);
    });
    destroyRef.onDestroy(() => resizer?.disconnect());
    // No scroll anchoring in the file: the header changing size must never move the scroll.
    afterNextRender(() => {
      const main = this.scroller();
      if (!main) return;
      main.style.overflowAnchor = 'none';
      destroyRef.onDestroy(() => (main.style.overflowAnchor = ''));
    });
  }

  ngOnInit(): void {
    this.s.load(Number(this.clientId()));
  }

  private scroller(): HTMLElement | null {
    return this.host.nativeElement.closest('.main');
  }

  // ── Tabs (WAI-ARIA: arrows, Home, End) ────────────────────────────────

  selectTab(tab: DetailTab): void {
    this.s.go(tab);
  }

  onTabKey(event: KeyboardEvent, index: number): void {
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % this.tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + this.tabs.length) % this.tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = this.tabs.length - 1;
    if (next < 0) return;
    event.preventDefault();
    this.selectTab(this.tabs[next]);
    const buttons = this.host.nativeElement.querySelectorAll<HTMLElement>('.tabs [role="tab"]');
    buttons[next]?.focus();
  }

  // ── Header actions ────────────────────────────────────────────────────

  goNotes(): void {
    this.s.go('notas', 'notas');
  }

  onMenu(key: string): void {
    switch (key) {
      case 'edit': this.openEdit(); break;
      case 'plan': this.s.go('pagos', 'suscripcion'); this.s.openAssignPlan(); break;
      case 'routine': this.s.showAssignWorkout.set(true); this.s.go('plan', 'rutina'); break;
      case 'pdf': this.s.exportPdf(); break;
      case 'target': this.openTarget(); break;
      case 'password': this.resetPassword(); break;
      case 'delete': this.openDelete(); break;
    }
  }

  // ── Target weight ─────────────────────────────────────────────────────

  openTarget(): void {
    const t = this.s.client()?.targetWeightKg ?? null;
    this.targetText = t !== null ? num(t) : '';
    this.targetError.set(null);
    this.targetOpen.set(true);
  }

  closeTarget(): void {
    if (!this.savingTarget()) this.targetOpen.set(false);
  }

  /** remove = true quits the target. */
  saveTarget(remove = false): void {
    const c = this.s.client();
    if (!c || this.savingTarget()) return;
    let value: number | null = null;
    if (!remove) {
      value = parseDecimal(this.targetText);
      if (value === null || value < 20 || value > 400) {
        this.targetError.set('Escribe un peso entre 20 y 400 kg (por ejemplo, 65 o 64,5).');
        return;
      }
    }
    this.savingTarget.set(true);
    this.targetError.set(null);
    this.clientService.setTargetWeight(c.id, value).subscribe({
      next: (updated) => {
        this.s.client.set(updated);
        this.savingTarget.set(false);
        this.targetOpen.set(false);
        this.notify.success(value === null ? 'Peso objetivo quitado.' : 'Peso objetivo guardado.');
      },
      error: (err) => {
        this.savingTarget.set(false);
        this.notify.error(err, 'No se pudo guardar el peso objetivo.');
      },
    });
  }

  // ── Edit profile ──────────────────────────────────────────────────────

  openEdit(): void {
    const c = this.s.client();
    if (!c) return;
    this.editForm = {
      firstName: c.firstName,
      lastName: c.lastName,
      phone: c.phone ?? '',
      birthDate: c.birthDate ?? '',
      objective: c.objective ?? '',
      sex: c.sex ?? '',
    };
    this.editOpen.set(true);
  }

  saveEdit(): void {
    const c = this.s.client();
    if (!c) return;
    const f = this.editForm;
    if (!f.firstName.trim() || !f.lastName.trim()) {
      this.notify.error('Nombre y apellidos son obligatorios.');
      return;
    }
    this.savingEdit.set(true);
    this.clientService
      .update(c.id, {
        firstName: f.firstName.trim(),
        lastName: f.lastName.trim(),
        phone: f.phone.trim() || undefined,
        birthDate: f.birthDate || undefined,
        objective: f.objective.trim() || undefined,
        notes: c.notes,
        sex: f.sex || null,
      })
      .subscribe({
        next: (updated) => {
          this.s.client.set(updated);
          this.savingEdit.set(false);
          this.editOpen.set(false);
          this.notify.success('Datos del cliente actualizados.');
        },
        error: (err) => {
          this.savingEdit.set(false);
          this.notify.error(err, 'No se pudieron guardar los cambios.');
        },
      });
  }

  // ── Delete client ─────────────────────────────────────────────────────

  openDelete(): void {
    this.editOpen.set(false);
    this.deleteConfirm = '';
    this.deleteOpen.set(true);
  }

  /** The trainer has typed the client's full name (case and accents don't matter). */
  deleteConfirmed(): boolean {
    const c = this.s.client();
    const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    return !!c && norm(this.deleteConfirm) === norm(`${c.firstName} ${c.lastName}`);
  }

  deleteClient(): void {
    const c = this.s.client();
    if (!c || !this.deleteConfirmed() || this.deleting()) return;
    this.deleting.set(true);
    this.clientService.delete(c.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.deleteOpen.set(false);
        this.notify.success(`${c.firstName} ${c.lastName} se ha eliminado.`);
        this.router.navigateByUrl('/trainer/clients');
      },
      error: (err) => {
        this.deleting.set(false);
        this.notify.error(err, 'No se pudo eliminar el cliente.');
      },
    });
  }

  // ── Reset password ────────────────────────────────────────────────────

  async resetPassword(): Promise<void> {
    const c = this.s.client();
    if (!c) return;
    const ok = await this.confirmer.ask(
      `¿Restablecer la contraseña de ${c.firstName} ${c.lastName}? Se generará una contraseña temporal que tendrá que cambiar al entrar.`,
    );
    if (!ok) return;
    this.resettingPassword.set(true);
    this.clientService.resetPassword(c.id).subscribe({
      next: (r) => {
        this.resettingPassword.set(false);
        this.tempPassword.set(r.temporaryPassword);
      },
      error: (err) => {
        this.resettingPassword.set(false);
        this.notify.error(err, 'No se pudo restablecer la contraseña.');
      },
    });
  }

  copyTempPassword(): void {
    const pwd = this.tempPassword();
    if (!pwd || !navigator.clipboard) return;
    navigator.clipboard.writeText(pwd).then(
      () => this.notify.success('Contraseña copiada al portapapeles.'),
      () => this.notify.error('No se pudo copiar. Cópiala manualmente.'),
    );
  }
}
