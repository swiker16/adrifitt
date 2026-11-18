import { HttpClient, HttpEvent } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ExerciseVideo, VideoStreamLink } from '../../shared/models/video.model';
import { API_BASE_URL } from '../config/api.config';

/**
 * Demonstration videos of the exercises: one per exercise (matched by name), shown in every routine with it.
 * Routines only carry the video's id; the file is streamed through a short-lived signed link on play.
 */
@Injectable({ providedIn: 'root' })
export class ExerciseVideoService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/exercise-videos`;

  /** Trainer: his library. */
  findAll(): Observable<ExerciseVideo[]> {
    return this.http.get<ExerciseVideo[]>(this.base);
  }

  /** Trainer: creates the exercise's video or replaces the one it had (progress events: videos are big). */
  upload(file: File, exerciseName: string, durationSeconds?: number | null): Observable<HttpEvent<ExerciseVideo>> {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('exerciseName', exerciseName);
    if (durationSeconds) fd.append('durationSeconds', String(Math.round(durationSeconds)));
    return this.http.post<ExerciseVideo>(this.base, fd, { reportProgress: true, observe: 'events' });
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }

  /** Trainer, or a client whose routine has the exercise. */
  link(id: number): Observable<VideoStreamLink> {
    return this.http.get<VideoStreamLink>(`${this.base}/${id}/link`);
  }
}
