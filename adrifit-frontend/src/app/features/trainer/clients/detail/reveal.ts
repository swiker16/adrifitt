import { DestroyRef, ElementRef, effect, inject } from '@angular/core';
import { ClientDetailStore } from './client-detail.store';

/**
 * Scrolls the page (.main) to the part `#sec-<id>` of a tab, below the sticky header, and moves the
 * focus there (or to `focus`, e.g. a field). False when the tab doesn't have that part.
 */
export function revealSection(host: HTMLElement, id: string, focus?: string): boolean {
  const el = host.querySelector<HTMLElement>(`#sec-${id}`);
  if (!el) return false;
  const scroller = host.closest('.main') as HTMLElement | null;
  const sticky = host.closest('.detail')?.querySelector<HTMLElement>('.sticky') ?? null;
  const offset = sticky && getComputedStyle(sticky).position === 'sticky' ? sticky.offsetHeight + 14 : 14;
  if (scroller) {
    const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset;
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollBy({ top, behavior: smooth ? 'smooth' : 'auto' });
  }
  const target = (focus ? el.querySelector<HTMLElement>(focus) : null) ?? el;
  if (target === el && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
  return true;
}

/**
 * In a tab: when the header or a link asks for one of its parts (store.focusSection), scroll to it once
 * it is drawn. `focusOf` tells which element to focus in a part (default: the part itself).
 */
export function revealOnRequest(host: ElementRef<HTMLElement>, focusOf: (id: string) => string | undefined = () => undefined): void {
  const store = inject(ClientDetailStore);
  let timer: ReturnType<typeof setTimeout> | undefined;
  inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  effect(() => {
    const id = store.focusSection();
    if (!id) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (revealSection(host.nativeElement, id, focusOf(id))) store.focusSection.set(null);
    }, 60);
  });
}
