/**
 * KERYX Church OS - Production Local Broadcast & Web Server
 * Zero-dependency Node.js HTTP server with ES module support, range streaming, and LAN broadcast.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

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

// Larger body reader for Phone Companion media uploads (photos/videos as
// base64 data URLs). The standard apiReadBody cap (1 MB) stays in force
// for every control-API route.
function apiReadBodyLarge(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > maxBytes) {
        reject(new Error('body_too_large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', reject);
  });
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

// --- Phone Companion (2026-12-03) ------------------------------------------
// A phone pairs with THIS installation by scanning the QR code the console
// shows (Remote → Phone Companion). The code is generated per pairing —
// KERYX has no cloud accounts, so there is nothing to "register" with a
// central service; the pairing code + token ARE the credential, valid on
// this local network only. The phone can then send photos and videos
// (saved under phone-media/ and offered to the console's media library)
// and stream its camera as a live feed the operator can preview and put
// on the live output.
const pairingSessions = new Map(); // code -> { token, createdAt, phoneName, claimedAt }
const phoneMediaIndex = [];        // { id, code, kind, fileName, url, at, phoneName }
const latestPhoneFrames = new Map(); // code -> { buffer, at }
const mjpegClients = new Map();      // code -> Set<res>
const PAIRING_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PAIRING_TTL_MS = 10 * 60 * 1000;
const phoneMediaDir = path.join(__dirname, 'phone-media');
try { fs.mkdirSync(phoneMediaDir, { recursive: true }); } catch { /* read-only fs: media save will report honestly */ }

function newPairingSession() {
  let code = '';
  do {
    code = Array.from(crypto.randomBytes(6)).map((b) => PAIRING_ALPHABET[b % PAIRING_ALPHABET.length]).join('');
  } while (pairingSessions.has(code));
  const session = { code, token: crypto.randomBytes(16).toString('hex'), createdAt: Date.now(), phoneName: null, claimedAt: null };
  pairingSessions.set(code, session);
  return session;
}
function getPairingSession(code) {
  const session = pairingSessions.get(code);
  if (!session) return null;
  if (!session.claimedAt && Date.now() - session.createdAt > PAIRING_TTL_MS) {
    pairingSessions.delete(code);
    return null;
  }
  return session;
}
function pairingByToken(token) {
  if (!token) return null;
  for (const session of pairingSessions.values()) if (session.token === token) return session;
  return null;
}
function notifyPhoneEvent(event, payload) {
  for (const consoleRes of apiConsoles) {
    try {
      apiSse(consoleRes, 'phone', { event, payload });
    } catch { /* dead console sockets are cleaned up on close */ }
  }
}
function pushMjpegFrame(code, buffer) {
  const clients = mjpegClients.get(code);
  if (!clients) return;
  for (const res of clients) {
    try {
      res.write(`--keryxframe\r\nContent-Type: image/jpeg\r\nContent-Length: ${buffer.length}\r\n\r\n`);
      res.write(buffer);
      res.write('\r\n');
    } catch { /* client gone; cleaned up on close */ }
  }
}

// --- Meetings (2026-12-03) --------------------------------------------------
// Small-group video meetings on the church LAN, Zoom-style: the console
// creates a room and shows a code + QR; participants open /meeting/<CODE>
// on any device, type their name and join with camera and microphone.
// Media flows peer-to-peer (WebRTC mesh) — this server only relays the
// signaling (SDP offers/answers and ICE candidates) over an SSE channel
// per peer, mirroring the Control API relay above. A mesh is honest
// small-group technology: about 2–6 participants work well; it is not a
// cloud SFU and does not pretend to be one. Rooms live in memory only,
// expire 2 hours after creation, and disappear once the last participant
// has left (after at least one person joined).
const meetingRooms = new Map(); // code -> room
const MEETING_TTL_MS = 2 * 60 * 60 * 1000;
const MEETING_STREAM_GRACE_MS = 30 * 1000;

