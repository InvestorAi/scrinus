/**
 * NDI loopback proof — runs the PRODUCTION FFI binding
 * (desktop/ndi/libndi.js) and service (desktop/ndi/service.js)
 * against the test-only mock NDI runtime (mock-ndi.c, compiled to
 * a shared library by the runner), proving:
 *
 *   1. The binding loads a runtime by explicit path and initialises.
 *   2. A sender created through the binding is discoverable by name
 *      through the finder (the "church camera" stand-in).
 *   3. A receiver captures the sender's frames with the pixel
 *      content intact (test pattern: quadrant colours + a moving
 *      marker row) — the Studio-input direction.
 *   4. The service layer delivers JPEG-encoded frames to its
 *      consumer with the pattern still recognisable after decode
 *      dimensions are honoured (the encoder is injected; the test
 *      encoder is a lossless pass-through tag so the service's own
 *      plumbing — throttling, alpha normalisation, keying — is what
 *      is under test, not a JPEG codec).
 *   5. The "Scrinus Program" send path: frames pushed into the
 *      service's sender are captured back by an independent
 *      receiver created straight from the binding (the OBS/vMix
 *      stand-in), pixels intact.
 *   6. Without a runtime the binding reports unavailable honestly.
 *
 * Usage: MOCK_NDI_LIB=/path/to/libmockndi.so node ndi-loopback.test.cjs
 * Exits non-zero on the first failed assertion.
 */

const assert = require('node:assert');
const path = require('node:path');

const mockLib = process.env.MOCK_NDI_LIB;
if (!mockLib) {
  console.error('MOCK_NDI_LIB is not set — compile mock-ndi.c first (see run.sh)');
  process.exit(2);
}
process.env.SCRINUS_NDI_LIBPATH = mockLib;

const { loadNdi } = require(path.join(__dirname, '..', 'ndi', 'libndi'));
const { NdiService } = require(path.join(__dirname, '..', 'ndi', 'service'));

const W = 320;
const H = 180;

/** Test pattern: four quadrant colours in BGRA + a marker row whose
 *  red channel encodes the frame number. */
function makePattern(frameNo) {
  const buf = Buffer.alloc(W * 4 * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const off = (y * W + x) * 4;
      let b = 0, g = 0, r = 0;
      if (x < W / 2 && y < H / 2) { r = 255; }            // top-left red
      else if (x >= W / 2 && y < H / 2) { g = 255; }      // top-right green
      else if (x < W / 2) { b = 255; }                    // bottom-left blue
      else { r = 255; g = 255; b = 255; }                 // bottom-right white
      buf[off] = b; buf[off + 1] = g; buf[off + 2] = r; buf[off + 3] = 255;
    }
  }
  // Marker row (y = 0): red channel carries the frame number.
  for (let x = 0; x < W; x++) {
    const off = x * 4;
    buf[off] = 0; buf[off + 1] = 0; buf[off + 2] = frameNo & 0xff; buf[off + 3] = 255;
  }
  return buf;
}

function pixelAt(buf, stride, x, y) {
  const off = y * stride + x * 4;
  return { b: buf[off], g: buf[off + 1], r: buf[off + 2], a: buf[off + 3] };
}

