import { parseDecimal } from './decimal-input';

/** Numbers of the diet editor, written the Spanish way (comma) or with a dot. */
describe('parseDecimal', () => {
  it('reads commas and dots as decimals', () => {
    expect(parseDecimal('8,1')).toBe(8.1);
    expect(parseDecimal('8.1')).toBe(8.1);
    expect(parseDecimal('0,5')).toBe(0.5);
    expect(parseDecimal('250')).toBe(250);
  });

  it('reads a dot every three digits as thousands', () => {
    expect(parseDecimal('1.950')).toBe(1950);
    expect(parseDecimal('20.000')).toBe(20000);
    expect(parseDecimal('1.234,5')).toBe(1234.5);
  });

  it('keeps what is still being written', () => {
    expect(parseDecimal('8,')).toBe(8);
    expect(parseDecimal('8.')).toBe(8);
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal('  ')).toBeNull();
    expect(parseDecimal(',')).toBeNull();
  });
});
