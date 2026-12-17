import { takenKey } from './today-supplements';

describe('takenKey', () => {
  it('is per user and per local day', () => {
    expect(takenKey(7, new Date(2026, 11, 3, 23, 30))).toBe('adrifit_supps_taken_7_2026-12-03');
    expect(takenKey(7, new Date(2026, 11, 4, 0, 5))).toBe('adrifit_supps_taken_7_2026-12-04');
  });
});
