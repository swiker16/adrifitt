import {
  Component, DestroyRef, ElementRef, HostListener, TemplateRef, ViewContainerRef, afterNextRender, computed, inject, Injector,
  signal, viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import { A11yModule } from '@angular/cdk/a11y';
import { MatIconModule } from '@angular/material/icon';
import { catchError, forkJoin, of } from 'rxjs';
import { ClientService } from '../../core/services/client.service';
import { WorkoutService } from '../../core/services/workout.service';
import { DietService } from '../../core/services/diet.service';

interface Hit {
  id: string;
  group: 'Clientes' | 'Rutinas' | 'Dietas' | 'Páginas';
  label: string;
  sub: string;
  icon: string;
  initials?: string;
  link: (string | number)[];
  query?: Record<string, string | number>;
  /** Search text without accents. */
  text: string;
}

const PAGES: { label: string; icon: string; link: string; also?: string }[] = [
  { label: 'Hoy', icon: 'today', link: '/trainer/hoy', also: 'inicio panel bandeja pendiente' },
  { label: 'Revisiones y tareas', icon: 'event_available', link: '/trainer/tasks' },
  { label: 'Clientes', icon: 'group', link: '/trainer/clients' },
  { label: 'Seguimientos', icon: 'monitoring', link: '/trainer/reports', also: 'feedback revisiones' },
  { label: 'Analíticas pendientes (todos los clientes)', icon: 'biotech', link: '/trainer/analyses' },
  { label: 'Mensajes', icon: 'chat_bubble', link: '/trainer/messages', also: 'chat' },
  { label: 'Rutinas', icon: 'fitness_center', link: '/trainer/biblioteca/rutinas', also: 'biblioteca entrenamientos' },
  { label: 'Dietas', icon: 'restaurant', link: '/trainer/biblioteca/dietas', also: 'biblioteca nutricion' },
  { label: 'Recetas', icon: 'menu_book', link: '/trainer/biblioteca/recetas', also: 'biblioteca cocina platos' },
  { label: 'Vídeos de técnica', icon: 'videocam', link: '/trainer/biblioteca/videos' },
  { label: 'Cuestionarios', icon: 'quiz', link: '/trainer/biblioteca/cuestionarios' },
  { label: 'Alimentos', icon: 'egg_alt', link: '/trainer/biblioteca/alimentos', also: 'biblioteca productos supermercado macros' },
  { label: 'Cobros', icon: 'payments', link: '/trainer/payments', also: 'pagos' },
  { label: 'Planes', icon: 'workspace_premium', link: '/trainer/plans', also: 'tarifas precios' },
  { label: 'Solicitudes', icon: 'person_add', link: '/trainer/leads', also: 'leads web' },
  { label: 'Resumen del negocio', icon: 'insights', link: '/trainer/business', also: 'ingresos' },
  { label: 'Emails', icon: 'mail', link: '/trainer/emails', also: 'correo' },
  { label: 'Testimonios', icon: 'reviews', link: '/trainer/testimonials', also: 'reseñas opiniones' },
  { label: 'Ajustes', icon: 'settings', link: '/trainer/settings', also: 'contraseña cuenta tema' },
];

const PER_GROUP = 6;

/**
 * "Buscar…" (Ctrl K / ⌘ K) of the trainer's menu: a dialog that finds clients, routines, diets and pages
 * by name and opens the chosen one with Enter. The lists are the ones the app already loads
 * (GET /api/clients, /api/workouts, /api/trainer/diets), filtered here.
 */
@Component({
  selector: 'app-quick-search',
  imports: [MatIconModule, A11yModule],
  template: `
    <ng-template #panel>
      <div class="qs" role="dialog" aria-modal="true" aria-label="Buscar" cdkTrapFocus cdkTrapFocusAutoCapture (keydown)="onKey($event)">
        <div class="qs-field">
          <mat-icon aria-hidden="true">search</mat-icon>
          <input #input type="search" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="qs-list"
                 [attr.aria-activedescendant]="active() ? 'qs-' + active()!.id : null"
                 placeholder="Buscar clientes, rutinas, dietas…" autocomplete="off" spellcheck="false"
                 [value]="query()" (input)="setQuery(input.value)" aria-label="Buscar clientes, rutinas, dietas o páginas">
          <button type="button" class="qs-esc" (click)="close()" aria-label="Cerrar">Esc</button>
        </div>
        <div class="qs-list" id="qs-list" role="listbox" aria-label="Resultados">
          @for (g of groups(); track g.name) {
            <div class="qs-group" role="group" [attr.aria-label]="g.name">
              <div class="qs-gl" aria-hidden="true">{{ g.name }}</div>
              @for (h of g.hits; track h.id) {
                <div class="qs-hit" role="option" [id]="'qs-' + h.id" [attr.aria-selected]="active()?.id === h.id"
                     [class.on]="active()?.id === h.id" (mousemove)="activate(h)" (click)="go(h)">
                  @if (h.initials) {
                    <span class="qs-av" aria-hidden="true">{{ h.initials }}</span>
                  } @else {
                    <span class="qs-ic" aria-hidden="true"><mat-icon>{{ h.icon }}</mat-icon></span>
                  }
                  <span class="qs-t"><b>{{ h.label }}</b>@if (h.sub) {<small>{{ h.sub }}</small>}</span>
                  <mat-icon class="qs-go" aria-hidden="true">keyboard_return</mat-icon>
                </div>
              }
            </div>
          } @empty {
            <p class="qs-empty" role="status">
              @if (loading()) { Cargando… } @else { No hay nada que se llame «{{ query() }}». }
            </p>
          }
        </div>
        <div class="qs-foot" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> moverse</span><span><kbd>Enter</kbd> abrir</span><span><kbd>Esc</kbd> cerrar</span>
        </div>
      </div>
    </ng-template>
  `,
  styles: `
    .qs {
      display: flex; flex-direction: column; width: 100%; max-height: min(560px, calc(var(--app-vh, 100dvh) - 24px));
      background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius);
      box-shadow: var(--shadow-lg); overflow: hidden; animation: qsIn 0.18s var(--ease);
    }
    @keyframes qsIn { from { opacity: 0; transform: translateY(-6px) scale(0.99); } to { opacity: 1; transform: none; } }
    .qs-field { display: flex; align-items: center; gap: 10px; padding: 0 12px 0 16px; border-bottom: 1px solid var(--border); }
    .qs-field mat-icon { color: var(--text-subtle); }
    .qs-field input {
      flex: 1; min-width: 0; height: 56px; border: 0; outline: none; background: transparent; color: var(--text);
      font: inherit; font-size: 1rem;
    }
    .qs-field input::placeholder { color: var(--text-subtle); }
    .qs-field input:focus-visible { box-shadow: none; }
    .qs-field:focus-within mat-icon { color: var(--brand); }
    .qs-field input::-webkit-search-cancel-button { display: none; }
    .qs-esc {
      min-height: 30px; padding: 0 8px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface-2);
      color: var(--text-muted); font: inherit; font-size: 0.72rem; font-weight: 600; cursor: pointer;
    }
    .qs-list { overflow-y: auto; overscroll-behavior: contain; padding: 6px; }
    .qs-gl { padding: 10px 10px 4px; font-size: 0.6875rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-subtle); }
    .qs-hit {
      display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 6px 10px; border-radius: 12px; cursor: pointer;
    }
    .qs-hit.on { background: var(--brand-50); }
    .qs-hit.on .qs-go { opacity: 1; }
    .qs-av, .qs-ic { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; flex: none; }
    .qs-av { background: var(--brand-gradient); color: var(--on-dark-1); font-size: 0.75rem; font-weight: 700; }
    .qs-ic { background: var(--ink-100); color: var(--text-muted); }
    .qs-ic mat-icon { font-size: 19px; width: 19px; height: 19px; }
    .qs-t { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .qs-t b { font-size: 0.875rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .qs-t small { font-size: 0.75rem; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .qs-go { color: var(--brand); font-size: 18px; width: 18px; height: 18px; opacity: 0; }
    .qs-empty { margin: 0; padding: 22px 12px; text-align: center; font-size: 0.875rem; color: var(--text-muted); }
    .qs-foot {
      display: flex; gap: 16px; padding: 10px 16px; border-top: 1px solid var(--border); background: var(--surface-2);
      font-size: 0.75rem; color: var(--text-subtle);
    }
    .qs-foot kbd {
      display: inline-block; min-width: 20px; margin-right: 3px; padding: 0 5px; border: 1px solid var(--border-strong);
      border-radius: 6px; background: var(--surface); font: inherit; font-size: 0.6875rem; text-align: center; color: var(--text-muted);
    }
    @media (pointer: coarse) { .qs-foot { display: none; } .qs-esc { min-height: 44px; min-width: 44px; } }
  `,
})
export class QuickSearch {
  private readonly overlay = inject(Overlay);
  private readonly vcr = inject(ViewContainerRef);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly clientService = inject(ClientService);
  private readonly workoutService = inject(WorkoutService);
  private readonly dietService = inject(DietService);

  private readonly panel = viewChild.required<TemplateRef<unknown>>('panel');
  private readonly input = viewChild<ElementRef<HTMLInputElement>>('input');
  private ref: OverlayRef | null = null;

  readonly isOpen = signal(false);
  readonly query = signal('');
  readonly loading = signal(false);
  private readonly index = signal<Hit[]>(PAGES.map((p, i) => ({
    id: `p${i}`, group: 'Páginas', label: p.label, sub: '', icon: p.icon, link: [p.link], text: norm(`${p.label} ${p.also ?? ''}`),
  } satisfies Hit)));
  readonly activeIndex = signal(0);

  readonly groups = computed(() => {
    const words = norm(this.query()).split(' ').filter(Boolean);
    const hits = this.index().filter((h) => words.every((w) => h.text.includes(w)));
    const order: Hit['group'][] = words.length ? ['Clientes', 'Rutinas', 'Dietas', 'Páginas'] : ['Páginas'];
    return order
      .map((name) => ({ name, hits: hits.filter((h) => h.group === name).slice(0, words.length ? PER_GROUP : PAGES.length) }))
      .filter((g) => g.hits.length);
  });
  private readonly flat = computed(() => this.groups().flatMap((g) => g.hits));
  readonly active = computed<Hit | null>(() => this.flat()[Math.min(this.activeIndex(), this.flat().length - 1)] ?? null);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.ref?.dispose());
  }

  /** Ctrl K / ⌘ K from anywhere in the trainer's area. */
  @HostListener('document:keydown', ['$event'])
  onGlobalKey(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (this.isOpen()) this.input()?.nativeElement.select();
      else this.open();
    }
  }

  open(): void {
    if (this.isOpen()) return;
    const phone = window.innerWidth < 640;
    this.ref = this.overlay.create({
      hasBackdrop: true,
      width: phone ? 'calc(100vw - 16px)' : 'min(640px, calc(100vw - 32px))',
      positionStrategy: this.overlay.position().global().centerHorizontally()
        .top(phone ? 'calc(env(safe-area-inset-top, 0px) + 8px)' : '12vh'),
      scrollStrategy: this.overlay.scrollStrategies.block(),
    });
    const backdrop = this.ref.backdropElement;
    if (backdrop) {
      backdrop.style.background = 'var(--backdrop)';
      backdrop.style.backdropFilter = 'blur(4px)';
    }
    this.ref.backdropClick().subscribe(() => this.close());
    this.ref.attach(new TemplatePortal(this.panel(), this.vcr));
    this.isOpen.set(true);
    this.query.set('');
    this.activeIndex.set(0);
    afterNextRender(() => this.input()?.nativeElement.focus(), { injector: this.injector });
    this.loadIndex();
  }

  close(): void {
    this.ref?.dispose();
    this.ref = null;
    this.isOpen.set(false);
  }

  setQuery(q: string): void {
    this.query.set(q);
    this.activeIndex.set(0);
  }

  activate(h: Hit): void {
    const i = this.flat().indexOf(h);
    if (i >= 0 && i !== this.activeIndex()) this.activeIndex.set(i);
  }

  go(h: Hit): void {
    this.close();
    this.router.navigate(h.link, { queryParams: h.query });
  }

  onKey(e: KeyboardEvent): void {
    const n = this.flat().length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (n) this.activeIndex.set((this.activeIndex() + 1) % n);
        this.reveal();
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (n) this.activeIndex.set((this.activeIndex() - 1 + n) % n);
        this.reveal();
        break;
      case 'Enter': {
        const h = this.active();
        if (h) {
          e.preventDefault();
          this.go(h);
        }
        break;
      }
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        this.close();
        break;
    }
  }

  /** Keeps the active result in view (inside the list only). */
  private reveal(): void {
    afterNextRender(() => {
      const id = this.active()?.id;
      const el = id ? document.getElementById('qs-' + id) : null;
      const list = el?.closest('.qs-list') as HTMLElement | null;
      if (!el || !list) return;
      const top = el.offsetTop - list.offsetTop;
      if (top < list.scrollTop) list.scrollTop = top - 6;
      else if (top + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + el.offsetHeight - list.clientHeight + 6;
    }, { injector: this.injector });
  }

  /** Clients, routines and diets: asked again on every opening (the previous ones are shown meanwhile). */
  private loadIndex(): void {
    const pages = this.index().filter((h) => h.group === 'Páginas');
    this.loading.set(this.index().length === pages.length);
    forkJoin({
      clients: this.clientService.findAll().pipe(catchError(() => of([]))),
      workouts: this.workoutService.findAll().pipe(catchError(() => of([]))),
      diets: this.dietService.findAll().pipe(catchError(() => of([]))),
    }).subscribe(({ clients, workouts, diets }) => {
      this.loading.set(false);
      const hits: Hit[] = [
        ...clients.map((c) => {
          const name = `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim();
          return {
            id: `c${c.id}`, group: 'Clientes' as const, label: name || c.username || 'Cliente', sub: c.email ?? c.username ?? '',
            icon: 'person', initials: ((c.firstName?.[0] ?? '') + (c.lastName?.[0] ?? '')).toUpperCase() || '?',
            link: ['/trainer/clients', c.id], text: norm(`${name} ${c.email ?? ''} ${c.username ?? ''}`),
          };
        }),
        ...workouts.map((w) => ({
          id: `w${w.id}`, group: 'Rutinas' as const, label: w.name,
          sub: [w.objective, w.daysPerWeek ? `${w.daysPerWeek} días/semana` : null].filter(Boolean).join(' · '),
          icon: 'fitness_center', link: ['/trainer/workouts', w.id], text: norm(`${w.name} ${w.objective ?? ''}`),
        })),
        ...diets.map((d) => ({
          id: `d${d.id}`, group: 'Dietas' as const, label: d.name,
          sub: [d.objective, d.active ? null : 'inactiva'].filter(Boolean).join(' · '),
          icon: 'restaurant', link: ['/trainer/diets', d.id], text: norm(`${d.name} ${d.objective ?? ''}`),
        })),
      ];
      this.index.set([...hits, ...pages]);
    });
  }
}

function norm(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
}
