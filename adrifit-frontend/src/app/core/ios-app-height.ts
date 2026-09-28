/**
 * iPhone installed app (home screen), when iOS draws the app UNDER the status bar (safe-area top > 0):
 * the page viewport is shorter than the screen by the status-bar height (e.g. 812 of 874 on an
 * iPhone 16 Pro) but starts at the top of the screen, so everything sized to the viewport leaves an
 * empty band at the bottom. When iOS places the app BELOW the status bar (safe-area top 0) the same
 * 812 fit exactly and nothing must change — the device can be in either mode.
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
  const safeTop = () => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;height:0;padding-top:env(safe-area-inset-top, 0px)';
    document.documentElement.appendChild(probe);
    const value = parseFloat(getComputedStyle(probe).paddingTop) || 0;
    probe.remove();
    return value;
  };
  const update = () => {
    // screen.width/height don't swap with the orientation on iOS.
    const landscape = innerWidth > innerHeight;
    const screenW = landscape ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    const screenH = landscape ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
    const band = screenH - innerHeight;
    // Drawn under the status bar, full-width window (not iPad split view) and a status-bar-sized band
    // (not the keyboard).
    if (safeTop() > 0 && Math.abs(innerWidth - screenW) <= 1 && band > 0 && band <= 80) {
      root.style.setProperty('--app-vh', `${screenH}px`);
    } else {
      root.style.removeProperty('--app-vh');
    }
  };
  update();
  addEventListener('resize', update);
  addEventListener('orientationchange', () => setTimeout(update, 300));
}
