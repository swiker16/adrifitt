import { healthChoice, healthDetail } from './questionnaire-page';

describe('health questions (Sí / No)', () => {
  it('reads the choice from the answer', () => {
    expect(healthChoice('')).toBeNull();
    expect(healthChoice(undefined)).toBeNull();
    expect(healthChoice('No')).toBe('NO');
    expect(healthChoice('Sí: ')).toBe('SI');
    expect(healthChoice('Sí: asma')).toBe('SI');
  });

  it('keeps only what comes after the yes', () => {
    expect(healthDetail('Sí: rotura de menisco')).toBe('rotura de menisco');
    expect(healthDetail('Sí: ')).toBe('');
    expect(healthDetail('No')).toBe('');
    expect(healthDetail('si, rodilla')).toBe('rodilla');
    expect(healthDetail('Lumbalgia crónica')).toBe('Lumbalgia crónica');
  });
});
