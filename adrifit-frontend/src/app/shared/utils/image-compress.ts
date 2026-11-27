/**
 * Phone photos are 3–10 MB (12–48 MP, sometimes HEIC on iPhone). Uploading 4–6 of them in one check-in
 * fails on mobile data or behind a proxy upload limit. Before uploading we resize them to at most
 * 1920 px and re-encode as JPEG (~300–600 KB, no visible loss), honouring the EXIF orientation.
 */

export const MAX_PHOTO_SIDE = 1920;
/**
 * Check-in photos: 1600 px is plenty to compare the body week after week, and ~40 % less to upload than
 * 1920 px (what makes the check-in slow on mobile data).
 */
export const REPORT_PHOTO_SIDE = 1600;
const JPEG_QUALITY = 0.82;
/** Originals above this are rejected before trying (nothing a phone camera produces). */
export const MAX_ORIGINAL_BYTES = 60 * 1024 * 1024;
/** Server-side limit per photo. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const SAFE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export class UnsupportedImageError extends Error {}

/**
 * Resizes and converts an image to JPEG. Small JPG/PNG/WEBP files are kept as they are, unless
 * `jpegOnly` (the server takes only JPEG or PNG): then only small JPEG and PNG files are kept.
 */
export async function compressImage(file: File, maxSide = MAX_PHOTO_SIDE, jpegOnly = false): Promise<File> {
  // Small enough already: kept as it is only below this size, scaled to the side asked.
  const keepBytes = maxSide < MAX_PHOTO_SIDE ? 500 * 1024 : 800 * 1024;
  const keepable = jpegOnly ? ['image/jpeg', 'image/png'] : SAFE_TYPES;
  if (file.size > MAX_ORIGINAL_BYTES) {
    throw new UnsupportedImageError(`"${file.name}" es demasiado grande.`);
  }
  let source: { width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void };
  try {
    source = await decode(file);
  } catch {
    // The browser can't read it (e.g. HEIC outside Safari). Keep it only if the server accepts the type.
    if (keepable.includes(file.type) && file.size <= MAX_UPLOAD_BYTES) return file;
    throw new UnsupportedImageError(
      `No se puede leer "${file.name}". Si es una foto HEIC de iPhone, elige "Más compatible" en Ajustes → Cámara → Formatos, o haz una captura de pantalla de la foto.`,
    );
  }
  try {
    const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
    // Already small and in a supported format: nothing to gain.
    if (scale === 1 && keepable.includes(file.type) && file.size <= keepBytes) return file;

    const w = Math.max(1, Math.round(source.width * scale));
    const h = Math.max(1, Math.round(source.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#fff'; // transparent PNG → white, not black, in JPEG
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    source.draw(ctx, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    canvas.width = canvas.height = 0; // release memory on phones
    if (!blob) return file;
    if (blob.size >= file.size && keepable.includes(file.type)) return file;
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg', lastModified: file.lastModified });
  } finally {
    source.close();
  }
}

/** Decodes with createImageBitmap (EXIF-aware) and falls back to an <img>. */
async function decode(file: File) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return {
        width: bmp.width,
        height: bmp.height,
        draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => ctx.drawImage(bmp, 0, 0, w, h),
        close: () => bmp.close(),
      };
    } catch {
      /* fall back to <img> (older Safari) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => ctx.drawImage(img, 0, 0, w, h),
      close: () => URL.revokeObjectURL(url),
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}
