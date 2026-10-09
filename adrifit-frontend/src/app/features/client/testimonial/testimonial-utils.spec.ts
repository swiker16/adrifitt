import {
  REVIEW_IDEAS,
  hasIdea,
  initialsOf,
  monthsSince,
  planLabel,
  ratingQuestion,
  reviewAuthor,
  toggleIdea,
} from './testimonial-utils';

describe('Mi reseña · helpers', () => {
  const now = new Date(2026, 9, 9, 10, 0);

  it('counts whole months with the trainer', () => {
    expect(monthsSince('2026-06-09T08:00:00Z', now)).toBe(4);
    expect(monthsSince('2026-06-10', now)).toBe(3);
    expect(monthsSince('2026-10-01', now)).toBe(0);
    expect(monthsSince(null, now)).toBeNull();
    expect(monthsSince('nope', now)).toBeNull();
  });

  it('asks about the time with the trainer', () => {
    expect(ratingQuestion(4)).toBe('¿Cómo valoras estos 4 meses con Adri?');
    expect(ratingQuestion(1)).toBe('¿Cómo valoras este primer mes con Adri?');
    expect(ratingQuestion(0)).toBe('¿Cómo valoras tus primeras semanas con Adri?');
    expect(ratingQuestion(null)).toBe('¿Cómo valoras tu experiencia con Adri?');
  });

  it('signs like the server and names the plan', () => {
    expect(reviewAuthor('Laura', 'martín')).toBe('Laura M.');
    expect(reviewAuthor(' Laura ', '')).toBe('Laura');
    expect(initialsOf('Laura', 'Martín')).toBe('LM');
    expect(initialsOf('Laura', null)).toBe('L');
    expect(planLabel('Premium')).toBe('Plan Premium');
    expect(planLabel('Plan Básico')).toBe('Plan Básico');
    expect(planLabel('  ')).toBeNull();
  });

  it('adds and removes the sentence of an idea', () => {
    const [results, closeness] = REVIEW_IDEAS;
    const one = toggleIdea('', results, 1000)!;
    expect(one).toBe(results.phrase);
    const two = toggleIdea(one + '  ', closeness, 1000)!;
    expect(two).toBe(`${results.phrase} ${closeness.phrase}`);
    expect(hasIdea(two, closeness)).toBeTrue();
    expect(toggleIdea(two, results, 1000)).toBe(closeness.phrase);
    expect(toggleIdea('x'.repeat(990), results, 1000)).toBeNull();
  });
});
