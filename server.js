/**
 * KERYX Church OS - Production Local Broadcast & Web Server
 * Zero-dependency Node.js HTTP server with ES module support, range streaming, and LAN broadcast.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const DEFAULT_PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8080;
const ROOT_DIR = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

// ============================================================================
// KERYX Control API (v1) — implemented 2026-12-03 (audit finding S3).
//
// The application state lives in the operator's browser, so this server is a
// relay: the running KERYX app (the "console") keeps an SSE channel open to
// /api/v1/console/stream; API calls are forwarded down that channel and the
// console answers via /api/v1/console/respond. External tools (Stream Deck,
// OBS companions, church systems) therefore control the REAL live state, and
// every answer they get back is the console's actual response — never a guess
// made by the file server. If no console is connected, calls fail honestly
// with 503 console_offline instead of pretending to succeed.
// ============================================================================
const apiConsoles = new Set();
const apiEventSubscribers = new Set();
const apiPending = new Map();
let apiLastStatus = null;
let apiRequestSeq = 0;

function apiJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function apiReadBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) {
        reject(new Error('body_too_large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

function apiSse(res, event, payload) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

function apiRelay(action, params) {
  return new Promise((resolve, reject) => {
    if (apiConsoles.size === 0) {
      reject(Object.assign(new Error('console_offline'), { code: 503 }));
      return;
    }
    const id = 'req_' + ++apiRequestSeq + '_' + Date.now();
    const timer = setTimeout(() => {
      apiPending.delete(id);
      reject(Object.assign(new Error('console_timeout'), { code: 504 }));
    }, 6000);
    apiPending.set(id, { resolve, timer });
    const message = { id, action, params: params || {} };
    for (const consoleRes of apiConsoles) {
      try {
        apiSse(consoleRes, 'request', message);
      } catch (e) {
        /* a dead console socket is cleaned up by its close handler */
      }
    }
  });
}

async function apiRelayRoute(res, action, params) {
  try {
    const reply = await apiRelay(action, params);
    if (reply && reply.ok) {
      apiJson(res, 200, { ok: true, result: reply.data ?? null });
    } else {
      apiJson(res, 400, { ok: false, error: (reply && reply.error) || 'console_error' });
    }
  } catch (err) {
    apiJson(res, err.code || 500, { ok: false, error: err.message });
  }
}

function apiOpenStream(req, res, registry, helloEvent) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  });
  registry.add(res);
  apiSse(res, helloEvent, { service: 'keryx', api: 'v1' });
  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch (e) {
      /* closed below */
    }
  }, 25000);
  req.on('close', () => {
    clearInterval(heartbeat);
    registry.delete(res);
  });
}

