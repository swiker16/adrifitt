/**
 * Hidden viewport diagnostics for the installed app (iPhone layout problems we can't reproduce on a
 * desktop browser): tap the logo of the phone header 5 times within 3 s and a panel shows the sizes
 * the device reports. Plain DOM, no Angular, nothing is sent anywhere.
 */
export function installViewportDiagnostics(): void {
  let taps: number[] = [];
  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('.mobile-topbar .brand')) return;
    const now = Date.now();
    taps = [...taps.filter((t) => now - t < 3000), now];
    if (taps.length >= 5) {
      taps = [];
      show();
    }
  });
}

function measure(css: string, prop: 'height' | 'top' | 'bottom' | 'left' | 'right' = 'height'): string {
  const probe = document.createElement('div');
  probe.style.cssText = `position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;width:1px;${prop === 'height' ? `height:${css}` : `padding-${prop}:${css};height:0`}`;
  document.body.appendChild(probe);
  const r = probe.getBoundingClientRect();
  const value = prop === 'height' ? r.height : parseFloat(getComputedStyle(probe).getPropertyValue(`padding-${prop}`));
  probe.remove();
  return String(Math.round(value * 10) / 10);
}

function show(): void {
  document.getElementById('vp-diag')?.remove();
  const nav = navigator as Navigator & { standalone?: boolean };
  const vv = window.visualViewport;
  const bottomNav = document.querySelector('.bottom-nav')?.getBoundingClientRect();
  const host = document.querySelector('app-client-layout, app-trainer-layout')?.getBoundingClientRect();
  const rows: [string, string][] = [
    ['screen', `${screen.width} × ${screen.height}`],
    ['inner', `${innerWidth} × ${innerHeight}`],
    ['clientHeight', String(document.documentElement.clientHeight)],
    ['visualViewport', vv ? `${Math.round(vv.height)} (top ${Math.round(vv.offsetTop)})` : '-'],
    ['100vh / dvh', `${measure('100vh')} / ${measure('100dvh')}`],
    ['100svh / lvh', `${measure('100svh')} / ${measure('100lvh')}`],
    ['100%', measure('100%')],
    ['ios-band', String(document.documentElement.classList.contains('ios-band'))],
    ['--app-vh', `${getComputedStyle(document.documentElement).getPropertyValue('--app-vh').trim() || '-'} = ${measure('var(--app-vh)')}`],
    ['safe top / bottom', `${measure('env(safe-area-inset-top, 0px)', 'top')} / ${measure('env(safe-area-inset-bottom, 0px)', 'bottom')}`],
    ['layout', host ? `${Math.round(host.top)} → ${Math.round(host.bottom)}` : '-'],
    ['menú abajo', bottomNav ? `${Math.round(bottomNav.top)} → ${Math.round(bottomNav.bottom)}` : '-'],
    ['standalone', `${nav.standalone === true} / ${matchMedia('(display-mode: standalone)').matches}`],
    ['status bar', document.querySelector<HTMLMetaElement>('meta[name=apple-mobile-web-app-status-bar-style]')?.content ?? '-'],
    ['último error', (() => { try { const e = JSON.parse(localStorage.getItem('adrifit_last_error') ?? 'null'); return e ? `${e.at.slice(5, 16).replace('T', ' ')} ${e.url} — ${e.message}`.slice(0, 160) : '—'; } catch { return '—'; } })()],
    ['sistema', (nav.userAgent.match(/OS [\d_]+/)?.[0] ?? nav.userAgent.slice(0, 60)).replace(/_/g, '.')],
  ];
  const panel = document.createElement('div');
  panel.id = 'vp-diag';
  panel.style.cssText = 'position:fixed;left:12px;right:12px;top:80px;z-index:100000;background:#fff;color:#111;border-radius:14px;padding:14px 16px;font:13px/1.45 ui-monospace,Menlo,monospace;box-shadow:0 20px 50px rgba(0,0,0,.5)';
  panel.innerHTML = '<strong style="font:600 15px system-ui">Diagnóstico de pantalla</strong><br><span style="font:12px system-ui;color:#555">Haz una captura y envíasela a quien te da soporte. Toca aquí para cerrar.</span>'
    + '<table style="margin-top:8px;border-collapse:collapse;width:100%">'
    + rows.map(([k, v]) => `<tr><td style="padding:2px 8px 2px 0;color:#555">${esc(k)}</td><td style="padding:2px 0;font-weight:600">${esc(v)}</td></tr>`).join('')
    + '</table>';
  panel.addEventListener('click', () => panel.remove());
  document.body.appendChild(panel);
}

function esc(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