function assertPattern(buf, stride, frameNo, label) {
  assert.deepStrictEqual(pixelAt(buf, stride, 10, 0), { b: 0, g: 0, r: frameNo & 0xff, a: 255 }, `${label}: marker row carries frame ${frameNo}`);
  assert.deepStrictEqual(pixelAt(buf, stride, 40, 40), { b: 0, g: 0, r: 255, a: 255 }, `${label}: top-left red`);
  assert.deepStrictEqual(pixelAt(buf, stride, W - 40, 40), { b: 0, g: 255, r: 0, a: 255 }, `${label}: top-right green`);
  assert.deepStrictEqual(pixelAt(buf, stride, 40, H - 40), { b: 255, g: 0, r: 0, a: 255 }, `${label}: bottom-left blue`);
  assert.deepStrictEqual(pixelAt(buf, stride, W - 40, H - 40), { b: 255, g: 255, r: 255, a: 255 }, `${label}: bottom-right white`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // 6. Honest unavailability without a runtime path.
  const savedPath = process.env.SCRINUS_NDI_LIBPATH;
  process.env.SCRINUS_NDI_LIBPATH = '/nonexistent/libndi.so';
  // candidateLibPaths reads the env at load time; the other standard
  // locations do not exist in the test environment either.
  const missing = loadNdi();
  assert.strictEqual(missing.available, false, 'binding reports unavailable with no runtime');
  process.env.SCRINUS_NDI_LIBPATH = savedPath;
  console.log('PASS  binding is honestly unavailable without a runtime');

  // 1. Load the mock runtime through the production loader.
  const binding = loadNdi();
  assert.strictEqual(binding.available, true, `binding loads the runtime (reason: ${binding.reason})`);
  assert.ok(binding.version && binding.version.includes('mock'), `version reported: ${binding.version}`);
  console.log(`PASS  binding loads runtime: ${binding.libPath} (version ${binding.version})`);

  // 2. A sender ("church camera") becomes discoverable.
  const camera = binding.createSender('Church Camera 1');
  assert.ok(camera, 'sender created');
  camera.sendVideo({ data: makePattern(1), width: W, height: H, stride: W * 4, fpsN: 30, fpsD: 1 });
  let sources = binding.findSources(500);
  assert.ok(sources.some((s) => s.name === 'Church Camera 1'), `finder sees the camera: ${JSON.stringify(sources)}`);
  console.log('PASS  finder discovers the sending source by name');

  // 3. Receiver captures the pattern, pixels intact.
  const receiver = binding.createReceiver(sources.find((s) => s.name === 'Church Camera 1'));
  assert.ok(receiver, 'receiver created');
  let frame = receiver.capture(100);
  assert.strictEqual(frame.kind, 'video', 'capture returns a video frame');
  assert.strictEqual(frame.width, W);
  assert.strictEqual(frame.height, H);
  assertPattern(frame.data, frame.stride, 1, 'direct receiver');
  console.log('PASS  receiver captures the test pattern, pixels intact');

  // A second frame replaces the first (counter discipline).
  camera.sendVideo({ data: makePattern(2), width: W, height: H, stride: W * 4, fpsN: 30, fpsD: 1 });
  frame = receiver.capture(100);
  assert.strictEqual(frame.kind, 'video');
  assertPattern(frame.data, frame.stride, 2, 'direct receiver frame 2');
  receiver.destroy();
  console.log('PASS  receiver follows frame updates');

  // 4. The service delivers frames to its consumer keyed + intact.
  const passthroughEncoder = (bgra) => bgra; // see header: service plumbing under test
  const service = new NdiService({ binding, encodeJpeg: passthroughEncoder });
  assert.deepStrictEqual(service.status(), { available: true, reason: 'ok', version: binding.version });
  assert.ok(service.listSources().some((s) => s.name === 'Church Camera 1'), 'service lists the camera');
  const delivered = [];
  const startedOk = service.startReceiver('ndi_test_input', 'Church Camera 1', (f) => delivered.push(f), (e) => { throw new Error(`receiver error: ${e}`); });
  assert.strictEqual(startedOk, true, 'service receiver starts');
  camera.sendVideo({ data: makePattern(3), width: W, height: H, stride: W * 4, fpsN: 30, fpsD: 1 });
  for (let i = 0; i < 50 && !delivered.length; i++) await sleep(20);
  assert.ok(delivered.length >= 1, 'service delivered a frame');
  assert.strictEqual(delivered[0].key, 'ndi_test_input');
  assert.strictEqual(delivered[0].width, W);
  assertPattern(delivered[0].jpeg, W * 4, 3, 'service-delivered frame');
  service.stopReceiver('ndi_test_input');
  console.log('PASS  service receiver pump delivers keyed frames, pixels intact');

  // 5. Program send: service sender -> independent binding receiver.
  assert.strictEqual(service.setSendEnabled(true), true, 'program send enables');
  service.sendFrame({ data: makePattern(7), width: W, height: H, stride: W * 4 });
  sources = binding.findSources(0);
  const program = sources.find((s) => s.name === 'Scrinus Program');
  assert.ok(program, `finder sees "Scrinus Program": ${JSON.stringify(sources.map((s) => s.name))}`);
  const obs = binding.createReceiver(program);
  assert.ok(obs, 'independent receiver created for the program source');
  const pf = obs.capture(100);
  assert.strictEqual(pf.kind, 'video', 'program frame captured');
  assertPattern(pf.data, pf.stride, 7, 'program send');
  obs.destroy();
  assert.strictEqual(service.setSendEnabled(false), false, 'program send disables');
  console.log('PASS  "Scrinus Program" send is received by an independent receiver, pixels intact');

  camera.destroy();
  service.shutdown();
  console.log('\nALL NDI LOOPBACK CHECKS PASSED');
})().catch((err) => {
  console.error('FAIL ', err && err.message ? err.message : err);
  process.exit(1);
});
