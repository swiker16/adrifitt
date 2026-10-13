import { AfterViewInit, Component, ElementRef, OnDestroy, computed, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DecimalPipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { FoodService, TrainerFood, TrainerFoodRequest } from '../../../core/services/food.service';

/** What the dialog edits: a food of the trainer (id 0 = a new one, prefilled from a copy or a catalog product). */
export type EditableFood = TrainerFoodRequest & { id: number };
import { NotifyService } from '../../../core/services/notify.service';
import { DecimalInput } from '../diets/decimal-input';

let nextId = 0;

/**
 * New / edit form of one of the trainer's foods (values per 100 g, as on the label). Dialog on desktop,
 * bottom sheet on phones (global .modal styles); Escape and the backdrop close it, Tab stays inside and
 * the focus goes back to the button that opened it. A food with id 0 (a copy, or an Open Food Facts product
 * to correct) is saved as a new one.
 */
@Component({
  selector: 'app-food-dialog',
  imports: [ReactiveFormsModule, MatIconModule, DecimalPipe, DecimalInput],
  template: `
    <div class="modal-backdrop" (click)="cancel()">
      <form class="modal food" role="dialog" aria-modal="true" [attr.aria-labelledby]="uid + '-title'" tabindex="-1"
            [formGroup]="form" (ngSubmit)="save()" (click)="$event.stopPropagation()" (keydown)="onKey($event)" novalidate>
        <div class="modal-head">
          <h2 [id]="uid + '-title'">{{ correcting() ? 'Corregir alimento' : isNew() ? 'Nuevo alimento' : 'Editar alimento' }}</h2>
          <button type="button" class="modal-close" aria-label="Cerrar" (click)="cancel()"><mat-icon>close</mat-icon></button>
        </div>
        <div class="modal-body">
          @if (correcting()) {
            <p class="desc">Corrige lo que esté mal, con los valores de la etiqueta <b>por 100 g</b>. Tu versión sustituye a la de Open Food Facts en el inventario y en el editor de dietas; puedes restaurar el original cuando quieras.</p>
          } @else {
            <p class="desc">Copia los valores de la etiqueta, <b>por 100 g</b> (o 100 ml si es bebida). Saldrá el primero al buscar en el editor de dietas.</p>
          }
          <div class="form-grid">
            <div class="field full">
              <label [for]="uid + '-name'">Nombre</label>
              <input [id]="uid + '-name'" formControlName="name" maxlength="200" autocomplete="off" autocapitalize="sentences"
                     placeholder="Empanada gallega de atún" [attr.aria-invalid]="invalid('name')" />
              @if (invalid('name')) { <span class="err">Ponle nombre al alimento.</span> }
            </div>
            <div class="field">
              <label [for]="uid + '-brand'">Marca <span class="opt">(opcional)</span></label>
              <input [id]="uid + '-brand'" formControlName="brand" maxlength="200" autocomplete="off" placeholder="Hacendado" />
            </div>
            <div class="field">
              <label [for]="uid + '-store'">Supermercado <span class="opt">(opcional)</span></label>
              <input [id]="uid + '-store'" formControlName="supermarket" maxlength="200" autocomplete="off" placeholder="Mercadona"
                     [attr.list]="uid + '-chains'" />
              <datalist [id]="uid + '-chains'">
                @for (c of chains(); track c) { <option [value]="c"></option> }
              </datalist>
              <span class="hint">Si se vende en varios, sepáralos con comas.</span>
            </div>
            <div class="field">
              <label [for]="uid + '-qty'">Formato <span class="opt">(opcional)</span></label>
              <input [id]="uid + '-qty'" formControlName="quantity" maxlength="100" autocomplete="off" placeholder="500 g" />
            </div>
            <div class="field">
              <label [for]="uid + '-unit'">Peso por unidad <span class="opt">(opcional)</span></label>
              <div class="suffix">
                <input [id]="uid + '-unit'" formControlName="unitGrams" appDecimal="1" inputmode="decimal" autocomplete="off" placeholder="—" />
                <span aria-hidden="true">g</span>
              </div>
              <span class="hint">Una barrita, una loncha… Para poder poner «2 ud» en la dieta.</span>
            </div>
          </div>

          <fieldset class="per100">
            <legend>Valores por 100 g</legend>
            <div class="vals">
              @for (v of values; track v.key) {
                <div class="field">
                  <label [for]="uid + '-' + v.key">{{ v.label }}</label>
                  <div class="suffix">
                    <input [id]="uid + '-' + v.key" [formControlName]="v.key" [appDecimal]="v.decimals" inputmode="decimal" autocomplete="off"
                           [attr.aria-invalid]="invalid(v.key)" />
                    <span aria-hidden="true">{{ v.unit }}</span>
                  </div>
                </div>
              }
            </div>
            @if (valuesMissing()) {
              <span class="err">Escribe las kcal, las proteínas, los hidratos y las grasas (0 si no tiene).</span>
            } @else if (tooMuch()) {
              <span class="err">Proteínas, hidratos y grasas suman más de 100 g: revisa la etiqueta.</span>
            } @else if (estimate(); as e) {
              <p class="check" role="status"><mat-icon aria-hidden="true">info</mat-icon>
                Con esos macros salen unas {{ e | number:'1.0-0' }} kcal. Si la etiqueta dice otra cosa, déjalo como en la etiqueta.</p>
            }
          </fieldset>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-outline" (click)="cancel()">Cancelar</button>
          <button type="submit" class="btn btn-primary" [disabled]="saving()">
            {{ saving() ? 'Guardando…' : (isNew() ? 'Añadir alimento' : 'Guardar cambios') }}
          </button>
        </div>
      </form>
    </div>
  `,
  styles: `
    .food { max-width: 600px; outline: none; }
    .desc { margin: 0 0 16px; font-size: 0.875rem; color: var(--text-muted); line-height: 1.5; }
    .opt { font-weight: 500; color: var(--text-subtle); }
    .suffix { position: relative; }
    .suffix input { padding-right: 46px; }
    .suffix span {
      position: absolute; right: 14px; top: 50%; transform: translateY(-50%); font-size: 0.84rem; color: var(--text-subtle); pointer-events: none;
    }
    .per100 { margin: 18px 0 0; padding: 14px 16px 16px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface-2); }
    legend { padding: 0 6px; font-weight: 700; font-size: 0.84rem; color: var(--text); }
    .vals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 4px; }
    .vals .field input { text-align: right; }
    .check {
      display: flex; gap: 6px; align-items: flex-start; margin: 8px 0 0; font-size: 0.78rem; line-height: 1.45; color: var(--warning-fg);
      mat-icon { font-size: 16px; width: 16px; height: 16px; margin-top: 1px; }
    }
    .err { display: block; margin-top: 6px; }
    @media (max-width: 620px) { .vals { grid-template-columns: 1fr 1fr; } }
  `,
})
export class FoodDialog implements AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly foodService = inject(FoodService);
  private readonly notify = inject(NotifyService);
  private readonly opener = document.activeElement as HTMLElement | null;

  /** The food to edit (id 0: prefilled, saved as new), or null for an empty new one. */
  readonly food = input<EditableFood | null>(null);
  /** Supermarket chains to suggest. */
  readonly chains = input<string[]>([]);
  readonly saved = output<TrainerFood>();
  readonly closed = output<void>();

  readonly uid = `food-${nextId++}`;
  readonly saving = signal(false);
  private readonly submitted = signal(false);

  readonly values = [
    { key: 'kcal', label: 'Energía', unit: 'kcal', decimals: 0 },
    { key: 'protein', label: 'Proteínas', unit: 'g', decimals: 1 },
    { key: 'carbs', label: 'Hidratos', unit: 'g', decimals: 1 },
    { key: 'fat', label: 'Grasas', unit: 'g', decimals: 1 },
  ] as const;

  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(200)] }),
    brand: new FormControl<string | null>(null),
    supermarket: new FormControl<string | null>(null),
    quantity: new FormControl<string | null>(null),
    unitGrams: new FormControl<number | null>(null),
    kcal: new FormControl<number | null>(null, Validators.required),
    protein: new FormControl<number | null>(null, Validators.required),
    carbs: new FormControl<number | null>(null, Validators.required),
    fat: new FormControl<number | null>(null, Validators.required),
  });

  private readonly v = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  readonly isNew = computed(() => !this.food()?.id);
  /** A new correction of an Open Food Facts product. */
  readonly correcting = computed(() => this.isNew() && !!this.food()?.replacesFoodId);
  readonly valuesMissing = computed(() => {
    const v = this.v();
    return this.submitted() && [v.kcal, v.protein, v.carbs, v.fat].some((x) => x == null);
  });
  readonly tooMuch = computed(() => {
    const v = this.v();
    return (v.protein ?? 0) + (v.carbs ?? 0) + (v.fat ?? 0) > 100.5;
  });
  /** kcal from the macros (4 / 4 / 9) when they are far from the ones written: a typo on the label is likely. */
  readonly estimate = computed(() => {
    const v = this.v();
    if (v.kcal == null || v.protein == null || v.carbs == null || v.fat == null) return null;
    const e = 4 * v.protein + 4 * v.carbs + 9 * v.fat;
    return Math.abs(e - v.kcal) > Math.max(25, v.kcal * 0.2) ? e : null;
  });

  ngAfterViewInit(): void {
    const f = this.food();
    if (f) {
      this.form.setValue({
        name: f.name, brand: f.brand, supermarket: f.supermarket, quantity: f.quantity, unitGrams: f.unitGrams,
        kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat,
      });
    }
    // On touch screens the keyboard would cover the form: the dialog gets the focus, not the first field.
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(touch ? '[role="dialog"]' : 'input')?.focus());
  }

  ngOnDestroy(): void {
    if (this.opener?.isConnected) this.opener.focus();
  }

  invalid(key: string): boolean {
    const c = this.form.get(key);
    return !!c && c.invalid && (c.touched || this.submitted());
  }

  save(): void {
    this.submitted.set(true);
    if (this.form.invalid || this.tooMuch() || this.saving()) {
      this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    const v = this.form.getRawValue();
    const body: TrainerFoodRequest = {
      name: v.name.trim(), brand: v.brand?.trim() || null, supermarket: v.supermarket?.trim() || null,
      quantity: v.quantity?.trim() || null, unitGrams: v.unitGrams || null,
      kcal: v.kcal!, protein: v.protein!, carbs: v.carbs!, fat: v.fat!,
      replacesFoodId: this.correcting() ? this.food()!.replacesFoodId : null,
    };
    const id = this.food()?.id;
    this.saving.set(true);
    (id ? this.foodService.update(id, body) : this.foodService.create(body)).subscribe({
      next: (food) => {
        this.saving.set(false);
        this.notify.success(id ? 'Alimento guardado.'
          : food.replacesFoodId ? `Corrección guardada: «${food.name}» sustituye al original de Open Food Facts.`
          : `«${food.name}» añadido: ya sale al buscar en el editor de dietas.`);
        this.saved.emit(food);
      },
      error: (err) => {
        this.saving.set(false);
        this.notify.error(err, 'No se pudo guardar el alimento.');
      },
    });
  }

  cancel(): void {
    if (!this.saving()) this.closed.emit();
  }

  /** Escape closes; Tab and Shift+Tab stay inside the dialog. */
  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.cancel();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])'));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
