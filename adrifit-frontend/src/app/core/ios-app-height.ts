/**
 * iPhone installed app (home screen, status bar over the app): iOS makes the page viewport shorter
 * than the screen by the status-bar height (e.g. 812 of 874 on an iPhone 16 Pro) but draws the app
 * from the top of the screen, so everything sized to the viewport leaves an empty band at the bottom.
 * CSS units don't help (100vh changes with the status-bar setting), but an installed iPhone app always
 * fills the whole screen, so the real height is the screen's. It is set as --app-vh (px) only when the
 * band is detected; otherwise --app-vh stays 100dvh (styles.scss) — browsers, Android, desktop, iPad
 * split view, iPhones without the problem.
 */
export function fixIosAppHeight(): void {
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios = /iP(hone|od|ad)/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const standalone = nav.standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (!ios || !standalone) return;

  const root = document.documentElement;
  const update = () => {
    // screen.width/height don't swap with the orientation on iOS.
    const landscape = innerWidth > innerHeight;
    const screenW = landscape ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    const screenH = landscape ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
    const band = screenH - innerHeight;
    // Full-width app window (not iPad split view) and a status-bar-sized band (not the keyboard).
    if (Math.abs(innerWidth - screenW) <= 1 && band > 0 && band <= 80) {
      root.style.setProperty('--app-vh', `${screenH}px`);
    } else {
      root.style.removeProperty('--app-vh');
    }
  };
  update();
  addEventListener('resize', update);
  addEventListener('orientationchange', () => setTimeout(update, 300));
}
