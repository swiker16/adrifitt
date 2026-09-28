/**
 * iPhone installed app (iOS 18, measured on an iPhone 16 Pro): iOS often draws the app under the
 * status bar (safe-area top > 0) but keeps the page viewport shorter than the screen by that same
 * height (812 of 874) and paints nothing of the page below it — only the page background. That band
 * can't hold content, so when it is detected the <html> gets the class `ios-band`: the bottom menu is
 * docked to the bottom edge and the band takes the menu's colour, like a native tab bar that reaches
 * the bottom of the screen. Nothing changes anywhere else (browsers, Android, desktop, iPad split
 * view, iPhones without the band).
 */
export function watchIosBottomBand(): void {
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios = /iP(hone|od|ad)/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const standalone = nav.standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (!ios || !standalone) return;

  const root = document.documentElement;
  const safeTop = () => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;height:0;padding-top:env(safe-area-inset-top, 0px)';
    root.appendChild(probe);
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
    // Drawn under the status bar, full-width window (not iPad split view), status-bar-sized band (not the keyboard).
    root.classList.toggle('ios-band', safeTop() > 0 && Math.abs(innerWidth - screenW) <= 1 && band > 0 && band <= 80);
  };
  update();
  addEventListener('resize', update);
  addEventListener('orientationchange', () => setTimeout(update, 300));
}
