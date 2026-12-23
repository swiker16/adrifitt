import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { TechniqueVideo } from '../../shared/models/video.model';
import { DemoVideoRef } from '../../shared/models/workout.model';
import { TechniqueClip, techniqueClips } from '../../shared/utils/technique-clips';
import { ExerciseVideoService } from './exercise-video.service';
import { VideoService } from './video.service';
import { VideoUploadQueueService } from './video-upload-queue.service';

/** What the technique viewer shows: one exercise, with its demonstration and the names to send a video of. */
export interface TechniqueRequest {
  exercise: string;
  demo: DemoVideoRef | null;
  /** Exercises offered by «Grábate» (the day or the routine). */
  exercises: string[];
}

/** A list reloaded this recently is still good (the pages ask for it each time they open). */
const FRESH_MS = 30_000;

/**
 * Client: every technique video of an exercise in one place while training (the trainer's demonstration,
 * the videos the trainer sent and the client's own with their correction). The viewer and «Grábate» are
 * shown by the client layout, above any screen, so they open from the workout, its rest card or Mi rutina.
 */
@Injectable({ providedIn: 'root' })
export class TechniqueVideosService {
  private readonly api = inject(VideoService);
  private readonly demos = inject(ExerciseVideoService);
  private readonly queue = inject(VideoUploadQueueService);

  /** The client's technique videos (their own and the trainer's). */
  readonly videos = signal<TechniqueVideo[]>([]);
  /** Viewer on screen. */
  readonly viewing = signal<TechniqueRequest | null>(null);
  /** «Grábate» from the viewer: the upload dialog for that exercise. */
  readonly recording = signal<TechniqueRequest | null>(null);

  private loadedAt = 0;
  private loading = false;
  private readonly links = new Map<string, { url: string; until: number }>();

  constructor() {
    // A video sent from anywhere is in the viewer as soon as it has uploaded.
    this.queue.completed.subscribe((v) => this.videos.update((list) => (list.some((x) => x.id === v.id) ? list : [v, ...list])));
  }

  refresh(force = false): void {
    if (this.loading || (!force && Date.now() - this.loadedAt < FRESH_MS)) return;
    this.loading = true;
    this.api.findMine().subscribe({
      next: (list) => {
        this.videos.set(list);
        this.loadedAt = Date.now();
        this.loading = false;
      },
      error: () => (this.loading = false),
    });
  }

  clips(exercise: string, demo: DemoVideoRef | null | undefined): TechniqueClip[] {
    return techniqueClips(exercise, demo, this.videos());
  }

  open(request: TechniqueRequest): void {
    this.refresh();
    this.viewing.set(request);
  }

  close(): void {
    this.viewing.set(null);
  }

  /** «Grábate» in the viewer: closes it and opens the upload for the same exercise. */
  record(): void {
    const r = this.viewing();
    this.viewing.set(null);
    if (r) this.recording.set(r);
  }

  /** Signed streaming URL of a clip, kept while it is valid (going back and forth between videos is instant). */
  async link(clip: TechniqueClip): Promise<string> {
    const cached = this.links.get(clip.key);
    if (cached && cached.until > Date.now()) return cached.url;
    const link = await firstValueFrom(clip.source === 'exercise' ? this.demos.link(clip.id) : this.api.link(clip.id));
    const url = link.url.startsWith('/api') ? API_BASE_URL + link.url.slice(4) : link.url;
    const expires = Date.parse(link.expiresAt);
    this.links.set(clip.key, { url, until: (Number.isFinite(expires) ? expires : Date.now() + 5 * 60_000) - 60_000 });
    return url;
  }
}
