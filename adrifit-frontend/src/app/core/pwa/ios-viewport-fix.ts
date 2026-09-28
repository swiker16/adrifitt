/**
 * iOS installed web app (home screen): on some iOS versions the page viewport ends above the bottom
 * of the screen (by about the status-bar height), leaving an empty band under the app and making
 * bottom-anchored elements (the bottom menu) float above it. The app fills the whole screen, so the
 * missing height is `screen height - innerHeight`; it is exposed as `--app-gap` for the layouts to
 * extend over that band. Elsewhere (browsers, Android, desktop) `--app-gap` stays 0.
 */
export function fixIosStandaloneViewport(): void {
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios = /iP(hone|od|ad)/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const standalone = nav.standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (!ios || !standalone) return;

  const update = () => {
    // screen.width/height don't swap with the orientation on iOS.
    const portrait = innerHeight >= innerWidth;
    const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    const gap = Math.round(full - innerHeight);
    // Only the status-bar-sized band; never the keyboard or anything bigger.
    document.documentElement.style.setProperty('--app-gap', gap > 0 && gap <= 80 ? `${gap}px` : '0px');
  };
  update();
  addEventListener('resize', update);
  addEventListener('orientationchange', () => setTimeout(update, 300));
}
