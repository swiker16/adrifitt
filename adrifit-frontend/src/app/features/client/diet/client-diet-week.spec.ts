import { shortDayName } from './client-diet';

describe('shortDayName', () => {
  it('drops "Días de" and shortens long words', () => {
    expect(shortDayName('Días de entrenamiento')).toBe('Entreno');
    expect(shortDayName('Días de descanso')).toBe('Descanso');
    expect(shortDayName('Dia de carga')).toBe('Carga');
  });

  it('keeps other names as they are', () => {
    expect(shortDayName('Alto en carbos')).toBe('Alto en carbos');
    expect(shortDayName('Día 2')).toBe('Día 2');
  });
});
