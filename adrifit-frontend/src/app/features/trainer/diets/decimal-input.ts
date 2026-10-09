import { Directive, ElementRef, forwardRef, inject, input } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

/**
 * Number written the Spanish way: "8,1" (a dot also works: "8.1"), shown back with a comma. The control
 * holds a number (or null when empty). "1.950" is read as 1950 (thousands), as the trainer writes kcal.
 * `appDecimal` = maximum decimals shown; 0 also rounds the value when leaving the field. No negatives.
 */
@Directive({
  selector: 'input[appDecimal]',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DecimalInput), multi: true }],
  host: { '(input)': 'onInput()', '(blur)': 'onBlur()' },
})
export class DecimalInput implements ControlValueAccessor {
  private readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;

  /** Maximum decimals ('' = 2). */
  readonly appDecimal = input<number | string>(2);

  private value: number | null = null;
  private onChange: (v: number | null) => void = () => {};
  private onTouched: () => void = () => {};

  private get decimals(): number {
    const d = this.appDecimal();
    return d === '' || d == null ? 2 : Math.max(0, Math.min(3, +d || 0));
  }

  writeValue(v: unknown): void {
    this.value = v === '' || v === null || v === undefined || Number.isNaN(+v) ? null : +v;
    this.el.value = this.format(this.value);
  }

  registerOnChange(fn: (v: number | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.el.disabled = disabled;
  }

  onInput(): void {
    const raw = this.el.value;
    // Only digits and one decimal separator (a second one would be a thousands dot).
    const clean = raw.replace(/[^\d.,]/g, '');
    if (clean !== raw) {
      const caret = Math.max(0, (this.el.selectionStart ?? clean.length) - (raw.length - clean.length));
      this.el.value = clean;
      this.el.setSelectionRange(caret, caret);
    }
    this.value = parseDecimal(clean);
    this.onChange(this.value);
  }

  onBlur(): void {
    if (this.value !== null && this.decimals === 0 && !Number.isInteger(this.value)) {
      this.value = Math.round(this.value);
      this.onChange(this.value);
    }
    this.el.value = this.format(this.value);
    this.onTouched();
  }

  private format(v: number | null): string {
    if (v === null) return '';
    return new Intl.NumberFormat('es-ES', { maximumFractionDigits: this.decimals, useGrouping: false }).format(v);
  }
}

/** "8,1" / "8.1" → 8.1 · "1.950" → 1950 · "1.234,5" → 1234.5 · "" → null. */
export function parseDecimal(text: string): number | null {
  let s = text.trim();
  if (!s) return null;
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.').replace(/,/g, '');
  } else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  } else {
    const [int, ...rest] = s.split('.');
    s = rest.length ? `${int}.${rest.join('')}` : int;
  }
  if (s === '.' || s === '') return null;
  const n = Number(s.endsWith('.') ? s.slice(0, -1) : s);
  return Number.isFinite(n) ? n : null;
}
