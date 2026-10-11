import { firstValueFrom, toArray } from 'rxjs';
import { OPTIMIZED_VIDEO_SIDE, canOptimizeVideo, optimizeVideo, targetWidth } from './video-compress';

describe('video-compress', () => {
  it('scales the long side down to 1920 px (1080p), keeping the aspect ratio', () => {
    expect(targetWidth(3840, 2160)).toBe(OPTIMIZED_VIDEO_SIDE);
    expect(targetWidth(2160, 3840)).toBe(1080); // portrait 4K iPhone video
  });

  it('keeps videos that are already 1080p or smaller', () => {
    expect(targetWidth(1080, 1920)).toBeUndefined();
    expect(targetWidth(1280, 720)).toBeUndefined();
    expect(targetWidth(640, 480)).toBeUndefined();
    expect(targetWidth(0, 0)).toBeUndefined();
  });

  it('does not touch small files: they are sent as they are', async () => {
    const file = new File([new Uint8Array(1024)], 'clip.mp4', { type: 'video/mp4' });
    expect(canOptimizeVideo(file)).toBeFalse();
    const events = await firstValueFrom(optimizeVideo(file).pipe(toArray()));
    expect(events).toEqual([{ type: 'done', file, optimized: false }]);
  });

  it('falls back to the original when the file cannot be read as a video', async () => {
    const file = new File([new Uint8Array(11 * 1024 * 1024)], 'broken.mp4', { type: 'video/mp4' });
    const events = await firstValueFrom(optimizeVideo(file).pipe(toArray()));
    expect(events[events.length - 1]).toEqual({ type: 'done', file, optimized: false });
  });
});