async function handleApi(req, res, pathname, parsedUrl) {
  try {
    if (req.method === 'GET' && pathname === '/api/v1/health') {
      return apiJson(res, 200, {
        service: 'keryx',
        api: 'v1',
        console_connected: apiConsoles.size > 0,
        pending_requests: apiPending.size
      });
    }

    // --- Console channel (the running KERYX app) ---
    if (req.method === 'GET' && pathname === '/api/v1/console/stream') {
      return apiOpenStream(req, res, apiConsoles, 'ready');
    }
    if (req.method === 'POST' && pathname === '/api/v1/console/respond') {
      const body = await apiReadBody(req);
      const pending = body.id ? apiPending.get(body.id) : null;
      if (pending) {
        clearTimeout(pending.timer);
        apiPending.delete(body.id);
        pending.resolve({ ok: !!body.ok, data: body.data, error: body.error });
      }
      return apiJson(res, 200, { received: true });
    }
    if (req.method === 'POST' && pathname === '/api/v1/console/state') {
      const body = await apiReadBody(req);
      apiLastStatus = { ...body, received_at: new Date().toISOString() };
      return apiJson(res, 200, { stored: true });
    }
    if (req.method === 'POST' && pathname === '/api/v1/console/event') {
      const body = await apiReadBody(req);
      if (body.name) {
        for (const sub of apiEventSubscribers) {
          try {
            apiSse(sub, body.name, body.payload || {});
          } catch (e) {
            /* cleaned up on close */
          }
        }
      }
      return apiJson(res, 200, { broadcast: apiEventSubscribers.size });
    }

    // --- Public event stream (API.md section 2) ---
    if (req.method === 'GET' && pathname === '/api/v1/events') {
      return apiOpenStream(req, res, apiEventSubscribers, 'ready');
    }

    // --- Live broadcast control ---
    if (req.method === 'GET' && pathname === '/api/v1/live/status') {
      if (!apiLastStatus) {
        return apiJson(res, 503, { ok: false, error: apiConsoles.size ? 'no_status_yet' : 'console_offline' });
      }
      return apiJson(res, 200, { ok: true, live: apiLastStatus.live || null, ai: apiLastStatus.ai || null, received_at: apiLastStatus.received_at });
    }
    const liveActions = {
      '/api/v1/live/transition': 'live.transition',
      '/api/v1/live/black': 'live.black',
      '/api/v1/live/clear': 'live.clear',
      '/api/v1/live/freeze': 'live.freeze',
      '/api/v1/live/emergency': 'live.emergency'
    };
    if (req.method === 'POST' && liveActions[pathname]) {
      return await apiRelayRoute(res, liveActions[pathname], await apiReadBody(req));
    }

    // --- Bible & scripture ---
    if (req.method === 'GET' && pathname === '/api/v1/bible/search') {
      const q = parsedUrl.searchParams.get('q');
      if (!q) return apiJson(res, 400, { ok: false, error: 'missing_query_parameter_q' });
      return await apiRelayRoute(res, 'bible.search', { query: q });
    }
    if (req.method === 'POST' && pathname === '/api/v1/bible/preview') {
      return await apiRelayRoute(res, 'bible.preview', await apiReadBody(req));
    }
    if (req.method === 'POST' && pathname === '/api/v1/bible/live') {
      return await apiRelayRoute(res, 'bible.live', await apiReadBody(req));
    }

    // --- AI & speech intelligence ---
    if (req.method === 'POST' && pathname === '/api/v1/ai/listening/toggle') {
      return await apiRelayRoute(res, 'ai.listening.toggle', await apiReadBody(req));
    }
    if (req.method === 'GET' && pathname === '/api/v1/ai/detections') {
      return await apiRelayRoute(res, 'ai.detections', {});
    }
    const approveMatch = pathname.match(/^\/api\/v1\/ai\/detections\/([^/]+)\/approve$/);
    if (req.method === 'POST' && approveMatch) {
      return await apiRelayRoute(res, 'ai.detections.approve', { id: decodeURIComponent(approveMatch[1]) });
    }
    if (req.method === 'GET' && pathname === '/api/v1/ai/transcript') {
      return await apiRelayRoute(res, 'ai.transcript', {});
    }

    return apiJson(res, 404, { ok: false, error: 'unknown_api_route' });
  } catch (err) {
    return apiJson(res, 500, { ok: false, error: err.message || 'api_error' });
  }
}

function getNetworkAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }
  return addresses;
}

