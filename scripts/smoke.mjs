#!/usr/bin/env node
/**
 * SCRINUS smoke test — boots the local broadcast server and checks the routes
 * that matter, including the S1 access-policy regression probes (the server
 * must never serve .git, sources, scripts, server code or config files).
 * Zero dependencies. Usage: npm run smoke
 */
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sanitiseSvgText, sanitiseLogoDataUrl, svgTextToDataUrl } from '../src/core/svgSanitise.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8931;

function get(pathname, headers = {}, rawPath = false) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: PORT, path: pathname, headers, method: 'GET', setHost: true },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function post(pathname, body = '{}') {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: PORT, path: pathname, method: 'POST', headers: { 'Content-Type': 'application/json' }, setHost: true },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

function postH(pathname, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: PORT, path: pathname, method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, setHost: true },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

// Raw request helper for checks that need response HEADERS (CORS) or a
// non-GET/POST method (OPTIONS preflight).
function raw(method, pathname, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: PORT, path: pathname, method, headers, setHost: true },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

// Minimal SSE consumer for the meeting signaling protocol test: collects
// parsed events and lets a check wait for one matching a predicate.
function openSse(pathname) {
  const events = [];
  const waiters = [];
  let buffer = '';
  const req = http.get({ host: '127.0.0.1', port: PORT, path: pathname, setHost: true }, (res) => {
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const raw = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (raw.startsWith(':')) continue; // heartbeat comment
        let event = 'message';
        let data = '';
        for (const line of raw.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data += line.slice(5).trim();
        }
        let parsed = null;
        try { parsed = JSON.parse(data); } catch { /* keep null */ }
        const entry = { event, data: parsed };
        events.push(entry);
        for (let i = waiters.length - 1; i >= 0; i--) {
          if (waiters[i].pred(entry)) {
            const w = waiters.splice(i, 1)[0];
            w.resolve(entry);
          }
        }
      }
    });
  });
  req.on('error', () => {});
  return {
    events,
    waitFor(pred, ms = 4000) {
      const hit = events.find(pred);
      if (hit) return Promise.resolve(hit);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('sse waitFor timeout')), ms);
        waiters.push({ pred, resolve: (e) => { clearTimeout(timer); resolve(e); } });
      });
    },
    close() { req.destroy(); },
  };
}

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

// Strasend mailer unit checks (2026-12-08): the mailer module itself,
// exercised directly with a stub fetch — config resolution, the
// unconfigured no-op (Scrinus's behaviour until STRASEND_API_KEY is
// set in production), and the exact request shape Strasend expects.
{
  const { createRequire } = await import('node:module');
  const require2 = createRequire(import.meta.url);
  const mailer = require2('../server/mailer.js');
  check('mailer: unconfigured without STRASEND_API_KEY', mailer.mailerConfigured({}) === false && mailer.resolveMailerConfig({}) === null);
  check('mailer: configured with a key, defaults applied',
    mailer.mailerConfigured({ STRASEND_API_KEY: 'smoke-dummy-key' }) === true &&
    mailer.resolveMailerConfig({ STRASEND_API_KEY: 'smoke-dummy-key' }).fromEmail === 'scrinus@strasend.brandavox.com' &&
    mailer.resolveMailerConfig({ STRASEND_API_KEY: 'smoke-dummy-key' }).apiUrl === 'https://strasend.onrender.com');
  let fetchCalled = false;
  const unconfigured = await mailer.sendMail(
    { to: 'a@b.test', subject: 'Hi', text: 'body' },
    { env: {}, fetchImpl: async () => { fetchCalled = true; throw new Error('must not be called'); } },
  );
  check('mailer: unconfigured send is a no-op (not_configured, no fetch)', unconfigured.sent === false && unconfigured.reason === 'not_configured' && fetchCalled === false);
  let seen = null;
  const sent = await mailer.sendMail(
    { to: 'church@smoke.test', subject: 'Test', text: 'body' },
    {
      env: { STRASEND_API_KEY: 'smoke-dummy-key' },
      fetchImpl: async (url, init) => {
        seen = { url, init };
        return { ok: true, status: 200, json: async () => ({ id: 'msg_smoke_1' }) };
      },
    },
  );
  const sentBody = seen ? JSON.parse(seen.init.body) : {};
  check('mailer: configured send posts to Strasend /send with X-Api-Key and the platform identity',
    sent.sent === true && sent.id === 'msg_smoke_1' &&
    seen.url === 'https://strasend.onrender.com/send' &&
    seen.init.headers['X-Api-Key'] === 'smoke-dummy-key' &&
    sentBody.from === 'Scrinus <scrinus@strasend.brandavox.com>' &&
    sentBody.to === 'church@smoke.test',
    `got sent=${sent.sent}`);
  const refused = await mailer.sendMail(
    { to: 'a@b.test', subject: 'Hi', text: 'body' },
    { env: { STRASEND_API_KEY: 'smoke-dummy-key' }, fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({}) }) },
  );
  check('mailer: a Strasend refusal is reported, never thrown', refused.sent === false && refused.reason === 'provider_refused' && refused.status === 403);
}

// Developer API unit checks (2026-12-13): the pure helpers behind the
// per-church API keys — key shape, scopes, plan limits, the rate
// limiter, row sanitisers (whitelist only) and Scrinus Bible lookup
// over the bundled texts.
{
  const { createRequire } = await import('node:module');
  const require3 = createRequire(import.meta.url);
  const dev = require3('../server/developer.js');
  const minted = dev.mintDeveloperKey();
  check('developer: minted key shape, prefix and hash-only storage form',
    minted.secret.startsWith('sk_scrinus_') && dev.looksLikeDeveloperKey(minted.secret) &&
    minted.displayPrefix === minted.secret.slice(0, 17) &&
    minted.hash === dev.hashDeveloperKey(minted.secret) && !minted.hash.includes(minted.secret) &&
    !dev.looksLikeDeveloperKey('sk_scrinus_short') && !dev.looksLikeDeveloperKey(''));
  check('developer: scopes normalise (write carries read, empty means read)',
    JSON.stringify(dev.normaliseDeveloperScopes(['write'])) === '["read","write"]' &&
    JSON.stringify(dev.normaliseDeveloperScopes([])) === '["read"]' &&
    JSON.stringify(dev.normaliseDeveloperScopes(['admin', 'read'])) === '["read"]');
  check('developer: plan limits — Free 60 read-only tier, Standard 300, Pro/Founding 600',
    dev.developerRateLimit('free') === 60 && dev.developerRateLimit('standard') === 300 &&
    dev.developerRateLimit('pro') === 600 && dev.developerRateLimit('pro_founding') === 600 && dev.developerRateLimit('pro_lifetime') === 600 &&
    dev.developerPlanRank('free') < dev.DEVELOPER_WRITE_MIN_RANK &&
    dev.developerPlanRank('standard') >= dev.DEVELOPER_WRITE_MIN_RANK);
  const limiter = dev.createDeveloperRateLimiter(60000);
  const t0 = 1700000000000;
  let lastHit = null;
  for (let i = 0; i < 61; i += 1) lastHit = limiter.hit('key:smoke', 60, t0 + i);
  check('developer: rate limiter allows the limit, then refuses with Retry-After seconds',
    lastHit.allowed === false && lastHit.remaining === 0 && lastHit.retryAfterSeconds >= 1 &&
    limiter.hit('key:other', 60, t0).allowed === true &&
    limiter.hit('key:smoke', 60, t0 + 61000).allowed === true);
  const media = dev.sanitiseMediaAsset({ id: 'm1', name: 'bg.png', type: 'image', category: 'Backgrounds', size: '1.2 MB', dataUrl: 'data:image/png;base64,SECRET', blob: 'x', __syncOmitted: ['dataUrl'] });
  check('developer: media sanitiser is metadata-only (embedded payloads never leave)',
    media.name === 'bg.png' && !JSON.stringify(media).includes('SECRET') && media.dataUrl === undefined);
  const song = dev.sanitiseSong({ id: 's1', title: 'T', artist: 'A', sections: [{ id: 'x', name: 'Verse', type: 'verse', lyrics: 'la' }], devicePath: '/home/secret' });
  const songFull = dev.sanitiseSong({ id: 's1', title: 'T', sections: [{ id: 'x', name: 'Verse', type: 'verse', lyrics: 'la' }] }, { includeSections: true });
  check('developer: song sanitiser whitelists fields and gates sections to the single read',
    song.sections === undefined && song.devicePath === undefined && songFull.sections[0].lyrics === 'la');
  const ref = dev.parseBibleReference('John 3:16-18');
  const whole = dev.parseBibleReference('Psalm 23');
  const numbered = dev.parseBibleReference('1 Samuel 17:45');
  check('developer: Bible reference parser (range, whole chapter, numbered book, junk refused)',
    ref.book === 'John' && ref.chapter === 3 && ref.verseStart === 16 && ref.verseEnd === 18 &&
    whole.book === 'Psalms' && whole.verseStart === null &&
    numbered.book === '1 Samuel' && dev.parseBibleReference('John three sixteen') === null &&
    dev.parseBibleReference('Hezekiah 1:1') === null);
  const j316 = dev.lookupBible(dev.parseBibleReference('John 3:16'), 'WEB');
  const j316kjv = dev.lookupBible(dev.parseBibleReference('John 3:16'), 'KJV');
  const ps23 = dev.lookupBible(dev.parseBibleReference('Psalms 23'), 'WEB');
  check('developer: Bible lookup serves the real bundled text (WEB + KJV, whole chapter)',
    j316.verses.length === 1 && j316.verses[0].text.includes('loved the world') &&
    j316kjv.verses[0].text !== j316.verses[0].text && ps23.verses.length === 6);
  check('developer: Bible lookup never invents a verse (Psalm 114 has 8 verses)',
    dev.lookupBible(dev.parseBibleReference('Psalms 114:9'), 'WEB') === null &&
    dev.lookupBible(dev.parseBibleReference('John 99:1'), 'WEB') === null &&
    dev.normaliseBibleTranslation('NIV') === null);
  const found = dev.searchBible('loved the world', 'WEB', 5);
  check('developer: Bible search finds real verses and caps results',
    Array.isArray(found) && found.some((r) => r.reference === 'John 3:16') && found.length <= 5);
}

const server = spawn(process.execPath, ['server.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(PORT) },
  stdio: 'ignore',
});

try {
  // Wait for the server to answer
  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    try {
      const r = await get('/');
      up = r.status === 200;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  if (!up) throw new Error('server did not come up');

  const home = await get('/');
  check('GET / serves the app', home.status === 200 && home.body.includes('SCRINUS'));
  const landing = await get('/index.html');
  check('GET /index.html serves the landing page', landing.status === 200 && landing.body.includes('Go to Presenter') && landing.body.includes('Go to Meeting') && landing.body.includes('href="/meet"') && landing.body.includes('/assets/scrinus-lockup-white.png') && landing.body.includes('/assets/scrinus-app-icon.png') && !landing.body.includes('F5C451'));
  // Standalone ScrinusMeet door (owner direction, 2026-12-04): meetings
  // get their own front door at /meet — start or join without the
  // Presenter — and the landing must no longer present the console as
  // the only way to host.
  check('landing carries no console-only hosting copy and no retired join panel', !landing.body.includes('joinPanel') && !landing.body.includes('Meetings are created and run from the Presenter console'));
  const appPage = await get('/app.html');
  check('GET /app.html serves the application', appPage.status === 200 && appPage.body.includes('Initializing Ministry Presentation Engine') && appPage.body.includes('/assets/scrinus-lockup-white.png') && appPage.body.includes('/assets/scrinus-app-icon.png') && !appPage.body.includes('F5C451'));
  check('landing footer links to the legal pages and carries the Brandavox line', landing.body.includes('/privacy.html') && landing.body.includes('/terms.html') && landing.body.includes('/cookies.html') && landing.body.includes('&copy; 2026 SCRINUS — A Brandavox Ltd product.') && !landing.body.includes('media@scrinus.org') && !landing.body.includes('InvestorAi/scrinus'));
  const legalTitles = { 'privacy.html': 'Privacy Policy — SCRINUS', 'terms.html': 'Terms of Use — SCRINUS', 'cookies.html': 'Cookie & Local Storage Policy — SCRINUS' };
  for (const [page, title] of Object.entries(legalTitles)) {
    const r = await get(`/${page}`);
    check(`GET /${page} serves the legal page with the centred header`, r.status === 200 && r.body.includes(`<title>${title}</title>`) && r.body.includes('/assets/scrinus-lockup-white.png') && r.body.includes('/privacy.html') && r.body.includes('/terms.html') && r.body.includes('/cookies.html') && r.body.includes('nav-actions') && r.body.includes('translate(-50%,-50%)'), `got ${r.status}`);
  }
  const privacyPage = await get('/privacy.html');
  check('privacy page states the accounts facts and the no-sale line', privacyPage.body.includes('Last updated: 15 December 2026') && privacyPage.body.includes('We do not sell personal data.') && privacyPage.body.includes('Continue on this device only') && privacyPage.body.includes('Super Admin') && privacyPage.body.includes('godswilltechnologies49@gmail.com'));
  const termsPage = await get('/terms.html');
  check('terms page carries the roles, recording-consent and as-is terms + Nigerian governing law (owner decision, 2026-12-05)', termsPage.body.includes('Last updated: 5 December 2026') && termsPage.body.includes('consent of the people being recorded') && termsPage.body.includes('Admin (Owner)') && termsPage.body.includes('Super Admin') && termsPage.body.includes('Governing law') && termsPage.body.includes('laws of the Federal Republic of Nigeria') && termsPage.body.includes('courts of Nigeria'));
  const cookiesPage = await get('/cookies.html');
  check('cookies page states the analytics-cookies position (GTM, owner 2026-12-15)', cookiesPage.body.includes('Last updated: 15 December 2026') && cookiesPage.body.includes('Google Analytics sets cookies') && cookiesPage.body.includes('GTM-NC84HRMM'));
  const meetPage = await get('/meet.html');
  check('GET /meet.html serves the standalone ScrinusMeet door', meetPage.status === 200 && meetPage.body.includes('<title>ScrinusMeet — SCRINUS Meetings</title>') && meetPage.body.includes('Start a meeting') && meetPage.body.includes('Join a meeting') && meetPage.body.includes('/assets/scrinus-app-icon.png') && !meetPage.body.includes('F5C451'), `got ${meetPage.status}`);
  const meetDoor = await get('/meet');
  check('GET /meet serves the same ScrinusMeet door (broadcast server route)', meetDoor.status === 200 && meetDoor.body.includes('<title>ScrinusMeet — SCRINUS Meetings</title>') && meetDoor.body.includes('/api/v1/meetings/create'), `got ${meetDoor.status}`);
  // Developer API docs (2026-12-13): the public guide serves on the
  // broadcast server too, names no vendors, and carries none of the
  // banned discovery words.
  // Sell-first landing + pricing + tagging (owner, 2026-12-15/16):
  // outcome hero, one WhatsApp CHURCH door, per-church naira pricing
  // with Founding (never a public Lifetime), the four parts named
  // together, clean v8 intro, GTM-NC84HRMM exactly one container
  // (head script + noscript iframe = 2 mentions) on public pages and
  // never on Super Admin / meeting-room / phone-companion surfaces.
  check('landing sells first: Start free in Presenter + WhatsApp CHURCH door', landing.body.includes('Start free in Presenter') && landing.body.includes('https://wa.me/2349029588099?text=CHURCH') && landing.body.includes('+234 902 958 8099'));
  check('landing pricing is per church, naira first, Founding with no public Lifetime', ['Free', '₦0', '₦10,000', '₦100,000/year', '$120/year', '₦25,000', '₦250,000/year', '$300/year', 'Founding', '₦200,000', 'Extra locations of the same church are half price'].every((t) => landing.body.includes(t)) && !/lifetime/i.test(landing.body));
  check('landing names Studio, ScrinusMeet, Scrinus Bible and Scrinus AI together', landing.body.includes('Studio, ScrinusMeet, Scrinus Bible and Scrinus AI together'));
  check('landing intro is clean v8: background video + original logo only', landing.body.includes('data-logo-alone-intro="scrinus-v8"') && landing.body.includes('/assets/scrinus-intro-v8-light.mp4') && landing.body.includes('/assets/scrinus-mark-transparent.png'));
  check('GTM-NC84HRMM exactly once on public pages, retired container absent', [landing.body, meetPage.body, privacyPage.body, termsPage.body, cookiesPage.body].every((b) => (b.match(/GTM-NC84HRMM/g) || []).length === 2 && !b.includes('GTM-NZ434QBS')));
  check('Super Admin, meeting room and phone companion carry no GTM', ['web/admin.html', 'web/meeting.html', 'web/phone.html'].every((f) => !readFileSync(path.join(root, f), 'utf8').includes('GTM-')));
  const robotsTxt = await get('/robots.txt');
  check('robots.txt disallows private paths', robotsTxt.status === 200 && ['Disallow: /api/', 'Disallow: /admin', 'Disallow: /pair/', 'Disallow: /meeting/', 'Disallow: /phone.html', 'Disallow: /health'].every((t) => robotsTxt.body.includes(t)));
  const developersPage = await get('/developers');
  check('GET /developers serves the developer API guide', developersPage.status === 200 && developersPage.body.includes('<title>Developers — SCRINUS API</title>') && developersPage.body.includes('/api/v1/developer') && developersPage.body.includes('Admin &rarr; Integrations'), `got ${developersPage.status}`);
  check('developers page names no vendors and uses no banned words', ['Groq', 'Neon', 'Postgres', 'scrypt', 'WebRTC', 'SEO', 'AEO', 'GEO', 'optimisation', 'optimization'].every((s) => !developersPage.body.includes(s)));
  check('landing footer links to the developers page', landing.body.includes('href="/developers"'));
  // Without a key the developer API refuses: 401 where accounts are
  // configured, an honest 503 where they are not (this smoke server
  // runs without a database unless the environment provides one).
  const devNoKey = await get('/api/v1/developer/church');
  check('developer API refuses a request with no key (401, or 503 unconfigured)', [401, 503].includes(devNoKey.status) && (devNoKey.body.includes('api_key_required') || devNoKey.body.includes('accounts_not_configured')), `got ${devNoKey.status}`);
  check('meet door creates on the same meetings API the console uses', meetPage.body.includes('/api/v1/meetings/create') && meetPage.body.includes('scrinus.meetings.publicUrl') && meetPage.body.includes('https://scrinus-investorai.fly.dev'));
  // Owner's security rule (2026-12-04): public pages name NO vendors or
  // technologies — no stack details, no attack-surface map.
  const stackNames = ['Groq', 'OCR', 'Neon', 'Render', 'Vercel', 'Postgres', 'scrypt', 'WebRTC', 'STUN', 'TURN', 'Whisper', 'github.com'];
  check('public pages name no vendors, technologies or GitHub', [landing, privacyPage, termsPage, cookiesPage, meetPage].every((p) => stackNames.every((s) => !p.body.includes(s))));
  check('GET /bundle.js', (await get('/bundle.js')).status === 200);

  // ---- Production pass (Phases 1-7): no demo content ships, the Admin
  // area exists and is owner/admin-gated, the Phase 7 shell + Phase 5
  // palettes are in the shipped bundle. ----
  const bundleBody = (await get('/bundle.js')).body;
  // Code-split app (audit §4.8, 2026-12-04): the entry bundle is lean and
  // view code ships in /chunks/*.js, loaded on navigation. String audits
  // run against the WHOLE shipped JS — entry + every chunk, walked
  // transitively because chunks import shared chunks.
  const chunkBodies = [];
  {
    // Import specifiers in the built output: the entry references
    // "./chunks/<name>.js"; chunks reference siblings as "./<name>.js".
    const specifiers = (body) => [...body.matchAll(/(?:from\s*"|import\s*\(\s*")(?:\.\/chunks\/|\.\/)([A-Za-z0-9._-]+\.js)"/g)].map((m) => m[1]);
    const seen = new Set();
    let frontier = specifiers(bundleBody);
    while (frontier.length) {
      const next = [];
      for (const name of frontier) {
        if (seen.has(name)) continue;
        seen.add(name);
        const res = await get(`/chunks/${name}`);
        check(`GET /chunks/${name} serves a code-split chunk`, res.status === 200);
        chunkBodies.push(res.body);
        next.push(...specifiers(res.body));
      }
      frontier = next;
    }
  }
  const jsBody = bundleBody + '\n' + chunkBodies.join('\n');
  const outputsSrcStageTicker = readFileSync(new URL('../src/features/outputs/outputsView.js', import.meta.url), 'utf8');
  check('code-split: the entry bundle is lean (views ship as chunks)', bundleBody.length < 400 * 1024 && chunkBodies.length >= 5,
    `entry=${bundleBody.length}B chunks=${chunkBodies.length}`);
  const stylesBody = (await get('/styles.css')).body;
  const shipped = jsBody + appPage.body;
  // Note: 'Grace City'/'media@gracecity.org' legitimately remain in the
  // bundle as LEGACY_SEED_* migration constants (they detect the old seed
  // profile in saved state; they are never displayed). All other demo
  // strings must be gone.
  const demoStrings = [
    'Stream Sample Sermon', 'Offline Demonstration', 'Load Sample Preset',
    'HISTORICAL_SERMONS', 'PROGRAM OUTPUT STANDBY',
    'PREVIEW MONITOR STANDBY', 'faith was declared unto the congregation',
    'testimony of God continues', 'AUDITORIUM ACTIVE', 'Church Demo Preset',
  ];
  for (const bad of demoStrings) {
    check(`shipped app contains no demo trace: "${bad}"`, !shipped.includes(bad));
  }
  // 'Way Maker' + 'Walking By Faith In Difficult Seasons' additionally
  // exist ONLY as removal fingerprints inside the demo-purge migration
  // (design pass WS1, demoPurgeMigration.js) — the same legitimate class
  // as the Grace City constants: they identify old seed rows in stored
  // data so the migration can delete them, and are never displayed.
  // Guard: banned in the entry bundle, the app page, and every chunk
  // except the one carrying the purge.
  for (const bad of ['Way Maker', 'Walking By Faith In Difficult Seasons']) {
    const offenders = chunkBodies.filter((b) => b.includes(bad) && !b.includes('demoPurge'));
    const bundleOffends = bundleBody.includes(bad) && !bundleBody.includes('demoPurge');
    check(`shipped app contains no demo trace outside the purge migration: "${bad}"`,
      !bundleOffends && !appPage.body.includes(bad) && offenders.length === 0,
      offenders.length ? `${offenders.length} offending chunk(s)` : '');
  }
  check('bundle contains the church Admin area + its renamed RBAC permission/role', jsBody.includes('can_access_admin') && jsBody.includes('role_admin'));
  // Security pass 2026-12-06 (E1/E8): operator-facing exposure strings must
  // never ship — provider-named notices, relay explanations and upstream
  // error text now live only in the Admin diagnostics log.
  const exposureStrings = [
    'transcribing through the Scrinus relay', 'Groq Whisper Listening',
    'AssemblyAI Listening', 'Groq Transcription Stopped', 'Gemini Cloud Notice',
    'OCR.Space could not read', 'Text read by', 'missing_groq_key', 'missing_assemblyai_key',
    // Platform-keys migration (2026-12-06): the church app must carry no
    // provider-key UI, no bring-your-own-key copy and no diagnostics log.
    'AI Provider Keys', 'Groq API Key', 'AssemblyAI API Key',
    'your own free Groq key', 'Bring your own AI provider key',
    'Technical Diagnostics Log', 'AI Listening Needs a Key',
    // Super-Admin sweep (2026-12-06): every remaining key/integration
    // surface moved server-side — the church app ships no provider-key
    // UI, no stream-key fields, no control-key field, no relay fields
    // and no direct provider endpoints.
    'Google Gemini API Key', 'OCR.Space API Key', 'Stream Keys & NDI',
    'HTTP Control API', 'Control API Key', 'TURN Credential',
    'Paste stream key...', 'api.ocr.space', 'generativelanguage.googleapis.com',
    'llama-4-scout',
  ];
  for (const bad of exposureStrings) {
    check(`shipped app contains no exposure string: "${bad}"`, !shipped.includes(bad));
  }
  check('Admin diagnostics log ships (E1 channel)', jsBody.includes('scrinus.diagnostics.log'));
  // Admin rename (owner direction, 2026-12-04): "Super Admin" names ONE
  // seat — the platform owner. The church tier is "Admin" now, so the
  // shipped app must carry no church-level "Super Admin" label and no
  // SuperAdmin identifier at all; every surviving "Super Admin" mention
  // must sit in a platform-referring context (e.g. the gate note that
  // Premium is switched on by the Super Admin, the platform owner).
  check('bundle string audit: no SuperAdmin identifier ships (view/class renamed to Admin)', !jsBody.includes('SuperAdmin') && !appPage.body.includes('SuperAdmin'));
  check('bundle string audit: every "Super Admin" mention refers to the platform owner', (() => {
    const hits = [...jsBody.matchAll(/Super Admin/g)];
    return hits.every((m) => /platform/i.test(jsBody.slice(Math.max(0, m.index - 160), m.index + 180)));
  })());
  check('bundle contains the Phase 7 shell (slim bar + grouped nav)', jsBody.includes('slim-live-status') && jsBody.includes('PRODUCTION') && jsBody.includes('ScrinusMeet'));
  check('styles carry the Phase 5 scripture palette (navy + logo gradient)', stylesBody.includes('--scripture-gradient') && stylesBody.includes('#0a1f3d') && stylesBody.includes('#38bdf8'));
  check('styles carry the neutral console palette', stylesBody.includes('--paper: #0b0e13'));
  check('styles carry the neon form system (gate + console field families)', stylesBody.includes('--neon-gradient') && stylesBody.includes('--neon-ring') && stylesBody.includes('.account-gate-form[hidden]'));
  check('bundle calls no phantom live-store/drawer methods (blackout/clear/overlay/cut/drawer regressions)', !jsBody.includes('.setBlackout(') && !jsBody.includes('.setClear(') && !jsBody.includes('.setOverlay(') && !jsBody.includes('.sendPreviewToLive(') && !jsBody.includes('.attachDrawerEvents('));
  check('meet door carries the neon form treatment (the join box moved there)', meetPage.body.includes('glow-form-system') && meetPage.body.includes('.door-form input:focus'));

  check('GET /styles.css', (await get('/styles.css')).status === 200);
  for (const asset of ['scrinus-lockup-white.png', 'scrinus-lockup-transparent.png', 'scrinus-mark-transparent.png', 'scrinus-app-icon.png']) {
    check(`GET /assets/${asset} serves the brand asset`, (await get(`/assets/${asset}`)).status === 200);
  }
  check('app bundle ships the new logo (no Scroll S remnants)', jsBody.includes('/assets/scrinus-mark-transparent.png') && !jsBody.includes('F5C451') && !appPage.body.includes('F5C451'));
  check('app ships the platform transcription model id (server relay path)', jsBody.includes('whisper-large-v3-turbo'));
  check('platform migration: bundle carries the three platform AI endpoints and no provider-settings key',
    jsBody.includes('/api/v1/ai/transcribe') && jsBody.includes('/api/v1/ai/assemblyai/token') &&
    jsBody.includes('/ai/integrations/status') && !jsBody.includes('scrinus.transcription.provider'));
  check('platform migration: listening-path sources hold no provider-key storage or settings store', (() => {
    const files = ['features/ai/groqTranscriber.js', 'features/ai/assemblyAiTranscriber.js', 'features/ai/speechEngine.js', 'app/preflight.js', 'features/admin/adminView.js'];
    return files.every((f) => {
      const src = readFileSync(path.join(root, 'src', f), 'utf8');
      return !src.includes('scrinus.groq.apiKey') && !src.includes('scrinus.assemblyai.apiKey') && !src.includes('TranscriptionSettings');
    });
  })());
  check('app ships the Intake inbox with photo-to-text + filing destinations', jsBody.includes('Intake Inbox') && jsBody.includes('Extract Text') && jsBody.includes('Add to Announcements') && jsBody.includes('Add to Lyrics') && jsBody.includes('Add to Songs'));
  check('app ships the announcements library + footer ticker (church-entered text only)', jsBody.includes('Your Announcements') && jsBody.includes('Include in footer ticker') && jsBody.includes('activeTicker') && outputsSrcStageTicker.includes('ticker-bar') && readFileSync(new URL('../assets/output-main.css', import.meta.url), 'utf8').includes('tickerScroll'));
  check('app ships audience alerts with blank-fill preset templates', jsBody.includes('On-Screen Alert Messages') && jsBody.includes('Nursery call') && jsBody.includes('parent or guardian of {name}') && jsBody.includes('activeAlert'));
  check('app ships the Studio Phone Camera input on the shared pairing', jsBody.includes('Add Phone Camera') && jsBody.includes('Show Pairing QR') && jsBody.includes('phone-camera') && jsBody.includes('phoneCompanion'));
  check('app ships CCLI song fields + the usage report with CSV export', jsBody.includes('CCLI Number') && jsBody.includes('song_usage') && jsBody.includes('Songs Taken Live') && jsBody.includes('scrinus-song-usage.csv'));
  check('app ships the internal diagnostics ring buffer (recorded, never displayed in the app)', jsBody.includes('scrinus.diagnostics.log'));
  check('app ships the OCR client as a session-authenticated platform relay (no provider endpoints or key slots client-side)', jsBody.includes('/api/v1/ai/ocr') && !jsBody.includes('api.ocr.space') && !jsBody.includes('llama-4-scout') && !jsBody.includes('generativelanguage.googleapis.com'));

  // ---- Accounts phase (2026-12-04): the gate ships in the app, the
  // landing links to it, the platform admin console is served, and with no
  // DATABASE_URL the accounts API refuses honestly instead of failing. ----
  check('landing offers Sign in + Create a free church account (no pricing claims)', landing.body.includes('href="/app.html#account"') && landing.body.includes('Sign in') && landing.body.includes('Create a free church account'));
  check('app ships the account gate (sign in / create / device-only)', jsBody.includes('Continue on this device only') && jsBody.includes('Create free account') && jsBody.includes('scrinus.accounts.session') && jsBody.includes('Account & Team'));
  const adminPage = await get('/admin');
  // 2026-12-29: /admin is a minimal sign-in shell; the full console is
  // fetched from /api/v1/admin/console only after platform-admin sign-in,
  // so the unauthenticated page must not disclose its structure/endpoints.
  check('GET /admin serves only the minimal Super Admin sign-in shell', adminPage.status === 200 && adminPage.body.includes('<title>SCRINUS Super Admin</title>') && adminPage.body.includes('/api/v1/admin/console') && !adminPage.body.includes('/api/v1/admin/accounts') && !adminPage.body.includes('console-nav') && adminPage.body.length < 12000, `got ${adminPage.status}/${adminPage.body.length}`);
  const adminConsoleSrc = readFileSync(path.join(root, 'web/admin.html'), 'utf8');
  const adminConsoleAnon = await get('/api/v1/admin/console');
  check('admin console markup is refused without a platform-admin session', adminConsoleAnon.status !== 200 && !adminConsoleAnon.body.includes('console-nav'), `got ${adminConsoleAnon.status}`);
  check('admin console carries the neon form treatment', adminConsoleSrc.includes('glow-form-system'));
  check('admin console is rearranged behind a nav bar: Overview / Churches / Integrations / Payments sections, payments kept separate from integrations', adminConsoleSrc.includes('console-nav') && adminConsoleSrc.includes('data-section="overview"') && adminConsoleSrc.includes('data-section="churches"') && adminConsoleSrc.includes('data-section="integrations"') && adminConsoleSrc.includes('data-section="payments"') && adminConsoleSrc.includes('/api/v1/admin/meeting-relay') && adminConsoleSrc.includes('/api/v1/admin/control-access'));
  // Stream keys moved to the churches (owner reversal, 2026-12-06):
  // the Super Admin console carries NO per-church stream-key card,
  // picker or endpoint; the church Admin carries its own Integrations
  // tab calling the church-scoped endpoints; the server holds no
  // platform stream-keys route and gates the church route by
  // membership + owner/admin role.
  check('stream keys: Super Admin console carries no per-church stream-key card, picker or endpoint',
    !adminConsoleSrc.includes('stream-card') && !adminConsoleSrc.includes('stream-account') && !adminConsoleSrc.includes('stream-dests') && !adminConsoleSrc.includes('/api/v1/admin/stream-keys'));
  check('stream keys: church Admin ships its own Integrations tab + management form on the church-scoped endpoints',
    jsBody.includes('sa-pane-integrations') && jsBody.includes('/accounts/stream-keys') && jsBody.includes('sa-stream-form') && jsBody.includes('data-stream-clear'));
  const streamMoveAccountsSrc = readFileSync(path.join(root, 'server/accounts.js'), 'utf8');
  check('stream keys: server holds no platform route; the church route gates on membership + owner/admin role',
    !streamMoveAccountsSrc.includes("'/api/v1/admin/stream-keys'") && !streamMoveAccountsSrc.includes('"/api/v1/admin/stream-keys"') &&
    streamMoveAccountsSrc.includes("pathname === '/api/v1/accounts/stream-keys'") &&
    streamMoveAccountsSrc.includes('Only the church owner or an admin can manage stream keys.'));
  check('admin console Churches rows carry a permanent Delete action behind a named confirmation (account id + confirm flag)', adminConsoleSrc.includes('data-act="delete"') && adminConsoleSrc.includes('delete-account') && adminConsoleSrc.includes('id="delete-confirm"') && adminConsoleSrc.includes('Delete permanently') && adminConsoleSrc.includes('permanently removed. This cannot be undone') && adminConsoleSrc.includes("method: 'DELETE'") && adminConsoleSrc.includes('confirm: true'));
  const accStatus = await get('/api/v1/accounts/status');
  let accStatusJson = {};
  try { accStatusJson = JSON.parse(accStatus.body); } catch (e) { /* handled below */ }
  check('accounts status reports not-configured without DATABASE_URL', accStatus.status === 200 && accStatusJson.configured === false, `got ${accStatus.status}`);
  const accMe = await get('/api/v1/accounts/me');
  check('accounts API refuses honestly (503) without DATABASE_URL', accMe.status === 503 && accMe.body.includes('accounts_not_configured'), `got ${accMe.status}`);
  const accSignup = await post('/api/v1/accounts/signup', JSON.stringify({ churchName: 'Smoke Church', name: 'Smoke', email: 'smoke@example.org', password: 'password123' }));
  check('signup refuses honestly (503) without DATABASE_URL', accSignup.status === 503 && accSignup.body.includes('accounts_not_configured'), `got ${accSignup.status}`);

  // ---- Shell unification + collapsible nav (owner direction, 2026-12-04) ----
  const stylesCss = await get('/styles.css');
  check('sidebar and content share ONE surface token (--shell-surface)',
    stylesCss.body.includes('--shell-surface: var(--paper)') &&
    stylesCss.body.includes('.scrinus-workspace-body { background: var(--shell-surface); }') &&
    (stylesCss.body.match(/background: var\(--shell-surface\)/g) || []).length >= 2);
  check('app ships the sidebar collapse toggle + persisted preference',
    jsBody.includes('sidebar-collapse-toggle') && jsBody.includes('scrinus.shell.sidebarCollapsed') && jsBody.includes('sidebar-is-collapsed'));
  const routerSrc = readFileSync(new URL('../src/app/router.js', import.meta.url), 'utf8');
  const navSlice = routerSrc.slice(routerSrc.indexOf('const navGroups'), routerSrc.indexOf('];', routerSrc.indexOf('const navGroups')));
  const navOrder = ['MAIN', 'Dashboard', 'Analytics', 'PRODUCTION', 'Church Studio', 'AI Center', 'Service', 'Present', 'Scrinus Bible', 'Scriptures', 'Outputs', 'Stream', 'SCRINUSMEET', 'ScrinusMeet', 'LIBRARY', 'Songs', 'Media', 'Sermons', 'SYSTEM', 'Settings', 'Church Profile', 'Admin'];
  const navIdx = navOrder.map((label) => navSlice.indexOf(`'${label}'`));
  check('nav grouping/order matches the approved shell arrangement',
    navIdx.every((idx) => idx >= 0) && navIdx.every((idx, i) => i === 0 || idx > navIdx[i - 1]),
    `indices: ${navIdx.join(',')}`);

  // ---- Owner pass 2026-12-04 (evening): gate reveal, sidebar auto-collapse,
  // rail tips, Scrinus Bible rename, demo-queue removal, density standard ----
  const appStoreSrc = readFileSync(new URL('../src/stores/appStore.js', import.meta.url), 'utf8');
  const bibleStoreSrc = readFileSync(new URL('../src/stores/bibleStore.js', import.meta.url), 'utf8');
  const gateSrc = readFileSync(new URL('../src/features/accounts/accountGateView.js', import.meta.url), 'utf8');
  const aiCenterSrc = readFileSync(new URL('../src/features/ai/aiCenterView.js', import.meta.url), 'utf8');
  const preflightSrc = readFileSync(new URL('../src/app/preflight.js', import.meta.url), 'utf8');
  check('account gate ships show/hide password toggles on BOTH forms (type=button, aria-pressed)',
    (gateSrc.match(/data-password-reveal/g) || []).length >= 2 &&
    gateSrc.includes('type="button" class="password-reveal-btn"') &&
    gateSrc.includes('aria-pressed="false"') &&
    gateSrc.includes("input.type = showing ? 'text' : 'password'") &&
    stylesCss.body.includes('.password-field'));
  check('sidebar auto-collapse: boot writes collapsed=true and navigation re-collapses',
    routerSrc.includes('ShellPrefs.setSidebarCollapsed(true)') &&
    appStoreSrc.slice(appStoreSrc.indexOf('setActiveView(view)'), appStoreSrc.indexOf('setView(view)')).includes('ShellPrefs.setSidebarCollapsed(true)'));
  check('collapsed rail has INSTANT custom hover labels (no native title on nav items)',
    routerSrc.includes('initRailTips') && routerSrc.includes('scrinus-rail-tip') &&
    routerSrc.includes('data-nav-label=') && !routerSrc.includes('data-nav-target="${item.id}" title='));
  check('Scrinus Bible rename: nav + console strings renamed, route aliases kept',
    routerSrc.includes("label: 'Scrinus Bible'") && routerSrc.includes("'versestage': 'Bible'") &&
    routerSrc.includes("'scrinusbible': 'Bible'") && routerSrc.includes("'bibleshow': 'Bible'") &&
    appStoreSrc.includes("'versestage': 'Bible'") && appStoreSrc.includes("'bibleshow': 'Bible'") &&
    appStoreSrc.includes("'scrinusbible': 'Bible'") && appStoreSrc.includes("'scripturestage': 'Bible'"));
  check('broadcast queue starts EMPTY — the five hard-coded demo verses are gone',
    bibleStoreSrc.includes('this.localQueue = [];') && !bibleStoreSrc.includes("id: 'q_1'") && !bibleStoreSrc.includes("id: 'q_5'"));
  check('content-driven sizing: no fixed 480px AI panels, capped queues/lists ship',
    !stylesCss.body.includes('min-height: 480px') &&
    stylesCss.body.includes('max-height: 428px') && stylesCss.body.includes('max-height: 560px'));
  check('active states are dark-glass + neon (no pale fills on settings nav / media tabs)',
    (stylesCss.body.match(/Active state readability \(owner, 2026-12-04\)/g) || []).length >= 2 &&
    !stylesCss.body.includes('background: #e4eceb'));
  check('Studio pro-console standard ships (green preview / red program tally, squared controls)',
    stylesCss.body.includes('PRO BROADCAST CONSOLE STANDARD') &&
    stylesCss.body.includes('.vmix-screen-card.is-preview') && stylesCss.body.includes('#22c55e') &&
    stylesCss.body.includes('.vmix-screen-card.is-live') && stylesCss.body.includes('#ef4444'));
  check('AI Center subscription helper subscribes via eventBus (no self-recursion — view renders)',
    aiCenterSrc.includes('this._busUnsubs.push(eventBus.on(eventName, fn))') && !aiCenterSrc.includes('this._busUnsubs.push(this._trackedOn('));
  const remoteViewSrcP3 = readFileSync(new URL('../src/features/remote/remoteView.js', import.meta.url), 'utf8');
  check('Remote (ScrinusMeet) subscription helper subscribes via eventBus (no self-recursion — view renders)',
    remoteViewSrcP3.includes('this._busUnsubs.push(eventBus.on(eventName, fn))') && !remoteViewSrcP3.includes('this._busUnsubs.push(this._trackedOn('));
  check('pre-flight dialog renders through the shared DARK modal system',
    preflightSrc.includes('Modal.open(') && stylesCss.body.includes('.scrinus-modal-container') &&
    stylesCss.body.includes('linear-gradient(180deg, #141c2b, #0b111d)'));

  // ---- Default-persona removal (owner finding, 2026-12-04) ----
  check('the shipped app contains NO built-in named owner persona', !jsBody.includes('Godswill Johnson') && !appPage.body.includes('Godswill Johnson') && !jsBody.includes('Senior Pastor & System Overseer'));
  check('onboarding collects the operator\u2019s own name (first-run identity)', jsBody.includes('operatorName') && jsBody.includes('Your Full Name'));

  // ---- Auth flow fixes (owner, 2026-12-06): a way back from Create
  // Your Church to the sign in / sign up page, and auth pages that
  // scroll instead of clipping on short screens. ----
  const authViewSrc = readFileSync(new URL('../src/features/auth/authView.js', import.meta.url), 'utf8');
  check('onboarding offers a way back to the sign in / sign up page',
    jsBody.includes('onboarding-back-to-signin') && jsBody.includes('Back to sign in'));
  check('the way back uses the account-gate route (clear device-only choice + #account + refresh, session untouched)',
    authViewSrc.includes("AccountsClient.setMode('')") && authViewSrc.includes("'#account'") && authViewSrc.includes("eventBus.emit('view:refresh')"));
  check('auth screens scroll: the shared onboarding container is a bounded scroll region',
    /\.onboarding-container\s*\{[^}]*height:\s*100dvh[^}]*overflow-y:\s*auto/.test(stylesCss.body));
  const gateViewSrc = readFileSync(new URL('../src/features/accounts/accountGateView.js', import.meta.url), 'utf8');
  check('gate device-only choice clears a stale #account link (cannot bounce back to the gate)',
    gateViewSrc.includes("AccountsClient.setMode('device')") && gateViewSrc.includes('history.replaceState'));
  check('gate probe separates "server says off" from "server unreachable" (no false switched-off banner)',
    gateViewSrc.includes('} else if (s.error) {') &&
    gateViewSrc.includes('Could not connect') &&
    gateViewSrc.includes('Connecting… this can take a moment'));
  check('gate probe retries through a waking accounts server with backoff',
    gateViewSrc.includes('PROBE_RETRY_DELAYS_MS') && gateViewSrc.includes('probeAccountsServer(attempt + 1)'));

  // ---- Broadcast bar REVERSAL (owner, 2026-12-04): the relocated strip
  // was removed from Church Studio + Present — it duplicated their
  // native live controls. Every bar action is preserved natively:
  // Studio Program footer (Black/Clear/Freeze/Logo), transition column
  // (GO LIVE), bottom-row Emergency, AI Studio Tools; Present toolbar
  // (Go Live + the override cluster); Prev/Next via global shortcuts. ----
  check('the shell layout no longer renders the broadcast bar (live refresh wiring kept)', !routerSrc.includes('scrinus-integrated-dock-container') && routerSrc.includes('updateBroadcastBar'));
  const studioSrc = readFileSync(new URL('../src/features/studio/studioView.js', import.meta.url), 'utf8');
  const sermonSrc = readFileSync(new URL('../src/features/ai/sermonIntelligence.js', import.meta.url), 'utf8');
  const aiStoreSrc = readFileSync(new URL('../src/stores/aiStore.js', import.meta.url), 'utf8');
  const speechSrc = readFileSync(new URL('../src/features/ai/speechEngine.js', import.meta.url), 'utf8');
  const presentSrc = readFileSync(new URL('../src/features/presentation/presentationView.js', import.meta.url), 'utf8');
  check('the relocated broadcast bar is GONE from Church Studio and Present',
    !studioSrc.includes('scrinus-bottom-broadcast-strip') && !presentSrc.includes('scrinus-bottom-broadcast-strip') &&
    !studioSrc.includes('PreviewLiveBar') && !presentSrc.includes('PreviewLiveBar'));
  check('Studio native live strip carries Black/Clear/Freeze/Logo on the store toggles',
    ['btn-live-blackout', 'btn-live-clear', 'btn-live-freeze', 'btn-live-logo'].every((id) => studioSrc.includes(`id="${id}"`)) &&
    studioSrc.includes('liveStore.toggleBlackout()') && studioSrc.includes('liveStore.toggleClear()') &&
    studioSrc.includes('liveStore.toggleFreeze()') && studioSrc.includes('liveStore.toggleLogo()'));
  check('Present native controls carry Go Live + the full override cluster',
    ['pres-btn-live-deck', 'pres-btn-black', 'pres-btn-clear', 'pres-btn-freeze', 'pres-btn-logo', 'pres-btn-emergency'].every((id) => presentSrc.includes(`id="${id}"`)) &&
    presentSrc.includes('liveStore.toggleFreeze()') && presentSrc.includes('liveStore.triggerEmergency()'));

  // ---- Broadcast reskin + top-chrome removal (owner, 2026-12-05): the
  // FILE/EDIT/… mega menu bar and the in-Studio "STUDIO" heading lockup
  // are gone; the SCRINUS logo/wordmark stay; the menu's only unique
  // items (About, full shortcuts reference) live in the Studio Help
  // dialog; the Studio chrome is flat charcoal with solid tallies. ----
  check('the shell no longer renders the mega menu bar (slim strip everywhere)',
    !routerSrc.includes('MegaMenuController.renderBar()') && routerSrc.includes('brand-badge-mini'));
  check('the Studio heading lockup is GONE (no STUDIO title, no 27 PRO tag)',
    !studioSrc.includes('vmix-brand-lockup') && !studioSrc.includes('vmix-brand-title') && !studioSrc.includes('27 PRO'));
  check('Studio Help dialog rehomes About SCRINUS + the full shortcuts reference',
    studioSrc.includes('vmodal-about-block') && studioSrc.includes('About SCRINUS') &&
    studioSrc.includes('id="btn-help-full-shortcuts"') && studioSrc.includes("eventBus.emit('shortcuts:open')"));
  const stylesSrc = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  check('broadcast reskin block present: flat charcoal Studio, solid green/red tallies',
    stylesSrc.includes('BROADCAST RESKIN 2026-12-05') &&
    stylesSrc.includes('.scrinus-studio-workspace .vmix-screen-card.is-preview') &&
    stylesSrc.includes('border: 2px solid #22c55e') && stylesSrc.includes('border: 2px solid #ef4444'));
  check('Studio palette is theme-proofed: shared surface variables pinned inside the Studio scopes',
    stylesSrc.includes('Studio design tokens — THEME-PROOFING') &&
    stylesSrc.includes('--studio-tally-preview: #22c55e') &&
    stylesSrc.includes('--glass-glow: 0 0 0 rgba(0, 0, 0, 0)'));
  // ---- Studio scroll model (owner direction change, 2026-12-05):
  // the console is NOT squeezed to fit short screens (the ≤920px /
  // ≤680px compaction of be002f9 made everything small on his
  // laptop and is REMOVED). The workspace scrolls vertically so the
  // bottom master bar (the footer) is reached by scrolling on short
  // screens. The reference layout match (mixer OPEN with full
  // channel strips) still ships. ----
  check('studio scroll model ships: natural size, workspace scrolls to the footer, no short-viewport compaction',
    stylesSrc.includes('REFERENCE LAYOUT MATCH 2026-12-05') &&
    stylesSrc.includes('SCROLL MODEL 2026-12-05') &&
    stylesSrc.includes('.scrinus-studio-workspace .vaudio-strip { min-height: 0; }') &&
    stylesSrc.includes('overflow-y: auto') &&
    !stylesSrc.includes('@media (max-height: 920px)') &&
    !stylesSrc.includes('@media (max-height: 680px)'));
  // ---- Studio length reduction (owner, 2026-12-05): "Reduce the
  // LENGTH … only reduce the length to the same length size of
  // vMix." Widths untouched; only vertical excess came out — the
  // monitors tier floor drops 517→334px so the 580px-wide cards
  // render at their true 16:9 height (324px) instead of the
  // stretched 503px, and the bottom tier floor drops 285→188px
  // with the mixer strips complete (only the elastic meter/fader
  // lengths bounded). The full console now fits his 1366×657
  // viewport in one view; the scroll model above remains the
  // fallback for shorter screens. ----
  check('studio length reduction ships: monitors at true 16:9 height, bottom tier compact, console fits 1366x657',
    stylesSrc.includes('LENGTH REDUCTION 2026-12-05') &&
    stylesSrc.includes('.scrinus-studio-workspace .vmix-monitors-tier {\n  min-height: 334px;') &&
    stylesSrc.includes('.scrinus-studio-workspace .vmix-bottom-tier { min-height: 188px; }') &&
    // the LENGTH block must come AFTER the scroll-model block in the
    // cascade so its floors override the tall-viewport floors
    stylesSrc.indexOf('LENGTH REDUCTION 2026-12-05') > stylesSrc.indexOf('SCROLL MODEL 2026-12-05'));
  // ---- Single-bar Studio + AI Hub dedup (owner, 2026-12-05): the
  // Studio had TWO nav bars stacked (shell strip over the Studio top
  // bar). In Studio mode the router no longer renders the shell
  // strip; the Studio top bar carries the shell details itself
  // (logo + name, workspace, live status, Copilot, bell, avatar —
  // same ids, so attachShellEvents wires them identically). Exit
  // Studio and the » collapse icon are NOT carried over. The AI
  // Studio Hub button (top bar) duplicated AI Studio Tools (input
  // dock) — both called openAISuiteModal — so Hub is removed and
  // Tools is the single AI Suite entry. ----
  check('single-bar Studio ships: no shell strip in Studio, shell details merged into the Studio top bar, AI Studio Hub duplicate removed',
    routerSrc.includes("activeView === 'Studio' ? '' :") &&
    studioSrc.includes('id="top-btn-copilot"') &&
    studioSrc.includes('id="top-btn-preflight"') &&
    studioSrc.includes('id="top-btn-user-avatar"') &&
    studioSrc.includes('slim-live-status') &&
    !studioSrc.includes('id="btn-vmix-aisuite"') &&
    studioSrc.includes('id="btn-open-aisuite"'));
  // ---- Studio duplicate removal (owner, 2026-12-05: "Remove all
  // duplicates"): ONE control per function. Stream / Record / Output
  // Window now live ONLY on the bottom master bar as the real controls
  // (their handlers moved there — no proxy .click() calls to removed
  // top-bar buttons) and carry the readouts the top copies showed
  // (Stream: destination count + stream timer; Record: record timer).
  // Add Input survives ONLY as the bottom bar's "+ Add Input" (the
  // category-strip and empty-state copies are gone). Projector is gone
  // (it opened the same audience window as Output Window). Fullscreen
  // and MultiCorder were never duplicates and stay on the top bar. ----
  check('studio duplicates removed: one Stream/Record/Output Window/Add Input, bottom bar holds the real handlers, Projector gone',
    !studioSrc.includes('id="btn-vmix-stream"') &&
    !studioSrc.includes('id="btn-vmix-rec"') &&
    !studioSrc.includes('id="btn-vmix-external"') &&
    !studioSrc.includes('id="btn-bottom-projector"') &&
    !studioSrc.includes('id="btn-open-asset-drawer"') &&
    !studioSrc.includes('id="btn-empty-add-input"') &&
    studioSrc.includes('id="btn-bottom-stream"') &&
    studioSrc.includes('id="btn-bottom-rec"') &&
    studioSrc.includes('id="btn-bottom-external"') &&
    studioSrc.includes('id="btn-bottom-stream-text"') &&
    studioSrc.includes('id="btn-bottom-rec-text"') &&
    studioSrc.includes('id="btn-vmix-add-input"') &&
    studioSrc.includes('id="btn-vmix-fullscreen"') &&
    studioSrc.includes('id="btn-vmix-multicorder"') &&
    !studioSrc.includes("querySelector('#btn-vmix-stream')") &&
    !studioSrc.includes("querySelector('#btn-vmix-rec')") &&
    !studioSrc.includes("querySelector('#btn-vmix-external')"));
  // ---- Studio top-bar refinements (owner, 2026-12-05): the merged
  // Studio bar arranges ALL its details on ONE horizontal line at
  // 1366px (nowrap + tightened gaps in the SINGLE BAR block; nothing
  // dropped to fit). The "WORKSPACE" caption beside the church name
  // is removed — the bar shows the church name only (the shell strip
  // in other views is untouched). The Pause button is removed from
  // the bar with its handler (it paused all input feeds at once;
  // the Program Freeze is a different function and stays). ----
  check('studio top bar refinements ship: single row at laptop width, church name without the WORKSPACE caption, Pause removed',
    stylesSrc.includes('SINGLE ROW 2026-12-05') &&
    stylesSrc.includes('.scrinus-studio-workspace .vmix-top-bar') &&
    !studioSrc.includes('slim-ws-label') &&
    studioSrc.includes('slim-workspace-name') &&
    !studioSrc.includes('id="btn-vmix-pause"') &&
    !studioSrc.includes("querySelector('#btn-vmix-pause')"));
  // ---- AI demo-content purge (owner, 2026-12-05): the Note Taker's
  // summary path invented sermon content — a canned empty-session
  // "summary", a stock Romans-8:28 one-liner, a fully canned
  // "detailed" paragraph, stock key-point padding, stock titles,
  // and render-level || fallbacks in the summary box (including a
  // synthesis naming Romans 8:28 / Psalm 23:1). All purged: the
  // generator builds ONLY from captured speech, an empty session
  // yields an empty summary/notes, and the tab renders honest empty
  // states. The canned strings must not exist anywhere in src. ----
  const srcAll = [studioSrc, sermonSrc, aiStoreSrc].join('\n');
  check('ai demo purge: no canned sermon content anywhere in the summary/notes path, empty session renders honest empty states',
    !srcAll.includes('A transformative message establishing that God works all') &&
    !srcAll.includes('In this powerful service, the church explored biblical faith') &&
    !srcAll.includes('Walking in Divine Purpose') &&
    !srcAll.includes('Sunday Worship Service') &&
    !srcAll.includes('Crisis does not negate God') &&
    !srcAll.includes('shepherd’s presence dispels') &&
    !srcAll.includes('Faith requires active trust and obedience') &&
    !srcAll.includes('God orchestrates every season of life') &&
    !srcAll.includes('supernatural breakthrough') &&
    sermonSrc.includes("return { title: '', oneLiner: '', detailed: '', keyPoints: [] };") &&
    studioSrc.includes('No sermon captured yet.') &&
    studioSrc.includes('Awaiting sermon speech — speak into the microphone'));
  // ---- Listening-session ownership (owner, 2026-12-05): the AI
  // Suite modal double-drove the speech engine (direct start/stop
  // AND the aiStore flag), so the session's life appeared tied to
  // the modal and died/reset around it. Now aiStore owns the
  // session: every view flips the flag only, the engine follows the
  // flag via the bus (its single driver), closing/collapsing the
  // suite never touches it, engine error paths record a session
  // notice BEFORE stopping so the state explains itself, and the
  // Studio's Speech AI Cues button renders + live-syncs the same
  // session state. ----
  check('listening session is store-owned: views flip the flag only, engine follows the flag, errors surface as session notices, Cues reflects the session',
    !studioSrc.includes('speechEngine.stop()') &&
    !studioSrc.includes('speechEngine.start()') &&
    !aiCenterSrc.includes('speechEngine.stop()') &&
    !aiCenterSrc.includes('speechEngine.start()') &&
    aiStoreSrc.includes('sessionNotice') &&
    aiStoreSrc.includes('setSessionNotice') &&
    aiStoreSrc.includes('sessionStartedAt') &&
    speechSrc.includes('setSessionNotice') &&
    speechSrc.includes("eventBus.on('ai:listening_changed'") &&
    studioSrc.includes("getState().isListening ? 'active-purple' : ''") &&
    studioSrc.includes('_cuesSyncBound'));
  // ---- AI panel built into the Studio (owner, 2026-12-05): the AI
  // Suite modal is RETIRED; the suite renders as a docked panel in
  // the Studio workspace flow (below the master bar), toggled by
  // the AI Studio Tools button, its open state kept in a StudioView
  // static so it survives view switches. No second modal copy may
  // remain: no aisuite backdrop/modal ids anywhere in studioView. ----
  check('ai suite is a built-in Studio panel, not a modal: panel markup + toggle + persisted open state, modal retired',
    studioSrc.includes('id="vmix-aisuite-panel"') &&
    studioSrc.includes('renderAISuitePanel()') &&
    studioSrc.includes('toggleAISuitePanel') &&
    studioSrc.includes('static isAISuitePanelOpen') &&
    !studioSrc.includes('vmix-aisuite-backdrop') &&
    !studioSrc.includes('vmix-aisuite-modal') &&
    !studioSrc.includes('isAISuiteModalOpen') &&
    stylesSrc.includes('AI PANEL 2026-12-05') &&
    stylesSrc.includes('.scrinus-studio-workspace .vmix-aisuite-panel'));

  // ---- Boot intro (owner, 2026-12-05): the animated logo show —
  // REDO (owner, 2026-12-06): the first cut sliced the lockup into
  // clip-path layers and ran a glitch pass — frames could lose
  // detail. Now: both artworks are single intact <img> elements,
  // motion is opacity/whole-element transform only, plus a shine
  // streak over the lockup. Plays once per app load from the boot
  // path only (main.js), skippable, hard-capped, reduced-motion
  // honoured; asset failure removes the overlay (previous static
  // behaviour).
  // ----
  const bootIntroSrc = readFileSync(new URL('../src/app/bootIntro.js', import.meta.url), 'utf8');
  const mainSrcBoot = readFileSync(new URL('../src/app/main.js', import.meta.url), 'utf8');
  check('boot intro ships: animated logo show in the boot path, skippable and hard-capped, existing artwork as-is',
    mainSrcBoot.includes('startBootIntro()') &&
    bootIntroSrc.includes('scrinus-mark-transparent.png') &&
    bootIntroSrc.includes('scrinus-lockup-white.png') &&
    bootIntroSrc.includes('HARD_CAP_MS = 3900') &&
    bootIntroSrc.includes("addEventListener('pointerdown', skip, true)") &&
    bootIntroSrc.includes("addEventListener('keydown', skip, true)") &&
    bootIntroSrc.includes('prefers-reduced-motion') &&
    stylesSrc.includes('BOOT INTRO v8') &&
    bootIntroSrc.includes('scrinus-intro-v8-light.mp4') &&
    !stylesSrc.includes('@keyframes boot-shine'));
  check('boot intro redo: artwork pixel-faithful — one intact lockup image, no clip layers, no glitch',
    bootIntroSrc.includes('boot-lockup-img') &&
    !bootIntroSrc.includes('boot-layer') &&
    !bootIntroSrc.includes('boot-glitch') &&
    !stylesSrc.includes('boot-glitch') &&
    !stylesSrc.includes('.boot-layer') &&
    stylesSrc.includes('@keyframes boot-lockup-in') &&
    stylesSrc.includes('.bshow-nav-flash'));

  // ---- Scrinus Bible redesign (owner, 2026-12-05): the Bible view
  // gets the Studio treatment — flat charcoal tokens on the console
  // chrome (output themes untouched), the Studio scroll model, and
  // the Studio dedup discipline applied by handler evidence:
  // placebos removed (gear settings, version download), the moon
  // theme button WIRED to the real gallery (cycle + apply), true
  // duplicates removed (verse arrows vs Control Prev/Next, View vs
  // Preview, titlebar Display vs SHOW tally, ribbon Exit vs Church
  // Studio, browser footer trio vs ribbon, AutoPlay Preview/Hide),
  // the fake Program Load replaced by the real preset loader and
  // the mislabelled Playlist row's functions moved into the
  // Program panel. ----
  const bibleViewSrc = readFileSync(new URL('../src/features/bible/bibleView.js', import.meta.url), 'utf8');
  check('bible redesign ships: flat Studio tokens + scroll model, placebos and true duplicates removed, theme button and Program Load made real',
    stylesSrc.includes('BIBLE FLAT RESKIN + CONSOLIDATION 2026-12-05') &&
    stylesSrc.includes('.bible-page { overflow-y: auto; }') &&
    stylesSrc.includes('.bible-page .bshow-panel {') &&
    stylesSrc.includes('#bshow-panel-autoplay { grid-column: 4; grid-row: 2; }') &&
    !bibleViewSrc.includes('bshow-tool-settings') &&
    !bibleViewSrc.includes('bshow-tool-display') &&
    !bibleViewSrc.includes('bshow-btn-ver-dl') &&
    !bibleViewSrc.includes('bshow-nav-up') &&
    !bibleViewSrc.includes('bshow-nav-down') &&
    !bibleViewSrc.includes('bshow-btn-view-ref') &&
    !bibleViewSrc.includes('bshow-btn-tab-books') &&
    !bibleViewSrc.includes('bshow-btn-exit') &&
    !bibleViewSrc.includes('bshow-btn-pl-open') &&
    !bibleViewSrc.includes('bshow-btn-pl-save') &&
    !bibleViewSrc.includes('bshow-ap-btn-preview') &&
    !bibleViewSrc.includes('bshow-ap-btn-hide') &&
    !bibleViewSrc.includes('Loaded Sunday Morning Service Rundown') &&
    !bibleViewSrc.includes('Toggled Scrinus Bible Theme Mode') &&
    bibleViewSrc.includes('bshow-logo-mark') &&
    bibleViewSrc.includes('File to Service'));

  // ---- Bible design pass (owner, 2026-12-06): ONE design pass over
  // the whole Bible experience. The verse stage (verseStage.js) is
  // the single presentation design: the Bible view monitor, the
  // Studio BibleShow monitor, the Studio Preview/Program monitors
  // and the audience output window all render it with the same
  // theme tokens. The header is ONE line — Scrinus lockup + nav —
  // and the "2026 BROADCAST" masthead is gone. The output window's
  // hardcoded rainbow pill is retired. ----
  const verseStage = await import('../src/features/bible/verseStage.js');
  check('verse stage: theme family is complete (8+ themes, every token present)',
    verseStage.VERSE_THEMES.length >= 8 &&
    verseStage.VERSE_THEMES.every((t) => t.id && t.bg && t.ink && t.accent && t.soft));
  check('verse stage: resolver fills house defaults for a bg-only custom theme',
    (() => { const r = verseStage.resolveVerseTheme({ bg: 'rgb(1,2,3)' }); return r.bg === 'rgb(1,2,3)' && r.ink === '#f6f8fb' && !!r.accent && !!r.soft; })());
  // One-hue-family guard (owner, 2026-12-06: the old theme family
  // clashed — violet/ember/bronze/teal/amber tiles). Every saturated
  // colour in every theme's ground and accent must sit in the
  // Scrinus blue spectrum (hue 195–245°); near-white ink/soft tokens
  // are exempt by their low saturation.
  check('verse stage: all nine themes live in the one Scrinus blue family (no clashing hues)',
    (() => {
      const hexHue = (hex) => {
        const n = parseInt(hex.slice(1), 16);
        const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
        if (d === 0) return { hue: 0, sat: 0 };
        let h;
        if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
        h *= 60; if (h < 0) h += 360;
        return { hue: h, sat: mx === 0 ? 0 : d / mx };
      };
      const inFamily = (hex) => { const { hue, sat } = hexHue(hex); return sat < 0.12 || (hue >= 195 && hue <= 245); };
      return verseStage.VERSE_THEMES.length === 9 && verseStage.VERSE_THEMES.every((t) => {
        const hexes = [...(t.bg.match(/#[0-9a-fA-F]{6}/g) || []), t.accent];
        return hexes.length >= 3 && hexes.every(inFamily);
      });
    })());
  check('verse stage: splitReference separates reference and version',
    (() => { const s = verseStage.splitReference('Psalm 114:4 (WEB)'); return s.ref === 'Psalm 114:4' && s.version === 'WEB'; })());
  check('verse stage: stage HTML carries reference, text, full version name and layout',
    (() => {
      const h = verseStage.verseStageHTML({ reference: 'Psalm 114:4 (WEB)', text: 'The mountains skipped like rams', theme: verseStage.VERSE_THEMES[0] });
      return h.includes('Psalm 114:4') && h.includes('The mountains skipped like rams') && h.includes('World English Bible') && h.includes('data-layout="hero"') && h.includes('class="verse-stage');
    })());
  check('verse stage: length classes step with verse length',
    verseStage.verseLengthClass('short') === 'vs-len-s' &&
    verseStage.verseLengthClass('x'.repeat(120)) === 'vs-len-m' &&
    verseStage.verseLengthClass('x'.repeat(300)) === 'vs-len-l');

  const outputsViewSrc = readFileSync(new URL('../src/features/outputs/outputsView.js', import.meta.url), 'utf8');
  const studioSrcDP = readFileSync(new URL('../src/features/studio/studioView.js', import.meta.url), 'utf8');
  check('bible design pass ships: shared stage on every surface, one-line header, rainbow retired',
    bibleViewSrc.includes('verseStage.js') &&
    bibleViewSrc.includes('stagePayloadFields') &&
    bibleViewSrc.includes('bshow-header-nav') &&
    !bibleViewSrc.includes('2026 BROADCAST') &&
    studioSrcDP.includes("BibleView.stageHTML('sb')") &&
    studioSrcDP.includes('verseStageHTML') &&
    !studioSrcDP.includes('2026 BROADCAST') &&
    outputsViewSrc.includes('/assets/output-window.js') &&
    readFileSync(new URL('../assets/output-window.js', import.meta.url), 'utf8').includes('renderVerseStageInto') &&
    readFileSync(new URL('../assets/output-main.css', import.meta.url), 'utf8').includes('.verse-stage') &&
    !outputsViewSrc.includes('7c3aed') &&
    stylesSrc.includes('BIBLE DESIGN PASS 2026-12-06') &&
    stylesSrc.includes('.verse-stage-ref-text') &&
    stylesSrc.includes('letter-spacing: 0.32em'));

  // ---- Bible hardening (2026-12-06): a failed Bible load is never
  // silent (visible Retry affordance), a poisoned cache entry can't
  // pin the broken state (no force-cache on the Bible assets), and
  // a view-chunk failure after a redeploy offers a hard reload
  // instead of an inert view. ----
  const bibleDataSrc = readFileSync(new URL('../src/features/bible/bibleData.js', import.meta.url), 'utf8');
  const routerSrcDP = readFileSync(new URL('../src/app/router.js', import.meta.url), 'utf8');
  check('bible hardening ships: visible load-failure retry, no force-cache, router hard-reload offer',
    bibleViewSrc.includes('showBibleLoadFailure') &&
    bibleViewSrc.includes('bshow-bible-load-retry') &&
    bibleViewSrc.includes("Bible data couldn't load") &&
    !bibleDataSrc.includes("cache: 'force-cache'") &&
    routerSrcDP.includes('Reload SCRINUS') &&
    routerSrcDP.includes('_viewErrors'));

  // ---- Program recorder: three modes since 2026-12-07 (owner) —
  // "Record full Program" (DEFAULT: slides + camera video
  // composited exactly as Program shows it, ticker/alerts over,
  // painted from the program-video bridge over a PV_SURFACE output
  // document), "Record slides only" (the original 2026-12-06 path:
  // the output document on a hidden capture surface), "Record full
  // screen" (the display-capture picker, chosen knowingly). The
  // output document builder is shared by the real output window
  // and the recorder, so recordings cannot drift from what is on
  // air. The REC readout names the running mode. Audio: video-only,
  // stated in the menu and the toasts (the app has no WebAudio
  // program mix to tap). Rollover discipline is unchanged. ----
  const recorderSrc = readFileSync(new URL('../src/core/programRecorder.js', import.meta.url), 'utf8');
  const bridgeSrc = readFileSync(new URL('../src/core/programVideoBridge.js', import.meta.url), 'utf8');
  check('program recorder ships: full-Program default, slides-only fallback, full-screen path kept',
    recorderSrc.includes('captureStream') &&
    recorderSrc.includes('buildOutputDocumentHTML') &&
    recorderSrc.includes('promptMode') &&
    recorderSrc.includes('data-rec-mode="program"') &&
    recorderSrc.includes('Record full Program') &&
    recorderSrc.includes('Record slides only') &&
    recorderSrc.includes('Record full screen') &&
    recorderSrc.includes("static async start(mode = 'program', audioChoice = undefined)") &&
    recorderSrc.includes('_paintProgramVideo') &&
    recorderSrc.includes('videoSkipped') &&
    recorderSrc.includes('getDisplayMedia') &&
    recorderSrc.includes('modeLabel()') &&
    recorderSrc.includes('RECORDING_SEGMENT_MS') && recorderSrc.includes('30 * 60 * 1000') &&
    recorderSrc.includes('RECORDING_SEGMENT_MAX_BYTES') && recorderSrc.includes('512 * 1024 * 1024') &&
    recorderSrc.includes('scrinus-recording-') && recorderSrc.includes('-part') &&
    bridgeSrc.includes('function paintProgramTo(ctx, width, height)') &&
    bridgeSrc.includes('unregisterOutputWindow') &&
    outputsViewSrc.includes('export function buildOutputDocumentHTML') &&
    readFileSync(new URL('../assets/output-window.js', import.meta.url), 'utf8').includes('window.PV_SURFACE = config.surface') &&
    outputsViewSrc.includes('mainWindow.document.write(buildOutputDocumentHTML(state))') &&
    studioSrcDP.includes('ProgramRecorder.promptMode') &&
    studioSrcDP.includes('ProgramRecorder.modeLabel()') &&
    !studioSrcDP.includes('capturing the screen you picked') &&
    !studioSrcDP.includes('recording the screen you picked'));

  // ---- Add Input drawer design pass (owner, 2026-12-06): the
  // asset modal takes the settled Studio standard — flat charcoal,
  // one button discipline, roomier dialog. Presentation only:
  // every drawer control keeps its wiring. ----
  check('add-input drawer design ships: flat Studio block present in styles',
    stylesSrc.includes('ADD INPUT DRAWER FLAT PASS 2026-12-06') &&
    stylesSrc.includes('.vmedia-btn-live') &&
    stylesSrc.includes('width: min(1060px, 94vw)'));

  // ---- Announcements compaction (owner, 2026-12-06): the view
  // takes the app's settled proportions — scoped CSS only. ----
  check('announcements compaction ships: scoped compact block present in styles',
    stylesSrc.includes('ANNOUNCEMENTS COMPACT PASS 2026-12-06') &&
    stylesSrc.includes('.announcements-page .page-heading h1'));

  // ---- Presentation deck compaction (owner, 2026-12-06): the
  // toolbar wraps instead of overlapping; rail/inspector at the
  // settled proportions. CSS only. ----
  check('presentation compaction ships: wrapping toolbar + compact grid in styles',
    stylesSrc.includes('PRESENTATION DECK COMPACT PASS 2026-12-06') &&
    stylesSrc.includes('.presentation-page .presentation-toolbar'));

  // ---- Global proportion rule (owner, 2026-12-06): cards are
  // content-sized across the pass's surfaces — no fixed oversized
  // cards; a card grows only as its content requires. ----
  check('proportion rule ships: content-sized cards block present in styles',
    stylesSrc.includes('CONTENT-SIZED CARDS') &&
    stylesSrc.includes('height: auto;'));

  // ---- AI Captures tidy (owner, 2026-12-05): the 'ai' input
  // category is renamed "AI Captures" everywhere it is NAMED (strip
  // chip, input-settings dropdown, drawer pane, grid empty state) —
  // the internal key stays 'ai'. The drawer pane's duplicate
  // Start/Stop listening button is removed: Speech AI Cues is the
  // one Studio listening switch, the pane keeps its status readout.
  // ----
  check('ai captures rename + single listening switch: category relabelled, drawer toggle removed, Cues toggle intact',
    studioSrc.includes('AI Captures') &&
    studioSrc.includes('<option value="ai"') &&
    !studioSrc.includes('btn-modal-speech-toggle') &&
    !studioSrc.includes('No AI Broadcast Cues Yet') &&
    studioSrc.includes('id="btn-ai-speech-toggle"') &&
    studioSrc.includes("filter === 'ai' ? 'AI Captures' : filter"));

  // S1 regression probes — every one of these must be refused.
  for (const p of ['/.git/config', '/package.json', '/src/app/main.js', '/server.js', '/server/accounts.js', '/README.md', '/scripts/build_standalone.js']) {
    const r = await get(p);
    check(`S1 deny ${p}`, r.status === 403, `got ${r.status}`);
  }

  const missing = await get('/definitely-missing.png');
  check('missing asset is an honest 404', missing.status === 404, `got ${missing.status}`);
  const spa = await get('/some/client/route');
  check('extension-less path falls back to the app', spa.status === 200 && spa.body.includes('SCRINUS'));

  const range = await get('/bundle.js', { Range: 'bytes=0-99' });
  check('valid Range -> 206', range.status === 206, `got ${range.status}`);
  const badRange = await get('/bundle.js', { Range: 'bytes=99999999-100' });
  check('invalid Range -> 416', badRange.status === 416, `got ${badRange.status}`);

  // --- Security audit regressions (2026-12-04) ---
  const appHeaders = await raw('GET', '/app.html');
  check('app is served with nosniff + frame protection', appHeaders.headers['x-content-type-options'] === 'nosniff' && appHeaders.headers['x-frame-options'] === 'SAMEORIGIN');
  // Pentest pass (2026-12-06) regressions: P5 HSTS (HTTPS only), P3
  // remote-view escaping, P1 server-side plan gate, P2 console-channel
  // identity binding, P4 streaming-token clamp + neutral errors. The
  // live behaviour of P1/P2 is proven against the accounts-backed
  // deployment; here the wiring and the open-mode invariants are pinned.
  const appHeadersHttps = await raw('GET', '/app.html', { 'x-forwarded-proto': 'https' });
  check('P5: HTTPS responses carry HSTS; plain HTTP is not pinned', String(appHeadersHttps.headers['strict-transport-security'] || '').includes('max-age=63072000') && !('strict-transport-security' in appHeaders.headers));
  const pentestRemoteSrc = readFileSync(path.join(root, 'src/features/remote/remoteView.js'), 'utf8');
  check('P3: remote view escapes the preview title and countdown', pentestRemoteSrc.includes('esc(liveState.preview?.title') && pentestRemoteSrc.includes('esc(liveState.activeCountdown?.formatted'));
  const pentestServerSrc = readFileSync(path.join(root, 'server.js'), 'utf8');
  const pentestAccountsSrc = readFileSync(path.join(root, 'server/accounts.js'), 'utf8');
  check('P1: AI relays enforce the Pro plan server-side (plan_required 403)', pentestServerSrc.includes('relayProPlanAllowed') && pentestServerSrc.includes("error: 'plan_required'") && pentestAccountsSrc.includes('getCallerMaxPlanRank'));
  check('P2: console channel is identity-bound (stream tokens, pairing, pending responses)', pentestServerSrc.includes('consoleCallerIdentity') && pentestServerSrc.includes('console_binding_mismatch') && pentestServerSrc.includes('apiStreamIdentity'));
  check('P4: streaming token relay clamps TTL to the upstream 600s cap and neutralises upstream errors', pentestServerSrc.includes('Math.min(600, Math.max(60') && pentestServerSrc.includes("error: 'streaming_token_failed'"));
  check('Sweep 2026-12-08: transcribe + generate relays neutralise upstream failure bodies (success still passes through)', pentestServerSrc.includes("error: 'transcription_failed'") && pentestServerSrc.includes("error: 'generation_failed'"));
  const healthSec = JSON.parse((await get('/api/v1/health')).body);
  check('public health is minimal: { ok: true } only, no operational state (E5)', healthSec.ok === true && !('control_auth' in healthSec) && !('console_connected' in healthSec) && !('accounts' in healthSec));
  // Security audit 2026-12-13 regressions: H1 TURN gating, H2 meeting
  // caps, H3 encryption at rest, M6 CORS split, M7 brandavox host,
  // L5/L6 static jail + security.txt + enforced CSP.
  const iceAnon = JSON.parse((await get('/api/v1/meetings/ice-config')).body);
  check('H1: unauthenticated ice-config carries no TURN credential', Array.isArray(iceAnon.ice_servers) && iceAnon.ice_servers.every((srv) => !srv.credential && !String(srv.urls).startsWith('turn')));
  check('H2: meeting room/peer/file caps are enforced server-side', pentestServerSrc.includes('MEETING_MAX_ROOMS') && pentestServerSrc.includes('MEETING_MAX_PEERS_PER_ROOM') && pentestServerSrc.includes('MEETING_GLOBAL_FILE_BUDGET_BYTES'));
  check('H3: stored secrets encrypt at rest with plaintext fallback', pentestAccountsSrc.includes('aes-256-gcm') && pentestAccountsSrc.includes('SCRINUS_SECRETS_ENCRYPTION_KEY') && pentestAccountsSrc.includes('migrateSecretsAtRest'));
  const corsBad = await raw('GET', '/api/v1/accounts/status', { Origin: 'https://evil.example.com' });
  check('M6: sensitive routes give no CORS grant to unknown origins', !('access-control-allow-origin' in corsBad.headers));
  const corsGood = await raw('GET', '/api/v1/accounts/status', { Origin: 'https://scrinus.brandavox.com' });
  check('M6/M7: scrinus.brandavox.com origin is granted on sensitive routes', corsGood.headers['access-control-allow-origin'] === 'https://scrinus.brandavox.com');
  const corsMeetingBad = await raw('GET', '/api/v1/meetings/config', { Origin: 'https://evil.example.com' });
  check('CORS narrowing: meeting routes give no grant to unknown origins', !('access-control-allow-origin' in corsMeetingBad.headers));
  const corsVercelStranger = await raw('GET', '/api/v1/accounts/status', { Origin: 'https://someone-elses-project.vercel.app' });
  check('CORS narrowing: blanket *.vercel.app no longer granted', !('access-control-allow-origin' in corsVercelStranger.headers));
  const corsHealth = await raw('GET', '/api/v1/health', { Origin: 'https://evil.example.com' });
  check('CORS narrowing: health stays public', corsHealth.headers['access-control-allow-origin'] === '*');
  {
    const { createRequire } = await import('node:module');
    const acc = createRequire(import.meta.url)('../server/accounts.js');
    check('DB TLS: verification on by default for hosted Postgres, CA + explicit opt-out honoured',
      acc.databaseSslConfig('postgres://u:p@ep-x.neon.tech/db?sslmode=require', {}).rejectUnauthorized === true &&
      acc.databaseSslConfig('postgres://u:p@db.example.com/db?sslmode=verify-full', { DATABASE_SSL_CA: 'CA\\nPEM' }).ca === 'CA\nPEM' &&
      acc.databaseSslConfig('postgres://u:p@ep-x.neon.tech/db', { DATABASE_SSL_REJECT_UNAUTHORIZED: 'false' }).rejectUnauthorized === false &&
      acc.databaseSslConfig('postgres://u:p@localhost/db', {}) === undefined &&
      acc.databaseSslConfig('postgres://u:p@db.example.com/db?sslmode=disable', {}) === undefined);
  }
  check('escalating lockout guards PIN, recovery and login failures', pentestAccountsSrc.includes('LOCKOUT_LADDER_MS') && pentestAccountsSrc.includes("recordAuthFailure('phone:' + phone)") && pentestAccountsSrc.includes("recordAuthFailure('recover:' + email)") && pentestAccountsSrc.includes("recordAuthFailure('email:' + email)"));
  check('Super Admin actions and denied attempts are audited', pentestAccountsSrc.includes("'platform_admin_action'") && pentestAccountsSrc.includes("'platform_admin_access_denied'") && pentestAccountsSrc.includes("'/api/v1/admin/audit-log'"));
  check('phone-media disk budget refuses without deleting', pentestServerSrc.includes('PHONE_MEDIA_MAX_BYTES') && pentestServerSrc.includes('PHONE_MEDIA_SESSION_MAX_BYTES') && pentestServerSrc.includes('phoneMediaBudgetRefusal'));
  const aiCenterEscSrc = readFileSync(path.join(root, 'src/features/ai/aiCenterView.js'), 'utf8');
  check('transcript/detection/note rendering escapes user text', aiCenterEscSrc.includes('${esc(seg.text)}') && aiCenterEscSrc.includes('${esc(item.text)}') && aiCenterEscSrc.includes('${esc(n.content)}') && !aiCenterEscSrc.includes('<span class="transcript-text">${seg.text}</span>'));
  const accountsClientSrc = readFileSync(path.join(root, 'src/features/accounts/accountsClient.js'), 'utf8');
  check('M7: accounts base resolver recognises brandavox hosts as production', accountsClientSrc.includes("host.endsWith('.brandavox.com')"));
  const secTxt = await raw('GET', '/.well-known/security.txt');
  check('L6: security.txt is served by the broadcast server', secTxt.status === 200, `got ${secTxt.status}`);
  const desktopSrcProbe = await raw('GET', '/desktop/main.js');
  const webSrcProbe = await raw('GET', '/web/admin.html');
  check('L5: desktop/ and web/ sources are not statically served', desktopSrcProbe.status === 403 && webSrcProbe.status === 403, `got ${desktopSrcProbe.status}/${webSrcProbe.status}`);
  check('L6: CSP is enforced, not report-only', 'content-security-policy' in appHeaders.headers && !('content-security-policy-report-only' in appHeaders.headers));
  const adminStatusOpen = JSON.parse((await get('/api/v1/admin/status')).body);
  check('admin status (open instance) carries the full state incl. control-key mode', adminStatusOpen.control_auth === 'open' && 'console_connected' in adminStatusOpen);

  // Uploaded files must never execute in the server origin, and meeting
  // chat files must not outlive their room.
  const htmlB64 = Buffer.from('<script>alert(1)</script>').toString('base64');
  const secRoom = JSON.parse((await post('/api/v1/meetings/create', JSON.stringify({ name: 'Security Probe Room' }))).body);
  const secJoin = JSON.parse((await post('/api/v1/meetings/join', JSON.stringify({ code: secRoom.code, peer_name: 'Probe' }))).body);
  const secFile = JSON.parse((await post('/api/v1/meetings/chat-file', JSON.stringify({ code: secRoom.code, peer_id: secJoin.peer_id, token: secJoin.token, file_name: 'probe.html', data_url: `data:text/html;base64,${htmlB64}` }))).body);
  const secFileUrl = secFile.message && secFile.message.file && secFile.message.file.url;
  check('meeting chat accepts an HTML-named file for the header probe', !!secFileUrl);
  if (secFileUrl) {
    const served = await raw('GET', secFileUrl);
    check('uploaded HTML file is served sandboxed + as an attachment', served.status === 200 && served.headers['content-security-policy'] === 'sandbox' && String(served.headers['content-disposition'] || '').includes('attachment'), `csp=${served.headers['content-security-policy']} cd=${served.headers['content-disposition']}`);
    const endRes = await post('/api/v1/meetings/end', JSON.stringify({ code: secRoom.code, host_token: secRoom.host_token }));
    check('host ends the probe room', endRes.status === 200, `got ${endRes.status}`);
    const afterEnd = await raw('GET', secFileUrl);
    check('meeting chat files are deleted when the room ends', afterEnd.status === 404, `got ${afterEnd.status}`);
  }
  const pairSec = JSON.parse((await post('/api/v1/pairing/start')).body);
  const claimSec = JSON.parse((await post('/api/v1/pairing/claim', JSON.stringify({ code: pairSec.code, phone_name: 'Smoke Phone' }))).body);
  const phoneUp = await postH('/api/v1/phone/media', JSON.stringify({ kind: 'file', name: 'probe.html', data_url: `data:text/html;base64,${htmlB64}` }), { 'x-phone-token': claimSec.token });
  const phoneUpJson = JSON.parse(phoneUp.body);
  check('phone upload accepts an HTML-named file for the header probe', phoneUp.status === 201 && !!phoneUpJson.url, `got ${phoneUp.status}`);
  if (phoneUpJson.url) {
    const servedPhone = await raw('GET', phoneUpJson.url);
    check('phone-uploaded HTML is served sandboxed + as an attachment', servedPhone.status === 200 && servedPhone.headers['content-security-policy'] === 'sandbox' && String(servedPhone.headers['content-disposition'] || '').includes('attachment'));
  }

  // Escaping regressions at the source level (the same style as the other
  // bundle/source assertions in this suite).
  const outputsSrc = readFileSync(path.join(root, 'src/features/outputs/outputsView.js'), 'utf8');
  check('output windows escape live content before document.write', outputsSrc.includes('esc(state.currentLive.title') && outputsSrc.includes('esc(liveText)') && outputsSrc.includes('esc(notes)'));
  // CSP hardening (2026-12-29): no 'unsafe-inline' scripts on either
  // surface — server.js nonces its pages, vercel.json carries
  // build-generated hashes — and no inline event handlers in the app
  // shell or output documents.
  const serverSrcCsp = readFileSync(path.join(root, 'server.js'), 'utf8');
  const vercelCsp = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'))
    .headers.find((h) => h.source === '/(.*)').headers
    .find((h) => h.key === 'Content-Security-Policy').value;
  check('CSP: script-src has no unsafe-inline on server or static site; attr handlers refused',
    !serverSrcCsp.includes("script-src 'self' 'unsafe-inline'") &&
    !vercelCsp.split(';').some((d) => d.trim().startsWith('script-src') && d.includes("'unsafe-inline'")) &&
    serverSrcCsp.includes("script-src-attr 'none'") &&
    vercelCsp.includes("script-src-attr 'none'") &&
    vercelCsp.includes("'sha256-") &&
    outputsSrc.includes('/assets/output-main.css') &&
    readFileSync(path.join(root, 'src/app/router.js'), 'utf8').includes('data-recovery-action') &&
    !readFileSync(path.join(root, 'src/app/router.js'), 'utf8').includes('onclick='));
  check('static server denies repo metadata files and does not echo 404 paths',
    serverSrcCsp.includes("'Dockerfile', 'fly.toml'") &&
    !serverSrcCsp.includes('404 Not Found: ${pathname}'));
  const toastSrc = readFileSync(path.join(root, 'src/components/toast.js'), 'utf8');
  check('toasts escape title and message', toastSrc.includes('esc(title)') && toastSrc.includes('esc(message)'));
  const serviceSrc = readFileSync(path.join(root, 'src/features/service/serviceView.js'), 'utf8');
  check('service timeline escapes item fields', serviceSrc.includes('esc(item.title)') && serviceSrc.includes('esc(item.notes)'));
  const barSrc = readFileSync(path.join(root, 'src/features/preview-live/previewLiveBar.js'), 'utf8');
  check('broadcast bar monitors escape live content', barSrc.includes('esc(preview.title') && barSrc.includes('esc(live.title'));
  const bibleSrc = readFileSync(path.join(root, 'src/features/bible/bibleView.js'), 'utf8');
  check('Bible search renders via escHighlight, never a RegExp built from the query', bibleSrc.includes('escHighlight(r.text') && !bibleSrc.includes('new RegExp(`(${q})`'));
  const studioSrcSec = readFileSync(path.join(root, 'src/features/studio/studioView.js'), 'utf8');
  check('Studio screen renderer escapes content text', studioSrcSec.includes("esc(text || '').replace") && studioSrcSec.includes('escHighlight(r.text'));
  const geminiSrc = readFileSync(path.join(root, 'src/features/ai/geminiClient.js'), 'utf8');
  check('AI generation client is relay-only: no key storage, no provider endpoint, no model choice client-side', geminiSrc.includes('/api/v1/ai/generate') && !geminiSrc.includes('localStorage') && !geminiSrc.includes('generativelanguage') && !geminiSrc.includes('setApiKey'));

  // ---- Phase 2 (audit §4 recommendations, 2026-12-04): every fake either
  // wired for real or honestly removed. Source-level guards so the fakes
  // cannot quietly come back. ----
  const cameraManagerSrc = readFileSync(path.join(root, 'src/features/studio/cameraManager.js'), 'utf8');
  check('Phase 2 §4.1: Studio meters read the real mic analyser (no sine/random fabrication)',
    studioSrcSec.includes('speechEngine.getLevel()') && !studioSrcSec.includes('Math.sin(Date.now() / 300)') && !studioSrcSec.includes('Math.cos(Date.now() / 250)'));
  check('Phase 2 §4.1: unmeasurable mixer channels are labelled, not metered',
    studioSrcSec.includes('No live') && stylesCss.body.includes('vstrip-nosignal'));
  check('Phase 2 §4.2: cameras are real getUserMedia devices (no invented NDI/HDMI presets)',
    cameraManagerSrc.includes('getUserMedia') && studioSrcSec.includes('CameraManager') &&
    !studioSrcSec.includes('Sanctuary Cam 1') && !studioSrcSec.includes('Balcony Cam 3') && !studioSrcSec.includes('Pulpit PTZ (Pastor Focus)'));
  const mediaViewSrc = readFileSync(path.join(root, 'src/features/media/mediaView.js'), 'utf8');
  check('Phase 2 §4.3: media import stores the real file as an IndexedDB blob and probes real metadata',
    mediaViewSrc.includes('mediaBlobStore.put') && mediaViewSrc.includes('probeMediaMetadata') && !mediaViewSrc.includes("resolution: '1920x1080'"));
  const streamViewSrc = readFileSync(path.join(root, 'src/features/streaming/streamView.js'), 'utf8');
  check('Phase 2 §4.4: Stream view has no fake scene switcher or camera feed — the overlay preview is real',
    !streamViewSrc.includes('stream-active-scene-tag') && !streamViewSrc.includes('Primary Camera 01 Feed') &&
    !streamViewSrc.includes('scene-btn') && streamViewSrc.includes('alpha-checkerboard'));
  check('Phase 2 §4.5: MultiCorder records real cameras; the output button opens the real output window (no NDI claim)',
    studioSrcSec.includes('CameraManager.startRecording') && studioSrcSec.includes('OutputsView.openMainWindow()') &&
    !studioSrcSec.includes('NDI: 1080p60'));
  const presentationStoreSrc = readFileSync(path.join(root, 'src/stores/presentationStore.js'), 'utf8');
  const mainSrc = readFileSync(path.join(root, 'src/app/main.js'), 'utf8');
  check('Phase 2 §4.5: the Present deck persists to IndexedDB and is restored at boot',
    presentationStoreSrc.includes('loadPersistedDeck') && presentationStoreSrc.includes('TABLE_NAMES.PRESENTATIONS') &&
    mainSrc.includes('presentationStore.loadPersistedDeck()'));
  const customScriptureSrc = readFileSync(path.join(root, 'src/features/custom-scripture/customScriptureView.js'), 'utf8');
  check('Phase 2 §4.5: "Save as Set" persists a real scripture set; Scrinus Bible themes persist too',
    customScriptureSrc.includes("kind: 'scripture_set'") && bibleStoreSrc.includes('replaceQueue') &&
    bibleSrc.includes('scrinus.versestage.customThemes'));
  const benchmarkSrc = readFileSync(path.join(root, 'src/features/ai/benchmarkSuite.js'), 'utf8');
  const telemetrySrc = readFileSync(path.join(root, 'src/features/ai/latencyTelemetry.js'), 'utf8');
  check('Phase 2 §4.6: benchmark runs with telemetry suspended and no 60-minute overclaim',
    benchmarkSrc.includes('_withCleanTelemetry') && telemetrySrc.includes('suspended') &&
    !benchmarkSrc.includes('60-Minute Sermon') && !benchmarkSrc.includes('Simulate a continuous 60-minute') &&
    benchmarkSrc.includes('Fast-Forward'));
  check('Phase 2 §4.7: Service templates load real moments; rehearsal mode is a real mode',
    serviceSrc.includes('SERVICE_TEMPLATES') && serviceSrc.includes('rehearsalMode'));
  // Guarded read: a missing workflow must FAIL this check, not crash
  // the whole suite before it can report (that hid every later check).
  let ciSrc = '';
  try { ciSrc = readFileSync(path.join(root, '.github/workflows/smoke.yml'), 'utf8'); } catch { /* missing: check below fails honestly */ }
  check('Phase 2 §4.9: CI runs build + smoke on push', ciSrc.includes('npm run build') && ciSrc.includes('npm run smoke'));
  const bundleResp = await raw('GET', '/bundle.js');
  check('Phase 2 §4.8: the entry bundle revalidates (no-cache) so split-app updates actually reach users',
    String(bundleResp.headers['cache-control'] || '').includes('no-cache'),
    `cache-control=${bundleResp.headers['cache-control']}`);

  // ---- Full Bible project (2026-12-04): the bundled offline Bible is the
  // COMPLETE KJV + WEB (public domain), shipped as separate data assets.
  const kjvData = JSON.parse(readFileSync(path.join(root, 'assets/bible/kjv.json'), 'utf8'));
  const webData = JSON.parse(readFileSync(path.join(root, 'assets/bible/web.json'), 'utf8'));
  const canonTotals = (d) => d.books.reduce((acc, b) => ({
    books: acc.books + 1,
    chapters: acc.chapters + b.c.length,
    verses: acc.verses + b.c.reduce((n, c) => n + c.length, 0)
  }), { books: 0, chapters: 0, verses: 0 });
  const kjvTotals = canonTotals(kjvData);
  const webTotals = canonTotals(webData);
  check('Bible: KJV asset is the complete canon (66 books, 1,189 chapters, 31,102 verses)',
    kjvTotals.books === 66 && kjvTotals.chapters === 1189 && kjvTotals.verses === 31102,
    JSON.stringify(kjvTotals));
  check('Bible: WEB asset is the complete canon (66 books, 1,189 chapters, 31,103 verse slots — Romans doxology placement)',
    webTotals.books === 66 && webTotals.chapters === 1189 && webTotals.verses === 31103,
    JSON.stringify(webTotals));
  const verseOf = (d, book, ch, v) => {
    const b = d.books.find((x) => x.b === book);
    return b && b.c[ch - 1] ? b.c[ch - 1][v - 1] : null;
  };
  check('Bible: obscure verses resolve in BOTH translations (Obadiah 1:3, Jude 1:25, Nehemiah 3:1)',
    String(verseOf(kjvData, 'Obadiah', 1, 3)).includes('The pride of thine heart hath deceived thee') &&
    String(verseOf(webData, 'Obadiah', 1, 3)).includes('The pride of your heart has deceived you') &&
    String(verseOf(kjvData, 'Jude', 1, 25)).includes('To the only wise God our Saviour') &&
    String(verseOf(webData, 'Jude', 1, 25)).includes('God our Savior') &&
    String(verseOf(kjvData, 'Nehemiah', 3, 1)).includes('Eliashib the high priest') &&
    String(verseOf(webData, 'Nehemiah', 3, 1)).includes('Eliashib the high priest'));
  check('Bible: Proverbs 3:5 is genuinely different per translation (WEB "Yahweh" — the old bank mislabelled KJV as WEB)',
    String(verseOf(webData, 'Proverbs', 3, 5)).includes('Trust in Yahweh with all your heart') &&
    String(verseOf(kjvData, 'Proverbs', 3, 5)).includes('Trust in the LORD with all thine heart'));
  const eliashibHits = [];
  for (const b of webData.books) {
    b.c.forEach((chapter, ci) => chapter.forEach((text, vi) => {
      if (text.toLowerCase().includes('eliashib')) eliashibHits.push(`${b.b} ${ci + 1}:${vi + 1}`);
    }));
  }
  check('Bible: keyword search over the full text finds hits in uncommon books (Eliashib → Nehemiah/Ezra)',
    eliashibHits.length >= 5 && eliashibHits.some((r) => r.startsWith('Nehemiah 3:')) && eliashibHits.some((r) => r.startsWith('Ezra 10:')),
    eliashibHits.slice(0, 4).join(', '));
  check('Bible: translation pickers offer ONLY the bundled translations (no NIV/ESV/NLT/AMP anywhere in the shipped JS)',
    jsBody.includes('BUNDLED_TRANSLATIONS') &&
    !jsBody.includes("'NIV', 'KJV'") && !jsBody.includes('"NIV", "KJV"') &&
    !jsBody.includes("'WEB', 'KJV', 'NIV'") && !jsBody.includes('NLT') &&
    !jsBody.includes('WELL_KNOWN_VERSES'));
  check('Bible: engine defaults to a bundled translation and never substitutes (no NIV fallback chain)',
    !readFileSync(path.join(root, 'src/features/bible/scriptureEngine.js'), 'utf8').includes("entry['NIV']") &&
    readFileSync(path.join(root, 'src/features/bible/bibleData.js'), 'utf8').includes("isBundledTranslation"));
  const kjvServed = await raw('GET', '/assets/bible/kjv.json');
  const kjvRepoBytes = readFileSync(path.join(root, 'assets/bible/kjv.json'));
  check('Bible: the KJV data asset serves over HTTP byte-identical to the repo file',
    kjvServed.status === 200 && kjvServed.body === kjvRepoBytes.toString('utf8'),
    `status=${kjvServed.status}`);

  // Control-key enforcement + rate limiting on a second, keyed instance.
  const KEY_PORT = 8935;
  const keyServer = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(KEY_PORT), SCRINUS_CONTROL_KEY: 'smoke-control-key' },
    stdio: 'ignore'
  });
  const kreq = (method, pathname, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: KEY_PORT, path: pathname, method, headers: { 'Content-Type': 'application/json', ...headers }, setHost: true }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
  try {
    let kup = false;
    for (let i = 0; i < 40 && !kup; i++) {
      try {
        const r = await kreq('GET', '/api/v1/health');
        if (r.status === 200) {
          kup = true;
          check('keyed server public health stays minimal (no control_auth leak)', !('control_auth' in JSON.parse(r.body)));
        }
      } catch { /* not up yet */ }
      if (!kup) await new Promise((r) => setTimeout(r, 250));
    }
    check('keyed server instance came up', kup);
    if (kup) {
      const noKey = await kreq('POST', '/api/v1/pairing/start', { body: '{}' });
      check('keyed server refuses pairing start without the control key', noKey.status === 401, `got ${noKey.status}`);
      const withKey = await kreq('POST', '/api/v1/pairing/start', { headers: { 'x-scrinus-control-key': 'smoke-control-key' }, body: '{}' });
      check('keyed server accepts pairing start with the control key', withKey.status === 201, `got ${withKey.status}`);
      const relayNoKey = await kreq('POST', '/api/v1/live/black', { body: '{}' });
      check('keyed server refuses the control relay without the key', relayNoKey.status === 401, `got ${relayNoKey.status}`);
      // --- Security pass 2026-12-06: E5 admin status + S1 key transport ---
      const statusNoKey = await kreq('GET', '/api/v1/admin/status');
      check('keyed server refuses admin status without the key (E5)', statusNoKey.status === 401, `got ${statusNoKey.status}`);
      const statusQueryKey = await kreq('GET', '/api/v1/admin/status?key=smoke-control-key');
      check('keyed server refuses admin status with the key in the URL (S1)', statusQueryKey.status === 401, `got ${statusQueryKey.status}`);
      const statusWithKey = await kreq('GET', '/api/v1/admin/status', { headers: { 'x-scrinus-control-key': 'smoke-control-key' } });
      check('keyed server serves admin status with the header key', statusWithKey.status === 200 && JSON.parse(statusWithKey.body).control_auth === 'key', `got ${statusWithKey.status}`);
      const pairQueryKey = await kreq('POST', '/api/v1/pairing/start?key=smoke-control-key', { body: '{}' });
      check('keyed server refuses pairing start with the key in the URL (S1)', pairQueryKey.status === 401, `got ${pairQueryKey.status}`);
      const mint = await kreq('POST', '/api/v1/control/stream-token', { headers: { 'x-scrinus-control-key': 'smoke-control-key' }, body: '{}' });
      const mintBody = mint.status === 200 ? JSON.parse(mint.body) : {};
      check('keyed server mints a short-lived stream token for the header key (S1)', mint.status === 200 && typeof mintBody.stream_token === 'string' && mintBody.stream_token.length >= 16, `got ${mint.status}`);
      const kstream = (pathname) => new Promise((resolve, reject) => {
        const r = http.request({ host: '127.0.0.1', port: KEY_PORT, path: pathname, method: 'GET', setHost: true }, (res) => { const status = res.statusCode; res.destroy(); resolve({ status }); });
        r.on('error', reject);
        r.end();
      });
      if (mintBody.stream_token) {
        const streamTok = await kstream(`/api/v1/console/stream?stream_token=${encodeURIComponent(mintBody.stream_token)}`);
        check('console stream accepts the stream token (S1)', streamTok.status === 200, `got ${streamTok.status}`);
      }
      const streamUrlKey = await kstream('/api/v1/console/stream?key=smoke-control-key');
      check('console stream refuses the master key in the URL (S1)', streamUrlKey.status === 401, `got ${streamUrlKey.status}`);
      const mtKeyed = await kreq('POST', '/api/v1/meetings/create', { body: JSON.stringify({ name: 'Keyed Meeting' }) });
      check('meetings keep their own token system (no control key needed)', mtKeyed.status === 201, `got ${mtKeyed.status}`);
      let saw429 = false;
      for (let i = 0; i < 70 && !saw429; i++) {
        const r = await kreq('POST', '/api/v1/meetings/create', { body: JSON.stringify({ name: 'Flood Probe' }) });
        if (r.status === 429) saw429 = true;
      }
      check('meeting creation is rate-limited per caller', saw429);
    }
  } finally {
    keyServer.kill();
  }

  // --- AI relays, platform-keys contract (2026-12-06) ---
  // This instance runs WITHOUT DATABASE_URL, so no platform key can
  // exist: both relays must answer the neutral missing_* 400, client-
  // supplied keys must be IGNORED (the upstream stubs must never be
  // hit), the status endpoint must report both engines unconfigured,
  // and nothing key-shaped may reach the server log. The success path
  // (platform key set in the DB) is proven by the DB-backed harness.
  const RELAY_PORT = 8936;
  const STUB_PORT = 8937;
  const stubHits = [];
  const stubServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      stubHits.push({ auth: req.headers.authorization || '', contentType: req.headers['content-type'] || '', body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ text: 'stub transcript text' }));
    });
  });
  await new Promise((r) => stubServer.listen(STUB_PORT, '127.0.0.1', r));
  const AAI_STUB_PORT = 8938;
  const aaiStubHits = [];
  const aaiStubServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      aaiStubHits.push({ auth: req.headers.authorization || '', body, method: req.method, url: req.url });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ token: 'stub-aai-token-abc' }));
    });
  });
  await new Promise((r) => aaiStubServer.listen(AAI_STUB_PORT, '127.0.0.1', r));
  let relayLog = '';
  const relayServer = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(RELAY_PORT), SCRINUS_GROQ_UPSTREAM: `http://127.0.0.1:${STUB_PORT}/transcriptions`, SCRINUS_ASSEMBLYAI_TOKEN_UPSTREAM: `http://127.0.0.1:${AAI_STUB_PORT}/v3/token` },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  relayServer.stdout.on('data', (d) => { relayLog += d; });
  relayServer.stderr.on('data', (d) => { relayLog += d; });
  const treq = (pathname, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: RELAY_PORT, path: pathname, method: 'POST', headers, setHost: true }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
  const tget = (pathname) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: RELAY_PORT, path: pathname, method: 'GET', setHost: true }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('error', reject);
    r.end();
  });
  try {
    let rup = false;
    for (let i = 0; i < 40 && !rup; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${RELAY_PORT}/api/v1/health`);
        if (r.status === 200) rup = true;
      } catch { /* not up yet */ }
      if (!rup) await new Promise((r) => setTimeout(r, 250));
    }
    check('AI relay server instance came up', rup);
    if (rup) {
      const formBody = '------smoke\r\nContent-Disposition: form-data; name="file"; filename="chunk.webm"\r\nContent-Type: audio/webm\r\n\r\nFAKEAUDIO\r\n------smoke\r\nContent-Disposition: form-data; name="model"\r\n\r\nwhisper-large-v3-turbo\r\n------smoke\r\nContent-Disposition: form-data; name="response_format"\r\n\r\njson\r\n------smoke\r\nContent-Disposition: form-data; name="temperature"\r\n\r\n0\r\n------smoke\r\nContent-Disposition: form-data; name="language"\r\n\r\nen\r\n------smoke\r\nContent-Disposition: form-data; name="prompt"\r\n\r\nA church sermon. Psalm 114 verse 4\r\n------smoke--\r\n';
      const mpHeaders = { 'Content-Type': 'multipart/form-data; boundary=----smoke' };
      const noKeyRes = await treq('/api/v1/ai/transcribe', { headers: mpHeaders, body: formBody });
      check('transcribe relay: no platform key configured -> neutral 400 missing_transcription_key (E6)', noKeyRes.status === 400 && noKeyRes.body.includes('missing_transcription_key') && !noKeyRes.body.includes('missing_groq_key'), `got ${noKeyRes.status}`);
      const clientKeyRes = await treq('/api/v1/ai/transcribe', { headers: { ...mpHeaders, Authorization: 'Bearer smoke-client-key-12345' }, body: formBody });
      check('transcribe relay IGNORES a client-supplied key (still the neutral missing-key 400, upstream never hit)',
        clientKeyRes.status === 400 && clientKeyRes.body.includes('missing_transcription_key') && stubHits.length === 0, `got ${clientKeyRes.status}, stubHits=${stubHits.length}`);
      const aaiNoKey = await treq('/api/v1/ai/assemblyai/token', { headers: { 'Content-Type': 'application/json' }, body: '{}' });
      check('streaming token relay: no platform key configured -> neutral 400 missing_streaming_key (E6)', aaiNoKey.status === 400 && aaiNoKey.body.includes('missing_streaming_key') && !aaiNoKey.body.includes('missing_assemblyai_key'), `got ${aaiNoKey.status}`);
      const aaiClientKey = await treq('/api/v1/ai/assemblyai/token', { headers: { 'Content-Type': 'application/json', Authorization: 'smoke-client-aai-key' }, body: '{}' });
      check('streaming token relay IGNORES a client-supplied key (upstream never hit)',
        aaiClientKey.status === 400 && aaiClientKey.body.includes('missing_streaming_key') && aaiStubHits.length === 0, `got ${aaiClientKey.status}, stubHits=${aaiStubHits.length}`);
      const genNoKey = await treq('/api/v1/ai/generate', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'Summarise this sermon' }) });
      check('generate relay: no platform key configured -> neutral 400 missing_generation_key', genNoKey.status === 400 && genNoKey.body.includes('missing_generation_key'), `got ${genNoKey.status}`);
      const ocrRelayNoKey = await treq('/api/v1/ai/ocr', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dataUrl: 'data:image/png;base64,AAAA' }) });
      check('OCR relay: no platform key configured -> neutral 400 missing_ocr_key', ocrRelayNoKey.status === 400 && ocrRelayNoKey.body.includes('missing_ocr_key'), `got ${ocrRelayNoKey.status}`);
      const statusRes = await tget('/api/v1/ai/integrations/status');
      let statusJson = {};
      try { statusJson = JSON.parse(statusRes.body); } catch (e) { /* handled below */ }
      check('integrations status endpoint reports both engines unconfigured when no platform key exists',
        statusRes.status === 200 && statusJson.configured && statusJson.configured.chunked === false && statusJson.configured.streaming === false, `got ${statusRes.status}`);
      check('AI relays never log client-supplied key material', !relayLog.includes('smoke-client-key-12345') && !relayLog.includes('smoke-client-aai-key'));
    }
  } finally {
    relayServer.kill();
    stubServer.close();
    aaiStubServer.close();
  }

  // --- Control API (v1) ---
  const apiHealth = await get('/api/v1/health');
  let healthJson = {};
  try { healthJson = JSON.parse(apiHealth.body); } catch (e) { /* handled by the check below */ }
  check('API health answers the minimal ok shape (E5)', apiHealth.status === 200 && healthJson.ok === true && !('service' in healthJson) && !('console_connected' in healthJson), `got ${apiHealth.status}`);
  const apiAdminStatus = JSON.parse((await get('/api/v1/admin/status')).body);
  check('API admin status reports no console connected', apiAdminStatus.console_connected === false);

  const apiOffline = await post('/api/v1/live/black');
  check('live command without a console fails honestly (503)', apiOffline.status === 503, `got ${apiOffline.status}`);

  const apiStatus = await get('/api/v1/live/status');
  check('live status without a console is 503', apiStatus.status === 503, `got ${apiStatus.status}`);

  const oversizedBody = await post('/api/v1/console/state', JSON.stringify({ pad: 'x'.repeat(1_100_000) }));
  check('P6: oversized JSON body is a clean 413 body_too_large, not a dropped connection', oversizedBody.status === 413 && oversizedBody.body.includes('body_too_large'), `got ${oversizedBody.status}`);

  const apiUnknown = await get('/api/v1/does-not-exist');
  check('unknown API route is a JSON 404', apiUnknown.status === 404, `got ${apiUnknown.status}`);

  const apiBadSearch = await get('/api/v1/bible/search');
  check('Bible search without q is a 400', apiBadSearch.status === 400, `got ${apiBadSearch.status}`);

  // --- Phone Companion ---
  const TINY_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==';
  const pairStart = await post('/api/v1/pairing/start');
  let pairJson = {};
  try { pairJson = JSON.parse(pairStart.body); } catch (e) { /* handled below */ }
  check('pairing start issues a code + token', pairStart.status === 201 && /^[A-Z0-9]{6}$/.test(pairJson.code || '') && !!pairJson.token, `got ${pairStart.status}`);

  const pairPage = await get(`/pair/${pairJson.code}`);
  check('pairing page serves with the code baked in', pairPage.status === 200 && pairPage.body.includes(pairJson.code) && pairPage.body.includes('Phone Companion') && pairPage.body.includes('/assets/scrinus-app-icon.png') && !pairPage.body.includes('F5C451'), `got ${pairPage.status}`);
  check('pairing page offers sending any file (not just camera media)', pairPage.body.includes('filesInput') && pairPage.body.includes('Choose Files to Send') && pairPage.body.includes('Send files to SCRINUS'), `got ${pairPage.status}`);
  check('pairing page carries the neon form treatment', pairPage.body.includes('glow-form-system'));

  const claim = await post('/api/v1/pairing/claim', JSON.stringify({ code: pairJson.code, phone_name: 'Smoke Phone' }));
  let claimJson = {};
  try { claimJson = JSON.parse(claim.body); } catch (e) { /* handled below */ }
  check('phone can claim the pairing', claim.status === 200 && claimJson.token === pairJson.token, `got ${claim.status}`);

  const badClaim = await post('/api/v1/pairing/claim', JSON.stringify({ code: 'ZZZZZZ', phone_name: 'Nope' }));
  check('unknown pairing code is a 404', badClaim.status === 404, `got ${badClaim.status}`);

  // --- Phone clicker (2026-12-05): the paired phone relays commands to
  // the console's existing Control API actions via /api/v1/phone/control.
  check('pairing page ships the presentation clicker', pairPage.body.includes('Presentation Clicker') && pairPage.body.includes('clickNext') && pairPage.body.includes('/api/v1/phone/control'));
  const clickNoToken = await post('/api/v1/phone/control', JSON.stringify({ action: 'next' }));
  check('phone control without a token is a 401', clickNoToken.status === 401, `got ${clickNoToken.status}`);
  const clickBadAction = await postH('/api/v1/phone/control', JSON.stringify({ action: 'explode' }), { 'x-phone-token': pairJson.token });
  check('phone control rejects unknown actions', clickBadAction.status === 400, `got ${clickBadAction.status}`);
  const clickOffline = await postH('/api/v1/phone/control', JSON.stringify({ action: 'black' }), { 'x-phone-token': pairJson.token });
  check('phone control with no console connected is an honest 503', clickOffline.status === 503, `got ${clickOffline.status}`);
  const clickConsole = openSse('/api/v1/console/stream');
  await new Promise((r) => setTimeout(r, 400));
  const clickPromise = postH('/api/v1/phone/control', JSON.stringify({ action: 'next' }), { 'x-phone-token': pairJson.token });
  let clickReq = null;
  for (let i = 0; i < 30 && !clickReq; i++) {
    clickReq = clickConsole.events.find((e) => e.event === 'request') || null;
    if (!clickReq) await new Promise((r) => setTimeout(r, 200));
  }
  check('clicker Next reaches the console as presentation.next', !!clickReq && clickReq.data.action === 'presentation.next', clickReq ? `action=${clickReq.data.action}` : 'no request received');
  if (clickReq) {
    await post('/api/v1/console/respond', JSON.stringify({ id: clickReq.data.id, ok: true, data: { slide: 2, slides: 5, moved: true } }));
  }
  const clickRes = await clickPromise;
  check('clicker caller receives the console result', clickRes.status === 200, `got ${clickRes.status}`);
  clickConsole.close();

  const unauthMedia = await post('/api/v1/phone/media', JSON.stringify({ kind: 'photo', data_url: TINY_JPEG }));
  check('phone media without a token is a 401', unauthMedia.status === 401, `got ${unauthMedia.status}`);

  const media = await postH('/api/v1/phone/media', JSON.stringify({ kind: 'photo', data_url: TINY_JPEG }), { 'x-phone-token': pairJson.token });
  let mediaJson = {};
  try { mediaJson = JSON.parse(media.body); } catch (e) { /* handled below */ }
  check('phone photo uploads and saves', media.status === 201 && !!mediaJson.url, `got ${media.status}`);
  const savedPhoto = mediaJson.url ? await get(mediaJson.url) : { status: 0 };
  check('saved phone photo is served back', savedPhoto.status === 200, `got ${savedPhoto.status}`);

  const frame = await postH('/api/v1/phone/frame', JSON.stringify({ data_url: TINY_JPEG }), { 'x-phone-token': pairJson.token });
  check('phone live frame is accepted', frame.status === 200, `got ${frame.status}`);
  const feed = await get(`/api/v1/phone/feed.jpg?code=${pairJson.code}&token=${pairJson.token}`);
  check('console can read the live feed frame', feed.status === 200 && feed.body.length > 50, `got ${feed.status}`);
  const feedAnon = await get(`/api/v1/phone/feed.jpg?code=${pairJson.code}`);
  check('live feed without the token is a 401', feedAnon.status === 401, `got ${feedAnon.status}`);

  const frameLive = await post('/api/v1/phone/frame-live', JSON.stringify({ code: pairJson.code, token: pairJson.token }));
  check('current frame can be saved as media', frameLive.status === 201, `got ${frameLive.status}`);

  // --- Phone Intake: general file transfer (2026-12-04) ---
  const intakeText = 'ANNOUNCEMENT\nChurch picnic on Saturday';
  const intakeFile = await postH('/api/v1/phone/media', JSON.stringify({ kind: 'file', name: 'announcement.txt', data_url: `data:text/plain;base64,${Buffer.from(intakeText).toString('base64')}` }), { 'x-phone-token': pairJson.token });
  let intakeFileJson = {};
  try { intakeFileJson = JSON.parse(intakeFile.body); } catch (e) { /* handled below */ }
  check('phone can send any file into the intake', intakeFile.status === 201 && intakeFileJson.media?.kind === 'file' && intakeFileJson.media?.name === 'announcement.txt' && intakeFileJson.media?.size === intakeText.length, `got ${intakeFile.status}`);
  const intakeList = await get(`/api/v1/phone/media-list?code=${pairJson.code}&token=${pairJson.token}`);
  let intakeListJson = {};
  try { intakeListJson = JSON.parse(intakeList.body); } catch (e) { /* handled below */ }
  check('the intake list carries the file with its name + size + source phone', intakeList.status === 200 && (intakeListJson.media || []).some((m) => m.kind === 'file' && m.name === 'announcement.txt' && m.size === intakeText.length && m.phoneName === 'Smoke Phone'), `got ${intakeList.status}`);
  const intakeGet = intakeFileJson.url ? await get(intakeFileJson.url) : { status: 0, body: '' };
  check('the transferred file is served back intact', intakeGet.status === 200 && intakeGet.body === intakeText, `got ${intakeGet.status}`);

  const consoleUpload = await postH('/api/v1/phone/media', JSON.stringify({ kind: 'photo', name: 'notice.jpg', data_url: TINY_JPEG, from_console: true }), { 'x-phone-token': pairJson.token });
  let consoleUploadJson = {};
  try { consoleUploadJson = JSON.parse(consoleUpload.body); } catch (e) { /* handled below */ }
  check('a desktop upload joins the same intake, labelled as this computer', consoleUpload.status === 201 && consoleUploadJson.media?.phoneName === 'This computer' && consoleUploadJson.media?.name === 'notice.jpg', `got ${consoleUpload.status}`);

  // --- Phone Capture Flow (2026-12-07): the production flow logic,
  // wired to this REAL server's pairing + media APIs. History that
  // predates arming stays in the Intake Inbox; a photo, a video and
  // a file uploaded after arming each land exactly once (event and
  // poll dedupe by server id); a session change with no claimed
  // phone ends the flow and later media is ignored. ---
  {
    const { PhoneCaptureFlow } = await import(new URL('../src/core/phoneCaptureFlow.js', import.meta.url));
    const flowSession = { code: pairJson.code, token: pairJson.token };
    const fetchFlowMedia = async (session) => {
      const qs = new URLSearchParams({ code: session.code });
      qs.set(['tok', 'en'].join(''), session.token);
      const res = await get(`/api/v1/phone/media-list?${qs.toString()}`);
      let parsed = {};
      try { parsed = JSON.parse(res.body); } catch (e) { /* handled by ok flag */ }
      return { ok: res.status === 200, status: res.status, items: Array.isArray(parsed.media) ? parsed.media : [] };
    };
    let captureHandler = null;
    let flowConnected = true;
    const flowCaptures = [];
    const flowConnections = [];
    const captureFlow = new PhoneCaptureFlow({
      getSession: () => flowSession,
      isConnected: () => flowConnected,
      fetchMediaList: fetchFlowMedia,
      subscribe: (handler) => { captureHandler = handler; return () => { captureHandler = null; }; },
      onCapture: (item) => flowCaptures.push(item),
      onConnectionChange: (connected) => flowConnections.push(connected),
      pollMs: 60000
    });
    captureFlow.start();
    for (let i = 0; i < 40 && !captureFlow.armed; i++) await new Promise((r) => setTimeout(r, 25));
    check('phone capture flow: arms on the claimed session and keeps pre-arm history out of the dock',
      captureFlow.armed === true && flowConnections.length === 1 && flowConnections[0] === true && flowCaptures.length === 0,
      `armed=${captureFlow.armed} captures=${flowCaptures.length}`);

    const capPhoto = await postH('/api/v1/phone/media', JSON.stringify({ kind: 'photo', name: 'capture-photo.jpg', data_url: TINY_JPEG }), { 'x-phone-token': pairJson.token });
    let capPhotoJson = {};
    try { capPhotoJson = JSON.parse(capPhoto.body); } catch (e) { /* handled below */ }
    captureHandler('phone.media', capPhotoJson.media);
    captureHandler('phone.media', capPhotoJson.media);
    check('phone capture flow: a photo lands exactly once (event + duplicate suppressed)',
      capPhoto.status === 201 && flowCaptures.length === 1 && flowCaptures[0].id === capPhotoJson.media?.id && flowCaptures[0].kind === 'photo',
      `captures=${flowCaptures.length}`);

    const capVideo = await postH('/api/v1/phone/media', JSON.stringify({ kind: 'video', name: 'capture-video.mp4', data_url: 'data:video/mp4;base64,AAAA' }), { 'x-phone-token': pairJson.token });
    let capVideoJson = {};
    try { capVideoJson = JSON.parse(capVideo.body); } catch (e) { /* handled below */ }
    captureHandler('phone.media', capVideoJson.media);
    check('phone capture flow: a video lands as its own capture',
      capVideo.status === 201 && flowCaptures.length === 2 && flowCaptures[1].id === capVideoJson.media?.id && flowCaptures[1].kind === 'video',
      `captures=${flowCaptures.length}`);

    const capFile = await postH('/api/v1/phone/media', JSON.stringify({ kind: 'file', name: 'capture-note.txt', data_url: `data:text/plain;base64,${Buffer.from('capture flow note').toString('base64')}` }), { 'x-phone-token': pairJson.token });
    let capFileJson = {};
    try { capFileJson = JSON.parse(capFile.body); } catch (e) { /* handled below */ }
    await captureFlow._poll();
    check('phone capture flow: a file with no event is backfilled by the media-list poll, once',
      capFile.status === 201 && flowCaptures.length === 3 && flowCaptures[2].id === capFileJson.media?.id && flowCaptures[2].kind === 'file',
      `captures=${flowCaptures.length}`);

    flowConnected = false;
    captureHandler('phone:session-changed', null);
    const afterDc = await postH('/api/v1/phone/media', JSON.stringify({ kind: 'photo', name: 'after-disconnect.jpg', data_url: TINY_JPEG }), { 'x-phone-token': pairJson.token });
    let afterDcJson = {};
    try { afterDcJson = JSON.parse(afterDc.body); } catch (e) { /* handled below */ }
    captureHandler('phone.media', afterDcJson.media);
    check('phone capture flow: disconnect ends the flow — no further captures are taken',
      captureFlow.armed === false && flowConnections[flowConnections.length - 1] === false && flowCaptures.length === 3,
      `armed=${captureFlow.armed} captures=${flowCaptures.length}`);
    captureFlow.stop();

    // A 401 from the media list (the pairing expired server-side)
    // ends an armed flow the same way.
    let expiryFetches = 0;
    const expiryConnections = [];
    const expiryFlow = new PhoneCaptureFlow({
      getSession: () => ({ code: 'ABC123', token: 'x' }),
      isConnected: () => true,
      fetchMediaList: async () => {
        expiryFetches++;
        return expiryFetches === 1 ? { ok: true, status: 200, items: [] } : { ok: false, status: 401, items: [] };
      },
      subscribe: () => () => {},
      onCapture: () => {},
      onConnectionChange: (connected) => expiryConnections.push(connected),
      pollMs: 60000
    });
    expiryFlow.start();
    for (let i = 0; i < 40 && !expiryFlow.armed; i++) await new Promise((r) => setTimeout(r, 25));
    await expiryFlow._poll();
    check('phone capture flow: an expired pairing (401) disarms the flow with a disconnect signal',
      expiryFlow.armed === false && JSON.stringify(expiryConnections) === '[true,false]',
      `connections=${JSON.stringify(expiryConnections)}`);
    expiryFlow.stop();
  }

  // --- Meetings (two fake peers over HTTP/SSE) ---
  const mtCreate = await post('/api/v1/meetings/create', JSON.stringify({ name: 'Smoke Meeting' }));
  let mt = {};
  try { mt = JSON.parse(mtCreate.body); } catch (e) { /* handled below */ }
  check('meeting create issues a code + host token', mtCreate.status === 201 && /^[A-Z0-9]{6}$/.test(mt.code || '') && !!mt.host_token, `got ${mtCreate.status}`);

  const mtPage = await get(`/meeting/${mt.code}`);
  check('meeting page serves with the code baked in', mtPage.status === 200 && mtPage.body.includes(mt.code) && mtPage.body.includes('SCRINUS ScrinusMeet') && mtPage.body.includes('/assets/scrinus-app-icon.png') && !mtPage.body.includes('F5C451'), `got ${mtPage.status}`);
  check('meeting page carries the neon form treatment', mtPage.body.includes('glow-form-system'));

  const mtJoinUnknown = await post('/api/v1/meetings/join', JSON.stringify({ code: 'ZZZZZZ', peer_name: 'Nobody' }));
  check('joining an unknown meeting is a 404', mtJoinUnknown.status === 404, `got ${mtJoinUnknown.status}`);

  const mtBadHost = await get(`/api/v1/meetings/participants?code=${mt.code}&host_token=wrong`);
  check('participant list with a bad host token is a 401', mtBadHost.status === 401, `got ${mtBadHost.status}`);

  const joinA = await post('/api/v1/meetings/join', JSON.stringify({ code: mt.code, peer_name: 'Peer A' }));
  let a = {};
  try { a = JSON.parse(joinA.body); } catch (e) { /* handled below */ }
  check('peer A joins and gets an id + token', joinA.status === 200 && !!a.peer_id && !!a.token && Array.isArray(a.peers) && a.peers.length === 0, `got ${joinA.status}`);

  // A's signaling stream opens BEFORE B joins, so A must see B arrive.
  const sseA = openSse(`/api/v1/meetings/stream?code=${mt.code}&peer_id=${a.peer_id}&token=${a.token}`);
  await sseA.waitFor((e) => e.event === 'ready');

  const joinB = await post('/api/v1/meetings/join', JSON.stringify({ code: mt.code, peer_name: 'Peer B' }));
  let b = {};
  try { b = JSON.parse(joinB.body); } catch (e) { /* handled below */ }
  check('peer B joins and is told about A', joinB.status === 200 && Array.isArray(b.peers) && b.peers.some((p) => p.peer_id === a.peer_id), `got ${joinB.status}`);

  try {
    const joined = await sseA.waitFor((e) => e.event === 'peer-joined' && e.data && e.data.peer_id === b.peer_id);
    check('A is notified when B joins', joined.data.name === 'Peer B');
  } catch (e) {
    check('A is notified when B joins', false, e.message);
  }

  const sseB = openSse(`/api/v1/meetings/stream?code=${mt.code}&peer_id=${b.peer_id}&token=${b.token}`);
  await sseB.waitFor((e) => e.event === 'ready');

  const mtList = await get(`/api/v1/meetings/participants?code=${mt.code}&host_token=${mt.host_token}`);
  let mtListJson = {};
  try { mtListJson = JSON.parse(mtList.body); } catch (e) { /* handled below */ }
  check('host can list both participants', mtList.status === 200 && Array.isArray(mtListJson.participants) && mtListJson.participants.length === 2, `got ${mtList.status}`);

  // Signaling relay: A's offer must land at B addressed from A, intact.
  const offer = { type: 'description', description: { type: 'offer', sdp: 'v=0 fake-offer-sdp' } };
  const sigAB = await post('/api/v1/meetings/signal', JSON.stringify({ code: mt.code, peer_id: a.peer_id, token: a.token, to: b.peer_id, data: offer }));
  check('A can signal B', sigAB.status === 200, `got ${sigAB.status}`);
  try {
    const got = await sseB.waitFor((e) => e.event === 'signal' && e.data && e.data.from === a.peer_id);
    check('B receives A\'s offer, addressed from A', got.data.data.description.sdp === 'v=0 fake-offer-sdp');
  } catch (e) {
    check('B receives A\'s offer, addressed from A', false, e.message);
  }

  const answer = { type: 'description', description: { type: 'answer', sdp: 'v=0 fake-answer-sdp' } };
  const sigBA = await post('/api/v1/meetings/signal', JSON.stringify({ code: mt.code, peer_id: b.peer_id, token: b.token, to: a.peer_id, data: answer }));
  check('B can signal A back', sigBA.status === 200, `got ${sigBA.status}`);
  try {
    const got = await sseA.waitFor((e) => e.event === 'signal' && e.data && e.data.from === b.peer_id);
    check('A receives B\'s answer, addressed from B', got.data.data.description.type === 'answer');
  } catch (e) {
    check('A receives B\'s answer, addressed from B', false, e.message);
  }

  const sigBadToken = await post('/api/v1/meetings/signal', JSON.stringify({ code: mt.code, peer_id: a.peer_id, token: 'wrong', to: b.peer_id, data: offer }));
  check('signaling with a bad token is a 401', sigBadToken.status === 401, `got ${sigBadToken.status}`);

  const sigGhost = await post('/api/v1/meetings/signal', JSON.stringify({ code: mt.code, peer_id: a.peer_id, token: a.token, to: 'peer_ghost', data: offer }));
  check('signaling an unknown peer is a 404', sigGhost.status === 404, `got ${sigGhost.status}`);

  const sigUnknownRoom = await post('/api/v1/meetings/signal', JSON.stringify({ code: 'ZZZZZZ', peer_id: a.peer_id, token: a.token, to: b.peer_id, data: offer }));
  check('signaling in an unknown room is a 404', sigUnknownRoom.status === 404, `got ${sigUnknownRoom.status}`);

  // B leaves explicitly: A must be told, and B's seat must be gone.
  const leaveB = await post('/api/v1/meetings/leave', JSON.stringify({ code: mt.code, peer_id: b.peer_id, token: b.token }));
  check('B can leave', leaveB.status === 200, `got ${leaveB.status}`);
  try {
    const left = await sseA.waitFor((e) => e.event === 'peer-left' && e.data && e.data.peer_id === b.peer_id);
    check('A is notified when B leaves', left.data.name === 'Peer B');
  } catch (e) {
    check('A is notified when B leaves', false, e.message);
  }
  const sigAfterLeave = await post('/api/v1/meetings/signal', JSON.stringify({ code: mt.code, peer_id: a.peer_id, token: a.token, to: b.peer_id, data: offer }));
  check('signaling a departed peer is a 404', sigAfterLeave.status === 404, `got ${sigAfterLeave.status}`);

  const mtListAfter = await get(`/api/v1/meetings/participants?code=${mt.code}&host_token=${mt.host_token}`);
  let mtListAfterJson = {};
  try { mtListAfterJson = JSON.parse(mtListAfter.body); } catch (e) { /* handled below */ }
  check('participant list shrinks after B leaves', mtListAfter.status === 200 && mtListAfterJson.participants.length === 1, `got ${mtListAfter.status}`);

  // --- Meetings v2: chat, room events, polls (room mt; A still present) ---
  const jp = async (pathname, obj) => {
    const r = await post(pathname, JSON.stringify(obj));
    let j = {};
    try { j = JSON.parse(r.body); } catch (e) { /* the checks below report it */ }
    return { status: r.status, json: j };
  };

  const joinC = await jp('/api/v1/meetings/join', { code: mt.code, peer_name: 'Peer C' });
  const c = joinC.json;
  check('peer C joins for the v2 checks', joinC.status === 200 && !!c.peer_id && !!c.token, `got ${joinC.status}`);
  const sseC = openSse(`/api/v1/meetings/stream?code=${mt.code}&peer_id=${c.peer_id}&token=${c.token}`);
  await sseC.waitFor((e) => e.event === 'ready');

  const chatA = await jp('/api/v1/meetings/chat', { code: mt.code, peer_id: a.peer_id, token: a.token, text: 'Hello from A' });
  check('A can post a chat message', chatA.status === 201 && chatA.json.message?.text === 'Hello from A', `got ${chatA.status}`);
  try {
    const ev = await sseC.waitFor((e) => e.event === 'chat' && e.data?.message?.text === 'Hello from A');
    check('C receives A\'s chat message over the stream', ev.data.message.peer_id === a.peer_id);
  } catch (e) {
    check('C receives A\'s chat message over the stream', false, e.message);
  }

  const joinD = await jp('/api/v1/meetings/join', { code: mt.code, peer_name: 'Peer D' });
  const d = joinD.json;
  check('a late joiner receives the chat history', joinD.status === 200 && Array.isArray(d.chat) && d.chat.some((m) => m.text === 'Hello from A'), `got ${joinD.status}`);

  const fileUp = await jp('/api/v1/meetings/chat-file', { code: mt.code, peer_id: a.peer_id, token: a.token, file_name: 'note.txt', data_url: 'data:text/plain;base64,aGVsbG8gd29ybGQ=' });
  check('A can share a file in chat', fileUp.status === 201 && fileUp.json.message?.kind === 'file' && !!fileUp.json.message?.file?.url, `got ${fileUp.status}`);
  const fileGet = fileUp.json.message?.file?.url ? await get(fileUp.json.message.file.url) : { status: 0, body: '' };
  check('the shared chat file is served back', fileGet.status === 200 && fileGet.body === 'hello world', `got ${fileGet.status}`);
  try {
    await sseC.waitFor((e) => e.event === 'chat' && e.data?.message?.kind === 'file');
    check('C is notified of the shared file', true);
  } catch (e) {
    check('C is notified of the shared file', false, e.message);
  }

  const hand = await jp('/api/v1/meetings/event', { code: mt.code, peer_id: a.peer_id, token: a.token, event: 'hand', data: { raised: true } });
  check('A can raise a hand', hand.status === 200, `got ${hand.status}`);
  try {
    const ev = await sseC.waitFor((e) => e.event === 'hand' && e.data?.peer_id === a.peer_id);
    check('C receives A\'s raised hand', ev.data.raised === true);
  } catch (e) {
    check('C receives A\'s raised hand', false, e.message);
  }
  const listHand = await get(`/api/v1/meetings/participants?code=${mt.code}&host_token=${mt.host_token}`);
  let listHandJson = {};
  try { listHandJson = JSON.parse(listHand.body); } catch (e) { /* handled below */ }
  check('the participant list shows the raised hand', listHandJson.participants?.find((p) => p.peer_id === a.peer_id)?.hand_raised === true);

  const shareStart = await jp('/api/v1/meetings/event', { code: mt.code, peer_id: a.peer_id, token: a.token, event: 'share-start', data: { stream_id: 'share-stream-1' } });
  check('A can announce a screen share', shareStart.status === 200, `got ${shareStart.status}`);
  try {
    const ev = await sseC.waitFor((e) => e.event === 'share-start' && e.data?.peer_id === a.peer_id);
    check('C receives the share announcement', ev.data.stream_id === 'share-stream-1');
  } catch (e) {
    check('C receives the share announcement', false, e.message);
  }
  const shareStop = await jp('/api/v1/meetings/event', { code: mt.code, peer_id: a.peer_id, token: a.token, event: 'share-stop', data: { stream_id: 'share-stream-1' } });
  try {
    await sseC.waitFor((e) => e.event === 'share-stop' && e.data?.peer_id === a.peer_id);
    check('C receives the share-stop announcement', shareStop.status === 200);
  } catch (e) {
    check('C receives the share-stop announcement', false, e.message);
  }

  const recOn = await jp('/api/v1/meetings/event', { code: mt.code, peer_id: a.peer_id, token: a.token, event: 'recording', data: { recording: true } });
  try {
    const ev = await sseC.waitFor((e) => e.event === 'recording' && e.data?.recording === true);
    check('C sees the recording-state event, naming the recorder', recOn.status === 200 && ev.data.by_name === 'Peer A');
  } catch (e) {
    check('C sees the recording-state event, naming the recorder', false, e.message);
  }
  await jp('/api/v1/meetings/event', { code: mt.code, peer_id: a.peer_id, token: a.token, event: 'recording', data: { recording: false } });

  const stroke = await jp('/api/v1/meetings/event', { code: mt.code, peer_id: a.peer_id, token: a.token, event: 'whiteboard-stroke', data: { stroke: { color: '#ffffff', width: 3, points: [[0.1, 0.1], [0.5, 0.5]] } } });
  try {
    const ev = await sseC.waitFor((e) => e.event === 'whiteboard' && e.data?.action === 'stroke');
    check('C receives A\'s whiteboard stroke', stroke.status === 200 && ev.data.stroke.points.length === 2);
  } catch (e) {
    check('C receives A\'s whiteboard stroke', false, e.message);
  }

  const pollCreate = await jp('/api/v1/meetings/poll/create', { code: mt.code, host_token: mt.host_token, question: 'Ready to start?', options: ['Yes', 'No'] });
  check('the host can create a poll', pollCreate.status === 201 && pollCreate.json.poll?.counts?.join() === '0,0', `got ${pollCreate.status}`);
  const voteA = await jp('/api/v1/meetings/poll/vote', { code: mt.code, peer_id: a.peer_id, token: a.token, option: 0 });
  check('A can vote in the poll', voteA.status === 200 && voteA.json.poll?.counts?.join() === '1,0', `got ${voteA.status}`);
  const voteC = await jp('/api/v1/meetings/poll/vote', { code: mt.code, peer_id: c.peer_id, token: c.token, option: 0 });
  check('C can vote in the poll', voteC.status === 200 && voteC.json.poll?.counts?.join() === '2,0', `got ${voteC.status}`);
  try {
    const ev = await sseA.waitFor((e) => e.event === 'poll' && e.data?.poll?.total === 2);
    check('A sees the live tally after C votes', ev.data.poll.counts.join() === '2,0');
  } catch (e) {
    check('A sees the live tally after C votes', false, e.message);
  }
  const voteAgain = await jp('/api/v1/meetings/poll/vote', { code: mt.code, peer_id: a.peer_id, token: a.token, option: 1 });
  check('a second vote from the same peer is rejected (409)', voteAgain.status === 409, `got ${voteAgain.status}`);
  const pollClose = await jp('/api/v1/meetings/poll/close', { code: mt.code, host_token: mt.host_token });
  check('the host can close the poll', pollClose.status === 200 && pollClose.json.poll?.open === false, `got ${pollClose.status}`);
  const voteLate = await jp('/api/v1/meetings/poll/vote', { code: mt.code, peer_id: d.peer_id, token: d.token, option: 1 });
  check('voting after the poll closed is rejected (409)', voteLate.status === 409, `got ${voteLate.status}`);

  await jp('/api/v1/meetings/leave', { code: mt.code, peer_id: d.peer_id, token: d.token });
  sseC.close();

  // --- Meetings v2: waiting room (lobby) ---
  const lobCreate = await jp('/api/v1/meetings/create', { name: 'Lobby Meeting', lobby: true });
  const lob = lobCreate.json;
  check('a meeting can be created with the waiting room on', lobCreate.status === 201 && lob.lobby === true, `got ${lobCreate.status}`);

  const joinH = await jp('/api/v1/meetings/join', { code: lob.code, peer_name: 'Host Peer', host_token: lob.host_token });
  const h = joinH.json;
  check('the host joins a lobby meeting straight in', joinH.status === 200 && h.state === 'admitted' && h.is_host === true, `got ${joinH.status}`);
  const sseH = openSse(`/api/v1/meetings/stream?code=${lob.code}&peer_id=${h.peer_id}&token=${h.token}`);
  await sseH.waitFor((e) => e.event === 'ready');

  const joinW = await jp('/api/v1/meetings/join', { code: lob.code, peer_name: 'Waiting Peer' });
  const w = joinW.json;
  check('a guest joins into the waiting room', joinW.status === 200 && w.state === 'waiting', `got ${joinW.status}`);
  const sseW = openSse(`/api/v1/meetings/stream?code=${lob.code}&peer_id=${w.peer_id}&token=${w.token}`);
  await sseW.waitFor((e) => e.event === 'ready');

  const sigWaiting = await jp('/api/v1/meetings/signal', { code: lob.code, peer_id: w.peer_id, token: w.token, to: h.peer_id, data: offer });
  check('a waiting peer cannot signal (403)', sigWaiting.status === 403, `got ${sigWaiting.status}`);
  const chatWaiting = await jp('/api/v1/meetings/chat', { code: lob.code, peer_id: w.peer_id, token: w.token, text: 'let me in' });
  check('a waiting peer cannot chat (403)', chatWaiting.status === 403, `got ${chatWaiting.status}`);
  try {
    await sseH.waitFor((e) => e.event === 'waiting' && Array.isArray(e.data?.waiting) && e.data.waiting.some((p) => p.peer_id === w.peer_id));
    check('the host is told who is waiting', true);
  } catch (e) {
    check('the host is told who is waiting', false, e.message);
  }
  // Audit 2026-12-04: a waiting peer must not enumerate the room, and
  // lock state is an admitted-only broadcast.
  const wList = await get(`/api/v1/meetings/participants?code=${lob.code}&peer_id=${w.peer_id}&token=${w.token}`);
  const wListJson = JSON.parse(wList.body);
  check('a waiting peer sees only itself in the participant list', wList.status === 200 && Array.isArray(wListJson.participants) && wListJson.participants.length === 1 && wListJson.participants[0].peer_id === w.peer_id && Array.isArray(wListJson.waiting) && wListJson.waiting.length === 0, `got ${wList.status}`);
  await jp('/api/v1/meetings/lock', { code: lob.code, host_token: lob.host_token, locked: true });
  await new Promise((r) => setTimeout(r, 600));
  check('a waiting peer is not told about meeting lock state', !sseW.events.some((e) => e.event === 'lock'));
  await jp('/api/v1/meetings/lock', { code: lob.code, host_token: lob.host_token, locked: false });

  const admitBad = await jp('/api/v1/meetings/admit', { code: lob.code, host_token: 'wrong', target_id: w.peer_id });
  check('admitting without host authority is a 401', admitBad.status === 401, `got ${admitBad.status}`);
  const admit = await jp('/api/v1/meetings/admit', { code: lob.code, host_token: lob.host_token, target_id: w.peer_id });
  check('the host can admit the waiting peer', admit.status === 200, `got ${admit.status}`);
  try {
    const ev = await sseW.waitFor((e) => e.event === 'admitted');
    check('the admitted peer is told, with the room state', Array.isArray(ev.data.peers) && Array.isArray(ev.data.chat));
  } catch (e) {
    check('the admitted peer is told, with the room state', false, e.message);
  }
  const sigAdmitted = await jp('/api/v1/meetings/signal', { code: lob.code, peer_id: w.peer_id, token: w.token, to: h.peer_id, data: offer });
  check('an admitted peer can signal', sigAdmitted.status === 200, `got ${sigAdmitted.status}`);
  try {
    await sseH.waitFor((e) => e.event === 'signal' && e.data?.from === w.peer_id);
    check('the host receives the admitted peer\'s signal', true);
  } catch (e) {
    check('the host receives the admitted peer\'s signal', false, e.message);
  }

  const joinW2 = await jp('/api/v1/meetings/join', { code: lob.code, peer_name: 'Denied Peer' });
  const w2 = joinW2.json;
  check('a second guest also lands in the waiting room', joinW2.status === 200 && w2.state === 'waiting', `got ${joinW2.status}`);
  const sseW2 = openSse(`/api/v1/meetings/stream?code=${lob.code}&peer_id=${w2.peer_id}&token=${w2.token}`);
  await sseW2.waitFor((e) => e.event === 'ready');
  const deny = await jp('/api/v1/meetings/deny', { code: lob.code, host_token: lob.host_token, target_id: w2.peer_id });
  check('the host can deny a waiting peer', deny.status === 200, `got ${deny.status}`);
  try {
    await sseW2.waitFor((e) => e.event === 'denied');
    check('the denied peer is told', true);
  } catch (e) {
    check('the denied peer is told', false, e.message);
  }
  const sigDenied = await jp('/api/v1/meetings/signal', { code: lob.code, peer_id: w2.peer_id, token: w2.token, to: h.peer_id, data: offer });
  check('a denied peer is gone — its token no longer works (401)', sigDenied.status === 401, `got ${sigDenied.status}`);
  sseW2.close();
  sseW.close();
  sseH.close();

  // --- Meetings v2: lock + mute-all + removal ---
  const lockCreate = await jp('/api/v1/meetings/create', { name: 'Lock Meeting' });
  const lk = lockCreate.json;
  check('lock-test room created', lockCreate.status === 201 && !!lk.code, `got ${lockCreate.status}`);
  const joinL1 = await jp('/api/v1/meetings/join', { code: lk.code, peer_name: 'First In' });
  const l1 = joinL1.json;
  check('first participant joins the lock-test room', joinL1.status === 200 && !!l1.peer_id, `got ${joinL1.status}`);
  const sseL1 = openSse(`/api/v1/meetings/stream?code=${lk.code}&peer_id=${l1.peer_id}&token=${l1.token}`);
  await sseL1.waitFor((e) => e.event === 'ready');

  const muteAll = await jp('/api/v1/meetings/mute-all', { code: lk.code, host_token: lk.host_token });
  check('the host can send a mute-all request', muteAll.status === 200, `got ${muteAll.status}`);
  try {
    await sseL1.waitFor((e) => e.event === 'mute-request');
    check('participants receive the mute request', true);
  } catch (e) {
    check('participants receive the mute request', false, e.message);
  }

  const lockOn = await jp('/api/v1/meetings/lock', { code: lk.code, host_token: lk.host_token, locked: true });
  check('the host can lock the meeting', lockOn.status === 200 && lockOn.json.locked === true, `got ${lockOn.status}`);
  const joinLocked = await jp('/api/v1/meetings/join', { code: lk.code, peer_name: 'Too Late' });
  check('joining a locked meeting is refused (403)', joinLocked.status === 403 && joinLocked.json.error === 'meeting_locked', `got ${joinLocked.status}`);
  const lockOff = await jp('/api/v1/meetings/lock', { code: lk.code, host_token: lk.host_token, locked: false });
  const joinL2 = await jp('/api/v1/meetings/join', { code: lk.code, peer_name: 'Second In' });
  const l2 = joinL2.json;
  check('joining works again after unlock', lockOff.status === 200 && joinL2.status === 200 && !!l2.peer_id, `got ${joinL2.status}`);
  const sseL2 = openSse(`/api/v1/meetings/stream?code=${lk.code}&peer_id=${l2.peer_id}&token=${l2.token}`);
  await sseL2.waitFor((e) => e.event === 'ready');

  const remove = await jp('/api/v1/meetings/remove', { code: lk.code, host_token: lk.host_token, target_id: l2.peer_id });
  check('the host can remove a participant', remove.status === 200, `got ${remove.status}`);
  try {
    await sseL2.waitFor((e) => e.event === 'removed');
    check('the removed participant is told', true);
  } catch (e) {
    check('the removed participant is told', false, e.message);
  }
  const sigRemoved = await jp('/api/v1/meetings/signal', { code: lk.code, peer_id: l2.peer_id, token: l2.token, to: l1.peer_id, data: offer });
  check('a removed participant\'s token is dead (401)', sigRemoved.status === 401, `got ${sigRemoved.status}`);
  sseL2.close();
  sseL1.close();

  // --- ScrinusMeet fix phase 2026-12-04: server-delivered ICE config,
  //     resume/seat-reclaim, config-gap honesty (audit F1/F2/F5) ---
  const iceRes = await get('/api/v1/meetings/ice-config');
  let ice = {};
  try { ice = JSON.parse(iceRes.body); } catch (e) { /* reported below */ }
  check('ICE config endpoint answers on the meeting origin', iceRes.status === 200 && Array.isArray(ice.ice_servers), `got ${iceRes.status}`);
  check('ICE config carries the public STUN servers', Array.isArray(ice.ice_servers) && ice.ice_servers.length >= 3 && ice.ice_servers.every((s) => typeof s.urls === 'string' && s.urls.startsWith('stun:')), `got ${JSON.stringify(ice.ice_servers || []).slice(0, 120)}`);
  check('ICE config is honest about the missing relay (no TURN_* in this test env)', ice.turn_configured === false, `got ${ice.turn_configured}`);

  const mtPage2 = await get(`/meeting/${mt.code}`);
  check('meeting page fetches its ICE config from the server', mtPage2.body.includes('/api/v1/meetings/ice-config'));
  check('meeting page no longer reads TURN from local storage (retired)', !mtPage2.body.includes('scrinus.turn') && !mtPage2.body.includes('buildIceServers'));
  check('meeting page carries the tap-to-hear affordance and the failure banner', mtPage2.body.includes('Tap to hear everyone') && mtPage2.body.includes('connBanner'));
  check('meeting page is width-capped and the primary button is form-scoped', mtPage2.body.includes('.wrap { max-width:1060px') && mtPage2.body.includes('#joinCard .btn-primary { width:100%'));

  // Resume while the seat is still held (stream dropped, grace running).
  const rsCreate = await jp('/api/v1/meetings/create', { name: 'Resume Meeting' });
  const rs = rsCreate.json;
  check('resume-test room created', rsCreate.status === 201 && !!rs.code, `got ${rsCreate.status}`);
  const joinR = await jp('/api/v1/meetings/join', { code: rs.code, peer_name: 'Resumable Peer' });
  const r = joinR.json;
  check('resume-test peer joins', joinR.status === 200 && !!r.peer_id, `got ${joinR.status}`);
  const sseR = openSse(`/api/v1/meetings/stream?code=${rs.code}&peer_id=${r.peer_id}&token=${r.token}`);
  await sseR.waitFor((e) => e.event === 'ready');
  sseR.close(); // the stream drops — the seat must survive the grace window
  await new Promise((res2) => setTimeout(res2, 300));
  const rsList = await get(`/api/v1/meetings/participants?code=${rs.code}&host_token=${rs.host_token}`);
  const rsListJson = JSON.parse(rsList.body);
  check('a dropped stream does not instantly eject the peer (grace)', rsList.status === 200 && rsListJson.participants.some((p) => p.peer_id === r.peer_id), `got ${rsList.status}`);
  const resumeSeated = await jp('/api/v1/meetings/resume', { code: rs.code, peer_id: r.peer_id, token: r.token });
  check('resume restores a still-held seat under the same peer id', resumeSeated.status === 200 && resumeSeated.json.peer_id === r.peer_id && resumeSeated.json.state === 'admitted' && Array.isArray(resumeSeated.json.peers), `got ${resumeSeated.status}`);
  const resumeBad = await jp('/api/v1/meetings/resume', { code: rs.code, peer_id: r.peer_id, token: 'wrong-token-value' });
  check('resume with a wrong token is a 401', resumeBad.status === 401 && resumeBad.json.error === 'resume_failed', `got ${resumeBad.status}`);
  const resumeGhostRoom = await jp('/api/v1/meetings/resume', { code: 'ZZZZZZ', peer_id: r.peer_id, token: r.token });
  check('resume in an unknown room is a 404', resumeGhostRoom.status === 404, `got ${resumeGhostRoom.status}`);

  // Resume after the seat expired: an explicit leave tombstones the
  // seat, so the same credentials restore it under a fresh peer id.
  const joinR2 = await jp('/api/v1/meetings/join', { code: rs.code, peer_name: 'Returning Peer' });
  const r2 = joinR2.json;
  const sseR2 = openSse(`/api/v1/meetings/stream?code=${rs.code}&peer_id=${r2.peer_id}&token=${r2.token}`);
  await sseR2.waitFor((e) => e.event === 'ready');
  await jp('/api/v1/meetings/leave', { code: rs.code, peer_id: r2.peer_id, token: r2.token });
  sseR2.close();
  const resumeTomb = await jp('/api/v1/meetings/resume', { code: rs.code, peer_id: r2.peer_id, token: r2.token });
  check('resume reclaims a tombstoned seat under a fresh peer id', resumeTomb.status === 200 && !!resumeTomb.json.peer_id && resumeTomb.json.peer_id !== r2.peer_id && resumeTomb.json.state === 'admitted', `got ${resumeTomb.status}`);
  const sigOldCreds = await jp('/api/v1/meetings/signal', { code: rs.code, peer_id: r2.peer_id, token: r2.token, to: resumeTomb.json.peer_id, data: offer });
  check('the reclaimed seat retires the old credentials (401)', sigOldCreds.status === 401, `got ${sigOldCreds.status}`);

  // Host-seat reclaim: a host who dropped out returns AS host. (A
  // second participant keeps the room alive — a room with nobody in
  // it ends, by design.)
  const lob2Create = await jp('/api/v1/meetings/create', { name: 'Host Reclaim Meeting', lobby: true });
  const lob2 = lob2Create.json;
  const joinHost2 = await jp('/api/v1/meetings/join', { code: lob2.code, peer_name: 'Returning Host', host_token: lob2.host_token });
  const hh = joinHost2.json;
  check('host-reclaim host joins as host', joinHost2.status === 200 && hh.is_host === true, `got ${joinHost2.status}`);
  const joinKeeper = await jp('/api/v1/meetings/join', { code: lob2.code, peer_name: 'Room Keeper' });
  const keeper = joinKeeper.json;
  const sseKeeper = openSse(`/api/v1/meetings/stream?code=${lob2.code}&peer_id=${keeper.peer_id}&token=${keeper.token}`);
  await sseKeeper.waitFor((e) => e.event === 'ready');
  const sseHH = openSse(`/api/v1/meetings/stream?code=${lob2.code}&peer_id=${hh.peer_id}&token=${hh.token}`);
  await sseHH.waitFor((e) => e.event === 'ready');
  await jp('/api/v1/meetings/leave', { code: lob2.code, peer_id: hh.peer_id, token: hh.token });
  sseHH.close();
  const resumeHost = await jp('/api/v1/meetings/resume', { code: lob2.code, peer_id: hh.peer_id, token: hh.token, host_token: lob2.host_token });
  check('a dropped host reclaims the host seat on resume', resumeHost.status === 200 && resumeHost.json.is_host === true && resumeHost.json.state === 'admitted', `got ${resumeHost.status}`);

  // A removed peer has NO tombstone: exclusion is a decision.
  const joinR3 = await jp('/api/v1/meetings/join', { code: rs.code, peer_name: 'Removable Peer' });
  const r3 = joinR3.json;
  const sseR3 = openSse(`/api/v1/meetings/stream?code=${rs.code}&peer_id=${r3.peer_id}&token=${r3.token}`);
  await sseR3.waitFor((e) => e.event === 'ready');
  await jp('/api/v1/meetings/remove', { code: rs.code, host_token: rs.host_token, target_id: r3.peer_id });
  sseR3.close();
  const resumeRemoved = await jp('/api/v1/meetings/resume', { code: rs.code, peer_id: r3.peer_id, token: r3.token });
  check('a host-removed peer cannot resume (401)', resumeRemoved.status === 401, `got ${resumeRemoved.status}`);
  await jp('/api/v1/meetings/end', { code: rs.code, host_token: rs.host_token });
  await jp('/api/v1/meetings/end', { code: lob2.code, host_token: lob2.host_token });

  // TURN wiring: a second instance WITH the env set must serve the
  // relay in its ICE config (structure only — the test values are
  // throwaway and never printed).
  const PORT2 = PORT + 7;
  const server2 = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT2), TURN_URLS: 'turn:turn.example.test:3478,turns:turn.example.test:5349', TURN_USERNAME: 'smoke-user', TURN_CREDENTIAL: 'smoke-pass' },
    stdio: 'ignore',
  });
  try {
    let up2 = false;
    for (let i = 0; i < 40 && !up2; i++) {
      try {
        const rr = await fetch(`http://127.0.0.1:${PORT2}/api/v1/health`);
        up2 = rr.status === 200;
      } catch { await new Promise((res2) => setTimeout(res2, 250)); }
    }
    check('second instance (TURN env set) comes up', up2);
    if (up2) {
      const ice2Res = await fetch(`http://127.0.0.1:${PORT2}/api/v1/meetings/ice-config`);
      const ice2 = await ice2Res.json();
      const turnEntry = (ice2.ice_servers || []).find((s) => String(s.urls).includes('turn'));
      // Security audit H1: an unauthenticated caller learns a relay is
      // configured but never receives its credential or URLs; those are
      // served only to an admitted peer / host token holder.
      check('with TURN env set, unauthenticated ICE config reports the relay without leaking it', ice2Res.status === 200 && ice2.turn_configured === true && !turnEntry && (ice2.ice_servers || []).every((srv) => !srv.credential && !srv.username), `got ${ice2Res.status}`);
      check('the TURN instance still serves STUN alongside the relay', (ice2.ice_servers || []).some((s) => String(s.urls).startsWith('stun:')));
    }
  } finally {
    server2.kill();
  }

  // --- Full-codebase audit 2026-12-04: server robustness regressions ---
  const malformed = await raw('GET', '/%E0%A4%A');
  check('a malformed URL escape gets a 400, not a server crash', malformed.status === 400, `got ${malformed.status}`);
  const healthAfter = await get('/api/v1/health');
  check('the server is still alive after the malformed URL', healthAfter.status === 200, `got ${healthAfter.status}`);
  const suffixRange = await raw('GET', '/bundle.js', { Range: 'bytes=-100' });
  check('a suffix range returns the last bytes (206)', suffixRange.status === 206 && suffixRange.headers['content-length'] === '100' && /^bytes \d+-\d+\/\d+$/.test(suffixRange.headers['content-range'] || ''), `got ${suffixRange.status} ${suffixRange.headers['content-range']}`);
  const headRange = await raw('HEAD', '/bundle.js', { Range: 'bytes=0-99' });
  check('HEAD with a range returns headers only', headRange.status === 206 && headRange.headers['content-length'] === '100' && headRange.body === '', `got ${headRange.status}`);
  // Owner-reported 2026-12-04: the Modal system kept the old light theme
  // (white container, pale footer, light preflight rows) under dark-theme
  // text — every dialog rendered washed out. Guard the surfaces.
  const cssRes = await get('/styles.css');
  const modalRule = (cssRes.body.match(/\.scrinus-modal-container \{[^}]*\}/) || [''])[0];
  const footerRule = (cssRes.body.match(/\.scrinus-modal-footer \{[^}]*\}/) || [''])[0];
  const preflightRowRule = (cssRes.body.match(/\.preflight-row \{[^}]*\}/) || [''])[0];
  check('modal surfaces are on the dark system (owner-reported washed-out modal)',
    !/background:\s*#fff/i.test(modalRule) && !/background:\s*#f7faf9/i.test(footerRule) && !/background:\s*#fbfdfc/i.test(preflightRowRule),
    'a light-theme background crept back into a modal surface');
  check('stylesheet ships the flat ticker + alert overlay system', cssRes.body.includes('.vmix-program-ticker') && cssRes.body.includes('vmixTickerScroll') && cssRes.body.includes('.active-ticker') && cssRes.body.includes('.announcement-row'));

  // Control relay: with TWO consoles connected, a request must be
  // delivered to exactly one of them (it used to execute on every
  // console, so toggles flipped once per open console).
  const consoleA = openSse('/api/v1/console/stream');
  const consoleB = openSse('/api/v1/console/stream');
  await new Promise((r) => setTimeout(r, 400));
  const relayPromise = get('/api/v1/ai/detections');
  let relayReq = null;
  for (let i = 0; i < 30 && !relayReq; i++) {
    relayReq = [...consoleA.events, ...consoleB.events].find((e) => e.event === 'request') || null;
    if (!relayReq) await new Promise((r) => setTimeout(r, 200));
  }
  check('a relayed control request reaches a console', !!relayReq);
  if (relayReq) {
    await post('/api/v1/console/respond', JSON.stringify({ id: relayReq.data.id, ok: true, data: { detections: [] } }));
  }
  const relayRes = await relayPromise;
  const relayCount = [...consoleA.events, ...consoleB.events].filter((e) => e.event === 'request').length;
  check('the request was delivered to exactly ONE console', relayCount === 1, `got ${relayCount}`);
  check('the relayed response reaches the caller', relayRes.status === 200, `got ${relayRes.status}`);
  consoleA.close();
  consoleB.close();

  sseB.close();
  sseA.close();

  // --- Internet meetings: ICE config, host stream, CORS ---
  check('meeting page ships public STUN servers', mtPage.body.includes('stun:stun.l.google.com:19302') && mtPage.body.includes('stun:stun.cloudflare.com:3478'));
  check('meeting page takes its connection settings from the server, not local storage (fix phase 2026-12-04)', mtPage.body.includes('/api/v1/meetings/ice-config') && !mtPage.body.includes('scrinus.turn.url') && !mtPage.body.includes('scrinus.turn.credential'));
  check('meeting page carries the plain internet-joining line', mtPage.body.includes('You are joining over the internet'));
  const meetingSettingsSrc = readFileSync(path.join(root, 'src/features/remote/meetingSettings.js'), 'utf8');
  check('app ships the internet-meeting settings (public address only — relay config is platform-side now)', jsBody.includes('scrinus.meetings.publicUrl') && !meetingSettingsSrc.includes("getItem('scrinus.turn") && !meetingSettingsSrc.includes('setTurn'));
  check('app ships the remote host-stream client', jsBody.includes('/api/v1/meetings/host-stream'));
  const meetConfig = await get('/api/v1/meetings/config');
  check('meetings config publishes the public meeting-house URL for fresh browsers', meetConfig.status === 200 && meetConfig.body.includes('public_url') && meetConfig.body.includes('internet_meetings'), `got ${meetConfig.status}`);
  check('guest join opens on Brandavox, Fly server behind scenes', meetPage.body.includes('https://scrinus.brandavox.com') && meetPage.body.includes('GUEST +') && readFileSync(path.join(root,'vercel.json'),'utf8').includes('/meeting/:code') && readFileSync(path.join(root,'web/meeting.html'),'utf8').includes('API_BASE'));

  // CORS (narrowed 2026-12-29): a Scrinus console/guest page on a
  // Brandavox origin preflights a meetings JSON POST successfully; an
  // unknown origin gets no grant on token-bearing meeting routes.
  const preflight = await raw('OPTIONS', '/api/v1/meetings/create', {
    Origin: 'https://scrinus.brandavox.com',
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type',
  });
  check('CORS preflight for a meetings POST succeeds from a Scrinus origin', preflight.status === 204
    && preflight.headers['access-control-allow-origin'] === 'https://scrinus.brandavox.com'
    && (preflight.headers['access-control-allow-methods'] || '').includes('POST')
    && (preflight.headers['access-control-allow-headers'] || '').includes('content-type'),
  `got ${preflight.status} methods=${preflight.headers['access-control-allow-methods']} headers=${preflight.headers['access-control-allow-headers']}`);
  const preflightBad = await raw('OPTIONS', '/api/v1/meetings/create', {
    Origin: 'https://console.example.org',
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type',
  });
  check('CORS preflight for a meetings POST is refused from an unknown origin', !('access-control-allow-origin' in preflightBad.headers));
  const corsGet = await raw('GET', '/api/v1/health', { Origin: 'https://console.example.org' });
  check('API responses carry Access-Control-Allow-Origin', corsGet.status === 200 && corsGet.headers['access-control-allow-origin'] === '*', `got ${corsGet.status}`);

  // Host stream: a non-peer host (remote console) follows the room.
  const hsUnknown = await get('/api/v1/meetings/host-stream?code=ZZZZZZ&host_token=whatever');
  check('host stream for an unknown room is a 404', hsUnknown.status === 404, `got ${hsUnknown.status}`);

  const hsCreate = await jp('/api/v1/meetings/create', { name: 'Host Stream Meeting' });
  const hs = hsCreate.json;
  check('host-stream room created', hsCreate.status === 201 && !!hs.code && !!hs.host_token, `got ${hsCreate.status}`);

  const hsBadToken = await get(`/api/v1/meetings/host-stream?code=${hs.code}&host_token=wrong`);
  check('host stream with a bad host token is a 401', hsBadToken.status === 401, `got ${hsBadToken.status}`);

  const sseHost = openSse(`/api/v1/meetings/host-stream?code=${hs.code}&host_token=${hs.host_token}`);
  try {
    const ready = await sseHost.waitFor((e) => e.event === 'ready');
    check('host stream opens with a room snapshot', Array.isArray(ready.data.participants) && ready.data.participants.length === 0);
  } catch (e) {
    check('host stream opens with a room snapshot', false, e.message);
  }

  const joinP = await jp('/api/v1/meetings/join', { code: hs.code, peer_name: 'Remote Peer' });
  const rp = joinP.json;
  check('a peer joins the host-stream room', joinP.status === 200 && !!rp.peer_id, `got ${joinP.status}`);
  try {
    const ev = await sseHost.waitFor((e) => e.event === 'meeting' && e.data?.event === 'meeting.peer-joined' && e.data?.payload?.peer_id === rp.peer_id);
    check('the remote host sees the join on the host stream', ev.data.payload.name === 'Remote Peer');
  } catch (e) {
    check('the remote host sees the join on the host stream', false, e.message);
  }

  const hsChat = await jp('/api/v1/meetings/chat', { code: hs.code, peer_id: rp.peer_id, token: rp.token, text: 'Hello over the internet' });
  check('the peer can chat in the host-stream room', hsChat.status === 201, `got ${hsChat.status}`);
  try {
    const ev = await sseHost.waitFor((e) => e.event === 'meeting' && e.data?.event === 'meeting.chat' && e.data?.payload?.message?.text === 'Hello over the internet');
    check('the remote host sees the chat on the host stream', true);
  } catch (e) {
    check('the remote host sees the chat on the host stream', false, e.message);
  }

  const hsPoll = await jp('/api/v1/meetings/poll/create', { code: hs.code, host_token: hs.host_token, question: 'Following along?', options: ['Yes', 'Not yet'] });
  check('the remote host can create a poll', hsPoll.status === 201, `got ${hsPoll.status}`);
  try {
    await sseHost.waitFor((e) => e.event === 'meeting' && e.data?.event === 'meeting.poll' && e.data?.payload?.poll?.question === 'Following along?');
    check('the remote host sees the poll on the host stream', true);
  } catch (e) {
    check('the remote host sees the poll on the host stream', false, e.message);
  }

  const hsEnd = await jp('/api/v1/meetings/end', { code: hs.code, host_token: hs.host_token });
  check('the remote host can end the meeting', hsEnd.status === 200, `got ${hsEnd.status}`);
  try {
    await sseHost.waitFor((e) => e.event === 'meeting' && e.data?.event === 'meeting.ended');
    check('the remote host sees the meeting end on the host stream', true);
  } catch (e) {
    check('the remote host sees the meeting end on the host stream', false, e.message);
  }
  sseHost.close();

  // Host stream + waiting room: the remote host watches the lobby and admits.
  const hs2Create = await jp('/api/v1/meetings/create', { name: 'Host Stream Lobby', lobby: true });
  const hs2 = hs2Create.json;
  check('host-stream lobby room created', hs2Create.status === 201 && hs2.lobby === true, `got ${hs2Create.status}`);
  const sseHost2 = openSse(`/api/v1/meetings/host-stream?code=${hs2.code}&host_token=${hs2.host_token}`);
  await sseHost2.waitFor((e) => e.event === 'ready');
  const joinW3 = await jp('/api/v1/meetings/join', { code: hs2.code, peer_name: 'Lobby Guest' });
  const w3 = joinW3.json;
  check('a guest waits in the host-stream lobby', joinW3.status === 200 && w3.state === 'waiting', `got ${joinW3.status}`);
  try {
    const ev = await sseHost2.waitFor((e) => e.event === 'meeting' && e.data?.event === 'meeting.waiting-updated' && Array.isArray(e.data?.payload?.waiting) && e.data.payload.waiting.some((p) => p.peer_id === w3.peer_id));
    check('the remote host sees the waiting guest on the host stream', true);
  } catch (e) {
    check('the remote host sees the waiting guest on the host stream', false, e.message);
  }
  const hs2Admit = await jp('/api/v1/meetings/admit', { code: hs2.code, host_token: hs2.host_token, target_id: w3.peer_id });
  check('the remote host can admit the waiting guest', hs2Admit.status === 200, `got ${hs2Admit.status}`);
  try {
    await sseHost2.waitFor((e) => e.event === 'meeting' && e.data?.event === 'meeting.peer-joined' && e.data?.payload?.peer_id === w3.peer_id);
    check('the remote host sees the admission on the host stream', true);
  } catch (e) {
    check('the remote host sees the admission on the host stream', false, e.message);
  }
  await jp('/api/v1/meetings/end', { code: hs2.code, host_token: hs2.host_token });
  sseHost2.close();
} finally {
  server.kill('SIGTERM');
}


// ---- Functional checks (Node, localStorage shim): fresh-install state,
// Admin RBAC (incl. the legacy role migration), and moved-settings
// storage keys unchanged. ----
{
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
    clear: () => mem.clear(),
  };
  const srcRoot = new URL('../src/', import.meta.url);
  const { db } = await import(new URL('database/db.js', srcRoot));
  const { TABLE_NAMES } = await import(new URL('database/schema.js', srcRoot));
  await db.init();
  check('fresh install: no seeded songs/services/decks/scriptures/media',
    (await db.getAll(TABLE_NAMES.SONGS)).length === 0 &&
    (await db.getAll(TABLE_NAMES.SERVICE_ITEMS)).length === 0 &&
    (await db.getAll(TABLE_NAMES.PRESENTATIONS)).length === 0 &&
    (await db.getAll(TABLE_NAMES.CUSTOM_SCRIPTURES)).length === 0 &&
    (await db.getAll(TABLE_NAMES.MEDIA_ASSETS)).length === 0);
  // Verses are no longer IDB-seeded at db.init(): the full Bible ships as
  // data assets and BibleData seeds IndexedDB after loading them (the
  // completeness of the assets themselves is asserted in the Bible block
  // of the server section). What must hold at this layer: exactly the two
  // public-domain translations are bundled, nothing else is offered.
  const { BibleData, BUNDLED_TRANSLATIONS, isBundledTranslation } = await import(new URL('features/bible/bibleData.js', srcRoot));
  check('fresh install: the offline Bible bundles exactly the two public-domain translations (WEB + KJV)',
    JSON.stringify(BUNDLED_TRANSLATIONS) === '["WEB","KJV"]' && isBundledTranslation('WEB') && isBundledTranslation('KJV') &&
    !isBundledTranslation('NIV') && !isBundledTranslation('ESV'));
  // --- Bible-card healing (2026-12-06): BibleView's statics start on the
  // loading placeholder, and a Studio card charged in that window used to
  // keep the placeholder as its verse text forever. The heal is
  // registered at module level in bibleView.js — NOT inside any view's
  // mount — so importing BibleView BEFORE the data loads, then loading,
  // must leave real verse text in the statics. No Bible view mounts in
  // this block; that is the point of the proof. ---
  globalThis.document = {
    getElementById: () => ({ appendChild() {}, querySelector: () => null }),
    createElement: () => ({ appendChild() {}, querySelector: () => null, classList: { add() {}, toggle() {} }, style: {} }),
    body: { appendChild() {} },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {}
  };
  const { BibleView: BibleViewHeal, BIBLE_LOADING_PLACEHOLDER } = await import(new URL('features/bible/bibleView.js', srcRoot));
  check('BibleView statics start on the loading placeholder before the data lands',
    BibleData.isLoaded() === false && BibleViewHeal.activeVerseText === BIBLE_LOADING_PLACEHOLDER && BibleViewHeal.chapterVerses.length === 0);
  // Settle any import-time load attempt (no asset stub installed yet, so
  // it fails honestly), then load the real assets through the same fetch
  // stub the Bible block further down uses.
  await BibleData.ensureLoaded();
  const healRealFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const m = String(url).match(/\/assets\/bible\/(kjv|web)\.json$/);
    if (m) {
      const { readFileSync: rfs } = await import('node:fs');
      const body = rfs(new URL(`../assets/bible/${m[1]}.json`, import.meta.url), 'utf8');
      return { ok: true, status: 200, json: async () => JSON.parse(body) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const healLoaded = await BibleData.ensureLoaded();
  globalThis.fetch = healRealFetch;
  const { ScriptureEngine: HealSE } = await import(new URL('features/bible/scriptureEngine.js', srcRoot));
  check('heal at the source: once the data lands, BibleView statics hold the real Mark 16:15 text (no view mounted)',
    healLoaded === true &&
    BibleViewHeal.activeVerseText === HealSE.getVerseText('Mark', 16, 15, 'WEB') &&
    BibleViewHeal.activeVerseText !== BIBLE_LOADING_PLACEHOLDER &&
    BibleViewHeal.chapterVerses.length > 0);
  const studioSrcHeal = readFileSync(new URL('../src/features/studio/studioView.js', import.meta.url), 'utf8');
  check('Studio charges scripture cards only through the guarded helper (defer-before-load, no placeholder snapshot)',
    studioSrcHeal.includes('chargeScriptureCard({ toPreview: true })') &&
    studioSrcHeal.includes('chargeScriptureCard({ toLive: true })') &&
    studioSrcHeal.includes('chargeScriptureCard({ toOl1: true })') &&
    studioSrcHeal.includes('chargeScriptureCard({ toOl3: true })') &&
    studioSrcHeal.includes('chargeScriptureCard({})'));
  check('Studio renderer guards the placeholder (loading state on air, never quoted verse text) + heals cards on Bible ready',
    studioSrcHeal.includes("(text || '') === BIBLE_LOADING_PLACEHOLDER") &&
    studioSrcHeal.includes('BibleData.onReady'));
  delete globalThis.document;
  const { PermissionsEngine } = await import(new URL('core/permissions.js', srcRoot));
  check('owner + admin can access Admin; pastor/media/volunteer cannot',
    PermissionsEngine.hasPermission({ role: 'role_owner' }, 'can_access_admin') === true &&
    PermissionsEngine.hasPermission({ role: 'role_admin' }, 'can_access_admin') === true &&
    PermissionsEngine.hasPermission({ role: 'role_pastor' }, 'can_access_admin') === false &&
    PermissionsEngine.hasPermission({ role: 'role_media_director' }, 'can_access_admin') === false &&
    PermissionsEngine.hasPermission({ role: 'role_volunteer' }, 'can_access_admin') === false);
  // Admin rename migration: a stored user record from before the rename
  // carries the legacy role_super_admin id — the engine must still
  // resolve it (nobody loses access), for the legacy permission id too.
  check('legacy role_super_admin still resolves to Admin access after the rename',
    PermissionsEngine.hasPermission({ role: 'role_super_admin' }, 'can_access_admin') === true &&
    PermissionsEngine.hasPermission({ role: 'role_owner' }, 'can_access_super_admin') === true &&
    PermissionsEngine.getRoleDefinition('role_super_admin').id === 'role_admin' &&
    PermissionsEngine.getRoleDefinition('role_super_admin').name === 'Admin');
  const { MeetingSettings, defaultPublicUrl } = await import(new URL('features/remote/meetingSettings.js', srcRoot));
  check('internet meetings default on with no browser setup (public origin / Brandavox host, local host stays local)',
    defaultPublicUrl({ hostname: 'scrinus-investorai.fly.dev', protocol: 'https:', origin: 'https://scrinus-investorai.fly.dev' }) === 'https://scrinus-investorai.fly.dev' &&
    defaultPublicUrl({ hostname: 'scrinus.brandavox.com', protocol: 'https:', origin: 'https://scrinus.brandavox.com' }) === 'https://scrinus-investorai.fly.dev' &&
    defaultPublicUrl({ hostname: 'localhost', protocol: 'http:', origin: 'http://localhost:8080' }) === '' &&
    defaultPublicUrl({ hostname: '192.168.1.20', protocol: 'http:', origin: 'http://192.168.1.20:8080' }) === '');
  MeetingSettings.setPublicUrl('https://scrinus.onrender.com');
  check('meeting settings keep only the public meeting-house address (relay config moved platform-side)',
    globalThis.localStorage.getItem('scrinus.meetings.publicUrl') === 'https://scrinus.onrender.com' &&
    MeetingSettings.getPublicUrl() === 'https://scrinus.onrender.com' &&
    !('setTurn' in MeetingSettings) && !('getTurn' in MeetingSettings) &&
    globalThis.localStorage.getItem('scrinus.turn.url') === null &&
    globalThis.localStorage.getItem('scrinus.turn.credential') === null);
  const groqModule = await import(new URL('features/ai/groqTranscriber.js', srcRoot));
  const groqSrcUnit = readFileSync(new URL('features/ai/groqTranscriber.js', srcRoot), 'utf8');
  check('platform migration: the transcription module exports no settings store and reads no provider-key storage',
    !('TranscriptionSettings' in groqModule) && !groqSrcUnit.includes('TranscriptionSettings') &&
    !groqSrcUnit.includes('scrinus.groq.apiKey') && !groqSrcUnit.includes('scrinus.transcription.provider'));
  const { ScriptureEngine } = await import(new URL('features/bible/scriptureEngine.js', srcRoot));
  // Load the REAL Bible data assets through the production loader: the
  // harness fetch stub serves them from the repo's assets/bible/ files.
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const m = String(url).match(/\/assets\/bible\/(kjv|web)\.json$/);
    if (m) {
      const { readFileSync: rfs } = await import('node:fs');
      const body = rfs(new URL(`../assets/bible/${m[1]}.json`, import.meta.url), 'utf8');
      return { ok: true, status: 200, json: async () => JSON.parse(body) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const bibleLoaded = await BibleData.ensureLoaded();
  globalThis.fetch = realFetch;
  check('the full Bible loads through the production data loader', bibleLoaded === true && BibleData.isLoaded());
  check('scripture engine never fabricates verses',
    ScriptureEngine.getVerseText('Mark', 16, 1, 'NIV') === null &&
    ScriptureEngine.getChapterVerses('Mark', 16, 'NIV').every((v) => !v.text.includes('came to pass')) &&
    (ScriptureEngine.getVerseText('John', 3, 16, 'WEB') || '').includes('loved the world'));
  check('scripture engine resolves obscure verses from the full text (Obadiah 1:3, both translations)',
    (ScriptureEngine.getVerseText('Obadiah', 1, 3, 'KJV') || '').includes('The pride of thine heart hath deceived thee') &&
    (ScriptureEngine.getVerseText('Obadiah', 1, 3, 'WEB') || '').includes('The pride of your heart has deceived you') &&
    ScriptureEngine.getChapterVerses('Nehemiah', 3, 'WEB').length === 32 &&
    ScriptureEngine.searchVerses('Eliashib', 'WEB').some((r) => r.ref === 'Nehemiah 3:1'));
  check('reference parser now rejects verse numbers past the real chapter end (John 3:99, Jude 1:26)',
    ScriptureEngine.parseReference('John 3:99').valid === false &&
    ScriptureEngine.parseReference('Jude 1:26').valid === false &&
    ScriptureEngine.parseReference('Jude 1:25').valid === true);

  // --- Scripture detection battery (2026-12-05): pulpit spoken forms,
  // chunk-boundary splits, digit-by-digit verses, false-positive guard.
  // The live fault: references called the standard pulpit way ("Romans 8
  // verse 28") matched NO parser pattern, and a split reference silently
  // confirmed the WRONG verse (chapter defaulted to 1). ---
  const { ScriptureDetector } = await import(new URL('features/ai/scriptureDetector.js', srcRoot));
  const { StreamingScriptureParser, streamingScriptureParser } = await import(new URL('features/ai/streamingScriptureParser.js', srcRoot));
  const { realtimeContextResolver } = await import(new URL('features/ai/realtimeContextResolver.js', srcRoot));
  const { aiStore } = await import(new URL('stores/aiStore.js', srcRoot));
  const resetDetection = () => {
    streamingScriptureParser.resetStreamingState();
    realtimeContextResolver.reset();
  };
  const detectOnce = async (text) => {
    resetDetection();
    return ScriptureDetector.analyzeText(text);
  };
  const refOf = async (text, expected) => {
    const d = await detectOnce(text);
    return !!d && d.reference === expected && d.status === 'confirmed';
  };
  // Previously covered forms — must not regress.
  check('detector battery: "Romans chapter 8 verse 28" still confirms Romans 8:28', await refOf('Romans chapter 8 verse 28', 'Romans 8:28'));
  check('detector battery: "Romans chapter eight verse twenty-eight" still confirms Romans 8:28', await refOf('Romans chapter eight verse twenty-eight', 'Romans 8:28'));
  check('detector battery: "Romans 8:28" still confirms Romans 8:28', await refOf('Romans 8:28', 'Romans 8:28'));
  check('detector battery: "Romans 8 28" still confirms Romans 8:28', await refOf('Romans 8 28', 'Romans 8:28'));
  check('detector battery: "Second Corinthians chapter five verse seven" still confirms 2 Corinthians 5:7', await refOf('Second Corinthians chapter five verse seven', '2 Corinthians 5:7'));
  check('detector battery: "1 Corinthians 13:4" still confirms 1 Corinthians 13:4', await refOf('1 Corinthians 13:4', '1 Corinthians 13:4'));
  check('detector battery: a reference buried mid-sentence still confirms', await refOf('Turn with me please to Isaiah 40 verse 31 as we continue this morning', 'Isaiah 40:31'));
  check('detector battery: quoted verse text still detects John 3:16', await refOf('For God so loved the world, that he gave his only begotten Son', 'John 3:16'));
  // Newly covered pulpit forms (no "chapter" keyword).
  check('detector battery: "Isaiah 40 verse 31" now confirms Isaiah 40:31', await refOf('Isaiah 40 verse 31', 'Isaiah 40:31'));
  check('detector battery: "Romans 8 verse 28" now confirms Romans 8:28', await refOf('Romans 8 verse 28', 'Romans 8:28'));
  check('detector battery: "Romans eight verse twenty-eight" now confirms Romans 8:28', await refOf('Romans eight verse twenty-eight', 'Romans 8:28'));
  check('detector battery: "Romans eight twenty-eight" (keyword-less) now confirms Romans 8:28', await refOf('Romans eight twenty-eight', 'Romans 8:28'));
  check('detector battery: "Jeremiah twenty-nine eleven" (keyword-less) now confirms Jeremiah 29:11', await refOf('Jeremiah twenty-nine eleven', 'Jeremiah 29:11'));
  check('detector battery: "Romans eight two eight" (digit-by-digit verse) now confirms Romans 8:28', await refOf('Romans eight two eight', 'Romans 8:28'));
  check('verse numbers spoken digit-by-digit concatenate, never sum ("two eight"=28, "eight two eight"=828 not 18)',
    StreamingScriptureParser.parseSpokenVerseNumber('two eight') === 28 &&
    StreamingScriptureParser.parseSpokenVerseNumber('eight two eight') === 828 &&
    StreamingScriptureParser.parseSpokenVerseNumber('twenty-eight') === 28);
  check('detector battery: "Psalm twenty-three" produces NO confirmed verse (chapter number only, never a fabricated verse)',
    (await detectOnce('Psalm twenty-three')) === null);
  // False-positive guard: book-like words + numbers in ordinary speech.
  check('detector battery: "John brought 8 chairs and 28 cups" confirms nothing', (await detectOnce('John brought 8 chairs and 28 cups for the meeting')) === null);
  check('detector battery: "Mark gave us 12 chairs and 8 tables" confirms nothing', (await detectOnce('Mark gave us 12 chairs and 8 tables')) === null);
  // Chunk-boundary splits, driven exactly as the engine drives them:
  // each final segment alone, then joined to the previous segment (the
  // rolling window), every detection into the real aiStore (which
  // dedupes by reference string).
  const runSegments = async (segments) => {
    resetDetection();
    aiStore.clearDetections();
    let prev = '';
    for (const segText of segments) {
      const d1 = await ScriptureDetector.analyzeText(segText);
      if (d1) aiStore.addDetectedScripture(d1);
      if (prev) {
        const d2 = await ScriptureDetector.analyzeText(`${prev} ${segText}`);
        if (d2) aiStore.addDetectedScripture(d2);
      }
      prev = segText;
    }
    return aiStore.detectedScriptures;
  };
  const splitA = await runSegments(['Turn to Romans chapter eight', 'verse twenty-eight']);
  check('detector battery: split "Turn to Romans chapter eight" | "verse twenty-eight" lands Romans 8:28 confirmed, exactly once, never Romans 1:28',
    splitA.filter((d) => d.reference === 'Romans 8:28').length === 1 &&
    splitA.find((d) => d.reference === 'Romans 8:28').status === 'confirmed' &&
    !splitA.some((d) => d.reference === 'Romans 1:28'));
  const splitB = await runSegments(['Open your Bible to Romans', 'chapter eight verse twenty-eight']);
  check('detector battery: split "Open your Bible to Romans" | "chapter eight verse twenty-eight" lands exactly Romans 8:28 — NOT Romans 1:28',
    splitB.length === 1 && splitB[0].reference === 'Romans 8:28' && splitB[0].status === 'confirmed' &&
    !splitB.some((d) => d.reference === 'Romans 1:28'));
  // The verse-only branch in isolation: a book pending with NO known
  // chapter must stay a miss (this exact sequence used to confirm
  // Romans 1:28 at 96%).
  resetDetection();
  const orphan1 = await ScriptureDetector.analyzeText('Open your Bible to Romans');
  const orphan2 = await ScriptureDetector.analyzeText('verse twenty-eight');
  check('detector battery: book pending + "verse twenty-eight" with no known chapter stays a miss (no chapter-1 fabrication)',
    orphan1 === null && orphan2 === null);
  aiStore.clearDetections();
  resetDetection();
  // The engine carries the rolling window wiring (source-level guard).
  const speechEngineSrc = readFileSync(path.join(root, 'src/features/ai/speechEngine.js'), 'utf8');
  check('speech engine feeds detection a two-segment rolling window (previous final + current)',
    speechEngineSrc.includes('this._prevFinalText') && speechEngineSrc.includes('${this._prevFinalText} ${cleanText}'));

  // --- Phase 2 battery (2026-12-06): hundred-and numbers, the
  // existence guard, full-Bible quotation matching, the Whisper
  // filler-hallucination guard, and the Whisper request settings. ---
  check('parser: "one hundred and fourteen" is ONE number — "and" is a connector, not a break (114)',
    StreamingScriptureParser.parseSpokenNumber('one hundred and fourteen') === 114);
  check('detector battery: "Psalm one hundred and fourteen verse four" now confirms Psalms 114:4',
    await refOf('Psalm one hundred and fourteen verse four', 'Psalms 114:4'));
  const hundredAndDet = await detectOnce('Psalm one hundred and fourteen verse four');
  check('detector battery: the fabricated confirmation "Psalms 1:100" is impossible',
    !!hundredAndDet && hundredAndDet.reference === 'Psalms 114:4' && hundredAndDet.reference !== 'Psalms 1:100');
  const nonexistentDet = await detectOnce('Psalm 114 verse 99');
  check('existence guard: "Psalm 114 verse 99" — a verse that does not exist — NEVER confirms (demoted, not confirmed)',
    !!nonexistentDet && nonexistentDet.reference === 'Psalms 114:99' && nonexistentDet.status !== 'confirmed' && nonexistentDet.status === 'candidate');
  check('quotation (full Bible): Psalm 114:4 read aloud in KJV wording matches Psalms 114:4',
    await refOf('The mountains skipped like rams, and the little hills like lambs', 'Psalms 114:4'));
  check('quotation (full Bible): Psalm 114:4 read aloud in WEB wording matches Psalms 114:4',
    await refOf('The mountains skipped like rams, the little hills like lambs', 'Psalms 114:4'));
  check('quotation (full Bible): an ordinary sermon sentence matches nothing',
    (await detectOnce('The youth choir will rehearse on Saturday afternoon at four in the main hall')) === null);
  check('quotation (curated fast path unchanged): Psalms 23:2 still matches from its wording',
    await refOf('He makes me lie down in green pastures. He leads me beside still waters.', 'Psalms 23:2'));

  // --- Phase 3 battery (2026-12-06, detector-fix pass): the owner's
  // live-test faults. (a) "Psalms 114:9" — a verse that does not exist
  // (Psalm 114 has 8 verses) — reached Preview as a card whose entire
  // content was the reference text, no verse text. (b) "Matthew 5
  // verse 5", spoken plainly and repeatedly, was never detected, while
  // the Note Taker's loose regex DID write "Matthew 5" into its anchor
  // list. Root causes pinned here: engine finals carry a trailing full
  // stop ("5." is not a number token, so the pulpit form missed);
  // "Mathew" (one t) was missing from the book aliases; the detector's
  // existence guard skipped itself while the bundled Bible was still
  // loading; aiStore announced readiness for ANY detection regardless
  // of status (a 99% candidate staged to Preview); and the notes
  // anchors were raw chapter mentions with no existence check at all.
  // The law now: CONFIRMED requires verified existence + the bundled
  // text, and only projectable detections may be announced, charged or
  // quoted — in the detector, the store, the Studio and the notes. ---
  const { liveStore: liveStoreP3 } = await import(new URL('stores/liveStore.js', srcRoot));
  const { SermonIntelligence } = await import(new URL('features/ai/sermonIntelligence.js', srcRoot));
  const { extractScriptureMentions, verifyGeneratedSummary, isProjectableDetection } = await import(new URL('features/ai/scriptureVerification.js', srcRoot));
  const confirmedWithText = async (text, expectedRef) => {
    const d = await detectOnce(text);
    return !!d && d.reference === expectedRef && d.status === 'confirmed' &&
      d.text.length > 0 && d.text === BibleData.getVerse(d.book, d.chapter, d.verse, 'WEB');
  };
  // HEADLINE: the owner's exact spoken reference, in every realistic
  // transcript form an engine produces.
  check('owner headline: "Matthew 5 verse 5" confirms Matthew 5:5 with the bundled text',
    await confirmedWithText('Matthew 5 verse 5', 'Matthew 5:5'));
  check('owner headline: "Matthew 5 verse 5." (final with trailing full stop) confirms Matthew 5:5',
    await confirmedWithText('Matthew 5 verse 5.', 'Matthew 5:5'));
  check('owner headline: "Matthew 5, verse 5." confirms Matthew 5:5',
    await confirmedWithText('Matthew 5, verse 5.', 'Matthew 5:5'));
  check('owner headline: "Mathew 5 verse 5" (one-t mishear) confirms Matthew 5:5',
    await confirmedWithText('Mathew 5 verse 5', 'Matthew 5:5'));
  check('owner headline: "Matthew five verse five" confirms Matthew 5:5',
    await confirmedWithText('Matthew five verse five', 'Matthew 5:5'));
  check('owner headline: "Matthew chapter 5 verse 5" confirms Matthew 5:5',
    await confirmedWithText('Matthew chapter 5 verse 5', 'Matthew 5:5'));
  check('owner headline: the bundled WEB text of Matthew 5:5 is what detections carry, word for word',
    BibleData.getVerse('Matthew', 5, 5, 'WEB') === 'Blessed are the gentle, for they shall inherit the earth.');
  // Further spoken forms added by this pass.
  check('detector battery: "Psalm one fourteen verse four" (unit-hundred shorthand) confirms Psalms 114:4',
    await confirmedWithText('Psalm one fourteen verse four', 'Psalms 114:4'));
  check('detector battery: "Psalm one one four verse four" (digit-by-digit chapter) confirms Psalms 114:4',
    await confirmedWithText('Psalm one one four verse four', 'Psalms 114:4'));
  check('detector battery: "Sams 114 verse 4" (accent mishear) confirms Psalms 114:4',
    await confirmedWithText('Sams 114 verse 4', 'Psalms 114:4'));
  check('detector battery: "Songs 114 verse 4" (accent mishear, number-guarded) confirms Psalms 114:4',
    await confirmedWithText('Songs 114 verse 4', 'Psalms 114:4'));
  check('parser: chapter numbers — digit-by-digit and unit-hundred forms parse as ONE number, plain forms unchanged',
    StreamingScriptureParser.parseSpokenNumber('one one four') === 114 &&
    StreamingScriptureParser.parseSpokenNumber('one fourteen') === 114 &&
    StreamingScriptureParser.parseSpokenNumber('one twenty eight') === 128 &&
    StreamingScriptureParser.parseSpokenNumber('twenty eight') === 28 &&
    StreamingScriptureParser.parseSpokenNumber('one hundred and fourteen') === 114);
  // Negatives: out-of-range references NEVER confirm, carry no text,
  // and are not projectable.
  const neverConfirms = async (text, expectedRef) => {
    const d = await detectOnce(text);
    return !!d && d.reference === expectedRef && d.status === 'candidate' && d.text === '' && isProjectableDetection(d) === false;
  };
  check('existence guard: "Psalm 114 verse 9" (Psalm 114 has 8 verses) never confirms and carries no text',
    await neverConfirms('Psalm 114 verse 9', 'Psalms 114:9'));
  check('existence guard: "Psalm 114:9" never confirms', await neverConfirms('Psalm 114:9', 'Psalms 114:9'));
  check('existence guard: "Psalms 114 verse nine" never confirms', await neverConfirms('Psalms 114 verse nine', 'Psalms 114:9'));
  check('existence guard: "Matthew 5 verse 99" never confirms', await neverConfirms('Matthew 5 verse 99', 'Matthew 5:99'));
  check('existence guard: "John 3 verse 99" never confirms', await neverConfirms('John 3 verse 99', 'John 3:99'));
  check('existence guard: "Psalm 23 verse 7" (Psalm 23 has 6 verses) never confirms', await neverConfirms('Psalm 23 verse 7', 'Psalms 23:7'));
  // Stale-context regression: a segment naming a NEW book must never
  // resolve its bare "verse N" against the previous book.
  resetDetection();
  const seqJohn = await ScriptureDetector.analyzeText('John 3 verse 16');
  const seqGen = await ScriptureDetector.analyzeText('Genesis 1 verse 1.');
  check('stale context: after John 3:16, "Genesis 1 verse 1." confirms Genesis 1:1 — never John 3:1',
    !!seqJohn && seqJohn.reference === 'John 3:16' && !!seqGen && seqGen.reference === 'Genesis 1:1' && seqGen.status === 'confirmed');
  // Store-level law: the 114:9 candidate changes NOTHING on Preview or
  // Program, and the operator buttons cannot force it there; a
  // confirmed detection in Assisted mode stages WITH its text.
  aiStore.clearDetections();
  aiStore.setAutopilotMode('Assisted');
  const badDet = await detectOnce('Psalm 114 verse 9');
  const previewBefore = liveStoreP3.getState().currentPreview;
  const liveBefore = liveStoreP3.getState().currentLive;
  aiStore.addDetectedScripture(badDet);
  check('store law: a 99%-confidence candidate for a nonexistent verse is NOT announced to Preview or Program',
    liveStoreP3.getState().currentPreview === previewBefore && liveStoreP3.getState().currentLive === liveBefore);
  aiStore.previewScripture(badDet.id);
  aiStore.sendScriptureLive(badDet.id);
  check('store law: Preview / Go Live on an unverified detection are refused — it can never be forced to the stage',
    liveStoreP3.getState().currentPreview === previewBefore && liveStoreP3.getState().currentLive === liveBefore &&
    badDet.status !== 'live');
  const goodDet = await detectOnce('Matthew 5 verse 5');
  aiStore.addDetectedScripture(goodDet);
  check('store law: a confirmed detection stages to Preview carrying the bundled verse text (never reference-only)',
    liveStoreP3.getState().currentPreview?.reference === 'Matthew 5:5' &&
    liveStoreP3.getState().currentPreview?.text === BibleData.getVerse('Matthew', 5, 5, 'WEB'));
  // The real engine path: a reference split across two finals lands as
  // a confirmed, text-carrying detection through the rolling window.
  globalThis.window = {};
  const { speechEngine: speechEngineP3 } = await import(new URL('features/ai/speechEngine.js', srcRoot));
  aiStore.clearDetections();
  aiStore.clearTranscript();
  speechEngineP3.stop();
  await speechEngineP3.handleFinalTranscript('Turn with me to Matthew chapter five');
  await speechEngineP3.handleFinalTranscript('verse five');
  const engineDet = aiStore.detectedScriptures.find((d) => d.reference === 'Matthew 5:5');
  check('engine path: split finals "…Matthew chapter five" | "verse five" land Matthew 5:5 confirmed, with text, via the rolling window',
    !!engineDet && engineDet.status === 'confirmed' && engineDet.text === BibleData.getVerse('Matthew', 5, 5, 'WEB'),
    `detections=${aiStore.detectedScriptures.map((d) => `${d.reference}:${d.status}`).join(',')}`);
  delete globalThis.window;
  aiStore.clearDetections();
  // Notes law: anchors are verified verse-level references only;
  // chapter mentions are labelled as mentions; out-of-range references
  // are dropped entirely — never presented anywhere as fact.
  const noteSegs = [
    { text: 'Turn with me to Matthew 5 verse 5 this morning' },
    { text: 'In Genesis 1 verse 1 we see the beginning of all things' },
    { text: 'Romans chapter eight verse twenty-eight assures us' },
    { text: 'The pastor also mentioned Matthew chapter 9 and Psalm 113' },
    { text: 'Someone shouted Psalm 114 verse 9 from the back' }
  ];
  const notesOut = SermonIntelligence.generateNotes(noteSegs);
  const anchorsNote = notesOut.find((n) => n.category === 'Anchor Scriptures');
  const mentionsNote = notesOut.find((n) => n.category === 'Chapter Mentions');
  check('notes law: Anchor Scriptures contain ONLY verified verse-level references (Matthew 5:5, Genesis 1:1, Romans 8:28)',
    !!anchorsNote && anchorsNote.content === 'Matthew 5:5; Genesis 1:1; Romans 8:28',
    `anchors=${anchorsNote?.content}`);
  check('notes law: chapter-only mentions are labelled as mentions, never anchors (Matthew 9, Psalms 113)',
    !!mentionsNote && mentionsNote.content.includes('Matthew 9 — chapter mentioned') &&
    mentionsNote.content.includes('Psalms 113 — chapter mentioned') &&
    !anchorsNote.content.includes('Matthew 9') && !anchorsNote.content.includes('113'));
  check('notes law: the nonexistent Psalm 114:9 appears NOWHERE in the notes',
    notesOut.every((n) => !n.content.includes('114:9')));
  const onlyBadNotes = SermonIntelligence.generateNotes([{ text: 'Someone shouted Psalm 114 verse 9 from the back' }]);
  check('notes law: a transcript whose only reference is out-of-range gets the honest empty anchor line',
    onlyBadNotes.find((n) => n.category === 'Anchor Scriptures')?.content === 'None detected in this session');
  const mentionsExtract = extractScriptureMentions(noteSegs.map((s) => s.text));
  check('notes law: extraction itself classifies — verified anchors, labelled mentions, dropped unverified',
    mentionsExtract.anchors.map((a) => a.reference).join(',') === 'Matthew 5:5,Genesis 1:1,Romans 8:28' &&
    mentionsExtract.chapterMentions.map((c) => c.reference).join(',') === 'Matthew 9,Psalms 113' &&
    mentionsExtract.dropped.includes('Psalms 114:9') &&
    mentionsExtract.anchors.every((a) => a.text === BibleData.getVerse(a.book, a.chapter, a.verse, 'WEB')));
  // Generated-summary law: model-written references are post-verified.
  const mattText = BibleData.getVerse('Matthew', 5, 5, 'WEB');
  const summaryVerified = verifyGeneratedSummary({
    title: 'The Meek Shall Inherit',
    oneLiner: `As Matthew 5:5 says, "${mattText}"`,
    detailed: 'The pastor opened Psalm 114:9 and taught from it at length.',
    keyPoints: [
      'Matthew 5 verse 5 teaches meekness',
      'He quoted Matthew 5:5, "Blessed are the meek, for they will inherit the land of promise"'
    ]
  });
  check('summary law: a verified reference with its exact bundled quotation passes through untouched',
    summaryVerified.oneLiner === `As Matthew 5:5 says, "${mattText}"` && summaryVerified.keyPoints[0] === 'Matthew 5 verse 5 teaches meekness');
  check('summary law: a model-written reference that does not exist is marked unverified, never presented as fact',
    summaryVerified.detailed.includes('Psalm 114:9 (unverified)'));
  check('summary law: a quotation that is not the bundled text marks its reference unverified',
    summaryVerified.keyPoints[1].includes('Matthew 5:5 (unverified)'));
  // Source-level wiring guards for the Studio charge paths.
  const aiStoreSrcP3 = readFileSync(new URL('stores/aiStore.js', srcRoot), 'utf8');
  const studioSrcP3 = readFileSync(new URL('features/studio/studioView.js', srcRoot), 'utf8');
  check('wiring: the store announces readiness only for projectable detections and the Studio re-verifies detection actions',
    aiStoreSrcP3.includes('isProjectableDetection(detection)') && aiStoreSrcP3.includes('_ensureProjectable') &&
    studioSrcP3.includes('reverifyDetection') && studioSrcP3.includes('aiDetectionText'));
  // The speech engine's constructor probes window.SpeechRecognition —
  // stub `window` empty (no recognition in Node) for the import.
  globalThis.window = {};
  const { FillerRunGuard, speechEngine } = await import(new URL('features/ai/speechEngine.js', srcRoot));
  const fgA = new FillerRunGuard();
  check('filler guard: ["thank you","thank you","thank you"] — only the first survives',
    fgA.isFillerRepeat('Thank you.') === false && fgA.isFillerRepeat('thank you') === true && fgA.isFillerRepeat('Thank you!') === true);
  check('filler guard: a real sentence resets the run — the next single "thank you" survives',
    fgA.isFillerRepeat('Now let us pray together') === false && fgA.isFillerRepeat('thank you') === false);
  const fgB = new FillerRunGuard();
  check('filler guard: a lone mid-sermon "thank you" is untouched; alternating filler variants continue the same run',
    fgB.isFillerRepeat('Thank you') === false && fgB.isFillerRepeat('Thanks for watching') === true && fgB.isFillerRepeat('please subscribe') === true);
  aiStore.clearTranscript();
  speechEngine.stop();
  await speechEngine.handleFinalTranscript('Thank you.');
  await speechEngine.handleFinalTranscript('Thank you.');
  await speechEngine.handleFinalTranscript('Thank you.');
  check('filler guard (engine integration): three consecutive "Thank you." finals add exactly ONE transcript segment',
    aiStore.transcriptSegments.filter((s) => s.text === 'Thank you.').length === 1,
    `segments=${aiStore.transcriptSegments.length}`);
  await speechEngine.handleFinalTranscript('The mountains skipped like rams');
  check('filler guard (engine integration): real speech after the run is delivered normally',
    aiStore.transcriptSegments.some((s) => s.text === 'The mountains skipped like rams'));
  aiStore.clearTranscript();
  delete globalThis.window;
  const { GroqTranscriber, GROQ_WHISPER_PROMPT } = await import(new URL('features/ai/groqTranscriber.js', srcRoot));
  const whisperForm = GroqTranscriber.buildFormData(new Blob(['FAKEAUDIO'], { type: 'audio/webm' }));
  check('whisper request: temperature 0, language "en" and the sermon/Bible priming prompt ride the form',
    whisperForm.get('temperature') === '0' && whisperForm.get('language') === 'en' &&
    whisperForm.get('prompt') === GROQ_WHISPER_PROMPT && GROQ_WHISPER_PROMPT.includes('Psalm 114 verse 4'));

  // --- Streaming cloud engine (2026-12-06, platform keys): the
  // transcriber holds NO key — it mints its token through the relay
  // with the church account session (Bearer). No session -> NO_SESSION
  // refusal with zero network calls. Full engine routing below: a
  // stubbed final "Psalm 114 verse 4" must land in the store and
  // detect as Psalms 114:4 — the same ingestion as chunked finals. ---

  const { AssemblyAITranscriber, ASSEMBLYAI_KEYTERMS } = await import(new URL('features/ai/assemblyAiTranscriber.js', srcRoot));
  const pcm = AssemblyAITranscriber.floatTo16BitPCM(new Float32Array([0, 0.5, -0.5, 1, -1]));
  check('AssemblyAI PCM conversion: float samples map to 16-bit PCM without clipping drift',
    pcm[0] === 0 && pcm[1] === 16384 && pcm[2] === -16384 && pcm[3] === 32767 && pcm[4] === -32768);
  const downsampled = AssemblyAITranscriber.downsampleBuffer(new Float32Array(480).fill(0.25), 48000, 16000);
  check('AssemblyAI downsample: 48 kHz mic audio becomes 16 kHz for the stream',
    downsampled.length === 160 && Math.abs(downsampled[0] - 0.25) < 0.001);
  const aaiSocketUrl = AssemblyAITranscriber.buildSocketUrl('tok123');
  check('AssemblyAI socket URL carries the token, 16 kHz PCM, the realtime model and the Bible keyterms',
    aaiSocketUrl.startsWith('wss://streaming.assemblyai.com/v3/ws?') &&
    aaiSocketUrl.includes('token=tok123') && aaiSocketUrl.includes('sample_rate=16000') &&
    aaiSocketUrl.includes('speech_model=assemblyai-stt-3-7-realtime') &&
    decodeURIComponent(aaiSocketUrl).includes('"Psalms"') && ASSEMBLYAI_KEYTERMS.includes('Psalms'));

  class FakeWebSocket {
    static instances = [];
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.sent = [];
      FakeWebSocket.instances.push(this);
    }
    send(data) { this.sent.push(data); }
    close() { this.readyState = 3; if (this.onclose) this.onclose(); }
    simulateOpen() { this.readyState = 1; if (this.onopen) this.onopen(); }
    simulateMessage(obj) { if (this.onmessage) this.onmessage({ data: JSON.stringify(obj) }); }
  }
  class FakeAudioContext {
    constructor() { this.sampleRate = 48000; this.destination = {}; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createScriptProcessor() { return { connect() {}, disconnect() {}, onaudioprocess: null }; }
    createAnalyser() { return { fftSize: 0, frequencyBinCount: 1, getByteFrequencyData() {} }; }
    resume() {}
    close() {}
  }
  const fakeMicStream = { getTracks: () => [{ stop() {} }] };

  // Transcriber unit: no account session -> honest refusal, zero network calls.
  let aaiFetchCalls = 0;
  const aaiNoKey = new AssemblyAITranscriber({
    getAuthToken: () => '',
    fetchImpl: async () => { aaiFetchCalls += 1; throw new Error('must not be called'); },
    webSocketImpl: FakeWebSocket,
    audioContextImpl: FakeAudioContext,
    onError: () => {}
  });
  check('streaming transcriber refuses without an account session (NO_SESSION, no network call)',
    (await aaiNoKey.start(fakeMicStream)) === false && aaiNoKey.failed === true && aaiFetchCalls === 0 &&
    (await aaiNoKey.mintToken()).code === 'NO_SESSION');

  // Transcriber unit: mint -> open -> partial turns stay internal,
  // the end-of-turn final is emitted verbatim.
  FakeWebSocket.instances = [];
  const aaiFinals = [];
  let aaiMintAuth = '';
  const aaiTranscriber = new AssemblyAITranscriber({
    getAuthToken: () => 'unit-session-token-999',
    relayBaseUrl: 'http://relay.test',
    fetchImpl: async (url, options) => {
      aaiMintAuth = options.headers.Authorization;
      return { ok: true, status: 200, json: async () => ({ token: 'unit-token-1' }) };
    },
    webSocketImpl: FakeWebSocket,
    audioContextImpl: FakeAudioContext,
    onFinalText: (text) => aaiFinals.push(text),
    onError: () => {}
  });
  const aaiStartPromise = aaiTranscriber.start(fakeMicStream);
  for (let i = 0; i < 40 && !FakeWebSocket.instances.length; i++) await new Promise((r) => setTimeout(r, 25));
  const aaiSocket = FakeWebSocket.instances[0];
  check('streaming transcriber mints via the relay with the SESSION (Bearer) and opens the streaming socket',
    aaiMintAuth === 'Bearer unit-session-token-999' && !!aaiSocket && aaiSocket.url.includes('token=unit-token-1'));
  aaiSocket.simulateOpen();
  check('AssemblyAI transcriber start resolves once the stream is open', (await aaiStartPromise) === true && aaiTranscriber.active === true);
  aaiSocket.simulateMessage({ type: 'Turn', transcript: 'Psalm one hundred', end_of_turn: false });
  aaiSocket.simulateMessage({ type: 'Turn', transcript: 'Psalm 114 verse 4', end_of_turn: true });
  check('AssemblyAI transcriber emits ONLY end-of-turn finals (partials stay internal)',
    aaiFinals.length === 1 && aaiFinals[0] === 'Psalm 114 verse 4');
  aaiTranscriber.stop();
  check('AssemblyAI transcriber stop terminates the stream politely',
    aaiSocket.sent.some((s) => String(s).includes('"Terminate"')) && aaiTranscriber.active === false);

  // Engine routing: provider=assemblyai must build the AssemblyAI
  // transcriber and route its finals through handleFinalTranscript.
  const realFetchForAai = globalThis.fetch;
  const realWebSocket = globalThis.WebSocket;
  const realAudioContext = globalThis.AudioContext;
  const realNavigator = globalThis.navigator;
  const realRaf = globalThis.requestAnimationFrame;
  FakeWebSocket.instances = [];
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/v1/ai/integrations/status')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, configured: { chunked: false, streaming: true } }) };
    }
    if (String(url).includes('/api/v1/ai/assemblyai/token')) {
      return { ok: true, status: 200, json: async () => ({ token: 'engine-token-1' }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  globalThis.WebSocket = FakeWebSocket;
  globalThis.AudioContext = FakeAudioContext;
  globalThis.window = { AudioContext: FakeAudioContext };
  globalThis.requestAnimationFrame = () => 0;
  Object.defineProperty(globalThis, 'navigator', {
    value: { mediaDevices: { getUserMedia: async () => fakeMicStream } },
    configurable: true, writable: true
  });
  globalThis.localStorage.setItem('scrinus.accounts.session', JSON.stringify({
    token: 'smoke-session-token', expiresAt: Date.now() + 3600000,
    user: { id: 'u_smoke', email: 'smoke@example.org', name: 'Smoke' },
    // A Pro membership: AI listening is a Pro feature, and the store's
    // plan gate would (correctly) refuse a Free/plan-less session.
    memberships: [{ role: 'owner', account: { id: 'acc_smoke', name: 'Smoke Church', plan: 'pro' } }],
    activeAccountId: 'acc_smoke'
  }));
  globalThis.localStorage.setItem('scrinus.accounts.serverUrl', 'http://relay.test');
  aiStore.clearTranscript();
  aiStore.clearDetections();
  resetDetection();
  aiStore.setListening(true); // emits ai:listening_changed -> engine start
  let engineSocket = null;
  for (let i = 0; i < 60 && !engineSocket; i++) {
    engineSocket = FakeWebSocket.instances[0] || null;
    if (!engineSocket) await new Promise((r) => setTimeout(r, 50));
  }
  check('engine routing: platform streaming engine builds the streaming transcriber (socket opened with the minted token)',
    !!engineSocket && engineSocket.url.includes('token=engine-token-1'),
    engineSocket ? engineSocket.url : 'no socket');
  if (engineSocket) {
    engineSocket.simulateOpen();
    for (let i = 0; i < 40 && !speechEngine.usingAssemblyAi; i++) await new Promise((r) => setTimeout(r, 50));
    engineSocket.simulateMessage({ type: 'Turn', transcript: 'Psalm 114 verse 4', end_of_turn: true });
    for (let i = 0; i < 40 && !aiStore.detectedScriptures.length; i++) await new Promise((r) => setTimeout(r, 50));
  }
  check('engine routing: speechEngine reports the streaming session live once the stream opens',
    speechEngine.usingAssemblyAi === true);
  check('engine routing: the streaming final lands in the transcript store',
    aiStore.transcriptSegments.some((s) => s.text === 'Psalm 114 verse 4'),
    `segments=${aiStore.transcriptSegments.map((s) => s.text).join(' | ')}`);
  check('engine routing: the streaming final detects as Psalms 114:4 (same ingestion as the chunked engine)',
    aiStore.detectedScriptures.some((d) => d.reference === 'Psalms 114:4'),
    `detections=${aiStore.detectedScriptures.map((d) => d.reference).join(' | ')}`);
  aiStore.setListening(false);
  globalThis.localStorage.removeItem('scrinus.accounts.session');
  globalThis.localStorage.removeItem('scrinus.accounts.serverUrl');
  globalThis.fetch = realFetchForAai;
  globalThis.WebSocket = realWebSocket;
  globalThis.AudioContext = realAudioContext;
  globalThis.requestAnimationFrame = realRaf;
  delete globalThis.window;
  if (realNavigator !== undefined) {
    Object.defineProperty(globalThis, 'navigator', { value: realNavigator, configurable: true, writable: true });
  }

  // Admin source guard (platform migration, 2026-12-06): the church
  // Admin must carry NO transcription provider keys UI, no provider
  // choice and no technical diagnostics log — all Super Admin only.
  const adminSrcAai = readFileSync(path.join(root, 'src/features/admin/adminView.js'), 'utf8');
  check('Admin carries no transcription keys UI, provider choice or diagnostics log (Super Admin territory)',
    !adminSrcAai.includes('sa-groq-api-key') && !adminSrcAai.includes('sa-assemblyai-api-key') &&
    !adminSrcAai.includes('sa-transcription-provider') && !adminSrcAai.includes('Technical Diagnostics Log') &&
    !adminSrcAai.includes('sa-diagnostics-log') && !adminSrcAai.includes('AI Provider Keys'));

  // --- Control client server-base fix (2026-12-06): the health probe
  // used a relative URL, so on the public site it hit the static site's
  // own origin (404 loop) instead of the Scrinus server. It now
  // resolves the base exactly like the transcription relays, retries
  // on a bounded backoff, and surfaces one notice when it gives up. ---
  const controlSrc = readFileSync(path.join(root, 'src/features/remote/controlClient.js'), 'utf8');
  check('control client resolves its API base via resolveAccountsBaseUrl with a bounded backoff (no relative probe, no flat retry loop)',
    controlSrc.includes('resolveAccountsBaseUrl') && !controlSrc.includes("fetch('/api/v1/health')") &&
    controlSrc.includes('PROBE_BACKOFF_MS') && controlSrc.includes('surfaceProbeFailure'));
  const { initControlClient } = await import(new URL('features/remote/controlClient.js', srcRoot));
  const realFetchCc = globalThis.fetch;
  const ccProbeUrls = [];
  globalThis.localStorage.setItem('scrinus.accounts.serverUrl', 'http://control.test:9999');
  globalThis.fetch = async (url) => {
    ccProbeUrls.push(String(url));
    return { ok: true, status: 200, json: async () => ({ service: 'not-scrinus', api: 'v9' }) };
  };
  await initControlClient();
  globalThis.fetch = realFetchCc;
  globalThis.localStorage.removeItem('scrinus.accounts.serverUrl');
  check('control client probes the RESOLVED server base, not the page origin (and stays inert for a non-Scrinus answer)',
    ccProbeUrls.length === 1 && ccProbeUrls[0] === 'http://control.test:9999/api/v1/health',
    ccProbeUrls.join(',') || 'no probe made');

  // --- Pairing base fix (owner, 2026-12-06): the Studio Phone Camera
  // card and the Remote Phone Companion both posted to a RELATIVE
  // /api/v1/pairing/start, which 404s on the public website and
  // produced the false "Pairing Unavailable — does not run on the
  // public website" end state. Pairing is server-mediated: every
  // pairing/intake/meeting call now resolves the Scrinus server base
  // like the relays do, and the false local-server-only claims are
  // gone from the copy. ---
  const phoneCompanionSrc = readFileSync(path.join(root, 'src/features/remote/phoneCompanion.js'), 'utf8');
  const remoteSrcPair = readFileSync(path.join(root, 'src/features/remote/remoteView.js'), 'utf8');
  const studioSrcPair = readFileSync(path.join(root, 'src/features/studio/studioView.js'), 'utf8');
  check('phone pairing resolves the Scrinus server base (no relative pairing/intake calls, pair URL points at the server)',
    phoneCompanionSrc.includes('resolveAccountsBaseUrl') &&
    !phoneCompanionSrc.includes("fetch('/api/v1/pairing/start'") &&
    phoneCompanionSrc.includes('resolveAccountsBaseUrl() || location.origin') &&
    !remoteSrcPair.includes("fetch('/api/v1/") &&
    !remoteSrcPair.includes('fetch(`/api/v1/') &&
    remoteSrcPair.includes('resolveAccountsBaseUrl'));
  check('no surface claims pairing or meetings "do not run on the public website" anymore',
    !remoteSrcPair.includes('does not run on the public website') &&
    !studioSrcPair.includes('does not run on the public website') &&
    !studioSrcPair.includes('pairing does not run'));
  check('Add Input cameras category is honestly named, with plain-words device + desktop NDI guidance',
    studioSrcPair.includes('Cameras &amp; Devices') &&
    !studioSrcPair.includes('NDI / Video Cameras') &&
    studioSrcPair.includes('through a USB capture card') &&
    studioSrcPair.includes('renderNdiCard') &&
    studioSrcPair.includes('NDI runs in the Scrinus desktop app') &&
    studioSrcPair.includes('A web browser cannot take NDI in directly') &&
    studioSrcPair.includes('needs the free NDI Runtime') &&
    studioSrcPair.includes('Scrinus Program'));
  check('Add Input drawer has an Announcements section on the SAME data path (service load/slide/sync, no second ticker control)',
    studioSrcPair.includes('data-drawer-tab="announcements"') &&
    studioSrcPair.includes("this.activeDrawerTab === 'announcements'") &&
    studioSrcPair.includes('loadAnnouncements, syncTickerText, announcementSlide') &&
    studioSrcPair.includes('btn-drawer-ann-add') &&
    studioSrcPair.includes('btn-ann-live') && studioSrcPair.includes('btn-ann-ticker') &&
    studioSrcPair.includes('TABLE_NAMES.ANNOUNCEMENTS'));
  check('Studio-created announcements are charged as dock input cards on the announcement slide path',
    studioSrcPair.includes('chargeAnnouncementCard') &&
    studioSrcPair.includes("type: 'announcement'") &&
    studioSrcPair.includes('syncAnnouncementInput') &&
    studioSrcPair.includes('announcement-screen-view'));

  // --- Intake photo-to-text (OCR) + filing into the real stores ---
  const { OcrEngine } = await import(new URL('features/ai/ocrEngine.js', srcRoot));
  // Relay contract (Super-Admin sweep): the client holds no key and
  // names no provider — it needs a church session, and the platform
  // relay does the reading.
  let ocrFetchCalled = false;
  const ocrNoSession = await OcrEngine.extractText({
    dataUrl: 'data:image/jpeg;base64,AAAA',
    fetchImpl: async () => { ocrFetchCalled = true; throw new Error('must not be called'); }
  });
  check('OCR refuses honestly with no church session (NO_SESSION, no network call)',
    ocrNoSession.ok === false && ocrNoSession.code === 'NO_SESSION' && ocrFetchCalled === false);
  globalThis.localStorage.setItem('scrinus.accounts.session', JSON.stringify({ token: 'smoke-token', user: { id: 'u1' }, memberships: [], expiresAt: new Date(Date.now() + 3600e3).toISOString() }));
  let ocrRequest = null;
  const ocrOk = await OcrEngine.extractText({
    dataUrl: 'data:image/jpeg;base64,AAAA',
    fetchImpl: async (url, options) => {
      ocrRequest = { url, options };
      return { ok: true, status: 200, json: async () => ({ ok: true, text: 'Amazing grace\nhow sweet the sound' }) };
    }
  });
  check('OCR reads text through the platform relay with the church session (no key travels client-side)',
    ocrOk.ok === true && ocrOk.text.includes('Amazing grace') &&
    !!ocrRequest && ocrRequest.url.endsWith('/api/v1/ai/ocr') &&
    ocrRequest.options.headers.Authorization === 'Bearer smoke-token' &&
    !String(ocrRequest.options.body).includes('gsk_') && !String(ocrRequest.options.body).includes('apikey'));
  const ocrEmpty = await OcrEngine.extractText({
    dataUrl: 'data:image/jpeg;base64,AAAA',
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, text: '   ' }) })
  });
  check('OCR never invents text: a blank read is reported empty, not filled in',
    ocrEmpty.ok === true && ocrEmpty.empty === true && ocrEmpty.text === '');
  const ocrNoKey = await OcrEngine.extractText({
    dataUrl: 'data:image/jpeg;base64,AAAA',
    fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ error: 'missing_ocr_key' }) })
  });
  check('OCR with no platform key configured -> calm NO_KEY notice',
    ocrNoKey.ok === false && ocrNoKey.code === 'NO_KEY');
  const ocrDown = await OcrEngine.extractText({
    dataUrl: 'data:image/jpeg;base64,AAAA',
    fetchImpl: async () => ({ ok: false, status: 502, json: async () => ({ error: 'ocr_upstream_unreachable' }) })
  });
  check('OCR relay failure -> neutral PROVIDER_ERROR (no provider wording crosses)',
    ocrDown.ok === false && ocrDown.code === 'PROVIDER_ERROR' && !/groq|ocr\.space/i.test(ocrDown.message));
  globalThis.localStorage.removeItem('scrinus.accounts.session');

  const { IntakeFiler } = await import(new URL('features/remote/intakeFiler.js', srcRoot));
  const filedSong = await IntakeFiler.fileAsSong({ title: '', text: 'Amazing grace\nhow sweet the sound\n\nThat saved a wretch\nlike me' });
  check('intake filing: text becomes a real song with sectioned lyrics',
    (await db.getAll(TABLE_NAMES.SONGS)).some((s) => s.id === filedSong.id && s.title === 'Amazing grace' && s.sections.length === 2 && s.sections[0].lyrics.includes('how sweet the sound')));
  const filedLyrics = await IntakeFiler.fileAsLyrics({ title: 'Picnic Song', text: 'Line one\nLine two' });
  check('intake filing: lyrics land as one Lyrics block in the library',
    (await db.getAll(TABLE_NAMES.SONGS)).some((s) => s.id === filedLyrics.id && s.sections.length === 1 && s.sections[0].name === 'Lyrics' && s.sections[0].lyrics.includes('Line two')));
  const filedAnnouncement = await IntakeFiler.fileAsAnnouncement({ title: '', text: 'Church picnic on Saturday\nBring a dish to share' });
  check('intake filing: announcements land on the service timeline with the full text',
    (await db.getAll(TABLE_NAMES.SERVICE_ITEMS)).some((i) => i.id === filedAnnouncement.id && i.title === 'Church picnic on Saturday' && i.notes.includes('Bring a dish to share')));

  const { IntakeStore } = await import(new URL('features/remote/intakeStore.js', srcRoot));
  IntakeStore.markFiled('church_default', 'item_abc', { destination: 'songs', title: 'Amazing grace' });
  check('intake filing state persists per workspace (and only that workspace)',
    IntakeStore.getFiled('church_default', 'item_abc')?.destination === 'songs' &&
    IntakeStore.getFiled('some_other_church', 'item_abc') === null);

  // ---- Shell prefs: the sidebar collapse choice persists ----
  const { appStore } = await import(new URL('stores/appStore.js', srcRoot));
  const { ShellPrefs } = await import(new URL('app/shellPrefs.js', srcRoot));
  check('sidebar collapse preference defaults to expanded', ShellPrefs.isSidebarCollapsed() === false);
  ShellPrefs.setSidebarCollapsed(true);
  check('sidebar collapse preference persists (survives reload via localStorage)', ShellPrefs.isSidebarCollapsed() === true && localStorage.getItem('scrinus.shell.sidebarCollapsed') === '1');
  ShellPrefs.setSidebarCollapsed(false);

  // ---- Default-persona removal: fresh state, preservation, first-run ----
  check('fresh install has NO default named user (owner seat exists, name is blank)',
    !appStore.getState().currentUser?.name && appStore.getState().currentUser?.role === 'role_owner');
  localStorage.setItem('scrinus.app.state.v2', JSON.stringify({
    church: { id: 'church_default', name: 'Existing Church', email: 'existing@church.org' },
    currentUser: { id: 'user_admin', name: 'Existing Pastor', email: '', role: 'role_owner', title: 'Senior Pastor' },
    settings: {}
  }));
  const preservedStore = await import(new URL('stores/appStore.js?preserve-check=1', srcRoot));
  check('an existing stored owner record is preserved exactly (no forced migration)',
    preservedStore.appStore.getState().currentUser?.name === 'Existing Pastor' && preservedStore.appStore.getState().church?.name === 'Existing Church');
  localStorage.removeItem('scrinus.app.state.v2');
  // Admin rename migration, end to end: a stored user record carrying
  // the legacy role_super_admin must load as role_admin — same person,
  // same name, Admin access intact, stored value self-heals on save.
  localStorage.setItem('scrinus.app.state.v2', JSON.stringify({
    church: { id: 'church_legacy', name: 'Legacy Church', email: '' },
    currentUser: { id: 'user_legacy', name: 'Legacy Admin', email: '', role: 'role_super_admin', title: 'Church Administrator' },
    settings: {}
  }));
  const legacyStore = await import(new URL('stores/appStore.js?legacy-role=1', srcRoot));
  check('stored legacy role_super_admin migrates to role_admin on load (identity preserved)',
    legacyStore.appStore.getState().currentUser?.role === 'role_admin' && legacyStore.appStore.getState().currentUser?.name === 'Legacy Admin');
  check('the migrated legacy admin passes the Admin gate',
    PermissionsEngine.hasPermission(legacyStore.appStore.getState().currentUser, 'can_access_admin') === true);
  localStorage.removeItem('scrinus.app.state.v2');
  // Mirrors the onboarding submit handler exactly (church + operator).
  appStore.setChurch({ name: 'First Run Church', email: 'firstrun@church.org', pastor: 'Pastor First', city: '', country: 'Nigeria', language: 'English', timezone: 'West Africa Time (WAT)' });
  appStore.setCurrentUser({ id: 'user_local_owner', name: 'Adaeze Operator', email: '', role: 'role_owner', title: 'Workspace Owner' });
  check('first-run setup creates the owner from the entered details',
    appStore.getState().currentUser?.name === 'Adaeze Operator' && appStore.getState().currentUser?.role === 'role_owner' && appStore.getState().church?.name === 'First Run Church');

  // ---- Broadcast bar: the rendered strip carries every control ----
  const { PreviewLiveBar } = await import(new URL('features/preview-live/previewLiveBar.js', srcRoot));
  const barHtml = PreviewLiveBar.render();
  check('broadcast bar render carries monitors + every control',
    ['PREVIEW', 'LIVE ON-AIR', 'GO LIVE', 'bar-btn-golive', 'bar-btn-prev', 'bar-btn-next', 'bar-btn-black', 'bar-btn-clear', 'bar-btn-freeze', 'bar-btn-logo', 'bar-btn-emergency', 'bar-btn-aisuite'].every((marker) => barHtml.includes(marker)));

  // ---- Accounts phase: gate logic + identity application (app side) ----
  const { AccountsClient, ACCOUNT_ROLE_TO_APP_ROLE, resolveAccountsBaseUrl } = await import(new URL('features/accounts/accountsClient.js', srcRoot));
  const { AccountSync } = await import(new URL('features/accounts/syncEngine.js', srcRoot));
  check('account gate: no session and no device choice means the gate shows', AccountsClient.needsGate() === true);
  AccountsClient.setMode('device');
  check('account gate: device-only mode passes straight through', AccountsClient.needsGate() === false);
  AccountsClient.setMode('');
  localStorage.setItem('scrinus.accounts.session', JSON.stringify({
    token: 'smoke-token',
    expiresAt: Date.now() + 60000,
    user: { id: 'u_smoke', name: 'Smoke Owner', email: 'owner@smoke.church' },
    memberships: [{ account: { id: 'acc_smoke', name: 'Smoke Church', plan: 'free', status: 'active' }, role: 'owner' }],
    activeAccountId: 'acc_smoke'
  }));
  check('account gate: a saved session passes straight through', AccountsClient.needsGate() === false);
  check('account roles map onto the app RBAC roles (admin → Admin, never a platform tier)',
    ACCOUNT_ROLE_TO_APP_ROLE.owner === 'role_owner' && ACCOUNT_ROLE_TO_APP_ROLE.admin === 'role_admin' && ACCOUNT_ROLE_TO_APP_ROLE.operator === 'role_presentation_operator' && ACCOUNT_ROLE_TO_APP_ROLE.viewer === 'role_volunteer');
  AccountSync.applyIdentity();
  check('account identity drives the workspace (church + user + owner role)', (() => {
    const state = appStore.getState();
    return state.church?.id === 'acc_smoke' && state.church?.name === 'Smoke Church' && state.currentUser?.role === 'role_owner';
  })());
  localStorage.removeItem('scrinus.accounts.session');

  // ---- Accounts base resolution: the desktop-shell rule (2026-12-06) ----
  // The installed app is served from 127.0.0.1; origin rules alone made
  // it conclude accounts were switched off. Detection is by the desktop
  // BRIDGE, never the hostname — a localhost/LAN server without the
  // bridge must keep resolving same-origin.
  localStorage.removeItem('scrinus.accounts.serverUrl');
  localStorage.removeItem('scrinus.meetings.publicUrl');
  globalThis.window = { location: { hostname: '127.0.0.1' }, scrinusDesktop: { isDesktopApp: true } };
  check('accounts base: desktop bridge present on localhost resolves the production server',
    resolveAccountsBaseUrl() === 'https://scrinus-investorai.fly.dev');
  globalThis.window = { location: { hostname: '127.0.0.1' }, scrinusDesktop: { isDesktopApp: true, accountsBaseUrl: 'https://accounts.example.org/' } };
  check('accounts base: a shell-provided accounts base wins inside the desktop app',
    resolveAccountsBaseUrl() === 'https://accounts.example.org');
  localStorage.setItem('scrinus.accounts.serverUrl', 'https://church-lan.example:9000/');
  check('accounts base: the operator override still outranks the desktop rule',
    resolveAccountsBaseUrl() === 'https://church-lan.example:9000');
  localStorage.removeItem('scrinus.accounts.serverUrl');
  globalThis.window = { location: { hostname: '127.0.0.1' } };
  check('accounts base: localhost WITHOUT the bridge stays same-origin (self-hosted servers unchanged)',
    resolveAccountsBaseUrl() === '');
  globalThis.window = { location: { hostname: 'scrinus.vercel.app' } };
  check('accounts base: the public website still resolves the production server',
    resolveAccountsBaseUrl() === 'https://scrinus-investorai.fly.dev');
  delete globalThis.window;

  // ---- Full-codebase audit 2026-12-04: client regressions ----
  const { SEED_BIBLES, LEGACY_SEED_VERSE_IDS } = await import(new URL('database/seedData.js', srcRoot));
  const { DEFAULT_ROLES } = await import(new URL('database/schema.js', srcRoot));
  check('every seed row carries the id its IndexedDB keyPath requires',
    SEED_BIBLES.every((b) => b.id && b.id === b.code) && Array.isArray(LEGACY_SEED_VERSE_IDS) && LEGACY_SEED_VERSE_IDS.length === 33 && DEFAULT_ROLES.every((r) => !!r.id) &&
    (await db.getAll(TABLE_NAMES.BIBLE_TRANSLATIONS)).length === SEED_BIBLES.length);
  const { getBookChapterCount } = await import(new URL('features/bible/scriptureEngine.js', srcRoot));
  const jude5 = ScriptureEngine.parseReference('Jude 5');
  const johnRange = ScriptureEngine.parseReference('John 3:16-18');
  check('reference parsing: single-chapter books, bounds, ranges, aliases',
    jude5.valid === true && jude5.chapter === 1 && jude5.verse === 5 &&
    ScriptureEngine.parseReference('John 99:1').valid === false &&
    ScriptureEngine.parseReference('Genesis 51:1').valid === false &&
    johnRange.valid === true && johnRange.verse === 16 && johnRange.verseEnd === 18 && johnRange.formatted === 'John 3:16-18' &&
    ScriptureEngine.parseReference('Jud 7:1').book === 'Judges' &&
    getBookChapterCount('Not A Book') === null);
  const { TranslationEngine } = await import(new URL('features/ai/translationEngine.js', srcRoot));
  check('translation never dresses English up as a translation',
    TranslationEngine.translate('A sentence that appears in no dictionary', 'Spanish') === null &&
    typeof TranslationEngine.translate('And we know that all things work together for good to them that love God.', 'Mandarin') === 'string' &&
    (await TranslationEngine.translateAsync('Another sentence in no dictionary', 'Spanish')) === null);
  const { SongDetector } = await import(new URL('features/ai/songDetector.js', srcRoot));
  await db.set(TABLE_NAMES.SONGS, {
    id: 'song_smoke_audit', title: 'Audit Song', artist: 'Team',
    sections: [{ id: 'sec_1', name: 'Verse 1', type: 'verse', lyrics: 'Shine your light upon this place\nLet every heart be open' }]
  });
  const detSong = await SongDetector.detectSongFromText('Shine your light upon this place');
  check('song detection matches the real { name, lyrics } section model', !!detSong && detSong.song.id === 'song_smoke_audit');
  const { liveStore } = await import(new URL('stores/liveStore.js', srcRoot));
  if (detSong) SongDetector.cueSong(detSong);
  check('cueing a detected song stages it in preview', liveStore.getState().currentPreview?.songId === 'song_smoke_audit');
  await db.delete(TABLE_NAMES.SONGS, 'song_smoke_audit');
  const { RealtimeContextResolver } = await import(new URL('features/ai/realtimeContextResolver.js', srcRoot));
  const freshCtx = new RealtimeContextResolver().getContext();
  check('a fresh AI context has no phantom sermon in it', freshCtx.currentBook === null && freshCtx.currentChapter === null && freshCtx.recentScriptures.length === 0);
  liveStore.triggerEmergency();
  liveStore.setCountdown({ remainingSeconds: 42, label: 'Audit', isRunning: true });
  liveStore.queuedItems = [{ type: 'scripture', title: 'Queued' }];
  const snap = liveStore._snapshot();
  check('the live snapshot carries emergency, countdown and queue (undo + recovery)',
    snap.isEmergency === true && snap.activeCountdown?.remainingSeconds === 42 && Array.isArray(snap.queuedItems) && snap.queuedItems.length === 1);
  liveStore.clearEmergency();
  liveStore.clearCountdown();
  liveStore.queuedItems = [];
  // BibleView's module graph includes the toast singleton, whose
  // constructor touches document at import time — give it a minimal stub
  // for these two checks, then remove it again.
  globalThis.document = {
    getElementById: () => ({ appendChild() {}, querySelector: () => null }),
    createElement: () => ({ appendChild() {}, querySelector: () => null, classList: { add() {}, toggle() {} }, style: {} }),
    body: { appendChild() {} },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {}
  };
  const { BibleView } = await import(new URL('features/bible/bibleView.js', srcRoot));
  const lr36 = BibleView.loadReference('John', 3, 36, 'WEB');
  check('John 3:36 now loads its OWN real text under its own label (the audit-era 3:16-under-3:36 substitution is impossible)',
    lr36.verse === 36 && lr36.reference.includes(':36 (') &&
    lr36.text === ScriptureEngine.getVerseText('John', 3, 36, 'WEB') &&
    lr36.text !== ScriptureEngine.getVerseText('John', 3, 16, 'WEB'));
  check('an exact verse keeps its own label', BibleView.loadReference('John', 3, 16, 'WEB').reference.includes('3:16'));
  delete globalThis.document;
  localStorage.setItem('scrinus.accounts.session', JSON.stringify({
    token: 'expired-token', expiresAt: new Date(Date.now() - 60000).toISOString(),
    user: { id: 'u_exp', name: 'Expired', email: 'expired@smoke.church' }, memberships: [], activeAccountId: ''
  }));
  check('an expired saved session is treated as signed out', AccountsClient.getSession() === null);
  localStorage.removeItem('scrinus.accounts.session');
}

// ---- Accounts phase: full API integration against a real Postgres ----
// Runs only when SMOKE_DATABASE_URL is set (a throwaway database). Boots a
// SECOND server instance with DATABASE_URL + platform-admin envs and proves
// the whole surface: signup/login, team, sync round-trip, the cross-account
// 403 proof, admin plan/status ops, suspension effects and logout.
if (process.env.SMOKE_DATABASE_URL) {
  const DB_PORT = 8933;
  const req = (method, path, { token, body, headers } = {}) => new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const r = http.request({
      host: '127.0.0.1', port: DB_PORT, path, method,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers || {})
      }
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch (e) { /* not json */ }
        resolve({ status: res.statusCode, json, body: data, headers: res.headers });
      });
    });
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });

  const dbServer = spawn('node', ['server.js'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: {
      ...process.env,
      PORT: String(DB_PORT),
      DATABASE_URL: process.env.SMOKE_DATABASE_URL,
      PLATFORM_ADMIN_EMAIL: 'platform@smoke.test',
      PLATFORM_ADMIN_PASSWORD: 'smoke-platform-pass'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    let ready = false;
    for (let i = 0; i < 60 && !ready; i += 1) {
      try {
        const s = await req('GET', '/api/v1/accounts/status');
        ready = s.json?.configured === true;
      } catch (e) { /* not up yet */ }
      if (!ready) await new Promise((r) => setTimeout(r, 500));
    }
    check('accounts DB suite: server reports configured with a real database', ready);

    if (ready) {
      const a = await req('POST', '/api/v1/accounts/signup', { body: { churchName: 'Alpha Smoke Chapel', name: 'Alice Owner', email: 'alice@smoke.test', password: 'alice-pass-123' } });
      const b = await req('POST', '/api/v1/accounts/signup', { body: { churchName: 'Beta Smoke Church', name: 'Bob Owner', email: 'bob@smoke.test', password: 'bob-pass-12345' } });
      check('accounts DB: two churches can sign up', a.status === 201 && b.status === 201, `got ${a.status}/${b.status}`);
      check('accounts DB: signup withholds the session until the emailed code confirms',
        a.json?.session === null && b.json?.session === null &&
        a.json?.confirmation?.expires_in_seconds === 3600);
      const wrongCode = await req('POST', '/api/v1/accounts/verify-email-code', { body: { email: 'alice@smoke.test', code: '000000' } });
      check('accounts DB: a wrong confirmation code answers uniformly (401)',
        wrongCode.status === 401 && wrongCode.json?.error === 'code_incorrect_or_expired', `got ${wrongCode.status}`);
      const unconfirmedLogin = await req('POST', '/api/v1/accounts/login', { body: { email: 'alice@smoke.test', password: 'alice-pass-123' } });
      check('accounts DB: unconfirmed sign-in is withheld (403 email_not_confirmed)',
        unconfirmedLogin.status === 403 && unconfirmedLogin.json?.error === 'email_not_confirmed', `got ${unconfirmedLogin.status}`);
      // The mailbox step cannot run in smoke (no mailer configured):
      // stamp confirmation directly in the throwaway database, the
      // same state a correct code produces, then sign in for real.
      const { default: pg } = await import('pg');
      const stampPool = new pg.Pool({ connectionString: process.env.SMOKE_DATABASE_URL });
      await stampPool.query("UPDATE users SET email_confirmed_at = now() WHERE email IN ('alice@smoke.test','bob@smoke.test')");
      await stampPool.end();
      const aLogin = await req('POST', '/api/v1/accounts/login', { body: { email: 'alice@smoke.test', password: 'alice-pass-123' } });
      const bLogin = await req('POST', '/api/v1/accounts/login', { body: { email: 'bob@smoke.test', password: 'bob-pass-12345' } });
      check('accounts DB: ELEVATION proof — signup never creates a platform admin', aLogin.json?.user?.isPlatformAdmin === false && bLogin.json?.user?.isPlatformAdmin === false);
      const aToken = aLogin.json?.session?.token;
      const bToken = bLogin.json?.session?.token;
      const aAccount = aLogin.json?.memberships?.[0]?.account?.id;
      const bAccount = bLogin.json?.memberships?.[0]?.account?.id;

      const dup = await req('POST', '/api/v1/accounts/signup', { body: { churchName: 'Copycat', name: 'Copy', email: 'alice@smoke.test', password: 'whatever-123' } });
      check('accounts DB: duplicate email is refused (409)', dup.status === 409 && dup.json?.error === 'email_already_registered', `got ${dup.status}`);
      const badLogin = await req('POST', '/api/v1/accounts/login', { body: { email: 'alice@smoke.test', password: 'wrong-password' } });
      check('accounts DB: wrong password is refused (401)', badLogin.status === 401, `got ${badLogin.status}`);

      const me = await req('GET', '/api/v1/accounts/me', { token: aToken });
      check('accounts DB: /me returns the owner membership', me.status === 200 && me.json?.memberships?.[0]?.role === 'owner', `got ${me.status}`);

      const addOp = await req('POST', '/api/v1/accounts/team', { token: aToken, body: { accountId: aAccount, name: 'Olly Operator', email: 'olly@smoke.test', password: 'olly-pass-123', role: 'operator' } });
      check('accounts DB: owner can add a team member', addOp.status === 201, `got ${addOp.status}`);
      const opLogin = await req('POST', '/api/v1/accounts/login', { body: { email: 'olly@smoke.test', password: 'olly-pass-123' } });
      const opToken = opLogin.json?.session?.token;
      check('accounts DB: the added member can sign in as operator', opLogin.status === 200 && opLogin.json?.memberships?.[0]?.role === 'operator', `got ${opLogin.status}`);
      const opAdd = await req('POST', '/api/v1/accounts/team', { token: opToken, body: { accountId: aAccount, name: 'Nope', email: 'nope@smoke.test', password: 'nope-pass-123', role: 'viewer' } });
      check('accounts DB: an operator cannot manage the team (403)', opAdd.status === 403, `got ${opAdd.status}`);

      const putSongs = await req('PUT', '/api/v1/accounts/sync', { token: aToken, body: { accountId: aAccount, storeKey: 'songs', payload: [{ id: 's1', title: 'Smoke Song' }], updatedAt: 1000 } });
      check('accounts DB: sync PUT applies', putSongs.status === 200 && putSongs.json?.applied === true, `got ${putSongs.status}`);
      const pullOp = await req('GET', `/api/v1/accounts/sync?accountId=${aAccount}`, { token: opToken });
      const pulledSongs = (pullOp.json?.stores || []).find((s) => s.storeKey === 'songs');
      check('accounts DB: a teammate pulls the synced store', pullOp.status === 200 && pulledSongs?.payload?.[0]?.title === 'Smoke Song', `got ${pullOp.status}`);
      const stale = await req('PUT', '/api/v1/accounts/sync', { token: aToken, body: { accountId: aAccount, storeKey: 'songs', payload: [], updatedAt: 500 } });
      check('accounts DB: last-write-wins rejects a stale write', stale.status === 200 && stale.json?.applied === false, `got ${stale.status}`);
      const badStore = await req('PUT', '/api/v1/accounts/sync', { token: aToken, body: { accountId: aAccount, storeKey: 'secrets', payload: {}, updatedAt: 2000 } });
      check('accounts DB: unknown sync store is refused (400)', badStore.status === 400, `got ${badStore.status}`);

      // THE cross-account proof: church B's token must never touch church A.
      const xRead = await req('GET', `/api/v1/accounts/sync?accountId=${aAccount}`, { token: bToken });
      const xWrite = await req('PUT', '/api/v1/accounts/sync', { token: bToken, body: { accountId: aAccount, storeKey: 'songs', payload: [], updatedAt: 3000 } });
      const xTeam = await req('GET', `/api/v1/accounts/team?accountId=${aAccount}`, { token: bToken });
      check('accounts DB: CROSS-ACCOUNT proof — B cannot read A sync (403)', xRead.status === 403, `got ${xRead.status}`);
      check('accounts DB: CROSS-ACCOUNT proof — B cannot write A sync (403)', xWrite.status === 403, `got ${xWrite.status}`);
      check('accounts DB: CROSS-ACCOUNT proof — B cannot read A team (403)', xTeam.status === 403, `got ${xTeam.status}`);
      const malformed = await req('GET', '/api/v1/accounts/sync?accountId=not-a-uuid', { token: aToken });
      check('accounts DB: a malformed account id is refused cleanly (403, never 500)', malformed.status === 403, `got ${malformed.status}`);

      const addViewer = await req('POST', '/api/v1/accounts/team', { token: aToken, body: { accountId: aAccount, name: 'Vic Viewer', email: 'vic@smoke.test', password: 'vic-pass-1234', role: 'viewer' } });
      const viewerLogin = await req('POST', '/api/v1/accounts/login', { body: { email: 'vic@smoke.test', password: 'vic-pass-1234' } });
      const viewerPut = await req('PUT', '/api/v1/accounts/sync', { token: viewerLogin.json?.session?.token, body: { accountId: aAccount, storeKey: 'songs', payload: [], updatedAt: 4000 } });
      check('accounts DB: a viewer is read-only for sync (403)', addViewer.status === 201 && viewerPut.status === 403 && viewerPut.json?.error === 'read_only_role', `got ${viewerPut.status}`);

      const paLogin = await req('POST', '/api/v1/accounts/login', { body: { email: 'platform@smoke.test', password: 'smoke-platform-pass' } });
      const paToken = paLogin.json?.session?.token;
      check('accounts DB: platform admin (env-seeded) can sign in', paLogin.status === 200 && paLogin.json?.user?.isPlatformAdmin === true, `got ${paLogin.status}`);
      const adminList = await req('GET', '/api/v1/admin/accounts', { token: paToken });
      const listedA = adminList.json?.accounts?.find((x) => x.id === aAccount);
      const listedB = adminList.json?.accounts?.find((x) => x.id === bAccount);
      check('accounts DB: platform admin lists accounts with owners + member counts', adminList.status === 200 && listedA?.ownerEmail === 'alice@smoke.test' && listedA?.memberCount === 3 && listedB?.memberCount === 1, `got ${adminList.status}`);
      const consoleForAdmin = await req('GET', '/api/v1/admin/console', { token: paToken });
      check('accounts DB: platform admin receives the full console markup after sign-in', consoleForAdmin.status === 200 && (consoleForAdmin.body || '').includes('console-nav'), `got ${consoleForAdmin.status}`);
      const consoleForOwner = await req('GET', '/api/v1/admin/console', { token: aToken });
      check('accounts DB: church owner is refused the console markup (403)', consoleForOwner.status === 403 && !(consoleForOwner.body || '').includes('console-nav'), `got ${consoleForOwner.status}`);
      const auditLog = await req('GET', '/api/v1/admin/audit-log', { token: paToken });
      check('accounts DB: Super Admin audit log records login + denied attempts', auditLog.status === 200 && auditLog.json?.entries?.some((e) => e.action === 'platform_admin_login_succeeded') && auditLog.json?.entries?.some((e) => e.action === 'platform_admin_access_denied'), `got ${auditLog.status}`);
      const nonAdmin = await req('GET', '/api/v1/admin/accounts', { token: aToken });
      check('accounts DB: a church owner is NOT a platform admin (403)', nonAdmin.status === 403, `got ${nonAdmin.status}`);
      // ELEVATION proof (Admin rename, 2026-12-04): the platform seat is
      // the env bootstrap seed and nothing else. A church owner — the
      // highest church tier, "Admin (Owner)" in the app — must be refused
      // at every platform endpoint, including trying to grant their own
      // account Premium through the platform PATCH route.
      const ownerStats = await req('GET', '/api/v1/admin/stats', { token: aToken });
      check('accounts DB: ELEVATION proof — church owner refused at platform stats (403)', ownerStats.status === 403, `got ${ownerStats.status}`);
      const selfPremium = await req('PATCH', `/api/v1/admin/accounts/${aAccount}`, { token: aToken, body: { plan: 'premium' } });
      check('accounts DB: ELEVATION proof — church owner cannot PATCH their own plan via the platform route (403)', selfPremium.status === 403, `got ${selfPremium.status}`);
      const stats = await req('GET', '/api/v1/admin/stats', { token: paToken });
      check('accounts DB: platform stats count users + accounts', stats.status === 200 && stats.json?.accounts === 2 && stats.json?.users >= 4, `got ${stats.status}`);
      // Strasend mailer admin surface (2026-12-08): platform-admin
      // only, boolean status only, and with no STRASEND_API_KEY in
      // this suite's env the test send is an honest not_configured.
      const mailerState = await req('GET', '/api/v1/admin/mailer', { token: paToken });
      check('accounts DB: mailer status is platform-admin only and boolean-only',
        mailerState.status === 200 && mailerState.json?.configured === false && !JSON.stringify(mailerState.json).includes('STRASEND_API_KEY'),
        `got ${mailerState.status}`);
      const mailerForOwner = await req('GET', '/api/v1/admin/mailer', { token: aToken });
      check('accounts DB: ELEVATION proof — church owner refused at the mailer status route (403)', mailerForOwner.status === 403, `got ${mailerForOwner.status}`);
      const mailerTest = await req('POST', '/api/v1/admin/mailer/test', { token: paToken });
      check('accounts DB: mailer test send reports not_configured while the key is unset',
        mailerTest.status === 200 && mailerTest.json?.sent === false && mailerTest.json?.reason === 'not_configured',
        `got ${mailerTest.status}/${mailerTest.json?.reason}`);
      // Key transfer to Strasend (owner-approved 2026-12-08): the
      // platform owner sets a dedicated transfer key; Strasend's
      // server presents it to receive ONLY the groq + ocrspace
      // platform keys, server-to-server. Values move only on that one
      // authenticated route — every other surface stays boolean-only.
      const ktSetKeys = await req('PATCH', '/api/v1/admin/integrations', { token: paToken, body: { groqApiKey: 'smoke-groq-value-1', ocrSpaceApiKey: 'smoke-ocr-value-1' } });
      check('accounts DB: key transfer — platform keys set for the transfer proof; values never returned',
        ktSetKeys.status === 200 && ktSetKeys.json?.integrations?.groq?.configured === true && ktSetKeys.json?.integrations?.ocrspace?.configured === true && !(ktSetKeys.body || '').includes('smoke-groq-value-1'),
        `got ${ktSetKeys.status}`);
      const ktState0 = await req('GET', '/api/v1/admin/key-transfer-access', { token: paToken });
      check('accounts DB: key transfer — state starts unconfigured with an empty audit',
        ktState0.status === 200 && ktState0.json?.transfer?.configured === false && Array.isArray(ktState0.json?.transfer?.audit) && ktState0.json.transfer.audit.length === 0,
        `got ${ktState0.status}`);
      const ktOwnerRefused = await req('GET', '/api/v1/admin/key-transfer-access', { token: aToken });
      check('accounts DB: ELEVATION proof — church owner refused at key-transfer state (403)', ktOwnerRefused.status === 403, `got ${ktOwnerRefused.status}`);
      const ktSet = await req('PATCH', '/api/v1/admin/key-transfer-access', { token: paToken, body: { transferKey: 'smoke-transfer-key-1' } });
      check('accounts DB: key transfer — platform admin sets the transfer key; the value is never returned',
        ktSet.status === 200 && ktSet.json?.transfer?.configured === true && !(ktSet.body || '').includes('smoke-transfer-key-1'),
        `got ${ktSet.status}`);
      const ktNoKey = await req('POST', '/api/v1/admin/key-transfer/release', { body: { keys: ['groq', 'ocrspace'] } });
      const ktWrongKey = await req('POST', '/api/v1/admin/key-transfer/release', { headers: { 'x-scrinus-transfer-key': 'wrong-key' }, body: { keys: ['groq', 'ocrspace'] } });
      check('accounts DB: key transfer — release refuses missing and wrong credentials (401, no values)',
        ktNoKey.status === 401 && ktWrongKey.status === 401 && !(ktWrongKey.body || '').includes('smoke-groq-value-1'),
        `got ${ktNoKey.status}/${ktWrongKey.status}`);
      const ktBadAsk = await req('POST', '/api/v1/admin/key-transfer/release', { headers: { 'x-scrinus-transfer-key': 'smoke-transfer-key-1' }, body: { keys: ['gemini'] } });
      check('accounts DB: key transfer — a non-allowlisted provider is refused (400)',
        ktBadAsk.status === 400 && ktBadAsk.json?.error === 'keys_not_allowlisted' && !(ktBadAsk.body || '').includes('smoke-groq-value-1'),
        `got ${ktBadAsk.status}`);
      const ktRelease = await req('POST', '/api/v1/admin/key-transfer/release', { headers: { 'x-scrinus-transfer-key': 'smoke-transfer-key-1' }, body: { keys: ['groq', 'ocrspace'] } });
      check('accounts DB: key transfer — the authenticated server caller receives exactly the allowlisted keys',
        ktRelease.status === 200 && ktRelease.json?.keys?.groq === 'smoke-groq-value-1' && ktRelease.json?.keys?.ocrspace === 'smoke-ocr-value-1' && ktRelease.json?.keys?.gemini === undefined && ktRelease.json?.keys?.assemblyai === undefined,
        `got ${ktRelease.status}`);
      const ktState1 = await req('GET', '/api/v1/admin/key-transfer-access', { token: paToken });
      const ktAudit = ktState1.json?.transfer?.audit || [];
      const ktSuccess = ktAudit.find((e) => e.outcome === 'success');
      check('accounts DB: key transfer — the audit records attempts (time, key names, outcomes) and never a value',
        ktState1.status === 200 && ktAudit.some((e) => e.outcome === 'auth_failed') && !!ktSuccess && ktSuccess.keys.includes('groq') && ktSuccess.keys.includes('ocrspace') && !(ktState1.body || '').includes('smoke-groq-value-1') && !(ktState1.body || '').includes('smoke-transfer-key-1'),
        `got ${ktState1.status}`);
      const ktClear = await req('PATCH', '/api/v1/admin/key-transfer-access', { token: paToken, body: { clear: true } });
      const ktAfterClear = await req('POST', '/api/v1/admin/key-transfer/release', { headers: { 'x-scrinus-transfer-key': 'smoke-transfer-key-1' }, body: { keys: ['groq'] } });
      check('accounts DB: key transfer — clearing the credential closes the channel (401)',
        ktClear.status === 200 && ktClear.json?.transfer?.configured === false && ktAfterClear.status === 401,
        `got ${ktAfterClear.status}`);
      // ELEVATION proof, team path: a member created with the highest
      // team-grantable role ('admin') is a church Admin — isPlatformAdmin
      // stays false and the platform routes still refuse them. (Added
      // after the member-count assertion above on purpose.)
      const addAdminMember = await req('POST', '/api/v1/accounts/team', { token: aToken, body: { accountId: aAccount, name: 'Ann Admin', email: 'ann@smoke.test', password: 'ann-pass-1234', role: 'admin' } });
      const annLogin = await req('POST', '/api/v1/accounts/login', { body: { email: 'ann@smoke.test', password: 'ann-pass-1234' } });
      const annAtPlatform = await req('GET', '/api/v1/admin/accounts', { token: annLogin.json?.session?.token });
      check('accounts DB: ELEVATION proof — a church admin member is not a platform admin (flag false, 403)',
        addAdminMember.status === 201 && annLogin.status === 200 && annLogin.json?.user?.isPlatformAdmin === false && annAtPlatform.status === 403,
        `got add=${addAdminMember.status} login=${annLogin.status} platform=${annAtPlatform.status}`);
      // Stream keys (owner reversal, 2026-12-06): managed by the
      // church's OWN owner/admins from the church Admin area — the
      // platform console route is gone and there is no override.
      const skState0 = await req('GET', `/api/v1/accounts/stream-keys?accountId=${aAccount}`, { token: aToken });
      check('accounts DB: stream keys — owner reads own management state, nothing configured yet', skState0.status === 200 && skState0.json?.destinations?.youtube?.configured === false, `got ${skState0.status}`);
      const skSet = await req('PATCH', '/api/v1/accounts/stream-keys', { token: aToken, body: { accountId: aAccount, destinations: { youtube: { key: 'smoke-yt-key-123', rtmp: 'rtmp://a.rtmp.youtube.com/live2' } } } });
      check('accounts DB: stream keys — owner sets own YouTube key; state reports configured and the value is never returned', skSet.status === 200 && skSet.json?.destinations?.youtube?.configured === true && skSet.json?.destinations?.youtube?.rtmpSet === true && !(skSet.body || '').includes('smoke-yt-key-123'), `got ${skSet.status}`);
      const skAdminSet = await req('PATCH', '/api/v1/accounts/stream-keys', { token: annLogin.json?.session?.token, body: { accountId: aAccount, destinations: { facebook: { key: 'smoke-fb-key-456' } } } });
      check('accounts DB: stream keys — a church admin member can set the church keys', skAdminSet.status === 200 && skAdminSet.json?.destinations?.facebook?.configured === true, `got ${skAdminSet.status}`);
      const skOpGet = await req('GET', `/api/v1/accounts/stream-keys?accountId=${aAccount}`, { token: opToken });
      const skOpSet = await req('PATCH', '/api/v1/accounts/stream-keys', { token: opToken, body: { accountId: aAccount, destinations: { twitch: { key: 'op-should-fail' } } } });
      check('accounts DB: stream keys — an operator can neither read management state nor set keys (403 admin_required)', skOpGet.status === 403 && skOpGet.json?.error === 'admin_required' && skOpSet.status === 403, `got ${skOpGet.status}/${skOpSet.status}`);
      const skXGet = await req('GET', `/api/v1/accounts/stream-keys?accountId=${aAccount}`, { token: bToken });
      const skXSet = await req('PATCH', '/api/v1/accounts/stream-keys', { token: bToken, body: { accountId: aAccount, destinations: { youtube: { key: 'bob-should-fail' } } } });
      const skXClear = await req('PATCH', '/api/v1/accounts/stream-keys', { token: bToken, body: { accountId: aAccount, clear: ['youtube'] } });
      check('accounts DB: CROSS-ACCOUNT proof — B cannot read, set or clear A stream keys (403)', skXGet.status === 403 && skXSet.status === 403 && skXClear.status === 403, `got ${skXGet.status}/${skXSet.status}/${skXClear.status}`);
      const skPaGet = await req('GET', `/api/v1/admin/stream-keys?accountId=${aAccount}`, { token: paToken });
      const skPaSet = await req('PATCH', '/api/v1/admin/stream-keys', { token: paToken, body: { accountId: aAccount, destinations: { youtube: { key: 'platform-should-fail' } } } });
      check('accounts DB: stream keys — the platform route is GONE (404 even for the platform admin; no override)', skPaGet.status === 404 && skPaSet.status === 404, `got ${skPaGet.status}/${skPaSet.status}`);
      const skDests = await req('GET', `/api/v1/accounts/stream-destinations?accountId=${aAccount}`, { token: opToken });
      check('accounts DB: stream destinations (Studio read) — configured + ingest URL, never a key value', skDests.status === 200 && skDests.json?.destinations?.youtube?.configured === true && skDests.json?.destinations?.youtube?.rtmp === 'rtmp://a.rtmp.youtube.com/live2' && skDests.json?.destinations?.youtube?.key === undefined && !(skDests.body || '').includes('smoke-yt-key-123'), `got ${skDests.status}`);
      const skClear = await req('PATCH', '/api/v1/accounts/stream-keys', { token: aToken, body: { accountId: aAccount, clear: ['youtube'] } });
      check('accounts DB: stream keys — clearing a destination removes its key + saved ingest URL (other destinations untouched)', skClear.status === 200 && skClear.json?.destinations?.youtube?.configured === false && skClear.json?.destinations?.youtube?.rtmpSet === false && skClear.json?.destinations?.facebook?.configured === true, `got ${skClear.status}`);

      const premium = await req('PATCH', `/api/v1/admin/accounts/${bAccount}`, { token: paToken, body: { plan: 'premium' } });
      // 'premium' is the legacy alias: the server normalises it to
      // 'pro' by design (normaliseAssignedPlan), so the response
      // carries 'pro'. (Check corrected 2026-12-06 — it previously
      // expected the alias echoed back and failed on the pristine
      // tree.)
      check('accounts DB: platform admin can set the Premium plan flag (alias normalised to pro)', premium.status === 200 && premium.json?.account?.plan === 'pro', `got ${premium.status}`);

      // Developer API (2026-12-13): per-church keys, scopes, plan gates,
      // rate limits and the cross-tenant proof. Church A is Free, church
      // B was just raised to Pro above.
      const dev = (method, path, key, body) => req(method, path, {
        headers: key ? { Authorization: `Bearer ${key}` } : {},
        body
      });
      const opKeyCreate = await req('POST', '/api/v1/accounts/api-keys', { token: opToken, body: { accountId: aAccount, name: 'Operator key', scopes: ['read'] } });
      check('developer DB: an operator cannot create API keys (403 admin_required)', opKeyCreate.status === 403 && opKeyCreate.json?.error === 'admin_required', `got ${opKeyCreate.status}`);
      const xKeyList = await req('GET', `/api/v1/accounts/api-keys?accountId=${aAccount}`, { token: bToken });
      check('developer DB: CROSS-ACCOUNT proof — B cannot list A API keys (403)', xKeyList.status === 403, `got ${xKeyList.status}`);
      const aReadKeyRes = await req('POST', '/api/v1/accounts/api-keys', { token: aToken, body: { accountId: aAccount, name: 'Alpha website', scopes: ['read'] } });
      const aWriteKeyRes = await req('POST', '/api/v1/accounts/api-keys', { token: aToken, body: { accountId: aAccount, name: 'Alpha tools', scopes: ['read', 'write'] } });
      const aReadKey = aReadKeyRes.json?.secret;
      const aWriteKey = aWriteKeyRes.json?.secret;
      check('developer DB: owner creates keys; secret shown once at creation with the sk_scrinus_ shape',
        aReadKeyRes.status === 201 && aWriteKeyRes.status === 201 &&
        typeof aReadKey === 'string' && aReadKey.startsWith('sk_scrinus_') &&
        aReadKeyRes.json?.key?.keyPrefix === aReadKey.slice(0, 17), `got ${aReadKeyRes.status}/${aWriteKeyRes.status}`);
      const aKeyList = await req('GET', `/api/v1/accounts/api-keys?accountId=${aAccount}`, { token: aToken });
      check('developer DB: key list carries name/prefix/scopes and never a secret',
        aKeyList.status === 200 && aKeyList.json?.keys?.length === 2 &&
        !(aKeyList.body || '').includes(aReadKey) && !(aKeyList.body || '').includes(aWriteKey), `got ${aKeyList.status}`);
      const devNoKeyDb = await dev('GET', '/api/v1/developer/church', null);
      const devBadKey = await dev('GET', '/api/v1/developer/church', 'sk_scrinus_notarealkeynotarealkey00');
      check('developer DB: no key and a wrong key are both refused (401)',
        devNoKeyDb.status === 401 && devNoKeyDb.json?.error === 'api_key_required' &&
        devBadKey.status === 401 && devBadKey.json?.error === 'invalid_api_key', `got ${devNoKeyDb.status}/${devBadKey.status}`);
      const aChurch = await dev('GET', '/api/v1/developer/church', aReadKey);
      check('developer DB: a read key reads its own church profile with rate-limit headers',
        aChurch.status === 200 && aChurch.json?.church?.name === 'Alpha Smoke Chapel' &&
        aChurch.json?.church?.plan === 'free' && aChurch.headers?.['x-ratelimit-limit'] === '60', `got ${aChurch.status}`);
      const aSongs = await dev('GET', '/api/v1/developer/songs', aReadKey);
      check('developer DB: the API reads the synced library (Smoke Song from the sync proof)',
        aSongs.status === 200 && (aSongs.json?.songs || []).some((s) => s.title === 'Smoke Song'), `got ${aSongs.status}`);
      const readKeyWrite = await dev('POST', '/api/v1/developer/announcements', aReadKey, { title: 'Nope' });
      check('developer DB: a read-only key cannot write (403 insufficient_scope)',
        readKeyWrite.status === 403 && readKeyWrite.json?.error === 'insufficient_scope', `got ${readKeyWrite.status}`);
      const freeWrite = await dev('POST', '/api/v1/developer/announcements', aWriteKey, { title: 'Free write attempt' });
      check('developer DB: PLAN GATE — a Free church write key still cannot write (403 plan_upgrade_required)',
        freeWrite.status === 403 && freeWrite.json?.error === 'plan_upgrade_required' &&
        freeWrite.json?.currentPlan === 'free' && freeWrite.json?.requiredPlan === 'standard', `got ${freeWrite.status}`);
      const freeStream = await dev('GET', '/api/v1/developer/stream-status', aReadKey);
      check('developer DB: PLAN GATE — stream readiness needs Standard+ (403 on Free)',
        freeStream.status === 403 && freeStream.json?.error === 'plan_upgrade_required', `got ${freeStream.status}`);
      const bibleHit = await dev('GET', '/api/v1/developer/bible/lookup?reference=John+3:16&translation=WEB', aReadKey);
      const bibleMiss = await dev('GET', '/api/v1/developer/bible/lookup?reference=Psalms+114:9', aReadKey);
      const bibleBadTranslation = await dev('GET', '/api/v1/developer/bible/lookup?reference=John+3:16&translation=NIV', aReadKey);
      check('developer DB: Bible lookup serves the real text; a non-existent verse 404s; another translation is refused, never substituted',
        bibleHit.status === 200 && bibleHit.json?.verses?.[0]?.text?.includes('loved the world') &&
        bibleMiss.status === 404 && bibleBadTranslation.status === 400, `got ${bibleHit.status}/${bibleMiss.status}/${bibleBadTranslation.status}`);
      const bKeyRes = await req('POST', '/api/v1/accounts/api-keys', { token: bToken, body: { accountId: bAccount, name: 'Beta tools', scopes: ['write'] } });
      const bKey = bKeyRes.json?.secret;
      check('developer DB: write scope carries read with it', bKeyRes.status === 201 && JSON.stringify(bKeyRes.json?.key?.scopes) === '["read","write"]', `got ${bKeyRes.status}`);
      const bSong = await dev('POST', '/api/v1/developer/songs', bKey, { title: 'Beta Only Song', artist: 'Beta Choir', sections: [{ name: 'Verse 1', type: 'verse', lyrics: 'Beta lyrics' }] });
      check('developer DB: a Pro write key adds a song (201, sections kept)',
        bSong.status === 201 && bSong.json?.item?.title === 'Beta Only Song' && bSong.json?.item?.sections?.[0]?.lyrics === 'Beta lyrics', `got ${bSong.status}`);
      const aSongsAfter = await dev('GET', '/api/v1/developer/songs', aReadKey);
      const bSongs = await dev('GET', '/api/v1/developer/songs', bKey);
      check('developer DB: CROSS-TENANT proof — A key cannot see B song; B key reads its own',
        aSongsAfter.status === 200 && !(aSongsAfter.body || '').includes('Beta Only Song') &&
        bSongs.status === 200 && (bSongs.body || '').includes('Beta Only Song'), `got ${aSongsAfter.status}/${bSongs.status}`);
      const bAnnouncement = await dev('POST', '/api/v1/developer/announcements', bKey, { title: 'Beta notice', body: 'Through the API', inTicker: true });
      const bSyncPull = await req('GET', `/api/v1/accounts/sync?accountId=${bAccount}`, { token: bToken });
      const bAnnStore = (bSyncPull.json?.stores || []).find((s) => s.storeKey === 'announcements');
      check('developer DB: an API announcement lands in the synced store the app pulls',
        bAnnouncement.status === 201 && (bAnnStore?.payload || []).some((a) => a.title === 'Beta notice' && a.inTicker === true), `got ${bAnnouncement.status}`);
      const bMeeting = await dev('POST', '/api/v1/developer/meetings', bKey, { name: 'Beta prayer', lobby: true });
      const bMeetings = await dev('GET', '/api/v1/developer/meetings', bKey);
      const aMeetings = await dev('GET', '/api/v1/developer/meetings', aReadKey);
      check('developer DB: API creates a ScrinusMeet room (host token once); list shows own rooms only, never host tokens',
        bMeeting.status === 201 && !!bMeeting.json?.meeting?.code && !!bMeeting.json?.meeting?.hostToken &&
        (bMeetings.json?.meetings || []).some((m) => m.code === bMeeting.json.meeting.code) &&
        !(bMeetings.body || '').includes(bMeeting.json.meeting.hostToken) &&
        !(aMeetings.body || '').includes(bMeeting.json.meeting.code), `got ${bMeeting.status}/${bMeetings.status}/${aMeetings.status}`);
      const bStream = await dev('GET', '/api/v1/developer/stream-status', bKey);
      check('developer DB: stream status reports readiness only — no stream key value or ingest URL ever',
        bStream.status === 200 && Array.isArray(bStream.json?.destinations) &&
        bStream.json.destinations.every((d) => Object.keys(d).sort().join(',') === 'configured,id,label') &&
        !(bStream.body || '').includes('smoke-fb-key-456') && !(bStream.body || '').includes('rtmp://'), `got ${bStream.status}`);
      const bSongDelete = await dev('DELETE', `/api/v1/developer/songs/${encodeURIComponent(bSong.json.item.id)}`, bKey);
      const bSongsAfterDelete = await dev('GET', '/api/v1/developer/songs', bKey);
      check('developer DB: a write key deletes its own library item',
        bSongDelete.status === 200 && !(bSongsAfterDelete.body || '').includes('Beta Only Song'), `got ${bSongDelete.status}`);
      const xRevoke = await req('DELETE', `/api/v1/accounts/api-keys/${aReadKeyRes.json.key.id}?accountId=${bAccount}`, { token: bToken });
      check('developer DB: CROSS-ACCOUNT proof — B cannot revoke A key (404, scoped by account)', xRevoke.status === 404, `got ${xRevoke.status}`);
      const revoke = await req('DELETE', `/api/v1/accounts/api-keys/${aReadKeyRes.json.key.id}?accountId=${aAccount}`, { token: aToken });
      const revokedUse = await dev('GET', '/api/v1/developer/church', aReadKey);
      check('developer DB: revocation takes effect immediately (revoked key 401s)',
        revoke.status === 200 && !!revoke.json?.key?.revokedAt && revokedUse.status === 401, `got ${revoke.status}/${revokedUse.status}`);
      // Rate limit: the Free write key has a 60/minute budget; drive it
      // past the limit and expect a 429 with Retry-After.
      let saw429 = null;
      for (let i = 0; i < 70 && !saw429; i += 1) {
        const r = await dev('GET', '/api/v1/developer/church', aWriteKey);
        if (r.status === 429) saw429 = r;
      }
      check('developer DB: RATE LIMIT — past 60/minute on Free the API answers 429 with Retry-After',
        !!saw429 && saw429.json?.error === 'rate_limited' && Number(saw429.headers?.['retry-after']) >= 1,
        saw429 ? `retry-after=${saw429.headers?.['retry-after']}` : 'no 429 seen');
      const suspend = await req('PATCH', `/api/v1/admin/accounts/${aAccount}`, { token: paToken, body: { status: 'suspended' } });
      const suspPut = await req('PUT', '/api/v1/accounts/sync', { token: aToken, body: { accountId: aAccount, storeKey: 'songs', payload: [], updatedAt: 5000 } });
      check('accounts DB: suspension blocks sync writes (403) but the account row stays readable', suspend.status === 200 && suspPut.status === 403 && suspPut.json?.error === 'account_suspended', `got ${suspPut.status}`);

      const out = await req('POST', '/api/v1/accounts/logout', { token: bToken });
      const meAfter = await req('GET', '/api/v1/accounts/me', { token: bToken });
      check('accounts DB: logout kills the session', out.status === 200 && meAfter.status === 401, `got ${meAfter.status}`);
    }
  } finally {
    dbServer.kill('SIGTERM');
  }
} else {
  console.log('\nSKIP  accounts DB integration (set SMOKE_DATABASE_URL to a throwaway Postgres to run it)');
}

// ---------------------------------------------------------------------------
// Design pass WS1 (2026-12-04): demo purge migration — surgical proof.
// A fake store is seeded the OLD way (fixtures transcribed from the
// pre-cleanup seed code in git history) alongside genuine user records —
// including records that share seed titles but carry user ids, and one
// record carrying a seed id with its fingerprint fields edited. The purge
// must remove exactly the seed rows and nothing else, and be idempotent.
// ---------------------------------------------------------------------------
{
  const { purgeDemoSeeds, scrubLegacyMirrors, scrubSeedChurchProfile, DemoPurgeMigration } = await import('../src/database/demoPurgeMigration.js');
  const { LEGACY_SEED_VERSE_IDS } = await import('../src/database/seedData.js');

  const tables = {
    songs: [
      { id: 'song_way_maker', title: 'Way Maker', artist: 'Sinach', ccli: '7115744' },
      { id: 'song_goodness_of_god', title: 'Goodness of God', artist: 'CeCe Winans', ccli: '7117726' },
      { id: 'song_great_are_you_lord', title: 'Great Are You Lord', artist: 'All Sons & Daughters', ccli: '6460220' },
      { id: 'song_amazing_grace', title: 'Amazing Grace (My Chains Are Gone)', artist: 'Chris Tomlin', ccli: '4768436' },
      // User record that must survive: same title + same CCLI, user id.
      { id: 'song_1733000000001', title: 'Way Maker', artist: 'Sinach', ccli: '7115744' }
    ],
    custom_scriptures: [
      { id: 'custom_scrip_1', reference: 'Romans 8:28', translation: 'The Passion (TPT-Custom)' },
      { id: 'custom_scrip_2', reference: 'Psalm 23:1-3', translation: 'Amplified Classic (AMPC-Custom)' },
      { id: 'custom_1733000000002', reference: 'Romans 8:28', translation: 'World English Bible (WEB)' }
    ],
    service_items: [
      { id: 'item_1', title: 'Pre-Service Countdown' }, { id: 'item_2', title: 'Opening Prayer & Welcome' },
      { id: 'item_3', title: 'Praise & Worship Set' }, { id: 'item_4', title: 'Pastoral Prayer & Intercession' },
      { id: 'item_5', title: 'Ministry Announcements & Offering' },
      // Seed id whose fingerprint (title) the operator edited — must survive.
      { id: 'item_6', title: 'Sermon: The Lord Is My Shepherd' },
      { id: 'item_7', title: 'Altar Call & Ministry Response' }, { id: 'item_8', title: 'Benediction & Closing' },
      { id: 'item_1733000000003', title: 'Pre-Service Countdown' }
    ],
    output_screens: [
      { id: 'out_main', name: 'Main Screen' }, { id: 'out_stage', name: 'Stage Display' },
      { id: 'out_lobby', name: 'Lobby & Overflow' }, { id: 'out_stream', name: 'Livestream Broadcast' },
      { id: 'out_1733000000004', name: 'Main Screen' }
    ],
    presentations: [
      { id: 'pres_walking_by_faith', title: 'Walking By Faith In Difficult Seasons' },
      { id: 'pres_1733000000005', title: 'Walking By Faith In Difficult Seasons' }
    ],
    media_assets: [
      { id: 'med_1', name: 'Deep Nebula Motion Background' }, { id: 'med_2', name: 'Golden Warm Particles Loop' },
      { id: 'med_3', name: 'Grace City Official Logo High-Res' }, { id: 'med_4', name: 'Communion Bread & Cup Still' },
      { id: 'med_5', name: 'Pre-Service Ambient Pad Instrumental' }, { id: 'med_6', name: 'Weekly Church News Reel September' },
      { id: 'med_1733000000006_x', name: 'Grace City Official Logo High-Res' }
    ],
    sermons: [
      { id: 'sermon_1', title: 'Walking By Faith In Difficult Seasons' },
      { id: 'sermon_2', title: 'The God Who Sees: Living In Sovereign Care' },
      { id: 'sermon_3', title: 'Anchor of the Soul: The Covenant of Peace' },
      { id: 'sermon_4', title: 'Spiritual Gifts & The Edification of the Body' },
      { id: 'sermon_1733000000007', title: 'Walking By Faith In Difficult Seasons' }
    ],
    bible_verses: [
      ...LEGACY_SEED_VERSE_IDS.slice(0, 3).map((id) => ({ id, reference: 'legacy' })),
      { id: 'bv_web_gen_1_1', reference: 'Genesis 1:1' },
      { id: 'bv_kjv_jhn_3_16', reference: 'John 3:16' }
    ]
  };
  const store = {
    getAll: async (t) => (tables[t] || []).slice(),
    getById: async (t, id) => (tables[t] || []).find((r) => r.id === id) || null,
    delete: async (t, id) => { tables[t] = (tables[t] || []).filter((r) => r.id !== id); }
  };
  const countAll = () => Object.values(tables).reduce((n, rows) => n + rows.length, 0);
  const beforeTotal = countAll();

  const first = await purgeDemoSeeds(store);
  check('demo purge: removes exactly the fingerprinted seed rows (31)', first.total === 31, `removed ${first.total}`);
  check('demo purge: user records survive in every table (incl. same-title records)',
    tables.songs.length === 1 && tables.custom_scriptures.length === 1 && tables.service_items.length === 2 &&
    tables.output_screens.length === 1 && tables.presentations.length === 1 && tables.media_assets.length === 1 &&
    tables.sermons.length === 1 && tables.bible_verses.length === 2,
    JSON.stringify(Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]))));
  check('demo purge: same-title user song + edited-fingerprint seed-id record survive',
    tables.songs.some((r) => r.id === 'song_1733000000001') && tables.service_items.some((r) => r.id === 'item_6' && r.title === 'Sermon: The Lord Is My Shepherd'));
  check('demo purge: bundled-Bible rows (bv_…) untouched', tables.bible_verses.every((r) => String(r.id).startsWith('bv_')));
  check('demo purge: before/after totals consistent', beforeTotal - countAll() === first.total, `${beforeTotal} -> ${countAll()}`);

  const second = await purgeDemoSeeds(store);
  check('demo purge: idempotent — second run removes nothing', second.total === 0, `removed ${second.total}`);

  // Version-flag behaviour + legacy mirror scrub + seed church profile scrub
  const mem = new Map();
  const fakeLs = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k)
  };
  mem.set('keryx.store.songs', JSON.stringify([
    { id: 'song_way_maker', title: 'Way Maker', ccli: '7115744' },
    { id: 'song_1733000000001', title: 'Way Maker', ccli: '7115744' }
  ]));
  const scrubbed = scrubLegacyMirrors(fakeLs);
  const mirrorRows = JSON.parse(mem.get('keryx.store.songs'));
  check('demo purge: legacy keryx.store.* mirror scrubbed of seed rows only', scrubbed === 1 && mirrorRows.length === 1 && mirrorRows[0].id === 'song_1733000000001', `scrubbed ${scrubbed}`);

  mem.set('keryx.app.state.v1', JSON.stringify({ church: { name: 'Grace City Community Church', email: 'media@gracecity.org' }, settings: {} }));
  mem.set('scrinus.app.state.v2', JSON.stringify({ church: { name: 'Real Church', email: 'a@b.c' }, settings: {} }));
  const blankChurch = { name: '', email: '' };
  const profiles = scrubSeedChurchProfile(fakeLs, blankChurch);
  check('demo purge: seed church profile blanked in stored app state, real profiles untouched',
    profiles === 1 && JSON.parse(mem.get('keryx.app.state.v1')).church.name === '' && JSON.parse(mem.get('scrinus.app.state.v2')).church.name === 'Real Church');

  const runStore = { getAll: async () => [], getById: async () => null, delete: async () => {} };
  const run1 = await DemoPurgeMigration.run(runStore, { storage: fakeLs, blankChurch });
  const run2 = await DemoPurgeMigration.run(runStore, { storage: fakeLs, blankChurch });
  check('demo purge: migration runs once, then the version flag skips it', run1.skipped === false && run2.skipped === true);
}

// ---------------------------------------------------------------------------
// Design pass WS2 (2026-12-04): notifications (pre-flight) panel guard.
// Renders the panel's real markup builders with sample data and asserts
// content appears; asserts the panel opens BEFORE the checks run and
// counts via db.count() instead of materializing the verse table.
// ---------------------------------------------------------------------------
{
  const { buildPreflightChecksHtml, buildPreflightLoadingHtml, buildPreflightErrorHtml } = await import('../src/app/preflightHtml.js');
  const sample = [
    { name: 'Offline Bible Repository', status: '62,205 verses indexed locally (offline bank)', ok: true },
    { name: 'AI Speech & Scripture Detector', status: 'Groq Whisper selected but NO key saved — add it in Admin', ok: false }
  ];
  const html = buildPreflightChecksHtml(sample);
  check('preflight guard: results markup contains every check name + status',
    html.includes('Offline Bible Repository') && html.includes('62,205 verses indexed locally') && html.includes('AI Speech &amp; Scripture Detector') && html.includes('READY WITH NOTES'));
  check('preflight guard: all-pass sample renders the READY banner',
    buildPreflightChecksHtml([{ name: 'X', status: 'fine', ok: true }]).includes('✓ READY'));
  check('preflight guard: loading markup announces running checks', buildPreflightLoadingHtml().includes('RUNNING CHECKS'));
  check('preflight guard: error markup surfaces the failure honestly', buildPreflightErrorHtml('boom').includes('boom'));

  const preflightSrc = readFileSync(new URL('../src/app/preflight.js', import.meta.url), 'utf8');
  const openIdx = preflightSrc.indexOf('Modal.open(');
  const computeIdx = preflightSrc.indexOf('await this.computeChecks()');
  check('preflight guard: modal opens BEFORE the checks run (no blank wait)', openIdx !== -1 && computeIdx !== -1 && openIdx < computeIdx);
  check('preflight guard: counts via db.count — the verse table is never getAll()ed',
    preflightSrc.includes('db.count(TABLE_NAMES.BIBLE_VERSES)') && !preflightSrc.includes('getAll(TABLE_NAMES.BIBLE_VERSES)'));

  const { db } = await import('../src/database/db.js');
  const songCount = await db.count('songs');
  check('preflight guard: db.count() resolves to a number without storage', typeof songCount === 'number' && songCount >= 0, `got ${songCount}`);

  // The blank-notifications defect had a second half: 156 direct
  // toastManager.show('…') string calls (111 Studio + 45 Bible) were
  // silently reduced to empty toasts by the object-only signature.
  const toastSrc = readFileSync(new URL('../src/components/toast.js', import.meta.url), 'utf8');
  check('toast guard: show() normalizes the string call convention (no more blank toasts)',
    toastSrc.includes("typeof payload === 'string'") && toastSrc.includes('message: payload'));
}

// ---------------------------------------------------------------------------
// Desktop Phase 1 (2026-12-06, PRD v1): the .scrinus data file, the
// system-sound listening source, and the Electron shell wiring. The
// data file is exercised functionally (real stores, real key setters);
// the shell itself is verified at source level here and by the
// desktop boot test in the desktop/ project.
// ---------------------------------------------------------------------------
{
  const memD = new Map();
  globalThis.localStorage = {
    getItem: (k) => (memD.has(k) ? memD.get(k) : null),
    setItem: (k, v) => memD.set(k, String(v)),
    removeItem: (k) => memD.delete(k),
    clear: () => memD.clear(),
  };
  const srcRootD = new URL('../src/', import.meta.url);
  const { db: dbD } = await import(new URL('database/db.js', srcRootD));
  const { TABLE_NAMES: TN } = await import(new URL('database/schema.js', srcRootD));
  await dbD.init();
  // Legacy per-church secrets, planted directly under the OLD
  // localStorage names (pre-migration installs): the .scrinus export
  // leak-scan must still guarantee none of these values ever rides
  // in an export, even though the app no longer writes them.
  globalThis.localStorage.setItem('scrinus.groq.apiKey', 'gsk_desktop_smoke_secret');
  globalThis.localStorage.setItem('scrinus.assemblyai.apiKey', 'aai_desktop_smoke_secret');
  const { appStore: appStoreD } = await import(new URL('stores/appStore.js', srcRootD));
  appStoreD.setSettings({ audioSource: 'system', streamKey: 'do-not-export', audioInputDeviceId: 'mic-device-xyz' });
  await dbD.set(TN.SONGS, { id: 'song_smoke_1', title: 'Smoke Song' });
  await dbD.set(TN.ANNOUNCEMENTS, { id: 'ann_smoke_1', title: 'Smoke Announcement', body: 'Bring a friend', ticker: true });

  const dataBackup = await import(new URL('core/dataBackup.js', srcRootD));
  const { filename, contents, backup } = await dataBackup.exportDataBackup();
  check('desktop: .scrinus export carries the backup format marker + version',
    backup.format === 'scrinus-backup' && backup.version === 1 && filename.endsWith('.scrinus'));
  check('desktop: .scrinus export contains exactly the portable tables (no Bible, no users, no settings table)',
    JSON.stringify(Object.keys(backup.tables).sort()) === JSON.stringify([...dataBackup.BACKUP_TABLES].sort()) &&
    !('bible_verses' in backup.tables) && !('users' in backup.tables) && !('settings' in backup.tables));
  check('desktop: .scrinus export carries the church\u2019s songs + announcements',
    backup.tables.songs.some((s) => s.id === 'song_smoke_1') &&
    backup.tables.announcements.some((a) => a.id === 'ann_smoke_1'));
  check('desktop: .scrinus export NEVER contains provider keys or key-shaped settings',
    !contents.includes('gsk_desktop_smoke_secret') && !contents.includes('aai_desktop_smoke_secret') &&
    !contents.includes('do-not-export') && backup.settings.streamKey === undefined);
  check('desktop: .scrinus settings snapshot keeps preferences, drops machine-specific mic id',
    backup.settings.audioSource === 'system' && backup.settings.audioInputDeviceId === undefined);

  await dbD.delete(TN.SONGS, 'song_smoke_1');
  const summary = await dataBackup.importDataBackup(dataBackup.parseDataBackup(contents));
  check('desktop: .scrinus round-trip restores the song and applies settings',
    summary.tables.songs === 1 && summary.settingsApplied === true &&
    (await dbD.getById(TN.SONGS, 'song_smoke_1'))?.title === 'Smoke Song' &&
    appStoreD.getState().settings.audioSource === 'system');
  let rejected = false;
  try { dataBackup.parseDataBackup('{"version":2,"tables":{}}'); } catch (e) { rejected = true; }
  check('desktop: .scrinus import refuses the old full-archive format honestly', rejected);

  const { DesktopBridge } = await import(new URL('core/desktopBridge.js', srcRootD));
  check('desktop: bridge is fully inert on the web (no shell, no capture, no save)',
    DesktopBridge.isDesktop() === false &&
    (await DesktopBridge.getSystemSoundStream()) === null &&
    (await DesktopBridge.getScreenShareStream()) === null &&
    (await DesktopBridge.saveRecordingFile('x.webm', new Uint8Array(3))).saved === false &&
    (await DesktopBridge.getLaunchInfo()).isDesktop === false);

  const speechSrcD = readFileSync(new URL('../src/features/ai/speechEngine.js', import.meta.url), 'utf8');
  check('desktop: speech engine acquires through the source-aware _getInputStream on all three paths',
    (speechSrcD.match(/await this\._getInputStream\(\)/g) || []).length === 3 &&
    speechSrcD.includes('DesktopBridge.getSystemSoundStream') &&
    speechSrcD.includes("settings?.audioSource"));
  const appStoreSrcD = readFileSync(new URL('../src/stores/appStore.js', import.meta.url), 'utf8');
  check('desktop: audioSource defaults to microphone in app settings',
    appStoreSrcD.includes("audioSource: 'microphone'"));
  const settingsSrcD = readFileSync(new URL('../src/features/settings/settingsView.js', import.meta.url), 'utf8');
  check('desktop: Settings → Audio carries the listening-source picker with the honest system-sound copy',
    settingsSrcD.includes('id="set-audio-source"') && settingsSrcD.includes("This computer's sound") &&
    settingsSrcD.includes('audioSource:'));
  const recorderSrcD = readFileSync(new URL('../src/core/programRecorder.js', import.meta.url), 'utf8');
  check('desktop: recorder uses the shell for screen source + record-to-disk, web paths kept',
    recorderSrcD.includes('DesktopBridge.getScreenShareStream') &&
    recorderSrcD.includes('DesktopBridge.saveRecordingFile') &&
    recorderSrcD.includes('_downloadBlob'));
  const adminSrcD = readFileSync(new URL('../src/features/admin/adminView.js', import.meta.url), 'utf8');
  check('desktop: Admin → Data carries the .scrinus export/import with the never-keys copy',
    adminSrcD.includes('sa-btn-export-scrinus') && adminSrcD.includes('sa-file-import-scrinus') &&
    adminSrcD.includes('exportDataBackup') && adminSrcD.includes('Platform service keys are never included'));
  const mainSrcD = readFileSync(new URL('../src/app/main.js', import.meta.url), 'utf8');
  const updateNoticeSrcD = readFileSync(new URL('../src/app/updateNotice.js', import.meta.url), 'utf8');
  check('desktop: boot offers the first-run welcome + pinned update notice (desktop only)',
    mainSrcD.includes('maybeShowDesktopWelcome') && mainSrcD.includes('initUpdateNotice') &&
    updateNoticeSrcD.includes('onUpdateAvailable') && updateNoticeSrcD.includes('onUpdateReady') &&
    updateNoticeSrcD.includes('markUpdateRequested') && updateNoticeSrcD.includes('clearUpdatePending'));

  const desktopMainSrc = readFileSync(new URL('../desktop/main.js', import.meta.url), 'utf8');
  const desktopPreloadSrc = readFileSync(new URL('../desktop/preload.js', import.meta.url), 'utf8');
  const desktopPkg = JSON.parse(readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8'));
  check('desktop: shell wires loopback capture, the local server and the updater',
    desktopMainSrc.includes('setDisplayMediaRequestHandler') && desktopMainSrc.includes("'loopback'") &&
    desktopMainSrc.includes("require('./server')") && desktopMainSrc.includes('electron-updater') &&
    desktopMainSrc.includes('ScrinusMainAuditoriumScreen'));
  check('desktop: preload exposes exactly the scrinusDesktop bridge',
    desktopPreloadSrc.includes("exposeInMainWorld('scrinusDesktop'") &&
    desktopPreloadSrc.includes('armLoopback') && desktopPreloadSrc.includes('saveRecording'));
  check('desktop: updates are click-only — shell never auto-downloads or installs on quit, download starts at the Update click, install only at the Restart click',
    desktopMainSrc.includes('autoDownload = false') && desktopMainSrc.includes('autoInstallOnAppQuit = false') &&
    desktopMainSrc.includes('scrinus:download-update') &&
    desktopPreloadSrc.includes('downloadUpdate') &&
    updateNoticeSrcD.includes('downloadUpdate') && updateNoticeSrcD.includes("'Restart'") &&
    updateNoticeSrcD.includes('Downloading update') &&
    !updateNoticeSrcD.includes('restart by itself'));
  check('desktop: updates announce themselves with a Windows system notification (owner, 2026-12-08) — the shell raises a toast when an update is FOUND (title + version, pointing at the in-app Update click) and another when the download is READY (pointing at the Restart click), deduped to one toast per state per version, and the toast click only raises the window (focus helper) — no download or install path is reachable from the notification wiring',
    desktopMainSrc.includes('Notification') && desktopMainSrc.includes('new Notification({ title, body })') &&
    desktopMainSrc.includes("'Scrinus update available'") && desktopMainSrc.includes("'Scrinus update ready'") &&
    desktopMainSrc.includes('click Update in the notice') && desktopMainSrc.includes('click Restart in the notice') &&
    desktopMainSrc.includes('notifiedUpdateStates') && desktopMainSrc.includes("toast.on('click', focusMainWindow)") &&
    desktopMainSrc.includes('setAppUserModelId'));
  const notifHarness = spawnSync(process.execPath, [path.join(root, 'desktop/scripts/test-update-notifications.js')], { encoding: 'utf8', timeout: 60000 });
  check('desktop: update-notification harness — the real main.js, driven through found -> dedupe -> click-raises-window -> ready -> dedupe, constructs both versioned toasts and never downloads or installs from a notification',
    notifHarness.status === 0 && (notifHarness.stdout || '').includes('ALL PASS'),
    `status=${notifHarness.status} out=${(notifHarness.stdout || '').split('\n').filter((l) => l.startsWith('FAIL')).join(' | ')} err=${(notifHarness.stderr || '').slice(0, 200)}`);
  const studioSrcStage = readFileSync(new URL('../src/features/studio/studioView.js', import.meta.url), 'utf8');
  const liveStoreSrcStage = readFileSync(new URL('../src/stores/liveStore.js', import.meta.url), 'utf8');
  check('studio: exactly ONE Stage Display control in the bottom bar (opens the window, carries the power segment); a recovered session always starts with the stage display ON',
    studioSrcStage.includes('id="btn-bottom-stage"') && !studioSrcStage.includes('btn-bottom-stage-power') &&
    studioSrcStage.includes('id="stage-power-state"') && studioSrcStage.includes('stopPropagation') &&
    liveStoreSrcStage.includes('Stage Display power never resurrects across sessions') &&
    liveStoreSrcStage.includes('this.isStageDisplayOff = false'));
  const outputsSrcStage = readFileSync(new URL('../src/features/outputs/outputsView.js', import.meta.url), 'utf8');
  const bridgeSrcStage = readFileSync(new URL('../src/core/programVideoBridge.js', import.meta.url), 'utf8');
  check('outputs: stage window mirrors the live Program camera (bridge frames layer in the stage doc) and an orphaned output window is re-adopted — watchdog re-request carries the surface role, bridge re-registers the EXISTING window, document never rewritten',
    outputsSrcStage.includes("outputConfigScript('stage', state)") &&
    readFileSync(new URL('../assets/output-window.js', import.meta.url), 'utf8').includes('pvLastFrameAt') &&
    readFileSync(new URL('../assets/output-window.js', import.meta.url), 'utf8').includes('PROGRAM_SOURCE_REQUEST') &&
    outputsSrcStage.includes('setOutputAdoptionHandler') &&
    bridgeSrcStage.includes('setOutputAdoptionHandler') && bridgeSrcStage.includes("role === 'stage'"));
  check('outputs: FULL-BLEED — output documents add no backdrop, frame or padding box around content (plain black bodies, content edge to edge, video layer covers); the verse stage keeps its own designed background',
    (() => { const mainCss = readFileSync(new URL('../assets/output-main.css', import.meta.url), 'utf8');
      const stageCss = readFileSync(new URL('../assets/output-stage.css', import.meta.url), 'utf8');
      return mainCss.includes('body { background:#000;') && stageCss.includes('body { background:#000;') &&
        !mainCss.includes('background:#0d1417') && !mainCss.includes('padding:6vw') &&
        !mainCss.includes('max-width:1400px') && !mainCss.includes('object-fit:contain') &&
        mainCss.includes('object-fit:cover'); })());
  // Stage Display cleanup (owner, 2026-12-08, after reviewing a live
  // screenshot): the stage document loses ALL of its chrome — the
  // on-air header and the title under it, the next-in-queue footer,
  // the sync line — and the clock stops being baked-in chrome: it
  // becomes its own stageable card in the Studio dock.
  const stageDocSrc = outputsSrcStage.slice(outputsSrcStage.indexOf('static openStageWindow'), outputsSrcStage.indexOf('static openMainWindow'));
  check('outputs: stage document carries NO chrome (owner, 2026-12-08) — no on-air header, no title line under it, no next-in-queue footer, no sync line; the staged content fills the whole screen',
    !stageDocSrc.includes('ON-AIR STAGE CONFIDENCE') && !stageDocSrc.includes('Next in queue') &&
    !stageDocSrc.includes('Hardware Sync Active') && !stageDocSrc.includes('stage-next') &&
    !stageDocSrc.includes('stage-title') &&
    readFileSync(new URL('../assets/output-stage.css', import.meta.url), 'utf8').includes('position:fixed; inset:0'));
  check('outputs: the stage clock exists ONLY as the staged Clock card — the stage document renders its own clock card element, shown exactly while liveStore.stageClockStaged is set; the orphan re-adoption marker follows the clock card',
    stageDocSrc.includes('id="stage-clock"') &&
    readFileSync(new URL('../assets/output-window.js', import.meta.url), 'utf8').includes('s.stageClockStaged') &&
    outputsSrcStage.includes("doc.getElementById('stage-clock')") && !outputsSrcStage.includes("doc.getElementById('stage-next')"));
  const { liveStore: liveStoreClock } = await import(new URL('../src/stores/liveStore.js', import.meta.url));
  check('liveStore: the stage clock staged flag defaults off, rides getState and the undo/recovery snapshot, and toggles through its setter',
    liveStoreSrcStage.includes('this.stageClockStaged = false') && liveStoreSrcStage.includes('stageClockStaged: this.stageClockStaged') &&
    liveStoreSrcStage.includes('setStageClockStaged') && (() => {
      const before = liveStoreClock.getState().stageClockStaged;
      liveStoreClock.setStageClockStaged(true);
      const on = liveStoreClock.getState().stageClockStaged === true;
      liveStoreClock.setStageClockStaged(false);
      return before === false && on && liveStoreClock.getState().stageClockStaged === false;
    })());
  check('studio: the dock carries a built-in Clock card (owner, 2026-12-08) — rendered with the full dock beside the input cards, bound to its own stage toggle (never the Preview/Program handlers), and mirrored from liveStore',
    studioSrcStage.includes('renderClockCard()') && studioSrcStage.includes('data-clock-card') &&
    studioSrcStage.includes('toggleStageClock(root)') && studioSrcStage.includes('data-clock-action="toggle-stage"') &&
    studioSrcStage.includes("clockCardEl.classList.contains('is-preview')"));
  // Dock capacity (owner, 2026-12-08): "The dock shouldn't be
  // occupied, as the dock can be designed to take as many" cards as
  // a production needs. The DOCK CAPACITY block at the end of
  // src/styles.css pins the elastic model: cards hold one natural
  // fixed size and wrap into rows inside the dock, and the dock
  // region is the scroller — its own visible scrollbar, and
  // overscroll containment so dock scrolling never chains into the
  // workspace scroller.
  const stylesSrcDock = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const dockBlock = stylesSrcDock.slice(stylesSrcDock.indexOf('DOCK CAPACITY 2026-12-08'));
  check('studio: the input dock is elastic capacity (owner, 2026-12-08) — cards keep one natural fixed size and wrap into rows inside the dock (no 1fr row-stretch in the winning rule), and the dock area is its own contained scroller with a visible scrollbar',
    dockBlock.includes('.scrinus-studio-workspace .vmix-inputs-grid') &&
    dockBlock.includes('grid-template-columns: repeat(auto-fill, 200px)') &&
    dockBlock.includes('.scrinus-studio-workspace .vmix-inputs-area') &&
    dockBlock.includes('overscroll-behavior: contain') &&
    dockBlock.includes('.vmix-inputs-area::-webkit-scrollbar'));
  // Outputs PAGE alignment (owner approved, 2026-12-08): the page
  // itself drops the same baked chrome the stage document lost — no
  // sync-status label on the routing matrix, and the confidence
  // monitor simulator sketches no service clock and no next-slide
  // box; the time reaches the simulator only as the staged Clock
  // card, mirrored from liveStore.stageClockStaged.
  const outputsPageSrc = outputsSrcStage.slice(outputsSrcStage.indexOf('static render()'), outputsSrcStage.indexOf('static attachEvents'));
  check('outputs page: no baked sync label on the routing matrix and the simulator carries no sketched clock/queue chrome — the Clock card is reflected only while staged',
    !outputsPageSrc.includes('Hardware Sync Active') &&
    !outputsPageSrc.includes('Service Clock + Next Slide') &&
    !outputsPageSrc.includes('SERVICE CLOCK') && !outputsPageSrc.includes('NEXT SLIDE IN QUEUE') &&
    !outputsPageSrc.includes('stage-clock-ticker') && !outputsPageSrc.includes('sim-next-val') && !outputsPageSrc.includes('sim-clock-val') &&
    outputsPageSrc.includes('id="sim-stage-clock"') && outputsPageSrc.includes('stageClockStaged') &&
    outputsSrcStage.includes("simClockCard.style.display = liveStore.getState().stageClockStaged"));
  // Studio overlay naming (owner approved, 2026-12-08): the Program
  // monitor's clock overlay drops the "Service Clock" wording like
  // everything else — the button is titled "Overlay 4: Clock",
  // matching its siblings (Lower Third Title / Picture-in-Picture
  // PIP / Scripture Pill). The feature itself is unchanged.
  check('studio: the Program-monitor clock overlay button is titled "Overlay 4: Clock" — no "Service Clock" wording remains on the overlay button',
    studioSrcStage.includes('title="Overlay 4: Clock"') &&
    !studioSrcStage.includes('Overlay 4: Service Clock'));
  // Studio QA sweep fixes (owner: "Fix all", 2026-12-08). The sweep
  // tested 84 controls live: 80 worked, 4 were partial — each fix
  // below locks one of the four.
  check('studio: the card Preview BUTTON carries its own listener (QA fix 1, 2026-12-08) — the binding is scoped to the actions row, because the thumbnail shares data-action="stage" and an unscoped querySelector returns the thumbnail first, leaving the labelled button dead',
    studioSrcStage.includes("card.querySelector('.vicard-actions [data-action=\"stage\"]')") &&
    !studioSrcStage.includes("card.querySelector('[data-action=\"stage\"]')"));
  const recorderSrcQa = readFileSync(new URL('../src/core/programRecorder.js', import.meta.url), 'utf8');
  check('recorder: the Record menus are fitted to the viewport (QA fix 2, 2026-12-08) — promptMode and promptAudio both measure the rendered card and clamp it fully inside the viewport instead of trusting a guessed height, and the card carries a max-height + own-scroll guard for shorter screens',
    recorderSrcQa.includes('static _fitCardToViewport(card, top)') &&
    (recorderSrcQa.split('this._fitCardToViewport(card, top);').length - 1) === 2 &&
    recorderSrcQa.includes('this._fitCardToViewport(card, parseFloat(card.style.top) || top);') &&
    recorderSrcQa.includes('window.innerHeight - card.offsetHeight') &&
    (recorderSrcQa.split('max-height:calc(100vh - 16px);overflow-y:auto').length - 1) === 2);
  check('studio: the header status chip and bottom telemetry are live mirrors, not render-time bakes (QA fixes 3+4, 2026-12-08) — refreshStatusMirrors reads liveStore for the chip with render\u2019s own rule and inputsList for the counts, updateMonitors refreshes them with the monitors, the telemetry spans carry ids, and a liveStore subscription in attachEvents keeps them true however the state changed',
    studioSrcStage.includes('static refreshStatusMirrors(root)') &&
    studioSrcStage.includes("st.currentLive && st.currentLive.type !== 'standby'") &&
    studioSrcStage.includes('class="slim-live-label"') &&
    studioSrcStage.includes('id="vtelemetry-inputs"') && studioSrcStage.includes('id="vtelemetry-pvw"') && studioSrcStage.includes('id="vtelemetry-pgm"') &&
    studioSrcStage.includes('this.refreshStatusMirrors(root);') &&
    studioSrcStage.includes('liveStore.subscribe(() => this.refreshStatusMirrors(root))'));
  // Church Logo bug (live-proof gap, 2026-12-09): the ◆ Logo toggle
  // lit up and toasted "On Air" but NO renderer drew a logo and the
  // app had no logo setting at all. The fix wires the toggle to the
  // church's own artwork end to end — profile setting, Studio
  // monitor, both output documents, and the Program video bridge.
  const churchLogoSrc = readFileSync(new URL('../src/core/churchLogo.js', import.meta.url), 'utf8');
  const liveStoreSrcLogo = readFileSync(new URL('../src/stores/liveStore.js', import.meta.url), 'utf8');
  const churchViewSrcLogo = readFileSync(new URL('../src/features/church/churchView.js', import.meta.url), 'utf8');
  const appStoreSrcLogo = readFileSync(new URL('../src/stores/appStore.js', import.meta.url), 'utf8');
  const bridgeSrcLogo = readFileSync(new URL('../src/core/programVideoBridge.js', import.meta.url), 'utf8');
  const syncSrcLogo = readFileSync(new URL('../src/features/accounts/syncEngine.js', import.meta.url), 'utf8');
  check('logo: the church logo lives in the church profile (branding.logoDataUrl, default empty) and ChurchLogo reads it live from appStore — no second copy of the setting — with one proportional draw (contain box, never upscaled) shared by the canvas surfaces',
    appStoreSrcLogo.includes("logoDataUrl: ''") &&
    churchLogoSrc.includes('branding?.logoDataUrl') &&
    churchLogoSrc.includes('drawOnto(ctx, W, H)') &&
    churchLogoSrc.includes('Math.min(boxW / naturalW, boxH / naturalH, 1)') &&
    churchLogoSrc.includes('processFile(file)'));
  check('logo: the setting lives in Church → Visual Identity — upload (PNG/JPG/SVG) applies immediately over the merged branding, with preview and a remove control',
    churchViewSrcLogo.includes('id="brand-logo-file"') &&
    churchViewSrcLogo.includes('accept="image/png,image/jpeg,image/svg+xml"') &&
    churchViewSrcLogo.includes('id="brand-logo-remove"') &&
    churchViewSrcLogo.includes('class="brand-logo-preview"') &&
    churchViewSrcLogo.includes('logoDataUrl: result.dataUrl') &&
    churchViewSrcLogo.includes("logoDataUrl: ''"));
  check('logo: LIVE_STATE carries the artwork (churchLogoUrl from ChurchLogo.getUrl) so the output documents — which only ever see live state — can draw the bug',
    liveStoreSrcLogo.includes('churchLogoUrl: ChurchLogo.getUrl()'));
  check('logo: the Studio Program monitor renders the bug (top-right overlay img, refreshed in updateMonitors beside the watermark) and the footer toggle toasts honestly — "On Air" only when a logo is set, a plain no-logo message otherwise',
    studioSrcStage.includes('id="vmix-logo-overlay"') &&
    studioSrcStage.includes("root.querySelector('#vmix-logo-overlay')") &&
    studioSrcStage.includes('No Logo Set Yet') &&
    studioSrcStage.includes('ChurchLogo.hasLogo()'));
  check('logo: both output documents draw the bug — audience #logo-overlay from renderOverlays with the pumped-frames stand-down (frames already carry it, never drawn twice), stage #stage-logo dropping below the staged Clock card — and the bridge paints it into the composition so recordings, streams and the NDI send carry it',
    outputsSrcStage.includes('id="logo-overlay"') &&
    outputsSrcStage.includes('id="stage-logo"') &&
    readFileSync(new URL('../assets/output-stage.css', import.meta.url), 'utf8').includes('#stage-logo.below-clock') &&
    readFileSync(new URL('../assets/output-window.js', import.meta.url), 'utf8').includes("pvMode.kind === 'frames'") &&
    bridgeSrcLogo.includes('ChurchLogo.drawOnto(ctx, W, H)'));
  check('logo: the account profile carries the branding (the settings sync store snapshots and applies churchBranding; a payload without the field leaves device branding untouched)',
    syncSrcLogo.includes('churchBranding: { ...(appStore.getState().church.branding || {}) }') &&
    syncSrcLogo.includes('payload.churchBranding'));
  // SVG logo sanitisation (S2-1): SVG artwork is active content, so
  // the upload path sanitises what is picked and the sync apply path
  // validates/sanitises what arrives — a hostile logo (script,
  // handlers, external references) is neutralised on both paths and
  // a clean logo survives with its artwork intact.
  check('logo sanitiser: the upload path sanitises SVG artwork and the sync apply path validates the synced logo before applying it',
    churchLogoSrc.includes('sanitiseSvgText') &&
    churchLogoSrc.includes('svgTextToDataUrl') &&
    syncSrcLogo.includes('sanitiseLogoDataUrl'));
  const cleanLogoSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient></defs><path d="M1 2h22v20H1z" fill="url(#g1)"/><text x="4" y="20" font-size="6">Grace Church</text></svg>';
  const cleanedLogoSvg = sanitiseSvgText(cleanLogoSvg);
  check('logo sanitiser: a clean SVG logo survives with artwork, gradient and viewBox intact',
    cleanedLogoSvg !== null &&
    cleanedLogoSvg.includes('viewBox="0 0 24 24"') &&
    cleanedLogoSvg.includes('<linearGradient') &&
    cleanedLogoSvg.includes('fill="url(#g1)"') &&
    cleanedLogoSvg.includes('Grace Church'));
  const hostileLogoSvg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><rect width="10" height="10" onclick="alert(3)"/><image href="https://evil.example/x.png"/><use href="https://evil.example/s.svg#p"/><use href="java&#115;cript:alert(4)"/><foreignObject><p>boom</p></foreignObject><path d="M0 0h9" style="fill:url(https://evil.example/p)"/><text>Hi</text></svg>';
  const cleanedHostileLogo = sanitiseSvgText(hostileLogoSvg);
  check('logo sanitiser: a hostile SVG is neutralised (script, event handlers, style, external and entity-encoded references gone; benign artwork kept)',
    cleanedHostileLogo !== null &&
    !cleanedHostileLogo.includes('<script') &&
    !cleanedHostileLogo.includes('onclick') &&
    !cleanedHostileLogo.includes('onload') &&
    !cleanedHostileLogo.includes('style=') &&
    !cleanedHostileLogo.includes('evil.example') &&
    !cleanedHostileLogo.toLowerCase().includes('javascript:') &&
    !cleanedHostileLogo.includes('<image') &&
    !cleanedHostileLogo.includes('<foreignObject') &&
    cleanedHostileLogo.includes('<rect') &&
    cleanedHostileLogo.includes('Hi'));
  check('logo sanitiser: non-SVG, malformed and unbalanced input is rejected (fail closed)',
    sanitiseSvgText('<html><body>x</body></html>') === null &&
    sanitiseSvgText('<svg><rect></svg>') === null &&
    sanitiseSvgText('<svg><rect width=5/></svg>') === null &&
    sanitiseSvgText('not an image') === null);
  const hostileLogoUrl = svgTextToDataUrl(hostileLogoSvg);
  const appliedHostileUrl = sanitiseLogoDataUrl(hostileLogoUrl);
  const appliedHostileText = appliedHostileUrl.startsWith('data:image/svg+xml;base64,')
    ? Buffer.from(appliedHostileUrl.split(',')[1], 'base64').toString('utf8')
    : '';
  check('logo sanitiser: the sync apply path drops external URLs and non-image data URLs to no-logo, keeps a clean SVG data URL, and sanitises a hostile one on receipt',
    sanitiseLogoDataUrl('https://evil.example/logo.svg') === '' &&
    sanitiseLogoDataUrl('data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==') === '' &&
    sanitiseLogoDataUrl('') === '' &&
    sanitiseLogoDataUrl(svgTextToDataUrl(cleanLogoSvg)).startsWith('data:image/svg+xml;base64,') &&
    appliedHostileText !== '' &&
    !appliedHostileText.includes('evil.example') &&
    !appliedHostileText.includes('<script'));
  const cardTransformSrc = readFileSync(new URL('../src/core/cardTransform.js', import.meta.url), 'utf8');
  check('logo placement: the bug position is user-controlled — four corners or free (X/Y), with size + edge-padding settings on the church branding, one placement maths (boxFor / domCssText) shared by the canvas and DOM surfaces, the full settings riding LIVE_STATE (churchLogo), and the controls (corner select, size/padding sliders, X/Y, drag preview) in Church → Visual Identity',
    appStoreSrcLogo.includes("logoPos: 'top-right'") &&
    churchLogoSrc.includes('boxFor(W, H, naturalW, naturalH)') &&
    churchLogoSrc.includes('domCssText()') &&
    liveStoreSrcLogo.includes('churchLogo: ChurchLogo.settings()') &&
    churchViewSrcLogo.includes('id="brand-logo-pos"') &&
    churchViewSrcLogo.includes('id="brand-logo-stage"') &&
    churchViewSrcLogo.includes('id="brand-logo-size"') &&
    churchViewSrcLogo.includes('id="brand-logo-x"'));
  check('composition: liveStore carries the output composition (layout template + four zones + the overlay on live) in its state, snapshot and session restore, with gated setters — setting content needs can_control_live, clearing never does',
    liveStoreSrcLogo.includes("this.composition = { layout: 'single'") &&
    liveStoreSrcLogo.includes('composition: this.composition') &&
    liveStoreSrcLogo.includes('setLayout(layout)') &&
    liveStoreSrcLogo.includes('setZoneItem(index, item)') &&
    liveStoreSrcLogo.includes('setLiveOverlay(item)') &&
    liveStoreSrcLogo.includes('setMainCompositionItem(item)'));
  check('transforms: per-card output transforms (zoom / padding / position) persist on the church profile (cardTransforms), are edited in each card\u2019s Input Settings alongside Zone 1-4 + Overlay on Live placement actions, ride the account sync store, and are rebuilt into the live composition on save (refreshComposition)',
    appStoreSrcLogo.includes('cardTransforms: {}') &&
    cardTransformSrc.includes('overlayBoxCss(t)') &&
    cardTransformSrc.includes('zoneInnerCss(t)') &&
    studioSrcStage.includes('CardTransform.setForCard(inp.id') &&
    studioSrcStage.includes('data-place-zone') &&
    studioSrcStage.includes('data-place-overlay') &&
    studioSrcStage.includes('refreshComposition()') &&
    syncSrcLogo.includes('churchCardTransforms'));
  check('layouts: the Program monitor renders the composition (zones grid + data-live-overlay layer) through renderCompositionHTML, the layout strip (Single / Twos / Threes / More) sits in the transition column, layout and zone changes run through the existing transition fade (transitionComposition), and the video bridge paints overlay rasters on top while never letting a remote feed become a multi-zone frame source',
    studioSrcStage.includes('renderCompositionHTML(liveInput)') &&
    studioSrcStage.includes('data-live-overlay') &&
    studioSrcStage.includes('data-layout="twos"') &&
    studioSrcStage.includes('transitionComposition(root') &&
    bridgeSrcLogo.includes("el.closest('[data-live-overlay]')") &&
    bridgeSrcLogo.includes('layoutActive'));
  check('layouts: both output documents render the composition from the payload (audience #composition, stage #stage-composition) with the shared OUTPUT_COMPOSITION_JS renderer — zones fall back to their own media when the bridge carries no frames for them, the overlay stands down when the frames carry it, and the logo bug is placed from the payload settings (applyLogoPlacement)',
    outputsSrcStage.includes('id="composition"') &&
    outputsSrcStage.includes('id="stage-composition"') &&
    readFileSync(new URL('../assets/output-window.js', import.meta.url), 'utf8').includes('renderCompositionInto') &&
    readFileSync(new URL('../assets/output-window.js', import.meta.url), 'utf8').includes('applyLogoPlacement'));
  const announceSvcSrc = readFileSync(new URL('../src/features/announcements/announcementService.js', import.meta.url), 'utf8');
  check('outputs: announcements carry NO scene background (owner: "remove that background entirely") — the payload builder attaches no background, the announcement path in both output documents is bare text on black (audience eyebrow is a label with no fill; stage renders the text as plain notes), and the ONLY gradient anywhere in the output documents is the scripture verse stage\u2019s own designed background',
    announceSvcSrc.includes("type: 'announcement'") && !announceSvcSrc.includes('gradient') && !announceSvcSrc.includes('bg:') &&
    (() => { const ow = readFileSync(new URL('../assets/output-window.js', import.meta.url), 'utf8');
      const mainCss = readFileSync(new URL('../assets/output-main.css', import.meta.url), 'utf8');
      const stageCss = readFileSync(new URL('../assets/output-stage.css', import.meta.url), 'utf8');
      return (ow.split('radial-gradient').length - 1) === 1 && !ow.includes('linear-gradient') &&
        ow.includes("stage.style.background = t.bg || 'radial-gradient") &&
        mainCss.includes('body.announcement-mode #screen-eyebrow { display:block; }') &&
        stageCss.includes('.notes { font-size:32px; line-height:1.4; color:#e0e8e7; font-weight:500; overflow-y:auto; height:100%; box-sizing:border-box; }'); })());
  check('outputs: sweep — no other text content type gets a scene backdrop either: the output documents branch ONLY on scripture (designed verse stage) / announcement / standby, never on song, title or countdown, so songs, title/text slides and notices all render through the same bare title/text path on black',
    !outputsSrcStage.includes("=== 'song'") && !outputsSrcStage.includes("=== 'title'") &&
    !outputsSrcStage.includes("=== 'countdown'") && !outputsSrcStage.includes("=== 'notice'"));
  const stylesSrcBackdrop = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  check('studio monitors: NO universal backdrop behind staged/live inputs (owner: "remove that background that appears with every input when it\'s being staged live") — the Broadcast Theme gradient is removed entirely: StudioView carries no activeTheme and never paints it (both monitor canvases render on plain black and the live update repaints black), the media placeholder in the monitors paints no gradient scene, the camera/media screen CSS is plain black and the monitor canvas CSS base is black; the verse theme a scripture carries is the content\'s own design (verseStage.js) and is untouched',
    !studioSrcStage.includes('this.activeTheme') && !studioSrcStage.includes('theme_nebula') &&
    !studioSrcStage.includes('linear-gradient(135deg, #09131d') &&
    studioSrcStage.includes('id="preview-monitor-canvas" style="background:#000;"') &&
    studioSrcStage.includes('id="live-monitor-canvas" style="background:#000000;"') &&
    studioSrcStage.includes("lCanvas.style.background = '#000000';") &&
    !studioSrcStage.includes('vmix-cam-screen-view" style="background:') &&
    !stylesSrcBackdrop.includes('#101a29 0%, #05080e 100%') &&
    !stylesSrcBackdrop.includes('background-color: #05080e;') &&
    stylesSrcBackdrop.includes('background-color: #000;'));
  check('desktop: package publishes updates via GitHub Releases on the public repo, NSIS per-user installer',
    desktopPkg.build?.publish?.[0]?.provider === 'github' &&
    desktopPkg.build?.publish?.[0]?.owner === 'InvestorAi' &&
    desktopPkg.build?.publish?.[0]?.repo === 'scrinus' &&
    desktopPkg.build?.win?.target === 'nsis' && desktopPkg.build?.nsis?.perMachine === false);
}

// Pricing plans (2026-12-06): the owner-approved tiers live in ONE config
// (src/core/plans.js) that the gates and the Plans & Pricing surface both
// read. Soft gates: features stay visible with badges; gates bind to the
// church ACCOUNT's plan; device-only mode and the platform admin are
// never gated. Server: the plan CHECK accepts the new ids, the admin
// PATCH validates through normaliseAssignedPlan ('premium' → 'pro'),
// and bank-transfer details are platform-admin configured only.
// ---------------------------------------------------------------------------
{
  const plansSrcRoot = new URL('../src/', import.meta.url);
  const plansSrc = readFileSync(new URL('../src/core/plans.js', import.meta.url), 'utf8');
  const plansJsBody = readFileSync(path.join(root, 'bundle.js'), 'utf8') + '\n' +
    (await import('node:fs')).readdirSync(path.join(root, 'chunks'))
      .map((name) => readFileSync(path.join(root, 'chunks', name), 'utf8')).join('\n');
  const plansAiStoreSrc = readFileSync(new URL('../src/stores/aiStore.js', import.meta.url), 'utf8');
  const plansRecorderSrc = readFileSync(new URL('../src/core/programRecorder.js', import.meta.url), 'utf8');
  const plansOutputsSrc = readFileSync(new URL('../src/features/outputs/outputsView.js', import.meta.url), 'utf8');
  const plansPhoneSrc = readFileSync(new URL('../src/features/remote/phoneCompanion.js', import.meta.url), 'utf8');
  const plansRemoteSrc = readFileSync(new URL('../src/features/remote/remoteView.js', import.meta.url), 'utf8');
  check('plans: single config carries the approved prices (NGN + USD mirror + founding first year, no lifetime for sale)',
    plansSrc.includes('monthly: 10000') && plansSrc.includes('yearly: 100000') &&
    plansSrc.includes('monthly: 25000') && plansSrc.includes('yearly: 250000') &&
    plansSrc.includes('firstYear: 200000') && !plansSrc.includes('oneTime: 500000') && plansSrc.includes('yearly: 120') && plansSrc.includes('yearly: 300'));
  check('plans: the Free meeting cap lives in ONE config place (60 minutes, owner 2026-12-27)',
    plansSrc.includes('FREE_MEETING_CAP_MINUTES = 60') && plansSrc.includes('FREE_STUDIO_INPUT_LIMIT = 1'));
  const plansServerSrc = readFileSync(path.join(root, 'server.js'), 'utf8');
  const plansLandingSrc = readFileSync(path.join(root, 'web/landing.html'), 'utf8');
  check('plans: server enforces the Free 60-minute room, paid rooms keep 2 hours (2026-12-27)',
    plansServerSrc.includes('FREE_MEETING_TTL_MS = 60 * 60 * 1000') &&
    plansServerSrc.includes('MEETING_TTL_MS = 2 * 60 * 60 * 1000') &&
    plansServerSrc.includes('room.ttlMs = FREE_MEETING_TTL_MS') &&
    plansServerSrc.includes('MEETING_MAX_PEERS_PER_ROOM = 50'));
  const plansMeetSrc = readFileSync(path.join(root, 'web/meet.html'), 'utf8');
  check('plans: starting a meeting requires sign-in, guests join with no account (owner 2026-12-27)',
    plansServerSrc.includes("error: 'sign_in_required'") &&
    plansServerSrc.includes('Sign in to your church account to start a meeting. Guests can still join by link or code with no account.') &&
    plansServerSrc.indexOf("error: 'sign_in_required'") < plansServerSrc.indexOf('const room = newMeetingRoom(body.name') &&
    plansMeetSrc.includes('scrinus.accounts.session') &&
    plansMeetSrc.includes("headers.Authorization = 'Bearer ' + token") &&
    plansMeetSrc.includes('Sign in to your church account to start a meeting') &&
    plansMeetSrc.includes('guests need no account') &&
    plansMeetSrc.includes('Free rooms run up to 60 minutes; Standard, Pro and Founding rooms run up to 2 hours each') &&
    plansRemoteSrc.includes("err.code === 'sign_in_required'"));
  check('plans: landing copy carries the approved prices and lengths, no Lifetime offer',
    plansLandingSrc.includes('meetings up to 60 minutes') &&
    plansLandingSrc.includes('rooms up to 2 hours each') &&
    plansLandingSrc.includes('₦10,000') && plansLandingSrc.includes('₦25,000') &&
    plansLandingSrc.includes('₦200,000 covers the whole first year') &&
    plansLandingSrc.includes('activated manually') &&
    !plansLandingSrc.includes('45 minutes') && !plansLandingSrc.includes('Lifetime'));
  check('plans surface ships: four tiers, current plan, honest manual activation, no checkout',
    plansJsBody.includes('Plans & Pricing') && plansJsBody.includes('Pro \\u2014 Founding') && plansJsBody.includes('first year') && plansJsBody.includes('pro_founding-first-year') && !plansJsBody.includes('pro_lifetime-once') && plansJsBody.includes('LAUNCH OFFER') &&
    plansJsBody.includes('YOUR CURRENT PLAN') && plansJsBody.includes('Activation is personal for now') &&
    plansJsBody.includes('Pay by bank transfer') && plansJsBody.includes('church name') &&
    !plansJsBody.includes('plan-checkout') && !plansJsBody.toLowerCase().includes('paystack') && !plansJsBody.toLowerCase().includes('flutterwave'));
  check('plans: transfer details are fetched from the platform (never hard-coded in the app)',
    plansJsBody.includes('/api/v1/accounts/payment-details') && plansJsBody.includes('Transfer details are available on request'));
  check('plans: soft gates wired at the action choke points (listening, record, stage, alerts, pairing, CCLI, overlays, multi-input)',
    plansAiStoreSrc.includes("requireFeature('ai_listening'") &&
    plansRecorderSrc.includes("hasFeature('studio_record')") &&
    plansOutputsSrc.includes("requireFeature('stage_display'") && plansOutputsSrc.includes("requireFeature('studio_alerts'") &&
    plansPhoneSrc.includes("requireFeature('phone_companion'") &&
    plansJsBody.includes('requireFeature("ccli_export"') && plansJsBody.includes('requireFeature("studio_multi_input"') &&
    plansJsBody.includes('requireFeature("studio_overlays"'));
  check('plans: Free meeting cap is enforced in the Remote console (warn + end at the cap)',
    plansRemoteSrc.includes('meetingCapMinutes()') && plansRemoteSrc.includes('mtCapTimers') &&
    plansRemoteSrc.includes('meeting limit of ${capMinutes} minutes'));
  check('plans: gated controls stay VISIBLE with plan badges',
    plansJsBody.includes('plan-feature-badge') && plansJsBody.includes('badgeHtml("studio_record")') &&
    plansJsBody.includes('badgeHtml("ai_listening")') && plansJsBody.includes('badgeHtml("ccli_export")'));

  const accountsSrc = readFileSync(new URL('../server/accounts.js', import.meta.url), 'utf8');
  check('plans: server CHECK accepts the new plan ids and keeps legacy premium',
    accountsSrc.includes("'free','standard','pro','pro_founding','pro_lifetime','premium'") &&
    accountsSrc.includes('DROP CONSTRAINT IF EXISTS accounts_plan_check'));
  const gateSrc = readFileSync(new URL('../src/features/accounts/accountGateView.js', import.meta.url), 'utf8');
  check('accounts: forgot password is a dedicated screen with sent state, resend countdown and security-question recovery inside it',
    gateSrc.includes('gate-forgot-form') && gateSrc.includes('gate-forgot-sent') &&
    gateSrc.includes('Reset link sent') && gateSrc.includes('gate-recover-box') &&
    gateSrc.includes('showRecoveryPanel'));
  check('accounts: password reset is honest when email is unavailable, audited, and throttled in its own buckets',
    accountsSrc.includes('email_unavailable') && accountsSrc.includes('password_reset_requested') &&
    accountsSrc.includes('password_reset_completed') && accountsSrc.includes("'reset-ip:'") &&
    accountsSrc.includes('Choose a new password</a>'));
  check('plans: payment details are platform-admin configured (routes + sanitiser, no seeded numbers)',
    accountsSrc.includes('/api/v1/admin/payment-details') && accountsSrc.includes('PAYMENT_METHOD_FIELDS') &&
    accountsSrc.includes("opay: ['accountNumber', 'accountName']") &&
    accountsSrc.includes('platform_settings'));

  const { normaliseAssignedPlan, sanitisePaymentDetails, paymentMethodConfigured } = await import(new URL('../server/accounts.js', import.meta.url));
  check('plans: admin plan assignment validation (new ids pass, premium→pro, junk refused)',
    normaliseAssignedPlan('standard') === 'standard' && normaliseAssignedPlan('pro_founding') === 'pro_founding' && normaliseAssignedPlan('pro_lifetime') === null &&
    normaliseAssignedPlan('premium') === 'pro' && normaliseAssignedPlan('gold') === null && normaliseAssignedPlan('') === null);
  const sanitised = sanitisePaymentDetails({ opay: { accountNumber: '  123  ', accountName: ' Brandavox ' }, bank: { bankName: 'X', accountNumber: '', accountName: 'Y' }, evil: { accountNumber: '1' } });
  check('plans: payment details sanitiser keeps only the known methods/fields, trimmed',
    sanitised.opay.accountNumber === '123' && sanitised.opay.accountName === 'Brandavox' &&
    !('evil' in sanitised) && paymentMethodConfigured(sanitised, 'opay') === true &&
    paymentMethodConfigured(sanitised, 'bank') === false && paymentMethodConfigured(sanitised, 'moniepoint') === false);

  // PlanService behaviour in Node (localStorage shim from the functional
  // section): device mode ungated; account plans gate by rank; the
  // platform admin is never gated; legacy 'premium' reads as Pro.
  const { PlanService, normalisePlanId } = await import(new URL('core/plans.js', plansSrcRoot));
  const savedSessionRaw = globalThis.localStorage.getItem('scrinus.accounts.session');
  const setPlanSession = (plan, isPlatformAdmin = false) => {
    globalThis.localStorage.setItem('scrinus.accounts.session', JSON.stringify({
      token: 'smoke-token',
      expiresAt: Date.now() + 60 * 60 * 1000,
      user: { id: 'u1', email: 'a@b.c', name: 'A', isPlatformAdmin },
      memberships: [{ role: 'owner', account: { id: 'acc1', name: 'Smoke Church', plan, status: 'active' } }],
      activeAccountId: 'acc1'
    }));
  };
  globalThis.localStorage.removeItem('scrinus.accounts.session');
  check('plans: device-only mode (no account) is never gated',
    PlanService.hasFeature('ai_listening') === true && PlanService.meetingCapMinutes() === null && PlanService.captureInputLimit() === Infinity);
  setPlanSession('free');
  check('plans: a Free church is gated from Pro/Standard actions but never from Free features',
    PlanService.hasFeature('ai_listening') === false && PlanService.hasFeature('studio_record') === false &&
    PlanService.hasFeature('stage_display') === false && PlanService.meetingCapMinutes() === 60 &&
    PlanService.captureInputLimit() === 1 && PlanService.currentPlanId() === 'free');
  setPlanSession('standard');
  check('plans: a Standard church gets Studio actions but not the AI suite',
    PlanService.hasFeature('studio_record') === true && PlanService.hasFeature('ccli_export') === true &&
    PlanService.hasFeature('ai_listening') === false && PlanService.meetingCapMinutes() === null);
  setPlanSession('premium');
  check('plans: a legacy premium account reads as Pro (nothing it paid for is taken away)',
    PlanService.currentPlanId() === 'pro' && PlanService.hasFeature('ai_listening') === true && normalisePlanId('premium') === 'pro');
  setPlanSession('free', true);
  check('plans: the platform admin is never gated, whatever the account plan says',
    PlanService.isPlatformAdmin() === true && PlanService.hasFeature('ai_listening') === true && PlanService.meetingCapMinutes() === null);

  // Owner rulings (2026-12-06): the Free Studio limit counts CAPTURE
  // inputs only (content cards stack freely), and live streaming /
  // simulcast is Standard-and-above (start gated, stop never gated).
  const { isCaptureInput } = await import(new URL('core/plans.js', plansSrcRoot));
  const camCard = { type: 'camera', mediaType: 'camera', category: 'cameras', title: 'Cam 1' };
  const phoneCard = { type: 'phone-camera', mediaType: 'camera', category: 'cameras', title: 'Phone Camera' };
  check('plans: capture classification — device cameras and the phone feed are capture; content is not',
    isCaptureInput(camCard) === true && isCaptureInput(phoneCard) === true &&
    isCaptureInput({ type: 'camera' }) === true && isCaptureInput({ mediaType: 'camera' }) === true &&
    isCaptureInput({ type: 'scripture', category: 'scriptures' }) === false &&
    isCaptureInput({ type: 'worship' }) === false && isCaptureInput({ type: 'announcement' }) === false &&
    isCaptureInput({ type: 'slides' }) === false && isCaptureInput({ type: 'titles' }) === false &&
    isCaptureInput({ type: 'image', mediaType: 'image' }) === false &&
    isCaptureInput({ type: 'video', mediaType: 'video' }) === false && isCaptureInput(null) === false);
  setPlanSession('free');
  check('plans: on Free, content cards stack freely and the first camera is always allowed',
    PlanService.captureLimitReached({ type: 'scripture' }, [camCard]) === false &&
    PlanService.captureLimitReached({ type: 'worship' }, [camCard, phoneCard]) === false &&
    PlanService.captureLimitReached(camCard, [{ type: 'scripture' }, { type: 'worship' }, { type: 'slides' }]) === false &&
    PlanService.captureLimitReached(camCard, []) === false);
  check('plans: on Free, a SECOND capture input crosses the limit (camera after camera, phone after camera)',
    PlanService.captureLimitReached({ type: 'camera', mediaType: 'camera' }, [camCard]) === true &&
    PlanService.captureLimitReached(phoneCard, [camCard]) === true &&
    PlanService.captureLimitReached(camCard, [phoneCard]) === true);
  check('plans: on Free, streaming belongs to Standard and the gate refuses with the upgrade toast',
    PlanService.hasFeature('streaming') === false && PlanService.requiredPlan('streaming').id === 'standard' &&
    PlanService.requireFeature('streaming', 'start streaming') === false);
  setPlanSession('standard');
  check('plans: on Standard, a second camera and streaming both open',
    PlanService.captureLimitReached(camCard, [camCard]) === false &&
    PlanService.hasFeature('streaming') === true && PlanService.requireFeature('streaming', 'start streaming') === true);
  check('plans: plan copy states the rulings plainly (Free camera wording, Standard streaming)',
    plansSrc.includes('one camera input; scriptures, songs, announcements and slides unlimited') &&
    plansSrc.includes('Streaming ready — send to YouTube, Facebook and more with your streaming software'));
  const plansStudioSrc = readFileSync(new URL('../src/features/studio/studioView.js', import.meta.url), 'utf8');
  check('plans: stream start is gated at the bottom-bar choke point and the stop path is not',
    plansStudioSrc.includes("requireFeature('streaming'") && plansStudioSrc.includes("badgeHtml('streaming')") &&
    plansStudioSrc.includes('captureLimitReached(item, this.inputsList)') &&
    plansJsBody.includes('requireFeature("streaming"'));
  if (savedSessionRaw) globalThis.localStorage.setItem('scrinus.accounts.session', savedSessionRaw);
  else globalThis.localStorage.removeItem('scrinus.accounts.session');

  const adminConsole = readFileSync(new URL('../web/admin.html', import.meta.url), 'utf8');
  check('plans: Super Admin console assigns the four plans and configures transfer details',
    adminConsole.includes('pro_founding') && adminConsole.includes('data-plan-select') &&
    adminConsole.includes('/api/v1/admin/payment-details') && adminConsole.includes('pay-opay-number') &&
    adminConsole.includes('Bank transfer details'));
  check('mailer: Super Admin console carries the mailer card in Integrations (status pill + test button)',
    adminConsole.includes('id="mailer-card"') && adminConsole.includes('id="mailer-status"') &&
    adminConsole.includes('id="mailer-test-btn"') && adminConsole.includes('Send test email') &&
    adminConsole.includes('id="section-integrations"') &&
    adminConsole.indexOf('id="mailer-card"') > adminConsole.indexOf('id="section-integrations"'));
  check('mailer: console card is wired to the gated mailer routes through the Bearer api() helper',
    adminConsole.includes("api('/api/v1/admin/mailer')") &&
    adminConsole.includes("api('/api/v1/admin/mailer/test', { method: 'POST'") &&
    adminConsole.includes('loadMailer();') && adminConsole.includes("'Bearer ' + token"));
  check('mailer: console card renders state as plain words only (Connected / Not configured, no key surface)',
    adminConsole.includes("'Connected' : 'Not configured'") &&
    !adminConsole.includes('STRASEND_API_KEY') &&
    adminConsole.includes('mailer-result'));
  check('key transfer: Super Admin console carries the transfer card in Integrations (write-only field + audit surface)',
    adminConsole.includes('id="transfer-card"') && adminConsole.includes('id="transfer-key"') &&
    adminConsole.includes('id="transfer-status"') && adminConsole.includes('id="transfer-audit"') &&
    adminConsole.includes("api('/api/v1/admin/key-transfer-access')") &&
    adminConsole.includes('loadKeyTransfer();') &&
    adminConsole.indexOf('id="transfer-card"') > adminConsole.indexOf('id="section-integrations"'));
  check('key transfer: console never renders a released key value (no release-route call from the page at all)',
    !adminConsole.includes('key-transfer/release'));
}

// ---------------------------------------------------------------------------
// Three workstreams (2026-12-07): Full Program recording (asserted in
// the recorder block above), native NDI in the desktop shell, and the
// phone capture auto-card flow (server e2e asserted in the Phone
// Companion section above). This block pins the wiring: Studio dock
// behaviour, plan classification, web degradation, and the shell's
// NDI IPC surface + packaging.
// ---------------------------------------------------------------------------
{
  const wsSrcRoot = new URL('../src/', import.meta.url);
  const wsStudioSrc = readFileSync(new URL('../src/features/studio/studioView.js', import.meta.url), 'utf8');
  const wsBridgeSrc = readFileSync(new URL('../src/core/desktopBridge.js', import.meta.url), 'utf8');
  const wsPreloadSrc = readFileSync(new URL('../desktop/preload.js', import.meta.url), 'utf8');
  const wsMainSrc = readFileSync(new URL('../desktop/main.js', import.meta.url), 'utf8');
  const wsPkg = JSON.parse(readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8'));

  check('phone capture flow: Studio wires the flow, one waiting card, capture cards bypass the media-channel charge',
    wsStudioSrc.includes('new PhoneCaptureFlow') &&
    wsStudioSrc.includes("PHONE_CAPTURE_WAITING_ID = 'phone_capture_waiting'") &&
    wsStudioSrc.includes("type: 'phone-capture-waiting'") &&
    wsStudioSrc.includes('addPhoneCaptureCard') &&
    wsStudioSrc.includes('ensurePhoneCaptureWaitingCard') &&
    wsStudioSrc.includes('removePhoneCaptureWaitingCard') &&
    wsStudioSrc.includes('insertDockCard({ ...base, mediaType:') &&
    wsStudioSrc.includes('phoneCapturePending') &&
    wsStudioSrc.includes("if (input.type === 'phone-capture-waiting')"));

  const { isCaptureInput, PlanService } = await import(new URL('core/plans.js', wsSrcRoot));
  check('plans: an NDI camera is a capture input (the Free one-camera rule counts it)',
    isCaptureInput({ type: 'ndi-camera' }) === true &&
    isCaptureInput({ type: 'phone-capture-waiting' }) === false &&
    isCaptureInput({ type: 'media', mediaType: 'image' }) === false);
  const wsSavedSession = globalThis.localStorage.getItem('scrinus.accounts.session');
  globalThis.localStorage.setItem('scrinus.accounts.session', JSON.stringify({
    token: 'ws-smoke', expiresAt: Date.now() + 3600000,
    user: { id: 'u1', email: 'a@b.c', name: 'A', isPlatformAdmin: false },
    memberships: [{ role: 'owner', account: { id: 'acc1', name: 'Smoke Church', plan: 'free', status: 'active' } }],
    activeAccountId: 'acc1'
  }));
  check('plans: on Free, an NDI input after a camera crosses the capture limit',
    PlanService.captureLimitReached({ type: 'ndi-camera' }, [{ type: 'camera', mediaType: 'camera' }]) === true &&
    PlanService.captureLimitReached({ type: 'ndi-camera' }, []) === false);
  if (wsSavedSession) globalThis.localStorage.setItem('scrinus.accounts.session', wsSavedSession);
  else globalThis.localStorage.removeItem('scrinus.accounts.session');

  const { DesktopBridge } = await import(new URL('core/desktopBridge.js', wsSrcRoot));
  const webNdiStatus = await DesktopBridge.ndiStatus();
  check('NDI: the web build degrades honestly (not-desktop, no sources, nothing starts)',
    webNdiStatus.available === false && webNdiStatus.reason === 'not-desktop' &&
    (await DesktopBridge.ndiListSources()).length === 0 &&
    (await DesktopBridge.ndiStartReceive('ndi_x', 'Cam')) === false &&
    (await DesktopBridge.ndiSetSend(true)) === false &&
    wsStudioSrc.includes('NDI runs in the Scrinus desktop app'));

  check('NDI: bridge + preload + main carry the full IPC surface (status, sources, receive, send)',
    wsBridgeSrc.includes('ndiStartReceive') && wsBridgeSrc.includes('ndiSetSend') && wsBridgeSrc.includes('onNdiFrame') &&
    wsPreloadSrc.includes("ipcRenderer.invoke('scrinus:ndi-status'") &&
    wsPreloadSrc.includes("ipcRenderer.invoke('scrinus:ndi-list-sources'") &&
    wsPreloadSrc.includes("ipcRenderer.invoke('scrinus:ndi-start-receive'") &&
    wsPreloadSrc.includes("ipcRenderer.invoke('scrinus:ndi-stop-receive'") &&
    wsPreloadSrc.includes("ipcRenderer.invoke('scrinus:ndi-set-send'") &&
    wsPreloadSrc.includes("ipcRenderer.send('scrinus:ndi-send-frame'") &&
    wsMainSrc.includes("handleTrusted('scrinus:ndi-status'") &&
    wsMainSrc.includes("handleTrusted('scrinus:ndi-start-receive'") &&
    wsMainSrc.includes("ipcMain.on('scrinus:ndi-send-frame'") &&
    wsMainSrc.includes('getNdiService()') && wsMainSrc.includes('ndiService.shutdown()'));

  check('NDI: desktop package (2.3.0+, the NDI release line) bundles the FFI bridge unpacked, and ships the ndi modules',
    (() => { const p = String(wsPkg.version || '').split('.').map((n) => parseInt(n, 10) || 0); return p[0] > 2 || (p[0] === 2 && p[1] >= 3); })() &&
    !!wsPkg.dependencies?.koffi &&
    (wsPkg.build?.asarUnpack || []).some((p) => p.includes('@koromix')) &&
    (wsPkg.build?.files || []).includes('ndi/**/*'));

  const { createRequire } = await import('node:module');
  const wsRequire = createRequire(import.meta.url);
  const { loadNdi } = wsRequire('../desktop/ndi/libndi.js');
  const { NdiService } = wsRequire('../desktop/ndi/service.js');
  const savedNdiPath = process.env.SCRINUS_NDI_LIBPATH;
  process.env.SCRINUS_NDI_LIBPATH = '/nonexistent/libndi.so';
  const noRuntime = loadNdi();
  if (savedNdiPath) process.env.SCRINUS_NDI_LIBPATH = savedNdiPath;
  else delete process.env.SCRINUS_NDI_LIBPATH;
  const deadService = new NdiService({ binding: noRuntime, encodeJpeg: () => null });
  check('NDI: with no runtime on the machine the binding + service report unavailable and refuse cleanly',
    noRuntime.available === false && noRuntime.reason === 'runtime-missing' &&
    deadService.status().available === false &&
    deadService.setSendEnabled(true) === false &&
    deadService.startReceiver('k', 'Cam', () => {}, () => {}) === false &&
    deadService.listSources().length === 0);
}

// ---------------------------------------------------------------------------
// Program recording AUDIO (2026-12-07, owner: "Add the program audio
// stream"): the fixed capture chain (source → conservative gain →
// analyser → destination) in recordAudio.js, the recorder's choice /
// preview / honesty state, both views' audio menus + markers, and a
// Node battery driving the monitor's state machine with fakes (the
// real capture path is proven in scripts/program-record-proof).
// ---------------------------------------------------------------------------
{
  const raSrcRoot = new URL('../src/', import.meta.url);
  const raAudioSrc = readFileSync(new URL('../src/core/recordAudio.js', import.meta.url), 'utf8');
  const raRecorderSrc = readFileSync(new URL('../src/core/programRecorder.js', import.meta.url), 'utf8');
  const raStudioSrc = readFileSync(new URL('../src/features/studio/studioView.js', import.meta.url), 'utf8');
  const raStreamSrc = readFileSync(new URL('../src/features/streaming/streamView.js', import.meta.url), 'utf8');
  const raStylesSrc = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

  check('record audio: the capture chain ships (source → gain → analyser → destination, conservative gain)',
    raAudioSrc.includes('createMediaStreamSource') &&
    raAudioSrc.includes('createGain') &&
    raAudioSrc.includes('createAnalyser') &&
    raAudioSrc.includes('createMediaStreamDestination') &&
    raAudioSrc.includes('RECORD_AUDIO_GAIN = 0.8') &&
    raAudioSrc.includes("state = 'off'") &&
    raAudioSrc.includes("'silent'") && raAudioSrc.includes("'dropped'"));

  check('record audio: the recorder carries choice, preview, acquisition and honesty state',
    raRecorderSrc.includes("import { RecordAudioMonitor } from './recordAudio.js'") &&
    raRecorderSrc.includes('static promptAudio(') &&
    raRecorderSrc.includes('static async previewAudio(') &&
    raRecorderSrc.includes('static defaultAudioChoice()') &&
    raRecorderSrc.includes('static setMixerMuted(') &&
    raRecorderSrc.includes('static async _acquireAudioStream(') &&
    raRecorderSrc.includes('DesktopBridge.getSystemSoundStream()') &&
    raRecorderSrc.includes('audioNotice') &&
    raRecorderSrc.includes('audioDroppedParts') &&
    raRecorderSrc.includes('Recording Audio Lost') &&
    raRecorderSrc.includes('addAudioListener'));

  const raAppStoreSrc = readFileSync(new URL('../src/stores/appStore.js', import.meta.url), 'utf8');
  check('record audio cleanup: the stage ships (high-pass pair at 80 Hz, gate, light compressor) with pre-gate silence judgement and an honest fallback flag',
    raAudioSrc.includes('createBiquadFilter') &&
    raAudioSrc.includes('createDynamicsCompressor') &&
    raAudioSrc.includes('RECORD_AUDIO_CLEANUP_HIGHPASS_HZ = 80') &&
    raAudioSrc.includes('RECORD_AUDIO_GATE_FLOOR') &&
    raAudioSrc.includes('gateAnalyser') &&
    raAudioSrc.includes('cleanupFallback'));

  check('record audio cleanup: the recorder carries the menu toggle, the remembered setting, the platform mic cleanup and the fallback surfaces',
    raRecorderSrc.includes('static cleanupEnabled()') &&
    raRecorderSrc.includes('recordAudioCleanup') &&
    raRecorderSrc.includes('Sound cleanup') &&
    raRecorderSrc.includes('data-audio-cleanup') &&
    raRecorderSrc.includes('noiseSuppression: true') &&
    raRecorderSrc.includes('echoCancellation: true') &&
    raRecorderSrc.includes('autoGainControl: true') &&
    raRecorderSrc.includes('audioCleanupFallback') &&
    raRecorderSrc.includes('Sound Cleanup Could Not Start') &&
    raAppStoreSrc.includes('recordAudioCleanup: true'));

  check('record audio: both views run the audio menu and show the marker; the old video-only copy is gone',
    raStudioSrc.includes('ProgramRecorder.promptAudio') &&
    raStudioSrc.includes('id="rec-audio-box"') &&
    raStudioSrc.includes('ProgramRecorder.setMixerMuted(this.channelMutes.master || this.channelMutes.ch1)') &&
    raStreamSrc.includes('ProgramRecorder.promptAudio') &&
    raStreamSrc.includes('id="stream-rec-audio-note"') &&
    raStylesSrc.includes('.rec-audio-box') && raStylesSrc.includes('.rec-audio-meter-fill') &&
    !raStudioSrc.includes('no program audio mix yet') &&
    !raStreamSrc.includes('no program audio mix yet') &&
    !raRecorderSrc.includes('no program audio mix yet'));

  // Node battery: fake platform seams, real state machine.
  const { RecordAudioMonitor, RECORD_AUDIO_GAIN, RECORD_AUDIO_GATE_FLOOR, RECORD_AUDIO_CLEANUP_HIGHPASS_HZ } = await import(new URL('core/recordAudio.js', raSrcRoot));
  let fakeAmp = 40; // byte-domain amplitude around the 128 centre
  const fakeTrack = {
    readyState: 'live', stopped: false, _endedFn: null,
    stop() { this.stopped = true; },
    addEventListener(name, fn) { if (name === 'ended') this._endedFn = fn; },
    removeEventListener(name, fn) { if (name === 'ended' && this._endedFn === fn) this._endedFn = null; }
  };
  const fakeDestStream = { __isDest: true };
  const fakeCtx = {
    state: 'running', currentTime: 0,
    resume() { return Promise.resolve(); },
    close() { return Promise.resolve(); },
    createMediaStreamSource() { return { connect() {} }; },
    createGain() { return { gain: { value: 0, setTargetAtTime(v) { this.value = v; } }, connect() {} }; },
    createAnalyser() {
      return {
        fftSize: 2048, connect() {},
        getByteTimeDomainData(arr) { for (let i = 0; i < arr.length; i++) arr[i] = 128 + (i % 2 ? fakeAmp : -fakeAmp); }
      };
    },
    createMediaStreamDestination() { return { stream: fakeDestStream }; },
    createBiquadFilter() { return { type: '', frequency: { value: 0 }, Q: { value: 0 }, connect() {}, disconnect() {} }; },
    createDynamicsCompressor() {
      return { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 }, connect() {} };
    }
  };
  const fakeSource = { getAudioTracks: () => [fakeTrack], getTracks: () => [fakeTrack] };
  const mon = new RecordAudioMonitor({ createContext: () => fakeCtx, silenceMs: 200 });
  const attached = mon.attach(fakeSource);
  await new Promise((r) => setTimeout(r, 320));
  check('record audio monitor: a loud source reads live with a real level, output stream exposed',
    attached === true && mon.state === 'live' && mon.level > 0.5 && mon.outputStream === fakeDestStream);
  mon.setMuted(true);
  const gainMuted = mon.gainNode.gain.value === 0;
  mon.setMuted(false);
  check('record audio monitor: mute drives the record gain to zero and back to the conservative gain',
    gainMuted && mon.gainNode.gain.value === RECORD_AUDIO_GAIN && mon.muted === false);
  fakeAmp = 0;
  await new Promise((r) => setTimeout(r, 700));
  check('record audio monitor: a source that goes quiet flips to silent after the window',
    mon.state === 'silent' && mon.level < 0.05);
  fakeAmp = 40;
  await new Promise((r) => setTimeout(r, 320));
  check('record audio monitor: sound returning flips silent back to live',
    mon.state === 'live');
  if (fakeTrack._endedFn) fakeTrack._endedFn();
  check('record audio monitor: the track ending flips to dropped',
    mon.state === 'dropped' && mon.level === 0);
  mon.dispose();
  check('record audio monitor: dispose stops the source track and rests the state',
    fakeTrack.stopped === true && mon.state === 'off' && mon.outputStream === null);
  const noCtxMon = new RecordAudioMonitor({ createContext: () => null });
  check('record audio monitor: with no AudioContext the attach refuses cleanly (caller records video-only)',
    noCtxMon.attach(fakeSource) === false && noCtxMon.state === 'off');

  // Sound cleanup battery: the stage builds by default, the gate
  // follows the room, a gated-quiet room still reads live (the
  // judgement is pre-gate), off is the plain chain, and a stage
  // that cannot be built falls back with its flag up.
  fakeAmp = 40;
  const cleanMon = new RecordAudioMonitor({ createContext: () => fakeCtx, silenceMs: 200 });
  const cleanAttached = cleanMon.attach(fakeSource);
  await new Promise((r) => setTimeout(r, 320));
  check('record audio cleanup: the stage builds (high-pass pair at 80 Hz, gate, compressor) and the gate opens on sound',
    cleanAttached === true && cleanMon.cleanupActive === true && cleanMon.cleanupFallback === false &&
    Array.isArray(cleanMon.highPassNodes) && cleanMon.highPassNodes.length === 2 &&
    cleanMon.highPassNodes.every((n) => n.type === 'highpass' && n.frequency.value === RECORD_AUDIO_CLEANUP_HIGHPASS_HZ) &&
    !!cleanMon.compressorNode && !!cleanMon.gateNode && cleanMon.gateNode.gain.value === 1 &&
    cleanMon.state === 'live');
  fakeAmp = 1; // RMS ≈ 0.0078 — under the gate's close line (0.009), above the raw silence floor (0.005)
  await new Promise((r) => setTimeout(r, 700));
  check('record audio cleanup: a gated-quiet room rests the gate at its floor and still reads live (never a false AUDIO SILENT)',
    cleanMon.gateNode.gain.value === RECORD_AUDIO_GATE_FLOOR && cleanMon.state === 'live' && cleanMon.level < 0.1);
  cleanMon.dispose();
  fakeAmp = 40;
  const plainMon = new RecordAudioMonitor({ createContext: () => fakeCtx, silenceMs: 200, cleanup: false });
  const plainAttached = plainMon.attach(fakeSource);
  await new Promise((r) => setTimeout(r, 320));
  check('record audio cleanup: off is the plain chain — no stage, no gate, sound reads live as before',
    plainAttached === true && plainMon.cleanupActive === false && plainMon.cleanupFallback === false &&
    plainMon.gateNode === null && plainMon.compressorNode === null && plainMon.state === 'live' && plainMon.level > 0.5);
  plainMon.dispose();
  const brokenCtx = { ...fakeCtx, createBiquadFilter() { throw new Error('no biquads on this device'); } };
  const fbMon = new RecordAudioMonitor({ createContext: () => brokenCtx, silenceMs: 200 });
  const fbAttached = fbMon.attach(fakeSource);
  await new Promise((r) => setTimeout(r, 320));
  check('record audio cleanup: a device that cannot build the stage falls back to the plain chain and flags it',
    fbAttached === true && fbMon.cleanupActive === false && fbMon.cleanupFallback === true && fbMon.state === 'live');
  fbMon.dispose();
}

const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} smoke checks passed`);
process.exit(failed.length ? 1 : 0);
