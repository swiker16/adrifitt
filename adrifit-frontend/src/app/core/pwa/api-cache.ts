/**
 * What the app keeps of the API during a session, and how logging out forgets it (see
 * AuthService.clearSession):
 * - API answers kept by the service worker (data groups of ngsw-config.json) live in Cache Storage
 *   under names like "ngsw:/:1:data:public-content:cache" (and its ":lru"/":age" tables). They are
 *   emptied entry by entry rather than deleted: the running worker keeps its caches open, and a
 *   deleted cache it still holds would go on answering until the worker restarts.
 * - Photos (progress and questionnaire) come with "no-store", so the browser's HTTP cache doesn't keep
 *   them; `sessionImages` keeps the ones already seen in memory so going back to a page doesn't
 *   download them again.
 */
export async function clearApiDataCaches(storage: CacheStorage | null = typeof caches === 'undefined' ? null : caches): Promise<void> {
  if (!storage) return; // no Cache Storage (old browser, http on another host)
  try {
    const names = (await storage.keys()).filter((name) => name.startsWith('ngsw:') && name.includes(':data:'));
    await Promise.all(
      names.map(async (name) => {
        const cache = await storage.open(name);
        const requests = await cache.keys();
        await Promise.all(requests.map((request) => cache.delete(request)));
      })
    );
  } catch {
    // Storage blocked (private mode, quota): nothing to clear.
  }
}

/** Up to ~30 MB of photos in memory, the least recently shown go first. */
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const images = new Map<string, Blob>();

export const sessionImages = {
  /** The photo at this API path if it was already downloaded in this session (it never changes). */
  get(path: string): Blob | undefined {
    const blob = images.get(path);
    if (blob) {
      images.delete(path);
      images.set(path, blob);
    }
    return blob;
  },

  put(path: string, blob: Blob): void {
    images.delete(path);
    images.set(path, blob);
    let total = 0;
    images.forEach((b) => (total += b.size));
    for (const [key, b] of images) {
      if (total <= MAX_IMAGE_BYTES || key === path) break;
      images.delete(key);
      total -= b.size;
    }
  },

  clear(): void {
    images.clear();
  },
};
