import { Workout, WorkoutExercise } from '../../../../shared/models/workout.model';
import { WorkoutLog } from '../../../../shared/models/workout-log.model';
import { minReps, prescription, routineProgress } from './routine-progress';

describe('routineProgress', () => {
  const ex = (id: number, name: string, day: number, order: number, extra: Partial<WorkoutExercise> = {}): WorkoutExercise => ({
    id, exerciseName: name, dayNumber: day, dayName: day === 1 ? 'Torso A' : 'Pierna A', orderIndex: order, sets: 3, reps: 8, rir: 2,
    blocks: [{ type: 'NORMAL', sets: 3, reps: '8', rir: 2 }], ...extra,
  });
  const workout: Workout = {
    id: 7, name: 'Torso / Pierna', createdAt: '2026-11-01',
    exercises: [ex(2, 'Remo', 1, 1), ex(1, 'Press banca', 1, 0), ex(3, 'Sentadilla', 2, 0)],
  };
  const log = (id: number, date: string, day: number, exercises: WorkoutLog['exercises'], workoutId = 7): WorkoutLog => ({
    id, clientId: 1, workoutId, workoutName: 'x', dayNumber: day, dayName: '', performedOn: date, notes: null,
    totalSets: 0, totalVolumeKg: 0, exercises, createdAt: date,
  });
  const sets = (kg: number, ...reps: number[]) => reps.map((r, i) => ({ setNumber: i + 1, weightKg: kg, reps: r, rir: 2 }));

  it('lays the logs out by day and exercise, in the order of the routine, newest session first', () => {
    const days = routineProgress(workout, [
      log(1, '2026-12-01', 1, [{ exerciseId: 1, exerciseName: 'Press banca', sets: sets(40, 8, 8, 7) }]),
      log(2, '2026-12-08', 1, [{ exerciseId: 1, exerciseName: 'Press banca', sets: sets(42.5, 8, 8, 8) }]),
      log(3, '2026-12-09', 2, [{ exerciseId: 3, exerciseName: 'Sentadilla', sets: sets(60, 8, 8, 8) }]),
      log(4, '2026-12-10', 1, [{ exerciseId: 1, exerciseName: 'Press banca', sets: sets(99, 8) }], 99),
    ]);
    expect(days.map((d) => [d.dayName, d.sessions, d.lastOn])).toEqual([['Torso A', 2, '2026-12-08'], ['Pierna A', 1, '2026-12-09']]);
    const [press, remo] = days[0].exercises;
    expect(press.name).toBe('Press banca');
    expect(press.sessions.map((s) => [s.date, s.topKg, s.deltaKg])).toEqual([['2026-12-08', 42.5, 2.5], ['2026-12-01', 40, null]]);
    expect(press.totalDeltaKg).toBe(2.5);
    expect(press.firstDate).toBe('2026-12-01');
    expect(press.maxSets).toBe(3);
    expect(remo.sessions).toEqual([]);
    expect(remo.totalDeltaKg).toBeNull();
  });

  it('matches by name the sets of an exercise that was replaced in the routine', () => {
    const [torso] = routineProgress(workout, [log(1, '2026-12-01', 1, [{ exerciseId: 55, exerciseName: 'press  BANCA', sets: sets(40, 8) }])]);
    expect(torso.exercises[0].sessions.length).toBe(1);
  });

  it('describes what was prescribed', () => {
    expect(prescription(ex(1, 'a', 1, 0, { blocks: [{ type: 'WARMUP', sets: 1, reps: '12' }, { type: 'NORMAL', sets: 4, reps: '8-10', rir: 1 }] })))
      .toBe('4 × 8-10 · RIR 1');
    expect(minReps([{ type: 'NORMAL', sets: 4, reps: '8-10' }], null)).toBe(8);
    expect(minReps([{ type: 'NORMAL', sets: 4, reps: '12/10/8' }], null)).toBeNull();
    expect(minReps([{ type: 'REST_PAUSE', sets: 1 }], null)).toBeNull();
    expect(minReps(null, 10)).toBe(10);
  });
});
