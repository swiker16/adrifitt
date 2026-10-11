import { clockText, exerciseIcon, fmtKg, miniRestSecondsOf, restSecondsOf, secondsIn } from './workout-log.utils';

describe('Registrar entreno · helpers', () => {
  it('writes weights the Spanish way', () => {
    expect(fmtKg(60)).toBe('60');
    expect(fmtKg(62.5)).toBe('62,5');
    expect(fmtKg(67.25)).toBe('67,25');
    expect(fmtKg(40.1)).toBe('40,1');
  });

  it('shows the clocks as m:ss, and h:mm:ss past an hour', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(76_000)).toBe('1:16');
    expect(clockText(18 * 60_000 + 42_000)).toBe('18:42');
    expect(clockText(3_729_000)).toBe('1:02:09');
    expect(clockText(-5_000)).toBe('0:00');
  });

  it('rests the time of the block just done, else the exercise, and never makes one up', () => {
    expect(restSecondsOf({ type: 'REST_PAUSE', restSeconds: 120 }, 90)).toBe(120);
    expect(restSecondsOf({ type: 'NORMAL', restSeconds: 0 }, 90)).toBe(0);
    expect(restSecondsOf({ type: 'MYO_REPS' }, 75)).toBe(75);
    expect(restSecondsOf(null, 60)).toBe(60);
    expect(restSecondsOf(null, null)).toBeNull();
    // A rest-pause with only "15 s entre mini-series": that is the rest the trainer wrote.
    expect(restSecondsOf({ type: 'REST_PAUSE', miniSets: [5, 5, 5], miniRestSeconds: 15 }, null)).toBe(15);
    expect(restSecondsOf({ type: 'REST_PAUSE', miniRestSeconds: 15, restSeconds: 120 }, null)).toBe(120);
    expect(restSecondsOf({ type: 'MYO_REPS', miniRestSeconds: 5 }, null)).toBe(5);
    expect(restSecondsOf({ type: 'OTHER', fields: [{ label: 'Método', value: 'FST-7' }, { label: 'Descanso', value: '15″' }] }, null)).toBe(15);
    expect(restSecondsOf({ type: 'OTHER', fields: [{ label: 'Método', value: 'FST-7' }] }, null)).toBeNull();
    expect(restSecondsOf({ type: 'NORMAL', sets: 3, reps: '10' }, null)).toBeNull();
  });

  it('reads rests written as text', () => {
    expect(secondsIn('15')).toBe(15);
    expect(secondsIn('15 s')).toBe(15);
    expect(secondsIn('15 seg')).toBe(15);
    expect(secondsIn('15″')).toBe(15);
    expect(secondsIn('1:30')).toBe(90);
    expect(secondsIn('2 min')).toBe(120);
    expect(secondsIn("1' 30''")).toBe(90);
    expect(secondsIn('1 min 30 s')).toBe(90);
    expect(secondsIn('al fallo')).toBeNull();
  });

  it('times the mini-series of rest-pause, cluster and myo-reps only', () => {
    expect(miniRestSecondsOf({ type: 'REST_PAUSE', miniRestSeconds: 15, restSeconds: 120 })).toBe(15);
    expect(miniRestSecondsOf({ type: 'CLUSTER', miniRestSeconds: 20 })).toBe(20);
    expect(miniRestSecondsOf({ type: 'MYO_REPS', miniRestSeconds: 5 })).toBe(5);
    expect(miniRestSecondsOf({ type: 'REST_PAUSE', miniRestSeconds: 0 })).toBeNull();
    expect(miniRestSecondsOf({ type: 'REST_PAUSE' })).toBeNull();
    expect(miniRestSecondsOf({ type: 'NORMAL', miniRestSeconds: 15 })).toBeNull();
    expect(miniRestSecondsOf(null)).toBeNull();
  });

  it('picks the tile icon by muscle group', () => {
    expect(exerciseIcon('Espalda')).toBe('rowing');
    expect(exerciseIcon('Glúteo')).toBe('directions_walk');
    expect(exerciseIcon(null)).toBe('fitness_center');
  });
});
