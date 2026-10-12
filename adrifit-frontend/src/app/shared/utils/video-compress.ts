import { Observable } from 'rxjs';

/**
 * Phones record technique videos at 1080p–4K and 20–40 Mbit/s (a 12 s iPhone clip is ~57 MB), which
 * takes minutes to upload on mobile data. Before uploading, the video is re-encoded in the browser
 * (WebCodecs, hardware-accelerated on phones) to H.264 MP4 at most 1920 px on its long side (1080p)
 * and ~8 Mbit/s: sharp enough to correct technique, and ~4× smaller. The frame rate is kept (60 fps
 * recordings stay at 60 fps, for slow motion review). When the browser can't do it, or it doesn't pay
 * off, the original is uploaded as before.
 */

/** Long side of the optimized video (1080p). */
export const OPTIMIZED_VIDEO_SIDE = 1920;
const VIDEO_BITRATE = 8_000_000;
/** Below this the upload is already quick: not worth re-encoding. */
const MIN_BYTES_TO_OPTIMIZE = 10 * 1024 * 1024;
/** The optimized file must save at least this share of the original, or the original is sent. */
const MIN_SAVING = 0.2;
/** No progress for this long: give up and send the original. */
const STALL_MS = 20_000;

export type VideoOptimizeEvent =
  | { type: 'progress'; progress: number }
  | { type: 'done'; file: File; optimized: boolean };

/** Files this module produced: retrying an upload doesn't optimize them again. */
const produced = new WeakSet<File>();

/** A file that is already at the upload quality (e.g. recorded in the app): it is uploaded as is. */
export function markOptimized(file: File): void {
  produced.add(file);
}

export function canOptimizeVideo(file: File): boolean {
  return file.size >= MIN_BYTES_TO_OPTIMIZE
    && !produced.has(file)
    && typeof window !== 'undefined'
    && 'VideoEncoder' in window
    && 'VideoDecoder' in window;
}

/** Width of the output for a video of this display size, or undefined to keep it (already small). */
export function targetWidth(displayWidth: number, displayHeight: number, maxSide = OPTIMIZED_VIDEO_SIDE): number | undefined {
  const longSide = Math.max(displayWidth, displayHeight);
  if (!longSide || longSide <= maxSide) return undefined;
  return Math.round(displayWidth * (maxSide / longSide));
}

/**
 * Emits progress (0–100) while optimizing, then `done` with the file to upload (the optimized one,
 * or the original if it couldn't be optimized). Never errors. Unsubscribing cancels the work.
 */
export function optimizeVideo(file: File): Observable<VideoOptimizeEvent> {
  return new Observable<VideoOptimizeEvent>((subscriber) => {
    if (!canOptimizeVideo(file)) {
      subscriber.next({ type: 'done', file, optimized: false });
      subscriber.complete();
      return;
    }
    let cancel: (() => void) | null = null;
    let stopped = false;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const armWatchdog = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => cancel?.(), STALL_MS);
    };

    const original = () => {
      if (stopped) return;
      subscriber.next({ type: 'done', file, optimized: false });
      subscriber.complete();
    };

    (async () => {
      const mb = await import('mediabunny');
      const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
      try {
        const track = await input.getPrimaryVideoTrack();
        if (!track) return original();
        const width = targetWidth(await track.getDisplayWidth(), await track.getDisplayHeight());
        const target = new mb.BufferTarget();
        const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
        const conversion = await mb.Conversion.init({
          input,
          output,
          tracks: 'primary',
          video: { codec: 'avc', width, quality: new mb.Quality({ bitrate: VIDEO_BITRATE }) },
          // Audio is copied when it fits in MP4 (AAC from phones) and re-encoded otherwise.
          showWarnings: false,
        });
        // A track that can't be decoded or encoded here would be lost: send the original instead.
        if (!conversion.isValid || conversion.discardedTracks.length > 0) return original();
        cancel = () => void conversion.cancel();
        if (stopped) return cancel();
        conversion.onProgress = (p) => {
          armWatchdog();
          if (!stopped) subscriber.next({ type: 'progress', progress: Math.min(100, Math.round(p * 100)) });
        };
        armWatchdog();
        await conversion.execute();
        clearTimeout(watchdog);
        const buffer = target.buffer;
        if (stopped || !buffer || buffer.byteLength > file.size * (1 - MIN_SAVING)) return original();
        const name = file.name.replace(/\.[^.]+$/, '') + '.mp4';
        const optimized = new File([buffer], name, { type: 'video/mp4', lastModified: file.lastModified });
        produced.add(optimized);
        subscriber.next({ type: 'done', file: optimized, optimized: true });
        subscriber.complete();
      } finally {
        clearTimeout(watchdog);
        input.dispose();
      }
    })().catch(original);

    return () => {
      stopped = true;
      clearTimeout(watchdog);
      cancel?.();
    };
  });
}
