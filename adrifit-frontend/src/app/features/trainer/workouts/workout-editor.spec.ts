import { savedAgo } from '../../../shared/utils/drafts';
import { CatalogItem, fold, matchesCatalog } from './exercise-catalog';
import { listNames, volumeTone } from './muscle-volume';

describe('routine editor helpers', () => {
  it('finds catalogue exercises by name or muscle, without accents or case', () => {
    const curl: CatalogItem = { key: 'curl martillo', name: 'Curl martillo', muscleGroup: 'Bíceps', uses: 2 };
    expect(fold(' Bíceps ')).toBe('biceps');
    expect(matchesCatalog(curl, '')).toBeTrue();
    expect(matchesCatalog(curl, 'biceps')).toBeTrue();
    expect(matchesCatalog(curl, 'MARTILLO curl')).toBeTrue();
    expect(matchesCatalog(curl, 'curl femoral')).toBeFalse();
    expect(matchesCatalog({ ...curl, muscleGroup: null }, 'bíceps')).toBeFalse();
  });

  it('colours the weekly series: 10 or more, under 10, under 8', () => {
    expect([20, 10, 9, 8, 7, 0].map(volumeTone)).toEqual(['ok', 'ok', 'low', 'low', 'bad', 'bad']);
    expect(listNames([])).toBe('');
    expect(listNames(['Bíceps'])).toBe('Bíceps');
    expect(listNames(['Bíceps', 'Tríceps', 'Gemelo'])).toBe('Bíceps, Tríceps y Gemelo');
  });

  it('says how long ago the draft was saved', () => {
    const now = Date.UTC(2026, 9, 9, 10, 0, 0);
    expect(savedAgo(now - 1000, now)).toBe('ahora mismo');
    expect(savedAgo(now - 4000, now)).toBe('hace 4 s');
    expect(savedAgo(now - 3 * 60000, now)).toBe('hace 3 min');
    expect(savedAgo(now + 5000, now)).toBe('ahora mismo');
  });
});
