import { TechniqueVideo } from '../../../shared/models/video.model';
import { ExerciseProgress, WorkoutLog } from '../../../shared/models/workout-log.model';
import { ago, exerciseContext, groupExamples, relDay, waiting } from './video-utils';

const NOW = new Date(2026, 9, 9, 12, 0).getTime();
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

function video(id: number, clientId: number, exerciseName: string, createdAt: string, source: 'CLIENT' | 'TRAINER' = 'TRAINER'): TechniqueVideo {
  return {
    id, clientId, clientName: 'X', source, exerciseName, note: null, contentType: 'video/mp4', fileSize: 1,
    durationSeconds: 10, feedback: null, reviewedAt: null, unseen: false, createdAt,
  };
}

describe('video-utils', () => {
  it('colours the waiting time from 24 h (amber) and 48 h (red)', () => {
    expect(waiting(hoursAgo(1.5), NOW)).toEqual({ text: 'Hace 1 h', tone: 'muted' });
    expect(waiting(hoursAgo(20), NOW).tone).toBe('muted');
    const yesterday = waiting(hoursAgo(26), NOW);
    expect(yesterday.tone).toBe('warning');
    expect(yesterday.text).toBe('Ayer, 10:00');
    expect(waiting(hoursAgo(52), NOW)).toEqual({ text: 'Esperando 2 días', tone: 'danger' });
    expect(waiting(hoursAgo(0.1), NOW).text).toBe('Hace 6 min');
  });

  it('says how long ago and which day', () => {
    expect(ago(hoursAgo(50), NOW)).toBe('2 días');
    expect(ago(hoursAgo(25), NOW)).toBe('1 día');
    expect(ago(hoursAgo(5), NOW)).toBe('5 h');
    expect(relDay(hoursAgo(2), NOW)).toBe('hoy');
    expect(relDay(hoursAgo(24), NOW)).toBe('ayer');
    expect(relDay(new Date(2026, 9, 5, 9).toISOString(), NOW)).toBe('el lunes');
    expect(relDay(new Date(2026, 8, 20, 9).toISOString(), NOW)).toBe('el 20 sept');
  });

  it('groups the demonstrations by exercise (accents and case aside) and counts the clients', () => {
    const groups = groupExamples([
      video(1, 10, 'Sentadilla trasera', hoursAgo(10)),
      video(2, 11, 'sentadilla  Trasera', hoursAgo(5)),
      video(3, 11, 'Sentadilla trasera', hoursAgo(4)),
      video(4, 12, 'Press militar', hoursAgo(1)),
      video(5, 13, 'Sentadilla trasera', hoursAgo(1), 'CLIENT'),
    ]);
    expect(groups.map((g) => [g.exerciseName, g.clientIds.size])).toEqual([['Sentadilla trasera', 2], ['Press militar', 1]]);
    expect(groups[0].latest.id).toBe(3);
  });

  it('finds the last session and the best 1RM of the exercise', () => {
    const logs = [
      { id: 1, performedOn: '2026-10-01', exercises: [{ exerciseId: 1, exerciseName: 'Press banca', sets: [{ setNumber: 1, weightKg: 20, reps: 8, rir: 2 }] }] },
      { id: 2, performedOn: '2026-10-08', exercises: [{ exerciseId: 1, exerciseName: 'Press Banca', sets: [
        { setNumber: 1, weightKg: 22.5, reps: 8, rir: 2 }, { setNumber: 2, weightKg: 22.5, reps: 9, rir: 1 }, { setNumber: 3, weightKg: 20, reps: 10, rir: 1 },
      ] }] },
    ] as unknown as WorkoutLog[];
    const progress: ExerciseProgress[] = [{ exerciseName: 'Press banca', points: [
      { date: '2026-10-01', maxWeightKg: 20, volumeKg: 160, estimatedOneRepMaxKg: 25.3, bestRir: 2 },
      { date: '2026-10-08', maxWeightKg: 22.5, volumeKg: 400, estimatedOneRepMaxKg: 29.3, bestRir: 1 },
    ] }];
    const ctx = exerciseContext('press banca', logs, progress);
    expect(ctx.last).toEqual({ weightKg: 22.5, reps: 9, rir: 1, date: '2026-10-08' });
    expect(ctx.oneRepMaxKg).toBe(29.3);
    // A name that contains the other one, when there is no exact match.
    expect(exerciseContext('Press banca con barra', logs, progress).oneRepMaxKg).toBe(29.3);
    expect(exerciseContext('Dominadas', logs, progress)).toEqual({ last: null, oneRepMaxKg: null });
  });
});
