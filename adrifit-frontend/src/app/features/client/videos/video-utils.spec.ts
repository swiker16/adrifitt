import { TechniqueVideo } from '../../../shared/models/video.model';
import { dayLabel, routineDemos, duration, matchesFilter, rowMeta, summary, uploadedLabel, videoStatus, whenLabel } from './video-utils';

const video = (id: number, over: Partial<TechniqueVideo> = {}): TechniqueVideo => ({
  id, clientId: 1, clientName: null, source: 'CLIENT', exerciseName: 'Sentadilla', note: null,
  contentType: 'video/mp4', fileSize: 1, durationSeconds: 38, feedback: null, reviewedAt: null,
  unseen: false, createdAt: '2026-10-08T19:42:00', ...over,
});

describe('Técnica · labels', () => {
  const now = new Date(2026, 9, 9, 10, 0);

  it('names the day and the time of a video', () => {
    expect(dayLabel('2026-10-09T08:00:00', now)).toBe('hoy');
    expect(dayLabel('2026-10-08T23:59:00', now)).toBe('ayer');
    expect(dayLabel('2026-10-03T12:00:00', now)).toBe('3 oct');
    expect(dayLabel('2025-12-24T12:00:00', now)).toBe('24 dic 2025');
    expect(whenLabel('2026-10-08T19:42:00', now)).toBe('Ayer · 19:42');
  });

  it('formats lengths and the upload progress', () => {
    expect(duration(38)).toBe('0:38');
    expect(duration(125.4)).toBe('2:05');
    expect(duration(null)).toBeNull();
    expect(uploadedLabel(82 * 1024 * 1024, 128 * 1024 * 1024)).toBe('82 de 128 MB');
    expect(uploadedLabel(3.44 * 1024 * 1024, 8.2 * 1024 * 1024)).toBe('3,4 de 8,2 MB');
    expect(uploadedLabel(9 * 1024 * 1024, 8 * 1024 * 1024)).toBe('8,0 de 8,0 MB');
  });

  it('describes each row and its status', () => {
    expect(rowMeta(video(1, { source: 'TRAINER', durationSeconds: 52 }), now)).toBe('Ejemplo de Adri · 0:52');
    expect(rowMeta(video(2, { createdAt: '2026-10-09T09:00:00', durationSeconds: 41 }), now)).toBe('Enviado hoy · 0:41');
    expect(rowMeta(video(3, { durationSeconds: null }), now)).toBe('Enviado ayer');
    expect(videoStatus(video(1, { source: 'TRAINER' }))).toBe('TRAINER');
    expect(videoStatus(video(2, { reviewedAt: '2026-10-09T09:00:00' }))).toBe('REVIEWED');
    expect(videoStatus(video(3))).toBe('PENDING');
    expect(matchesFilter(video(1, { source: 'TRAINER' }), 'MINE')).toBeFalse();
    expect(matchesFilter(video(1, { source: 'TRAINER' }), 'TRAINER')).toBeTrue();
    expect(matchesFilter(video(2), 'ALL')).toBeTrue();
  });

  it('sums up what is new, then what is pending', () => {
    expect(summary([video(1, { unseen: true, reviewedAt: 'x' }), video(2)])).toBe('1 corrección nueva');
    expect(summary([video(1, { unseen: true, reviewedAt: 'x' }), video(2, { unseen: true, reviewedAt: 'x' }),
      video(3, { source: 'TRAINER', unseen: true })])).toBe('2 correcciones nuevas · 1 vídeo nuevo de Adri');
    expect(summary([video(1), video(2), video(3, { reviewedAt: 'x' })])).toBe('2 pendientes de corregir');
    expect(summary([video(1, { reviewedAt: 'x' })])).toBe('1 vídeo');
    expect(summary([])).toBe('Vídeos de técnica');
  });
});

describe('routineDemos', () => {
  const ex = (exerciseName: string, dayNumber: number, orderIndex: number, demo: number | null) => ({
    exerciseName, dayNumber, orderIndex, muscleGroup: 'Pierna', demoVideo: demo === null ? null : { id: demo, durationSeconds: 30 },
  });

  it('keeps only the exercises with a video, in routine order, once each', () => {
    const list = routineDemos([
      ex('Prensa', 2, 0, 3),
      ex('Sentadilla', 1, 1, 1),
      ex('Curl femoral', 1, 0, null),
      ex('sentadilla ', 2, 1, 1),
      ex('Peso muerto', 1, 2, 2),
    ]);
    expect(list.map((d) => d.exerciseName)).toEqual(['Sentadilla', 'Peso muerto', 'Prensa']);
    expect(list[0].video.id).toBe(1);
  });

  it('is empty when no exercise has a video', () => {
    expect(routineDemos([ex('Remo', 1, 0, null)])).toEqual([]);
  });
});
