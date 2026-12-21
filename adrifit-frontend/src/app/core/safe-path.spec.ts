import { safePath } from './safe-path';

describe('safePath', () => {
  it('hides the token of the public links', () => {
    expect(safePath('/cuestionario/abc123')).toBe('/cuestionario/…');
    expect(safePath('/activar/abc123')).toBe('/activar/…');
    expect(safePath('/restablecer/abc123')).toBe('/restablecer/…');
  });

  it('keeps the other paths as they are', () => {
    expect(safePath('/client/dieta')).toBe('/client/dieta');
    expect(safePath('/trainer/clients/12')).toBe('/trainer/clients/12');
  });
});