function newMeetingRoom(name) {
  let code = '';
  do {
    code = Array.from(crypto.randomBytes(6)).map((b) => PAIRING_ALPHABET[b % PAIRING_ALPHABET.length]).join('');
  } while (meetingRooms.has(code));
  const room = {
    code,
    name: String(name || 'KERYX Meeting').slice(0, 80),
    hostToken: crypto.randomBytes(16).toString('hex'),
    createdAt: Date.now(),
    peers: new Map(), // peerId -> peer
    everHadPeers: false
  };
  meetingRooms.set(code, room);
  return room;
}
function getMeetingRoom(code) {
  const room = meetingRooms.get(code);
  if (!room) return null;
  if (Date.now() - room.createdAt > MEETING_TTL_MS) {
    closeMeetingRoom(room);
    return null;
  }
  return room;
}
function meetingPeerSummary(peer) {
  return { peer_id: peer.id, name: peer.name, joined_at: peer.joinedAt };
}
function meetingPeersList(room) {
  return [...room.peers.values()].map(meetingPeerSummary);
}
function notifyMeetingConsoles(event, payload) {
  for (const consoleRes of apiConsoles) {
    try {
      apiSse(consoleRes, 'meeting', { event, payload });
    } catch { /* dead console sockets are cleaned up on close */ }
  }
}
function sendToPeer(peer, event, payload) {
  if (!peer || !peer.res) return false;
  try {
    apiSse(peer.res, event, payload);
    return true;
  } catch {
    return false;
  }
}
function removeMeetingPeer(room, peer) {
  if (!room.peers.delete(peer.id)) return;
  if (peer.graceTimer) { clearTimeout(peer.graceTimer); peer.graceTimer = null; }
  if (peer.heartbeat) { clearInterval(peer.heartbeat); peer.heartbeat = null; }
  if (peer.res) { try { peer.res.end(); } catch { /* already closed */ } peer.res = null; }
  for (const other of room.peers.values()) {
    sendToPeer(other, 'peer-left', { peer_id: peer.id, name: peer.name });
  }
  notifyMeetingConsoles('meeting.peer-left', { code: room.code, peer_id: peer.id, name: peer.name, participants: meetingPeersList(room) });
  if (room.everHadPeers && room.peers.size === 0) meetingRooms.delete(room.code);
}
function closeMeetingRoom(room) {
  for (const peer of room.peers.values()) {
    if (peer.graceTimer) clearTimeout(peer.graceTimer);
    if (peer.heartbeat) clearInterval(peer.heartbeat);
    if (peer.res) { try { peer.res.end(); } catch { /* already closed */ } }
  }
  room.peers.clear();
  meetingRooms.delete(room.code);
}
function meetingAuthPeer(room, peerId, token) {
  const peer = room.peers.get(peerId);
  if (!peer || !token || peer.token !== token) return null;
  return peer;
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

    // --- Phone Companion ---
    if (req.method === 'POST' && pathname === '/api/v1/pairing/start') {
      const session = newPairingSession();
      return apiJson(res, 201, {
        code: session.code,
        token: session.token,
        pair_path: `/pair/${session.code}`,
        expires_in_seconds: PAIRING_TTL_MS / 1000
      });
    }
    if (req.method === 'POST' && pathname === '/api/v1/pairing/claim') {
      const body = await apiReadBody(req).catch(() => ({}));
      const session = getPairingSession(String(body.code || ''));
      if (!session) return apiJson(res, 404, { error: 'pairing_not_found', message: 'This pairing code is unknown or expired. Generate a new QR code in KERYX (Remote → Phone Companion).' });
      session.phoneName = String(body.phone_name || 'Phone').slice(0, 60);
      session.claimedAt = Date.now();
      notifyPhoneEvent('phone.connected', { code: session.code, phone_name: session.phoneName });
      return apiJson(res, 200, { ok: true, token: session.token, code: session.code });
    }
    if (req.method === 'POST' && pathname === '/api/v1/phone/media') {
      const session = pairingByToken(req.headers['x-phone-token']);
      if (!session) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown phone token. Re-pair from the QR code.' });
      const body = await apiReadBodyLarge(req, 40 * 1024 * 1024).catch(() => ({}));
      const match = typeof body.data_url === 'string' && body.data_url.match(/^data:([\w/+.-]+);base64,(.+)$/);
      if (!match) return apiJson(res, 400, { error: 'bad_media', message: 'Expected { kind, data_url } with a base64 data URL.' });
      const kind = body.kind === 'video' ? 'video' : 'photo';
      const ext = match[1].includes('mp4') ? 'mp4' : match[1].includes('webm') ? 'webm' : match[1].includes('png') ? 'png' : 'jpg';
      const id = `ph_${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
      const fileName = `${session.code}-${id}.${ext}`;
      try {
        fs.writeFileSync(path.join(phoneMediaDir, fileName), Buffer.from(match[2], 'base64'));
      } catch {
        return apiJson(res, 500, { error: 'save_failed', message: 'The computer could not save this file (disk unavailable).' });
      }
      const item = { id, code: session.code, kind, fileName, url: `/phone-media/${fileName}`, at: new Date().toISOString(), phoneName: session.phoneName };
      phoneMediaIndex.push(item);
      notifyPhoneEvent('phone.media', item);
      return apiJson(res, 201, { ok: true, id, url: item.url });
    }
    if (req.method === 'POST' && pathname === '/api/v1/phone/frame') {
      const session = pairingByToken(req.headers['x-phone-token']);
      if (!session) return apiJson(res, 401, { error: 'unauthorized' });
      const body = await apiReadBodyLarge(req, 2 * 1024 * 1024).catch(() => ({}));
      const match = typeof body.data_url === 'string' && body.data_url.match(/^data:image\/jpeg;base64,(.+)$/);
      if (!match) return apiJson(res, 400, { error: 'bad_frame' });
      const buffer = Buffer.from(match[1], 'base64');
      latestPhoneFrames.set(session.code, { buffer, at: Date.now() });
      pushMjpegFrame(session.code, buffer);
      return apiJson(res, 200, { ok: true });
    }
    if (req.method === 'GET' && pathname === '/api/v1/phone/feed.jpg') {
      const session = getPairingSession(parsedUrl.searchParams.get('code') || '');
      if (!session || parsedUrl.searchParams.get('token') !== session.token) return apiJson(res, 401, { error: 'unauthorized' });
      const frame = latestPhoneFrames.get(session.code);
      if (!frame) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('No frame yet'); }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
      return res.end(frame.buffer);
    }
    if (req.method === 'GET' && pathname === '/api/v1/phone/feed.mjpeg') {
      const session = getPairingSession(parsedUrl.searchParams.get('code') || '');
      if (!session || parsedUrl.searchParams.get('token') !== session.token) return apiJson(res, 401, { error: 'unauthorized' });
      res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=keryxframe', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      if (!mjpegClients.has(session.code)) mjpegClients.set(session.code, new Set());
      mjpegClients.get(session.code).add(res);
      req.on('close', () => mjpegClients.get(session.code)?.delete(res));
      const frame = latestPhoneFrames.get(session.code);
      if (frame) pushMjpegFrame(session.code, frame.buffer);
      return;
    }
    if (req.method === 'GET' && pathname === '/api/v1/phone/media-list') {
      const session = getPairingSession(parsedUrl.searchParams.get('code') || '');
      if (!session || parsedUrl.searchParams.get('token') !== session.token) return apiJson(res, 401, { error: 'unauthorized' });
      return apiJson(res, 200, { media: phoneMediaIndex.filter((m) => m.code === session.code) });
    }
    if (req.method === 'POST' && pathname === '/api/v1/phone/frame-live') {
      const body = await apiReadBody(req).catch(() => ({}));
      const session = getPairingSession(String(body.code || ''));
      if (!session || body.token !== session.token) return apiJson(res, 401, { error: 'unauthorized' });
      const frame = latestPhoneFrames.get(session.code);
      if (!frame) return apiJson(res, 404, { error: 'no_frame', message: 'No live frame received from the phone yet.' });
      const id = `ph_${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
      const fileName = `${session.code}-${id}.jpg`;
      try {
        fs.writeFileSync(path.join(phoneMediaDir, fileName), frame.buffer);
      } catch {
        return apiJson(res, 500, { error: 'save_failed' });
      }
      const item = { id, code: session.code, kind: 'photo', fileName, url: `/phone-media/${fileName}`, at: new Date().toISOString(), phoneName: session.phoneName };
      phoneMediaIndex.push(item);
      notifyPhoneEvent('phone.media', item);
      return apiJson(res, 201, { ok: true, media: item });
    }

    // --- Meetings ---
    if (req.method === 'POST' && pathname === '/api/v1/meetings/create') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = newMeetingRoom(body.name);
      return apiJson(res, 201, {
        code: room.code,
        host_token: room.hostToken,
        name: room.name,
        meeting_path: `/meeting/${room.code}`,
        expires_in_seconds: MEETING_TTL_MS / 1000
      });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/join') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting code is unknown or the meeting has ended. Ask the operator for a fresh code.' });
      const peer = {
        id: 'peer_' + crypto.randomBytes(6).toString('hex'),
        name: String(body.peer_name || 'Guest').slice(0, 60),
        token: crypto.randomBytes(16).toString('hex'),
        joinedAt: new Date().toISOString(),
        res: null,
        heartbeat: null,
        graceTimer: null
      };
      const existing = meetingPeersList(room);
      room.peers.set(peer.id, peer);
      room.everHadPeers = true;
      for (const other of room.peers.values()) {
        if (other.id !== peer.id) sendToPeer(other, 'peer-joined', { peer_id: peer.id, name: peer.name });
      }
      notifyMeetingConsoles('meeting.peer-joined', { code: room.code, peer_id: peer.id, name: peer.name, participants: meetingPeersList(room) });
      return apiJson(res, 200, { ok: true, peer_id: peer.id, token: peer.token, room: { code: room.code, name: room.name }, peers: existing });
    }
    if (req.method === 'GET' && pathname === '/api/v1/meetings/stream') {
      const room = getMeetingRoom(parsedUrl.searchParams.get('code') || '');
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const peer = meetingAuthPeer(room, parsedUrl.searchParams.get('peer_id') || '', parsedUrl.searchParams.get('token') || '');
      if (!peer) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token. Rejoin the meeting.' });
      // (Re)connected within the grace window: cancel any pending removal.
      if (peer.graceTimer) { clearTimeout(peer.graceTimer); peer.graceTimer = null; }
      if (peer.heartbeat) { clearInterval(peer.heartbeat); peer.heartbeat = null; }
      if (peer.res) { try { peer.res.end(); } catch { /* replaced below */ } }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      peer.res = res;
      apiSse(res, 'ready', {
        service: 'keryx',
        api: 'v1',
        room: { code: room.code, name: room.name },
        you: peer.id,
        peers: meetingPeersList(room).filter((p) => p.peer_id !== peer.id)
      });
      peer.heartbeat = setInterval(() => {
        try {
          res.write(': heartbeat\n\n');
        } catch { /* closed below */ }
      }, 25000);
      req.on('close', () => {
        if (peer.res !== res) return; // a newer stream already replaced this one
        peer.res = null;
        if (peer.heartbeat) { clearInterval(peer.heartbeat); peer.heartbeat = null; }
        // A dropped stream is not instantly a leave — the participant's
        // browser may reconnect (EventSource retries automatically). Give
        // it a grace window; only then is the peer removed and the room
        // told. An explicit /leave never waits.
        peer.graceTimer = setTimeout(() => removeMeetingPeer(room, peer), MEETING_STREAM_GRACE_MS);
      });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/signal') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const sender = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
      if (!sender) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token. Rejoin the meeting.' });
      const target = room.peers.get(String(body.to || ''));
      if (!target) return apiJson(res, 404, { error: 'peer_not_found', message: 'That participant is no longer in the meeting.' });
      if (!sendToPeer(target, 'signal', { from: sender.id, data: body.data ?? null })) {
        return apiJson(res, 409, { error: 'peer_not_connected', message: 'That participant is reconnecting — try again in a moment.' });
      }
      return apiJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/leave') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      const peer = meetingAuthPeer(room, String(body.peer_id || ''), String(body.token || ''));
      if (!peer) return apiJson(res, 401, { error: 'unauthorized', message: 'Unknown meeting participant or token.' });
      removeMeetingPeer(room, peer);
      return apiJson(res, 200, { ok: true });
    }
    if (req.method === 'GET' && pathname === '/api/v1/meetings/participants') {
      const room = getMeetingRoom(parsedUrl.searchParams.get('code') || '');
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has ended.' });
      const hostOk = parsedUrl.searchParams.get('host_token') === room.hostToken;
      const peer = meetingAuthPeer(room, parsedUrl.searchParams.get('peer_id') || '', parsedUrl.searchParams.get('token') || '');
      if (!hostOk && !peer) return apiJson(res, 401, { error: 'unauthorized', message: 'A host or participant token is required.' });
      return apiJson(res, 200, {
        room: { code: room.code, name: room.name, created_at: new Date(room.createdAt).toISOString() },
        participants: meetingPeersList(room)
      });
    }
    if (req.method === 'POST' && pathname === '/api/v1/meetings/end') {
      const body = await apiReadBody(req).catch(() => ({}));
      const room = getMeetingRoom(String(body.code || ''));
      if (!room) return apiJson(res, 404, { error: 'meeting_not_found', message: 'This meeting has already ended.' });
      if (String(body.host_token || '') !== room.hostToken) return apiJson(res, 401, { error: 'unauthorized', message: 'Only the host can end the meeting.' });
      for (const peer of room.peers.values()) sendToPeer(peer, 'meeting-ended', { code: room.code });
      notifyMeetingConsoles('meeting.ended', { code: room.code });
      closeMeetingRoom(room);
      return apiJson(res, 200, { ok: true });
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

  // Phone Companion pairing page: /pair/<CODE> serves the phone web app
  // with the pairing code baked in (the phone arrives here by scanning
  // the QR code the console displays).
  const pairMatch = pathname.match(/^\/pair\/([A-Za-z0-9]{4,10})$/);
  if (pairMatch && req.method === 'GET') {
    fs.readFile(path.join(__dirname, 'web', 'phone.html'), 'utf8', (err, html) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Phone Companion page is not available in this installation.');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html.replaceAll('__PAIR_CODE__', pairMatch[1].toUpperCase()));
    });
    return;
  }

  // Meetings participant page: /meeting/<CODE> serves the meeting web app
  // with the room code baked in (participants arrive here by scanning the
  // QR code or opening the link the console displays).
  const meetingMatch = pathname.match(/^\/meeting\/([A-Za-z0-9]{4,10})$/);
  if (meetingMatch && req.method === 'GET') {
    fs.readFile(path.join(__dirname, 'web', 'meeting.html'), 'utf8', (err, html) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Meeting page is not available in this installation.');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html.replaceAll('__MEETING_CODE__', meetingMatch[1].toUpperCase()));
    });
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
