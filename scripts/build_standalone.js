const fs = require('fs');
const path = require('path');

const rootDir = path.join(__dirname, '..');
const cssPath = path.join(rootDir, 'styles.css');
const bundlePath = path.join(rootDir, 'bundle.js');
const indexPath = path.join(rootDir, 'index.html');
const distDir = path.join(rootDir, 'dist');
const landingPath = path.join(rootDir, 'web', 'landing.html');

// src/styles.css is the single source of truth for styles (2026-12-03):
// sync it to the root copy the standalone template embeds, so editing the
// source file is enough — the same fix the bundle pipeline got with esbuild.
const srcCssPath = path.join(rootDir, 'src', 'styles.css');
if (fs.existsSync(srcCssPath)) {
  fs.copyFileSync(srcCssPath, cssPath);
}

const css = fs.readFileSync(cssPath, 'utf8');
const bundle = fs.readFileSync(bundlePath, 'utf8');

// Standalone template
const standaloneHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0d1417" />
    <meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate" />
    <meta http-equiv="Pragma" content="no-cache" />
    <meta http-equiv="Expires" content="0" />
    <title>SCRINUS — AI Church Presentation & Ministry OS</title>
    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20240%20240%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22tile%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%22%20stop-color%3D%22%237C3AED%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%234C1D95%22%2F%3E%3C%2FlinearGradient%3E%3ClinearGradient%20id%3D%22gold%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%22%20stop-color%3D%22%23FDE68A%22%2F%3E%3Cstop%20offset%3D%220.55%22%20stop-color%3D%22%23F5C451%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23D97706%22%2F%3E%3C%2FlinearGradient%3E%3C%2Fdefs%3E%3Crect%20x%3D%2216%22%20y%3D%2216%22%20width%3D%22208%22%20height%3D%22208%22%20rx%3D%2252%22%20fill%3D%22url%28%23tile%29%22%2F%3E%3Cpath%20d%3D%22M%20152%2082%20C%20128%2058%2C%2082%2066%2C%2083%2099%20C%2084%20127%2C%20157%20119%2C%20156%20147%20C%20155%20179%2C%20110%20188%2C%2088%20160%22%20fill%3D%22none%22%20stroke%3D%22url%28%23gold%29%22%20stroke-width%3D%2221%22%20stroke-linecap%3D%22round%22%2F%3E%3Ccircle%20cx%3D%22160%22%20cy%3D%2276%22%20r%3D%2213.5%22%20fill%3D%22none%22%20stroke%3D%22url%28%23gold%29%22%20stroke-width%3D%2210%22%2F%3E%3Ccircle%20cx%3D%2280%22%20cy%3D%22166%22%20r%3D%2213.5%22%20fill%3D%22none%22%20stroke%3D%22url%28%23gold%29%22%20stroke-width%3D%2210%22%2F%3E%3C%2Fsvg%3E" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
    <style>
