/**
 * Static server for the Full Program recording proof harness.
 * Serves harness.html from this folder and everything else from
 * the repo root, so the page imports the REAL src/ modules.
 * Also accepts POST /save-recording with the recorded file's bytes
 * (written next to this script as recording.webm) for the driver's
 * out-of-page frame analysis.
 *
 * Usage: node server.mjs   (listens on 127.0.0.1:8940)
 */
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };

const server = http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/save-recording')) {
    const url = new URL(req.url, 'http://127.0.0.1');
    const rawName = url.searchParams.get('name') || 'recording';
    const name = /^[a-z0-9-]+$/.test(rawName) ? rawName : 'recording';
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      await writeFile(path.join(HERE, `${name}.webm`), Buffer.concat(chunks));
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('saved');
    });
    return;
  }
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    let file;
    if (url.pathname === '/harness.html') file = path.join(HERE, 'harness.html');
    else if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
    else file = path.join(REPO, decodeURIComponent(url.pathname));
    if (!file.startsWith(REPO) && !file.startsWith(HERE)) { res.writeHead(403); return res.end('forbidden'); }
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (e) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  }
});
server.listen(8940, '127.0.0.1', () => console.log('harness server on 8940'));