function handleRequest(req, res) {
  // CORS & Security headers for church network
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Parse path
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch (e) {
    res.writeHead(400);
    res.end('Invalid URL');
    return;
  }

  let pathname = decodeURIComponent(parsedUrl.pathname);
  if (pathname === '/' || pathname === '') {
    // The broadcast server is an operations tool: its front door is the
    // application (app.html). The marketing landing page lives at
    // /index.html for the public website and stays reachable here too.
    pathname = '/app.html';
  }

  // Control API (v1) — handled before any file logic.
  if (pathname.startsWith('/api/')) {
    handleApi(req, res, pathname, parsedUrl);
    return;
  }

  // --- Access policy -------------------------------------------------------
  // This server broadcasts the finished app on the church LAN. It must never
  // serve the project's own internals: version-control data, sources, build
  // scripts, server code, docs or config files. (Audit 2026-12-03, S1: the
  // whole project directory — including .git — was previously web-readable.)
  const segments = pathname.split('/').filter(Boolean);
  const baseName = segments.length ? segments[segments.length - 1] : '';
  const DENIED_DIRS = new Set(['src', 'scripts', 'node_modules']);
  const DENIED_FILES = new Set([
    'server.js', 'server.ps1', 'start-server.bat',
    'package.json', 'package-lock.json',
    'vercel.json', 'netlify.toml', '.gitignore'
  ]);
  const denied =
    segments.some((s) => s.startsWith('.')) || // .git, .github, .env, any dotfile/dir
    segments.some((s) => DENIED_DIRS.has(s)) ||
    DENIED_FILES.has(baseName) ||
    baseName.endsWith('.md');
  if (denied) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Access denied');
    return;
  }

  // Prevent directory traversal — separator-aware jail check, so a sibling
  // directory whose name merely starts with this folder's name is not inside.
  const safePath = path.normalize(path.join(ROOT_DIR, pathname));
  if (safePath !== ROOT_DIR && !safePath.startsWith(ROOT_DIR + path.sep)) {
    res.writeHead(403);
    res.end('Access denied');
    return;
  }

  fs.stat(safePath, (err, stats) => {
    let filePath = safePath;
    if (err || !stats.isFile()) {
      // Fallback to index.html for client-side routing — but only for
      // extension-less paths. A missing asset (e.g. .js/.json/.png) is an
      // honest 404, never the app shell in disguise.
      if (path.extname(pathname)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`404 Not Found: ${pathname}`);
        return;
      }
      filePath = path.join(ROOT_DIR, 'app.html');
    }

    fs.stat(filePath, (statErr, finalStats) => {
      if (statErr || !finalStats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`404 Not Found: ${pathname}`);
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const fileSize = finalStats.size;

      // Range request handling for video and audio playback
      const range = req.headers.range;
      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        // Validate the range — a malformed one previously produced negative
        // or NaN chunk sizes and a broken stream.
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= fileSize) {
          res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
          res.end();
          return;
        }
        const clampedEnd = Math.min(end, fileSize - 1);
        const chunksize = clampedEnd - start + 1;
        const fileStream = fs.createReadStream(filePath, { start, end: clampedEnd });

        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${clampedEnd}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunksize,
          'Content-Type': contentType
        });
        fileStream.pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Length': fileSize,
          'Content-Type': contentType,
          'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
        });

        if (req.method === 'HEAD') {
          res.end();
        } else {
          fs.createReadStream(filePath).pipe(res);
        }
      }
    });
  });
}

function startServer(port) {
  const server = http.createServer(handleRequest);

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`[KERYX Server] Port ${port} is in use, attempting port ${port + 1}...`);
      startServer(port + 1);
    } else {
      console.error('[KERYX Server Error]:', err);
    }
  });

  server.listen(port, '0.0.0.0', () => {
    const netAddrs = getNetworkAddresses();
    console.log('================================================================');
    console.log('  KERYX — AI Church Presentation & Ministry OS');
    console.log('  Live Production & Broadcast Server Operational');
    console.log('================================================================');
    console.log(`  Local URL:        http://localhost:${port}/`);
    console.log(`  Loopback URL:     http://127.0.0.1:${port}/`);
    netAddrs.forEach((ip) => {
      console.log(`  LAN / Wi-Fi URL:  http://${ip}:${port}/`);
      console.log(`  Mobile Remote:    http://${ip}:${port}/ (Click 'Remote' tab)`);
    });
    console.log('================================================================');
    console.log('  Ready for Sanctuary LED walls, Stage displays, and Remotes.');
  });
}

startServer(DEFAULT_PORT);