${css}
    </style>
    <script>
      // Global error listener to display diagnostic notices instead of blank screen
      window.addEventListener('error', function(e) {
        // Ignore third-party scripts, browser extensions, or toolbar scripts
        if (e.filename && (e.filename.includes('extension') || e.filename.includes('share-modal') || !e.filename.includes(window.location.host))) {
          return;
        }
        console.error('[SCRINUS ERROR]', e.error || e.message);
        const errDiv = document.createElement('div');
        errDiv.id = 'scrinus-fatal-error';
        errDiv.style.cssText = 'position:fixed;bottom:20px;right:20px;max-width:440px;padding:16px 20px;background:#1a252c;border:1px solid #df654e;border-radius:10px;color:#fff;z-index:999999;font-family:sans-serif;font-size:13px;box-shadow:0 10px 30px rgba(0,0,0,0.6);';
        errDiv.innerHTML = '<strong style="color:#df654e;display:block;margin-bottom:6px;">SCRINUS Runtime Notice</strong><span>' + (e.message || 'Operation recovered safely.') + '</span>';
        if (document.body) {
          document.body.appendChild(errDiv);
        } else {
          window.addEventListener('DOMContentLoaded', function() {
            document.body.appendChild(errDiv);
          });
        }
        setTimeout(function() { if (errDiv.parentNode) errDiv.remove(); }, 8000);
      });
      window.addEventListener('unhandledrejection', function(e) {
        console.warn('[SCRINUS UNHANDLED REJECTION]', e.reason);
      });
    </script>
  </head>
  <body>
    <div id="app">
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;background:#080710;color:#f1f0fb;font-family:'Plus Jakarta Sans',system-ui,sans-serif;">
        <svg class="logo-mark" style="filter:drop-shadow(0 0 18px rgba(139,92,246,0.55));margin-bottom:16px;" width="56" height="56" viewBox="0 0 240 240" role="img" aria-label="SCRINUS logo" focusable="false"><defs><linearGradient id="lg-splash-tile" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7C3AED"/><stop offset="1" stop-color="#4C1D95"/></linearGradient><linearGradient id="lg-splash-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FDE68A"/><stop offset="0.55" stop-color="#F5C451"/><stop offset="1" stop-color="#D97706"/></linearGradient></defs><rect x="16" y="16" width="208" height="208" rx="52" fill="url(#lg-splash-tile)"/><path d="M 152 82 C 128 58, 82 66, 83 99 C 84 127, 157 119, 156 147 C 155 179, 110 188, 88 160" fill="none" stroke="url(#lg-splash-gold)" stroke-width="21" stroke-linecap="round"/><circle cx="160" cy="76" r="13.5" fill="none" stroke="url(#lg-splash-gold)" stroke-width="10"/><circle cx="80" cy="166" r="13.5" fill="none" stroke="url(#lg-splash-gold)" stroke-width="10"/></svg>
        <h2 style="margin:0 0 8px;font-size:20px;font-weight:700;letter-spacing:0.5px;">SCRINUS CHURCH OS</h2>
        <p style="margin:0;color:#9490b8;font-size:13px;">Initializing Ministry Presentation Engine...</p>
      </div>
    </div>
    <script type="module">
${bundle}
    </script>
  </body>
</html>
`;

// Site structure (2026-12-03): the public site gets a real front door.
//   index.html  -> the SCRINUS landing page (web/landing.html)
//   app.html    -> the standalone application (linked as /app on the site)
// Both are written at the repo root AND mirrored into dist/, because the
// production host serves the repository root (its project settings override
// the outputDirectory in vercel.json — verified live 2026-12-03, when only
// root files were reachable). The local broadcast server maps / to app.html,
// so on the church LAN the app is still the front door, not the marketing
// page. dist/ stays a faithful mirror for any host that does use it.
if (!fs.existsSync(landingPath)) {
  throw new Error('web/landing.html is missing — the public site needs its landing page.');
}
const landingHtml = fs.readFileSync(landingPath, 'utf8');
const appPath = path.join(rootDir, 'app.html');
fs.writeFileSync(indexPath, landingHtml, 'utf8');
fs.writeFileSync(appPath, standaloneHtml, 'utf8');

// Ensure dist directory exists
if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}
fs.writeFileSync(path.join(distDir, 'index.html'), landingHtml, 'utf8');
fs.writeFileSync(path.join(distDir, 'app.html'), standaloneHtml, 'utf8');

// Copy bundle.js and styles.css to dist/
fs.copyFileSync(bundlePath, path.join(distDir, 'bundle.js'));
fs.copyFileSync(cssPath, path.join(distDir, 'styles.css'));

console.log('Successfully generated the site (landing + app) at root and in dist/!');
console.log('Application (app.html) size: ' + (Buffer.byteLength(standaloneHtml, 'utf8') / 1024).toFixed(2) + ' KB');
console.log('Assets populated: index.html (landing), app.html (application), bundle.js, styles.css');
