import { DEFAULT_REST_SECONDS, clockText, exerciseIcon, fmtKg, restSecondsOf } from './workout-log.utils';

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

  it('rests the time of the block just done, else the exercise, else 90 s', () => {
    expect(restSecondsOf({ type: 'REST_PAUSE', restSeconds: 120 }, 90)).toBe(120);
    expect(restSecondsOf({ type: 'NORMAL', restSeconds: 0 }, 90)).toBe(0);
    expect(restSecondsOf({ type: 'MYO_REPS' }, 75)).toBe(75);
    expect(restSecondsOf(null, 60)).toBe(60);
    expect(restSecondsOf(null, null)).toBe(DEFAULT_REST_SECONDS);
  });

  it('picks the tile icon by muscle group', () => {
    expect(exerciseIcon('Espalda')).toBe('rowing');
    expect(exerciseIcon('Glúteo')).toBe('directions_walk');
    expect(exerciseIcon(null)).toBe('fitness_center');
  });
});
