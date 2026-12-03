#!/usr/bin/env node
/**
 * KERYX smoke test — boots the local broadcast server and checks the routes
 * that matter, including the S1 access-policy regression probes (the server
 * must never serve .git, sources, scripts, server code or config files).
 * Zero dependencies. Usage: npm run smoke
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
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
  check('GET / serves the app', home.status === 200 && home.body.includes('KERYX'));
  const landing = await get('/index.html');
  check('GET /index.html serves the landing page', landing.status === 200 && landing.body.includes('Launch KERYX'));
  const appPage = await get('/app.html');
  check('GET /app.html serves the application', appPage.status === 200 && appPage.body.includes('Initializing Ministry Presentation Engine'));
  check('GET /bundle.js', (await get('/bundle.js')).status === 200);
  check('GET /styles.css', (await get('/styles.css')).status === 200);

  // S1 regression probes — every one of these must be refused.
  for (const p of ['/.git/config', '/package.json', '/src/app/main.js', '/server.js', '/README.md', '/scripts/build_standalone.js']) {
    const r = await get(p);
    check(`S1 deny ${p}`, r.status === 403, `got ${r.status}`);
  }

  const missing = await get('/definitely-missing.png');
  check('missing asset is an honest 404', missing.status === 404, `got ${missing.status}`);
  const spa = await get('/some/client/route');
  check('extension-less path falls back to the app', spa.status === 200 && spa.body.includes('KERYX'));

  const range = await get('/bundle.js', { Range: 'bytes=0-99' });
  check('valid Range -> 206', range.status === 206, `got ${range.status}`);
  const badRange = await get('/bundle.js', { Range: 'bytes=99999999-100' });
  check('invalid Range -> 416', badRange.status === 416, `got ${badRange.status}`);

  // --- Control API (v1) ---
  const apiHealth = await get('/api/v1/health');
  let healthJson = {};
  try { healthJson = JSON.parse(apiHealth.body); } catch (e) { /* handled by the check below */ }
  check('API health identifies KERYX v1', apiHealth.status === 200 && healthJson.service === 'keryx' && healthJson.api === 'v1', `got ${apiHealth.status}`);
  check('API reports no console connected', healthJson.console_connected === false);

  const apiOffline = await post('/api/v1/live/black');
  check('live command without a console fails honestly (503)', apiOffline.status === 503, `got ${apiOffline.status}`);

  const apiStatus = await get('/api/v1/live/status');
  check('live status without a console is 503', apiStatus.status === 503, `got ${apiStatus.status}`);

  const apiUnknown = await get('/api/v1/does-not-exist');
  check('unknown API route is a JSON 404', apiUnknown.status === 404, `got ${apiUnknown.status}`);

  const apiBadSearch = await get('/api/v1/bible/search');
  check('Bible search without q is a 400', apiBadSearch.status === 400, `got ${apiBadSearch.status}`);
} finally {
  server.kill('SIGTERM');
}

const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} smoke checks passed`);
process.exit(failed.length ? 1 : 0);
