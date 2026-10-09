import { WORKOUT_FILTERS, DIET_FILTERS, dietVisual, editedAgo, matchesSearch, passesFilter, workoutVisual } from './library';

describe('library helpers', () => {
  const filter = (key: string, list = WORKOUT_FILTERS) => list.find((f) => f.key === key)!;

  it('colours each routine by the words of its objective and name', () => {
    expect(workoutVisual('Hipertrofia Torso / Pierna', 'Hipertrofia').icon).toBe('fitness_center');
    expect(workoutVisual('Fuerza 5×5', 'Fuerza').tone).toBe('info');
    expect(workoutVisual('Full body pérdida de grasa', 'Pérdida de grasa').tone).toBe('success');
    expect(workoutVisual('Glúteo y pierna', 'Hipertrofia').icon).toBe('sports_gymnastics');
    expect(workoutVisual('Casa con mancuernas', 'Sin gimnasio').icon).toBe('home');
    expect(workoutVisual('Híbrida fuerza + running', 'Rendimiento').icon).toBe('directions_run');
    expect(workoutVisual('Torso / Pierna', null)).toEqual({ icon: 'fitness_center', tone: 'brand' });
    expect(dietVisual('Volumen 2.800 kcal', 'Ganar masa muscular').icon).toBe('trending_up');
    expect(dietVisual('Mi dieta', null)).toEqual({ icon: 'restaurant', tone: 'warning' });
  });

  it('filters by keywords (accents and case ignored) and by level', () => {
    expect(passesFilter(filter('all'), 'Lo que sea', null)).toBeTrue();
    expect(passesFilter(filter('fat-loss'), 'Full body', 'PÉRDIDA DE GRASA')).toBeTrue();
    expect(passesFilter(filter('strength'), 'Híbrida fuerza + running', 'Rendimiento')).toBeTrue();
    expect(passesFilter(filter('hypertrophy'), 'Fuerza 5×5', 'Fuerza')).toBeFalse();
    // Level first; words only for routines without level.
    expect(passesFilter(filter('beginner'), 'Casa', null, 'BEGINNER')).toBeTrue();
    expect(passesFilter(filter('beginner'), 'Rutina principiante', null, 'ADVANCED')).toBeFalse();
    expect(passesFilter(filter('beginner'), 'Rutina principiante', null, null)).toBeTrue();
    expect(passesFilter(filter('gain', DIET_FILTERS), 'Volumen', null)).toBeTrue();
  });

  it('searches every word in the name or objective', () => {
    expect(matchesSearch('', 'Fuerza 5×5')).toBeTrue();
    expect(matchesSearch('gluteo pierna', 'Glúteo y pierna', 'Hipertrofia')).toBeTrue();
    expect(matchesSearch('hipertrofia casa', 'Glúteo y pierna', 'Hipertrofia')).toBeFalse();
  });

  it('says when it was last edited', () => {
    const now = new Date(2026, 9, 9, 10, 0);
    const ago = (days: number) => new Date(2026, 9, 9 - days, 23, 30).toISOString();
    expect(editedAgo(ago(0), now)).toBe('Editada hoy');
    expect(editedAgo(ago(1), now)).toBe('Editada ayer');
    expect(editedAgo(ago(3), now)).toBe('Editada hace 3 días');
    expect(editedAgo(ago(7), now)).toBe('Editada hace 1 semana');
    expect(editedAgo(ago(15), now)).toBe('Editada hace 2 semanas');
    expect(editedAgo(ago(31), now)).toBe('Editada hace 1 mes');
    expect(editedAgo(ago(400), now)).toBe('Editada hace 1 año');
    expect(editedAgo(null, now)).toBe('');
  });
});
