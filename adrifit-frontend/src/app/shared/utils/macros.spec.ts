import { calculateMacros, isCountedUnit, per100From, quantityText, toGrams, unitGramsFromPackage } from './macros';

describe('macros utils', () => {
  const salmon = { kcal: 216, protein: 18.7, carbs: 0, fat: 15.6 };

  it('converts counted units only with the weight of one unit', () => {
    expect(toGrams(2, 'ud')).toBeNull();
    expect(toGrams(2, 'ud', 125)).toBe(250);
    expect(toGrams(3, 'Rebanadas', 30)).toBe(90);
    expect(toGrams(2, 'lonchas', 20)).toBeNull();
    expect(toGrams(1.5, 'kg')).toBe(1500);
  });

  it('calculates kcal and macros of "2 ud" with the unit weight', () => {
    expect(calculateMacros({ ...salmon, unitGrams: 125 }, 2, 'ud'))
      .toEqual({ calories: 540, protein: 46.8, carbs: 0, fat: 39 });
    expect(calculateMacros(salmon, 2, 'ud')).toBeNull();
  });

  it('deduces per-100 g values from a saved row in units', () => {
    const ref = per100From({ calories: 540, protein: 46.8, carbs: 0, fat: 39 }, 2, 'ud', 125)!;
    expect(ref.kcal).toBeCloseTo(216);
    expect(ref.unitGrams).toBe(125);
    expect(calculateMacros(ref, 3, 'ud')!.calories).toBe(810);
    expect(per100From({ calories: 540 }, 2, 'ud')).toBeNull();
  });

  it('recognises counted units', () => {
    expect(isCountedUnit('ud')).toBeTrue();
    expect(isCountedUnit(' Uds. ')).toBeTrue();
    expect(isCountedUnit('cápsula')).toBeTrue();
    expect(isCountedUnit('g')).toBeFalse();
    expect(isCountedUnit(null)).toBeFalse();
  });

  it('suggests the unit weight from the package size', () => {
    expect(unitGramsFromPackage('125 g')).toBe(125);
    expect(unitGramsFromPackage('4 x 125 g')).toBe(125);
    expect(unitGramsFromPackage('6 uds de 60 g')).toBe(60);
    expect(unitGramsFromPackage('1 kg')).toBeNull();
    expect(unitGramsFromPackage('500 g')).toBeNull();
    expect(unitGramsFromPackage(null)).toBeNull();
  });

  it('writes quantities with the weight of counted units', () => {
    expect(quantityText(2, 'ud', 125)).toBe('2 ud (250 g)');
    expect(quantityText(1.5, 'ud', 58)).toBe('1,5 ud (87 g)');
    expect(quantityText(50, 'g', 125)).toBe('50 g');
    expect(quantityText(2, 'ud')).toBe('2 ud');
    expect(quantityText(null, 'al gusto')).toBe('al gusto');
  });
});
