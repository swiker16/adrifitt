import { formatIban, ibanState, normalizeIban } from './iban';

describe('iban', () => {
  it('normalizes and formats in groups of four', () => {
    expect(normalizeIban(' es07-0182 3456 ')).toBe('ES0701823456');
    expect(formatIban('es0701823456789012344471')).toBe('ES07 0182 3456 7890 1234 4471');
  });

  it('accepts valid IBANs (mod 97), with or without spaces', () => {
    expect(ibanState('ES07 0182 3456 7890 1234 4471')).toBe('valid');
    expect(ibanState('ES9121000418450200051332')).toBe('valid');
    expect(ibanState('DE89370400440532013000')).toBe('valid');
  });

  it('tells incomplete Spanish IBANs from wrong ones', () => {
    expect(ibanState('')).toBe('empty');
    expect(ibanState('ES07 0182')).toBe('incomplete');
    expect(ibanState('ES07 0182 3456 7890 1234 4472')).toBe('invalid');
    expect(ibanState('ES07 0182 3456 7890 1234 4471 00')).toBe('invalid');
    expect(ibanState('ES07 ABCD')).toBe('invalid');
    expect(ibanState('ES07_0182')).toBe('invalid');
  });
});
