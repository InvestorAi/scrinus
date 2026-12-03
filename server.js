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
    pathname = '/index.html';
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
      filePath = path.join(ROOT_DIR, 'index.html');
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
