import { pickMimeType } from './video-recorder';

describe('video-recorder', () => {
  it('prefers MP4 (plays on iPhone and everywhere else)', () => {
    expect(pickMimeType(() => true)).toBe('video/mp4;codecs=avc1.640028,mp4a.40.2');
    expect(pickMimeType((t) => t === 'video/mp4')).toBe('video/mp4');
  });

  it('falls back to WebM, or to the browser default when nothing listed is supported', () => {
    expect(pickMimeType((t) => t.startsWith('video/webm'))).toBe('video/webm;codecs=vp9,opus');
    expect(pickMimeType(() => false)).toBeNull();
  });
});
