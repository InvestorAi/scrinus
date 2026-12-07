/**
 * Driver for the Full Program recording proof (see README.md).
 * Launches headless Chromium against the harness page, waits for
 * the in-page run to finish, then frame-samples the SAVED
 * recording file with ffmpeg and prints one JSON verdict.
 *
 * Env: SCRINUS_CHROME (Chromium binary), FFMPEG (ffmpeg binary,
 * default "ffmpeg" from PATH). Start server.mjs first.
 */
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 9333;
const URL = 'http://127.0.0.1:8940/harness.html';
const CHROME = process.env.SCRINUS_CHROME || 'google-chrome';
const FF = process.env.FFMPEG || 'ffmpeg';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new',
  '--no-sandbox',
  '--use-angle=swiftshader',
  '--enable-precise-memory-info',
  '--autoplay-policy=no-user-gesture-required',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${path.join(os.tmpdir(), 'scrinus-record-proof-profile')}`,
  'about:blank'
], { stdio: 'ignore' });

async function getWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      const j = await res.json();
      if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl;
    } catch (e) { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('chrome devtools did not come up');
}

const wsUrl = await getWsUrl();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let nextId = 1;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  }
};
function send(method, params = {}, sessionId) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}

try {
  const { targetId } = await send('Target.createTarget', { url: URL });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Runtime.enable', {}, sessionId);
  await send('Page.setDownloadBehavior', { behavior: 'deny' }, sessionId).catch(() => {});

  let result = null;
  for (let i = 0; i < 240; i++) {
    const r = await send('Runtime.evaluate', { expression: 'window.__result ? JSON.stringify(window.__result) : null', returnByValue: true }, sessionId);
    const val = r && r.result && r.result.value;
    if (val) { result = JSON.parse(val); break; }
    await sleep(500);
  }
  if (!result) {
    console.log(JSON.stringify({ ok: false, error: 'harness timed out' }, null, 2));
    process.exitCode = 1;
  } else {
    const frameStats = (t) => {
      const raw = execFileSync(FF, ['-v', 'error', '-ss', String(t), '-i', path.join(HERE, 'recording.webm'), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 * 1024 * 1024 });
      let magenta = 0, white = 0, amber = 0;
      for (let i = 0; i + 2 < raw.length; i += 12) {
        const r = raw[i], g = raw[i + 1], b = raw[i + 2];
        if (r > 200 && g < 110 && b > 200) magenta++;
        if (r > 235 && g > 235 && b > 235) white++;
        if (r > 200 && g > 130 && g < 215 && b < 110) amber++;
      }
      return { magenta, white, amber, bytes: raw.length };
    };
    try {
      result.slideFrame = frameStats(1.0);
      result.cameraFrame = frameStats(3.8);
      result.slideOk = result.slideFrame.white > 120 && result.slideFrame.magenta < 200;
      result.cameraOk = result.cameraFrame.magenta > 30000;
      result.tickerOk = result.cameraFrame.amber > 60;
    } catch (e) {
      result.frameError = String((e && e.message) || e);
      result.slideOk = result.cameraOk = result.tickerOk = false;
    }
    // --- Audio analysis (2026-12-07): stream presence via ffprobe,
    // tone presence via volumedetect on the extracted audio. The
    // 440 Hz tone went in at a healthy level, so a real recording
    // of it reads far above the digital-silence floor. ---
    const probeAudio = (name) => {
      const file = path.join(HERE, name);
      const out = { hasAudio: false, mean: null, max: null };
      try {
        const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file], { encoding: 'utf8' });
        out.hasAudio = streams.split('\n').some((l) => l.trim() === 'audio');
        if (out.hasAudio) {
          const vd = spawnSync(FF, ['-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
          const text = `${vd.stdout || ''}\n${vd.stderr || ''}`;
          const meanM = text.match(/mean_volume:\s*(-?[\d.]+) dB/);
          const maxM = text.match(/max_volume:\s*(-?[\d.]+) dB/);
          out.mean = meanM ? Number(meanM[1]) : null;
          out.max = maxM ? Number(maxM[1]) : null;
        }
      } catch (e) {
        out.error = String((e && e.message) || e);
      }
      return out;
    };
    const toneOk = (p) => p.hasAudio && p.mean !== null && p.mean > -50 && p.max !== null && p.max > -20;
    try {
      result.audioProbe = probeAudio('recording-audio.webm');
      result.audioFileOk = toneOk(result.audioProbe);
      result.part1Probe = probeAudio('recording-part01.webm');
      result.part2Probe = probeAudio('recording-part02.webm');
      result.partsAudioOk = toneOk(result.part1Probe) && toneOk(result.part2Probe);
      result.systemProbe = probeAudio('recording-system.webm');
      result.systemAudioOk = toneOk(result.systemProbe);
      result.noAudioProbe = probeAudio('recording-noaudio.webm');
      result.noAudioFileOk = result.noAudioProbe.hasAudio === false;
      result.videoOnlyProbe = probeAudio('recording.webm');
      result.videoOnlyOk = result.videoOnlyProbe.hasAudio === false;
    } catch (e) {
      result.audioError = String((e && e.message) || e);
      result.audioFileOk = result.partsAudioOk = result.systemAudioOk = result.noAudioFileOk = result.videoOnlyOk = false;
    }
    // --- Sound cleanup analysis (2026-12-07): band levels on the
    // speech+rumble fixture, cleanup ON vs OFF, and the hiss
    // floor ON vs OFF. The rumble band (under 70 Hz) must fall
    // far more than the voice band (440 Hz) — that difference is
    // the filter working, not just everything getting quieter —
    // and the gated hiss floor must sit clearly under the plain
    // one. ---
    const bandMean = (file, af) => {
      try {
        const vd = spawnSync(FF, ['-i', file, '-af', `${af},volumedetect`, '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
        const text = `${vd.stdout || ''}\n${vd.stderr || ''}`;
        const m = text.match(/mean_volume:\s*(-inf|-?[\d.]+) dB/);
        if (!m) return null;
        return m[1] === '-inf' ? -120 : Number(m[1]);
      } catch (e) {
        return null;
      }
    };
    try {
      const onF = path.join(HERE, 'recording-cleanup-on.webm');
      const offF = path.join(HERE, 'recording-cleanup-off.webm');
      result.cleanup = {
        rumbleOn: bandMean(onF, 'lowpass=f=70'),
        rumbleOff: bandMean(offF, 'lowpass=f=70'),
        toneOn: bandMean(onF, 'bandpass=f=440:width_type=h:w=120'),
        toneOff: bandMean(offF, 'bandpass=f=440:width_type=h:w=120'),
        hissOn: bandMean(path.join(HERE, 'recording-hiss-on.webm'), 'anull'),
        hissOff: bandMean(path.join(HERE, 'recording-hiss-off.webm'), 'anull')
      };
      const c = result.cleanup;
      const drop = (off, on) => (off !== null && on !== null) ? +(off - on).toFixed(1) : null;
      result.cleanupRumbleDrop = drop(c.rumbleOff, c.rumbleOn);
      result.cleanupToneDrop = drop(c.toneOff, c.toneOn);
      result.cleanupHissDrop = drop(c.hissOff, c.hissOn);
      result.cleanupOk = result.cleanupRumbleDrop !== null && result.cleanupRumbleDrop >= 11 &&
        (result.cleanupRumbleDrop - result.cleanupToneDrop) >= 6 && c.toneOn !== null && c.toneOn > -35;
      result.hissOk = result.cleanupHissDrop !== null && result.cleanupHissDrop >= 8;
    } catch (e) {
      result.cleanupError = String((e && e.message) || e);
      result.cleanupOk = result.hissOk = false;
    }
    result.ok = !!(result.pageOk && result.slideOk && result.cameraOk && result.tickerOk &&
      result.audioFileOk && result.partsAudioOk && result.systemAudioOk && result.noAudioFileOk && result.videoOnlyOk &&
      result.cleanupOk && result.hissOk);
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.ok ? 0 : 1;
  }
} finally {
  try { ws.close(); } catch (e) {}
  chrome.kill('SIGKILL');
}
