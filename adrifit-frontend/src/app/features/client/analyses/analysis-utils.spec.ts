import { ClientAnalysis } from '../../../shared/models/analysis.model';
import { dayLabel, documentsLabel, latestReviewedId, moveItem, rowMeta, shortDay, sizeLabel } from './analysis-utils';

const analysis = (id: number, over: Partial<ClientAnalysis> = {}): ClientAnalysis => ({
  id, clientId: 1, title: 'Perfil lipídico', analysisDate: '2026-10-02', uploadedAt: '2026-10-06T09:00:00Z',
  status: 'UPLOADED', originalFileName: 'a.pdf', contentType: 'application/pdf', fileSize: 1258291,
  downloadUrl: '', viewUrl: '', ...over,
});

describe('Analíticas · labels', () => {
  const now = new Date(2026, 9, 9, 10, 0);

  it('names days and sizes like the mockup', () => {
    expect(shortDay('2026-10-02', now)).toBe('2 oct');
    expect(shortDay('2025-03-03', now)).toBe('3 mar 2025');
    expect(dayLabel('2026-10-09', now)).toBe('hoy');
    expect(dayLabel('2026-10-08', now)).toBe('ayer');
    expect(dayLabel('2026-10-06', now)).toBe('6 oct');
    expect(sizeLabel(1258291)).toBe('1,2 MB');
    expect(sizeLabel(880640)).toBe('860 KB');
    expect(sizeLabel(12 * 1024 * 1024)).toBe('12 MB');
    expect(documentsLabel(1)).toBe('1 documento');
    expect(documentsLabel(4)).toBe('4 documentos');
  });

  it('says the size of a PDF or how many photos it was made from', () => {
    expect(rowMeta(analysis(1), now)).toBe('Analítica del 2 oct · 1,2 MB');
    expect(rowMeta(analysis(2, { analysisDate: '2026-07-04', photoCount: 3 }), now)).toBe('Analítica del 4 jul · 3 fotos');
    expect(rowMeta(analysis(3, { photoCount: 1 }), now)).toBe('Analítica del 2 oct · 1 foto');
  });

  it('opens the last reviewed one', () => {
    expect(latestReviewedId([analysis(1)])).toBeNull();
    expect(latestReviewedId([
      analysis(1),
      analysis(2, { status: 'REVIEWED', reviewedAt: '2026-07-08T10:00:00Z' }),
      analysis(3, { status: 'REVIEWED', reviewedAt: '2026-06-12T10:00:00Z' }),
    ])).toBe(2);
  });

  it('moves a sheet one place', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });
});
