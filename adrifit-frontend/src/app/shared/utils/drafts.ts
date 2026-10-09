import { DestroyRef } from '@angular/core';
import { AbstractControl } from '@angular/forms';
import { debounceTime } from 'rxjs/operators';

/**
 * Drafts of forms kept on the device while the user types, so leaving the page, closing the app or a
 * reload doesn't lose the work. Stored per user (another account on the same phone doesn't see them)
 * and forgotten after 14 days. Each form removes its draft once saved or discarded.
 */
const PREFIX = 'adrifit_draft_';
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export interface Draft<T> {
  value: T;
  /** When it was last saved (ms). */
  savedAt: number;
}

function userId(): string {
  try {
    const raw = localStorage.getItem('adrifit_user');
    return raw ? String(JSON.parse(raw).userId ?? 'anon') : 'anon';
  } catch {
    return 'anon';
  }
}

function storageKey(name: string): string {
  return `${PREFIX}${userId()}_${name}`;
}

export const drafts = {
  load<T>(name: string): Draft<T> | null {
    try {
      const raw = localStorage.getItem(storageKey(name));
      if (!raw) return null;
      const d = JSON.parse(raw) as { v: T; at: number };
      if (!d || typeof d.at !== 'number' || Date.now() - d.at > MAX_AGE_MS) {
        localStorage.removeItem(storageKey(name));
        return null;
      }
      return { value: d.v, savedAt: d.at };
    } catch {
      return null;
    }
  },

  /** False when the device didn't keep it (storage full or blocked). */
  save<T>(name: string, value: T): boolean {
    try {
      localStorage.setItem(storageKey(name), JSON.stringify({ v: value, at: Date.now() }));
      return true;
    } catch {
      // Storage full or blocked (private mode): the form still works, only without a draft.
      return false;
    }
  },

  clear(name: string): void {
    try {
      localStorage.removeItem(storageKey(name));
    } catch {
      // ignore
    }
  },
};

/**
 * Saves a reactive form as a draft on every change the user makes (not while it is being filled from
 * the server: only once the form is dirty). `name()` null = don't save right now. `onSaved` gets the
 * time of each save, or null when the device couldn't keep it.
 */
export function autosaveForm(
  form: AbstractControl,
  name: () => string | null,
  destroyRef: DestroyRef,
  onSaved?: (savedAt: number | null) => void,
): void {
  const save = () => {
    const n = name();
    if (!n || !form.dirty) return;
    const ok = drafts.save(n, form.getRawValue());
    onSaved?.(ok ? Date.now() : null);
  };
  const sub = form.valueChanges.pipe(debounceTime(300)).subscribe(save);
  // Leaving the app (home button, switching apps): save right away, the debounce might not run.
  const onHide = () => { if (document.visibilityState === 'hidden') save(); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', save);
  destroyRef.onDestroy(() => {
    sub.unsubscribe();
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', save);
  });
}

/** "hace un momento", "hace 5 min", "hace 3 h", "del 12/9 a las 18:30". */
export function draftAge(savedAt: number): string {
  const min = Math.round((Date.now() - savedAt) / 60000);
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = new Date(savedAt);
  return `del ${d.getDate()}/${d.getMonth() + 1} a las ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "ahora mismo", "hace 4 s", "hace 3 min", then as `draftAge` (indicator of a draft saved while typing). */
export function savedAgo(savedAt: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - savedAt) / 1000));
  if (s < 3) return 'ahora mismo';
  if (s < 60) return `hace ${s} s`;
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  return draftAge(savedAt);
}

// ── Files (photos) of a draft: IndexedDB, they don't fit in localStorage ─────

const DB_NAME = 'adrifit-drafts';
const STORE = 'files';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const draftFiles = {
  async save(name: string, files: File[]): Promise<void> {
    try {
      const db = await openDb();
      const items = files.map((f) => ({ blob: f as Blob, name: f.name, type: f.type }));
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put({ at: Date.now(), items }, storageKey(name));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Not available (private mode…): photos simply aren't kept.
    }
  },

  async load(name: string): Promise<File[]> {
    try {
      const db = await openDb();
      const rec = await new Promise<{ at: number; items: { blob: Blob; name: string; type: string }[] } | undefined>(
        (resolve, reject) => {
          const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(storageKey(name));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        },
      );
      db.close();
      if (!rec || Date.now() - rec.at > MAX_AGE_MS) return [];
      return rec.items.map((i) => new File([i.blob], i.name, { type: i.type }));
    } catch {
      return [];
    }
  },

  async clear(name: string): Promise<void> {
    try {
      const db = await openDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(storageKey(name));
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      db.close();
    } catch {
      // ignore
    }
  },
};
