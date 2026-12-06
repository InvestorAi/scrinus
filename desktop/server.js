/**
 * SCRINUS Desktop — embedded local server.
 *
 * The Electron main process serves the packaged web build (dist/)
 * from 127.0.0.1 on an ephemeral port and the app window loads it
 * from there (PRD v1 §4.2). A local HTTP origin — not file:// — is
 * what makes the app's absolute paths (/assets/…, /bundle.js,
 * /chunks/…) resolve exactly as they do on the web, with ES-module
 * chunks, fetch and media range streaming behaving identically.
 *
 * This is the repo server.js static-serving pattern, reduced to what
 * the shell needs: zero dependencies, localhost only, no API routes
 * (accounts, meetings and the AI relays stay on the Scrinus cloud
 * server — the desktop app is a client of the same cloud, PRD §5.4).
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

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

function createStaticServer(rootDir) {
  const root = path.resolve(rootDir);
  return http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad request');
      return;
    }
    if (pathname === '/') pathname = '/app.html';

    // Separator-aware jail: nothing outside the packaged build is
    // ever served (same rule as the broadcast server).
    const safePath = path.normalize(path.join(root, pathname));
    if (safePath !== root && !safePath.startsWith(root + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Access denied');
      return;
    }

    fs.stat(safePath, (err, stats) => {
      let filePath = safePath;
      if (err || !stats.isFile()) {
        // Extension-less paths fall back to the app shell (hash
        // routing lives inside app.html); a missing asset is an
        // honest 404, never the shell in disguise.
        if (path.extname(pathname)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(`404 Not Found: ${pathname}`);
          return;
        }
        filePath = path.join(root, 'app.html');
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

        // Range streaming for media playback (same handling as the
        // broadcast server, suffix ranges included).
        const range = req.headers.range;
        if (range) {
          const parts = range.replace(/bytes=/, '').split('-');
          let start;
          let end;
          if (!parts[0] && parts[1]) {
            const suffix = parseInt(parts[1], 10);
            if (!Number.isFinite(suffix) || suffix <= 0) {
              res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
              res.end();
              return;
            }
            start = Math.max(0, fileSize - suffix);
            end = fileSize - 1;
          } else {
            start = parseInt(parts[0], 10);
            end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
          }
          if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= fileSize) {
            res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
            res.end();
            return;
          }
          const clampedEnd = Math.min(end, fileSize - 1);
          const stream = fs.createReadStream(filePath, { start, end: clampedEnd });
          stream.on('error', () => { try { res.destroy(); } catch (e) { /* already gone */ } });
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${clampedEnd}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': clampedEnd - start + 1,
            'Content-Type': contentType
          });
          if (req.method === 'HEAD') { stream.destroy(); res.end(); } else { stream.pipe(res); }
          return;
        }

        res.writeHead(200, {
          'Content-Length': fileSize,
          'Content-Type': contentType,
          // HTML and the entry bundle revalidate every load (the
          // entry is the version pointer for the code-split app);
          // content-hashed chunks keep the long cache.
          'Cache-Control': (ext === '.html' || path.basename(filePath) === 'bundle.js') ? 'no-cache' : 'public, max-age=3600'
        });
        if (req.method === 'HEAD') {
          res.end();
        } else {
          const stream = fs.createReadStream(filePath);
          stream.on('error', () => { try { res.destroy(); } catch (e) { /* already gone */ } });
          stream.pipe(res);
        }
      });
    });
  });
}

/**
 * Start the embedded server on 127.0.0.1 with an ephemeral port.
 * Resolves { server, port, url } once listening.
 */
function startEmbeddedServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = createStaticServer(rootDir);
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port, url: `http://127.0.0.1:${port}` });
    });
  });
}

module.exports = { createStaticServer, startEmbeddedServer };
