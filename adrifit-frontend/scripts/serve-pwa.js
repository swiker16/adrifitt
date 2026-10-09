// Serves the production build (service worker enabled: installable PWA + push notifications)
// on http://localhost:4300 with SPA fallback and an /api proxy to the backend.
//   npm run start:pwa            (build + serve)
//   PORT=4300 API_PORT=8080      (optional env vars)
// Browsers only allow service workers on https or on localhost.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../dist/adrifit-frontend/browser');
const PORT = Number(process.env.PORT || 4300);
const API_PORT = Number(process.env.API_PORT || 8080);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain',
};

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error(`No build found in ${ROOT}. Run "npm run build" first.`);
  process.exit(1);
}

http.createServer((req, res) => {
  if (req.url.startsWith('/api')) {
    const upstream = http.request(
      { host: 'localhost', port: API_PORT, path: req.url, method: req.method, headers: req.headers },
      (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }
    );
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    // The browser left before the answer ended (e.g. the chat's event stream): close the backend side
    // too, as nginx does, so the backend sees the disconnection.
    res.on('close', () => { if (!res.writableFinished) upstream.destroy(); });
    req.pipe(upstream);
    return;
  }
  let file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(ROOT, 'index.html');
  }
  // The files that say which version is current must never be cached by the browser or a proxy;
  // the rest have a hash in their name and can be cached for ever.
  const name = path.basename(file);
  const noCache = name === 'index.html' || name.startsWith('ngsw') || name === 'safety-worker.js' || name.endsWith('.webmanifest');
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': noCache ? 'no-cache' : /\.[0-9a-f]{8,}\./i.test(name) || /-[A-Z0-9]{8}\.(js|css)$/.test(name) ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`AdriFitt PWA on http://localhost:${PORT} (API -> :${API_PORT})`));
