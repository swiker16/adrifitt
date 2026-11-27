import { exerciseKey } from './exercise-key';

describe('exerciseKey', () => {
  it('ignores case, accents, punctuation and extra spaces (same as the backend)', () => {
    expect(exerciseKey('  Press   BANCA ')).toBe('press banca');
    expect(exerciseKey('Jalón al pecho')).toBe('jalon al pecho');
    expect(exerciseKey('Curl (martillo) - 1 brazo')).toBe('curl martillo 1 brazo');
    expect(exerciseKey(null)).toBe('');
  });
});
