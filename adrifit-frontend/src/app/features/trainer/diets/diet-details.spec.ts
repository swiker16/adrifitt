import { wholePercents } from './diet-details';

/** Energy split of the diet detail: whole percentages that always add up to 100. */
describe('wholePercents', () => {
  it('rounds by the largest remainder', () => {
    // 146 g P, 171 g HC, 57 g G → 584, 684 and 513 kcal of 1781.
    const total = 584 + 684 + 513;
    expect(wholePercents([584, 684, 513].map((k) => (k / total) * 100))).toEqual([33, 38, 29]);
    expect(wholePercents([100 / 3, 100 / 3, 100 / 3])).toEqual([34, 33, 33]);
  });

  it('keeps exact values and zeros', () => {
    expect(wholePercents([50, 30, 20])).toEqual([50, 30, 20]);
    expect(wholePercents([0, 100, 0])).toEqual([0, 100, 0]);
  });

  it('always adds up to 100', () => {
    for (const [p, c, f] of [[12.4, 50.3, 37.3], [99.5, 0.25, 0.25], [1, 1, 98]]) {
      expect(wholePercents([p, c, f]).reduce((a, b) => a + b, 0)).toBe(100);
    }
  });
});
