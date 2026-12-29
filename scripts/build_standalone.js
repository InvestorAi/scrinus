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
// Code-split build (audit §4.8, 2026-12-04): the app JS is NO LONGER
// inlined into app.html. The entry bundle (bundle.js) and its lazy view
// chunks (chunks/) ship as real files; app.html references the entry by
// URL. First load drops from the whole 1.3MB app to the entry + shell.

// Standalone template
const standaloneHtml = `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <!-- Google Tag Manager -->
    <script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
    new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
    j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
    'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
    })(window,document,'script','dataLayer','GTM-NC84HRMM');</script>
    <!-- End Google Tag Manager -->
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#f3f4fa" />
    <meta name="color-scheme" content="light dark" />
    <script>
      /* Light mode is the default (owner, 2026-12-14): a first visit
         with no saved choice opens light on the sign-in screen, the
         dashboard, admin and every view around the Studio. Only a
         saved dark choice opens dark. The choice is shared with the
         public site (scrinus.landing.theme), so toggling here or on
         the landing page carries across. Set before first paint so
         there is no flash of the wrong theme.
         Church Studio is the one exception: it stays flat charcoal
         exactly per the approved reference in both themes, and the
         toggle hides while the Studio is on screen. */
      (function () {
        var KEY = 'scrinus.landing.theme';
        function current() {
          try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; }
          catch (e) { return 'light'; }
        }
        function apply(t) {
          document.documentElement.setAttribute('data-theme', t);
          var m = document.querySelector('meta[name="theme-color"]');
          if (m) m.setAttribute('content', t === 'dark' ? '#0d1417' : '#f3f4fa');
          var b = document.getElementById('scrinus-theme-toggle');
          if (b) {
            b.innerHTML = (t === 'dark'
              ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M19.1 4.9l-1.7 1.7M6.6 17.4l-1.7 1.7"/></svg> Light'
              : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13.2A8.2 8.2 0 0 1 10.8 4 8.5 8.5 0 1 0 20 13.2Z"/></svg> Dark');
            b.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
            b.title = t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
          }
        }
        apply(current());
        function studioActive() {
          return !!document.querySelector('.scrinus-desktop-root.is-studio-mode, .scrinus-studio-workspace');
        }
        function ensureToggle() {
          var b = document.getElementById('scrinus-theme-toggle');
          if (!b) {
            b = document.createElement('button');
            b.id = 'scrinus-theme-toggle';
            b.type = 'button';
            b.addEventListener('click', function () {
              var next = current() === 'dark' ? 'light' : 'dark';
              try { localStorage.setItem(KEY, next); } catch (e) { /* private mode — theme just won't persist */ }
              apply(next);
            });
            document.body.appendChild(b);
            apply(current());
          }
          b.style.display = studioActive() ? 'none' : '';
        }
        document.addEventListener('DOMContentLoaded', function () {
          ensureToggle();
          new MutationObserver(ensureToggle).observe(document.body, { childList: true, subtree: true });
        });
      })();
    </script>
    <meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate" />
    <meta http-equiv="Pragma" content="no-cache" />
    <meta http-equiv="Expires" content="0" />
    <title>SCRINUS — AI Church Presentation & Ministry OS</title>
    <link rel="icon" type="image/png" href="/assets/scrinus-app-icon.png" />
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
    <!-- Google Tag Manager (noscript) -->
    <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-NC84HRMM"
    height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
    <!-- End Google Tag Manager (noscript) -->
    <div id="app">
      <div class="scrinus-boot">
        <img class="scrinus-boot-logo scrinus-boot-logo-dark" src="/assets/scrinus-lockup-white.png" alt="SCRINUS logo" />
        <img class="scrinus-boot-logo scrinus-boot-logo-light" src="/assets/scrinus-lockup-transparent.png" alt="SCRINUS logo" />
        <p>Initializing Ministry Presentation Engine...</p>
      </div>
    </div>
    <script type="module" src="/bundle.js"></script>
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

// Legal pages (privacy / terms / cookies): static documents in web/, copied
// to the root and dist/ alongside the landing page, so the footer links
// resolve the same way on every host.
const legalPages = ['privacy.html', 'terms.html', 'cookies.html'];
for (const page of legalPages) {
  const srcPath = path.join(rootDir, 'web', page);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`web/${page} is missing — the site footer links to it.`);
  }
  const html = fs.readFileSync(srcPath, 'utf8');
  fs.writeFileSync(path.join(rootDir, page), html, 'utf8');
  fs.writeFileSync(path.join(distDir, page), html, 'utf8');
}

// ScrinusMeet front door (web/meet.html): the standalone meeting page —
// start or join a meeting without opening the Presenter. Copied to the
// root and dist/ like the legal pages; the public site also routes /meet
// to it (see vercel.json), and the broadcast server serves it at /meet.
const meetPath = path.join(rootDir, 'web', 'meet.html');
if (!fs.existsSync(meetPath)) {
  throw new Error('web/meet.html is missing — the landing page links to the Meet door.');
}
const meetHtml = fs.readFileSync(meetPath, 'utf8');
fs.writeFileSync(path.join(rootDir, 'meet.html'), meetHtml, 'utf8');
fs.writeFileSync(path.join(distDir, 'meet.html'), meetHtml, 'utf8');

// Developer documentation (web/developers.html): the public developer
// API page, copied to the root and dist/ like the legal pages; the
// public site also routes /developers to it (see vercel.json), and the
// broadcast server serves it at /developers from web/.
const developersPath = path.join(rootDir, 'web', 'developers.html');
if (!fs.existsSync(developersPath)) {
  throw new Error('web/developers.html is missing — the developer API docs page.');
}
const developersHtml = fs.readFileSync(developersPath, 'utf8');
fs.writeFileSync(path.join(rootDir, 'developers.html'), developersHtml, 'utf8');
fs.writeFileSync(path.join(distDir, 'developers.html'), developersHtml, 'utf8');

// Public site files at the root (robots, sitemap and the plain site
// description): mirror them into dist/ so every host serves the same set.
// RFC 9116 security contact: mirror .well-known/security.txt into dist/.
const wellKnownSrc = path.join(rootDir, '.well-known', 'security.txt');
if (fs.existsSync(wellKnownSrc)) {
  fs.mkdirSync(path.join(distDir, '.well-known'), { recursive: true });
  fs.copyFileSync(wellKnownSrc, path.join(distDir, '.well-known', 'security.txt'));
}

for (const file of ['robots.txt', 'sitemap.xml', 'llms.txt']) {
  const srcPath = path.join(rootDir, file);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(distDir, file));
  }
}

// Copy bundle.js and styles.css to dist/
fs.copyFileSync(bundlePath, path.join(distDir, 'bundle.js'));
fs.copyFileSync(cssPath, path.join(distDir, 'styles.css'));

// Mirror the code-split chunks into dist/chunks/ (fresh copy — hashed
// filenames change per build, so clear the old set first).
const chunksDir = path.join(rootDir, 'chunks');
const distChunksDir = path.join(distDir, 'chunks');
let chunkCount = 0;
let chunkBytes = 0;
if (fs.existsSync(chunksDir)) {
  fs.rmSync(distChunksDir, { recursive: true, force: true });
  fs.cpSync(chunksDir, distChunksDir, { recursive: true });
  for (const f of fs.readdirSync(chunksDir)) {
    chunkCount++;
    chunkBytes += fs.statSync(path.join(chunksDir, f)).size;
  }
}

// Copy the brand assets (logo PNGs) into dist/assets/ — the pages reference
// them at /assets/*, and hosts serving dist/ need them there just as hosts
// serving the repo root find them in ./assets/.
const assetsDir = path.join(rootDir, 'assets');
if (fs.existsSync(assetsDir)) {
  fs.cpSync(assetsDir, path.join(distDir, 'assets'), { recursive: true });
}


// CSP hashes for the static public site (2026-12-29): the same policy
// server.js enforces with a per-response nonce, expressed with
// sha256 hashes of every inline <script>/<style> element the site
// publishes, so script-src needs no 'unsafe-inline'. Regenerated on
// every build — editing an inline boot script or style block updates
// vercel.json automatically instead of silently breaking the page.
// web/admin-shell.html, web/admin.html and web/meeting.html are
// included because the public site rewrites /admin and /meeting/*
// to the Fly server and the platform header may apply there too;
// their inline scripts are hash-stable (the meeting code rides in a
// JSON data block, not inside the script text).
const crypto = require('crypto');
function inlineHashes(html, tag) {
  const hashes = [];
  const re = new RegExp('<' + tag + '(?![^>]*\\bsrc=)[^>]*>([\\s\\S]*?)</' + tag + '>', 'gi');
  let m;
  while ((m = re.exec(html)) !== null) {
    if (tag === 'script' && /type\s*=\s*["']application\/json["']/i.test(m[0])) continue;
    hashes.push("'sha256-" + crypto.createHash('sha256').update(m[1], 'utf8').digest('base64') + "'");
  }
  return hashes;
}
const cspPages = [
  'index.html', 'app.html', 'meet.html', 'privacy.html', 'terms.html',
  'cookies.html', 'developers.html',
  path.join('web', 'admin-shell.html'), path.join('web', 'admin.html'),
  path.join('web', 'meeting.html'), path.join('web', 'phone.html'),
];
const scriptHashes = new Set();
const styleHashes = new Set();
for (const page of cspPages) {
  const html = fs.readFileSync(path.join(rootDir, page), 'utf8');
  inlineHashes(html, 'script').forEach((h) => scriptHashes.add(h));
  inlineHashes(html, 'style').forEach((h) => styleHashes.add(h));
}
const scriptSrc = ["'self'", ...scriptHashes, 'https://www.googletagmanager.com'].join(' ');
const styleSrc = ["'self'", ...styleHashes, 'https://fonts.googleapis.com'].join(' ');
const csp = [
  "default-src 'self'",
  `script-src ${scriptSrc}`,
  `script-src-elem ${scriptSrc}`,
  "script-src-attr 'none'",
  `style-src ${styleSrc}`,
  `style-src-elem ${styleSrc}`,
  "style-src-attr 'unsafe-inline'",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https: https://www.googletagmanager.com https://www.google-analytics.com",
  "media-src 'self' data: blob: https:",
  "connect-src 'self' https: wss: https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com",
  "frame-src 'self' https://www.googletagmanager.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  'upgrade-insecure-requests',
].join('; ');
const vercelPath = path.join(rootDir, 'vercel.json');
const vercel = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));
const globalHeaders = vercel.headers.find((h) => h.source === '/(.*)');
const cspHeader = globalHeaders.headers.find((h) => h.key === 'Content-Security-Policy');
cspHeader.value = csp;
if (!globalHeaders.headers.some((h) => h.key === 'Strict-Transport-Security')) {
  globalHeaders.headers.push({
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains',
  });
}
fs.writeFileSync(vercelPath, JSON.stringify(vercel) + '\n', 'utf8');
console.log(`CSP hashes written to vercel.json (${scriptHashes.size} scripts, ${styleHashes.size} styles).`);

console.log('Successfully generated the site (landing + app) at root and in dist/!');
console.log('Application (app.html) size: ' + (Buffer.byteLength(standaloneHtml, 'utf8') / 1024).toFixed(2) + ' KB');
console.log('Entry bundle (bundle.js) size: ' + (fs.statSync(bundlePath).size / 1024).toFixed(2) + ' KB');
console.log(`Lazy chunks: ${chunkCount} files, ${(chunkBytes / 1024).toFixed(2)} KB total (loaded per view, not at first paint)`);
console.log('Assets populated: index.html (landing), app.html (application), bundle.js, chunks/, styles.css');
