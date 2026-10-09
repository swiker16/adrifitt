import { passwordChecks, passwordLevel } from './password-strength';

describe('password strength', () => {
  it('needs 8 characters for the first bar', () => {
    expect(passwordLevel('')).toBe(0);
    expect(passwordLevel('abc12!')).toBe(0);
    expect(passwordLevel('abcdefgh')).toBe(1);
  });

  it('adds a bar for letters and numbers and one for a symbol or 12+ characters', () => {
    expect(passwordLevel('abcdefg1')).toBe(2);
    expect(passwordLevel('abcdefg!')).toBe(2);
    expect(passwordLevel('abcdefghijkl')).toBe(2);
    expect(passwordLevel('abcdefg1!')).toBe(3);
    expect(passwordLevel('abcdefghijk1')).toBe(3);
  });

  it('ticks each rule on its own', () => {
    expect(passwordChecks('a1')).toEqual({ length: false, mix: true, strong: false });
    expect(passwordChecks('12345678')).toEqual({ length: true, mix: false, strong: false });
    expect(passwordChecks('contraseña')).toEqual({ length: true, mix: false, strong: true });
  });
});
