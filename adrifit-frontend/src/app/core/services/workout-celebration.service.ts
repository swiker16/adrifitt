import { Injectable } from '@angular/core';

/**
 * Hands the "workout saved" moment from Registrar entreno to the panel, which celebrates it once
 * (toast and confetti). In memory only: reloading the panel doesn't celebrate again.
 */
@Injectable({ providedIn: 'root' })
export class WorkoutCelebration {
  private savedAt: number | null = null;

  mark(): void {
    this.savedAt = Date.now();
  }

  /** True once, right after a workout was saved (within a minute). */
  consume(): boolean {
    const at = this.savedAt;
    this.savedAt = null;
    return at !== null && Date.now() - at < 60_000;
  }
}
