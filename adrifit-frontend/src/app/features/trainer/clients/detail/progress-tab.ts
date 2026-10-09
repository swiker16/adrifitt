import { Component, computed, inject } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { AnalysisService } from '../../../../core/services/analysis.service';
import { PhotoService } from '../../../../core/services/photo.service';
import { NotifyService } from '../../../../core/services/notify.service';
import { ClientAnalysis } from '../../../../shared/models/analysis.model';
import { POSE_LABEL, ProgressPhoto } from '../../../../shared/models/photo.model';
import { LineChart } from '../../../../shared/components/line-chart';
import { SecureImg } from '../../../../shared/components/secure-img';
import { LoadsDashboard } from '../../../../shared/components/loads-dashboard';
import { openBlob, saveBlob } from '../../../../shared/utils/download';
import { ClientDetailStore } from './client-detail.store';

interface PhotoGroup {
  date: string;
  photos: ProgressPhoto[];
}

/** "Progreso" tab of the client's file: check-ins, progress, photos and blood tests. */
@Component({
  selector: 'app-client-progress-tab',
  imports: [DatePipe, DecimalPipe, RouterLink, FormsModule, MatIconModule, LineChart, SecureImg, LoadsDashboard],
  templateUrl: './progress-tab.html',
  styleUrl: './progress-tab.scss',
})
export class ProgressTab {
  readonly s = inject(ClientDetailStore);
  private readonly analysisService = inject(AnalysisService);
  private readonly photoService = inject(PhotoService);
  private readonly notify = inject(NotifyService);

  readonly poseLabel = POSE_LABEL;

  readonly photoGroups = computed<PhotoGroup[]>(() => {
    const groups: PhotoGroup[] = [];
    const sorted = [...this.s.photos()].sort((a, b) => b.takenOn.localeCompare(a.takenOn));
    for (const p of sorted) {
      const last = groups[groups.length - 1];
      if (last && last.date === p.takenOn) last.photos.push(p);
      else groups.push({ date: p.takenOn, photos: [p] });
    }
    return groups;
  });

  // ── Blood tests ───────────────────────────────────────────────────────

  openAnalysis(a: ClientAnalysis): void {
    this.analysisService.downloadContent(a.id, 'inline', 'trainer').subscribe({
      next: (blob) => openBlob(blob),
      error: (err) => this.notify.error(err, 'No se pudo abrir la analítica.'),
    });
  }

  downloadAnalysis(a: ClientAnalysis): void {
    this.analysisService.downloadContent(a.id, 'attachment', 'trainer').subscribe({
      next: (blob) => saveBlob(blob, a.originalFileName || `analitica-${a.id}.pdf`),
      error: (err) => this.notify.error(err, 'No se pudo descargar la analítica.'),
    });
  }

  submitReview(analysisId: number): void {
    this.s.savingReview.set(true);
    this.analysisService.review(analysisId, { trainerInternalNote: this.s.reviewNote() || undefined }).subscribe({
      next: (updated) => {
        this.s.clientAnalyses.update(list => list.map(a => a.id === analysisId ? updated : a));
        this.s.reviewingAnalysis.set(null);
        this.s.reviewNote.set('');
        this.s.savingReview.set(false);
        this.notify.success('Analítica marcada como revisada.');
      },
      error: (err) => {
        this.s.savingReview.set(false);
        this.notify.error(err, 'No se pudo marcar como revisada.');
      },
    });
  }

  // ── Photo comments ────────────────────────────────────────────────────

  commentDraft(id: number): string {
    return this.s.commentDrafts()[id] ?? '';
  }

  setCommentDraft(id: number, value: string): void {
    this.s.commentDrafts.update((d) => ({ ...d, [id]: value }));
  }

  commentChanged(photo: ProgressPhoto): boolean {
    return (this.s.commentDrafts()[photo.id] ?? '').trim() !== (photo.trainerComment ?? '').trim();
  }

  saveComment(photo: ProgressPhoto): void {
    const comment = (this.s.commentDrafts()[photo.id] ?? '').trim();
    this.s.savingCommentId.set(photo.id);
    this.photoService.comment(photo.id, comment).subscribe({
      next: (updated) => {
        this.s.savingCommentId.set(null);
        this.s.photos.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
        this.setCommentDraft(updated.id, updated.trainerComment ?? '');
        if (this.s.viewingPhoto()?.id === updated.id) this.s.viewingPhoto.set(updated);
        this.notify.success('Comentario guardado.');
      },
      error: (err) => {
        this.s.savingCommentId.set(null);
        this.notify.error(err, 'No se pudo guardar el comentario.');
      },
    });
  }
}
