import { clearApiDataCaches, sessionImages } from './api-cache';

describe('clearApiDataCaches', () => {
  // Names as the Angular service worker creates them (scope "/").
  const DATA = 'ngsw:/:1:data:public-content:cache';
  const DATA_LRU = 'ngsw:/:db:1:data:public-content:lru';
  const ASSETS = 'ngsw:/:0123abcd:assets:app:cache';
  const OTHER = 'spec-other-cache';
  const ALL = [DATA, DATA_LRU, ASSETS, OTHER];

  async function put(name: string, path: string): Promise<void> {
    await (await caches.open(name)).put(new Request(path), new Response('{}'));
  }

  async function paths(name: string): Promise<string[]> {
    return (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname);
  }

  afterEach(async () => {
    await Promise.all(ALL.map((name) => caches.delete(name)));
  });

  it('empties the service worker API data caches and keeps the app files', async () => {
    await put(DATA, '/api/public/questionnaire/some-token');
    await put(DATA, '/api/plans');
    await put(DATA_LRU, '/lru');
    await put(ASSETS, '/main.js');
    await put(OTHER, '/x');

    await clearApiDataCaches();

    expect(await paths(DATA)).toEqual([]);
    expect(await paths(DATA_LRU)).toEqual([]);
    // Emptied, not deleted: the running worker keeps using the same cache.
    expect(await caches.has(DATA)).toBeTrue();
    expect(await paths(ASSETS)).toEqual(['/main.js']);
    expect(await paths(OTHER)).toEqual(['/x']);
  });

  it('does nothing without Cache Storage', async () => {
    await expectAsync(clearApiDataCaches(null)).toBeResolved();
  });
});

describe('sessionImages', () => {
  afterEach(() => sessionImages.clear());

  it('keeps photos for the session and forgets them on clear', () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    sessionImages.put('/api/photos/1/content', blob);
    expect(sessionImages.get('/api/photos/1/content')).toBe(blob);

    sessionImages.clear();
    expect(sessionImages.get('/api/photos/1/content')).toBeUndefined();
  });

  it('drops the least recently shown photos above ~30 MB', () => {
    const mb10 = () => new Blob([new Uint8Array(10 * 1024 * 1024)]);
    sessionImages.put('/a', mb10());
    sessionImages.put('/b', mb10());
    sessionImages.put('/c', mb10());
    sessionImages.get('/a'); // shown again: now the most recent
    sessionImages.put('/d', mb10());

    expect(sessionImages.get('/b')).toBeUndefined();
    expect(sessionImages.get('/a')).toBeDefined();
    expect(sessionImages.get('/c')).toBeDefined();
    expect(sessionImages.get('/d')).toBeDefined();
  });
});
