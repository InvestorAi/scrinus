/**
 * SCRINUS Desktop — NDI runtime binding (main process).
 *
 * Loads the official NDI runtime library (libndi / Processing.NDI.Lib)
 * through koffi (an FFI with prebuilt binaries — no native build step,
 * no NAN module to compile per Electron version) and exposes the small
 * slice of the NDI C API Scrinus uses: find, receive, send.
 *
 * LICENSING: NDI® is a registered trademark of Vizrt NDI AB. The NDI
 * runtime is NOT bundled with Scrinus — like every NDI product, the
 * end user's computer provides it (the free NDI Runtime installer, or
 * any NDI Tools / SDK install, puts it in the standard locations
 * searched below). This file contains only FFI declarations written
 * against the public NDI API; no NDI code or binary is included.
 *
 * Everything here fails soft: when the runtime is absent or refuses
 * to initialise, loadNdi() returns { available: false, reason } and
 * the app runs exactly as before — the Studio's NDI card explains
 * the runtime instead of offering dead controls.
 */

const fs = require('fs');
const path = require('path');

const FOURCC_BGRA = 0x41524742; // 'BGRA'
const FOURCC_BGRX = 0x58524742; // 'BGRX'
const FRAME_TYPE_NONE = 0;
const FRAME_TYPE_VIDEO = 1;
const FRAME_TYPE_ERROR = 4;
const RECV_COLOR_FORMAT_BGRX_BGRA = 0;
const RECV_BANDWIDTH_HIGHEST = 100;
const FRAME_FORMAT_PROGRESSIVE = 1;
const SEND_TIMECODE_SYNTHESIZE = 9223372036854775807n; // INT64_MAX per the SDK

/** Candidate runtime locations, in search order. An explicit
 *  SCRINUS_NDI_LIBPATH (support/testing) wins over everything. */
function candidateLibPaths() {
  const out = [];
  if (process.env.SCRINUS_NDI_LIBPATH) out.push(process.env.SCRINUS_NDI_LIBPATH);
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    for (const base of [pf, pf86]) {
      out.push(path.join(base, 'NDI', 'NDI 6 Runtime', 'v6', 'Processing.NDI.Lib.x64.dll'));
      out.push(path.join(base, 'NDI', 'NDI 5 Runtime', 'v5', 'Processing.NDI.Lib.x64.dll'));
      out.push(path.join(base, 'NDI', 'NDI 6 Tools', 'Processing.NDI.Lib.x64.dll'));
    }
    out.push('Processing.NDI.Lib.x64.dll'); // PATH lookup
  } else if (process.platform === 'darwin') {
    out.push('/Library/NDI SDK for Apple/lib/macOS/libndi.dylib');
    out.push('/usr/local/lib/libndi.dylib');
    out.push('libndi.dylib');
  } else {
    out.push('/usr/lib/libndi.so.6');
    out.push('/usr/lib/x86_64-linux-gnu/libndi.so.6');
    out.push('/usr/local/lib/libndi.so.6');
    out.push('/usr/lib/libndi.so');
    out.push('libndi.so.6');
    out.push('libndi.so');
  }
  return out;
}

function declareApi(koffi, lib) {
  koffi.struct('NDIlib_source_t', {
    p_ndi_name: 'const char *',
    p_url_address: 'const char *'
  });
  koffi.struct('NDIlib_find_create_t', {
    show_local_sources: 'bool',
    p_groups: 'const char *',
    p_extra_ips: 'const char *'
  });
  koffi.struct('NDIlib_recv_create_v3_t', {
    source_to_connect_to: 'NDIlib_source_t',
    color_format: 'int',
    recv_bandwidth: 'int',
    allow_video_fields: 'bool',
    p_ndi_recv_name: 'const char *'
  });
  koffi.struct('NDIlib_send_create_t', {
    p_ndi_name: 'const char *',
    p_groups: 'const char *',
    clock_video: 'bool',
    clock_audio: 'bool'
  });
  koffi.struct('NDIlib_video_frame_v2_t', {
    xres: 'int',
    yres: 'int',
    FourCC: 'uint32_t',
    frame_rate_N: 'int',
    frame_rate_D: 'int',
    picture_aspect_ratio: 'float',
    frame_format_type: 'int',
    timecode: 'int64_t',
    p_data: 'uint8_t *',
    line_stride_in_bytes: 'int',
    p_metadata: 'const char *',
    timestamp: 'int64_t'
  });
  return {
    initialize: lib.func('bool NDIlib_initialize()'),
    destroy: lib.func('void NDIlib_destroy()'),
    version: lib.func('const char *NDIlib_version()'),
    findCreate: lib.func('void *NDIlib_find_create_v2(const NDIlib_find_create_t *p_create_settings)'),
    findDestroy: lib.func('void NDIlib_find_destroy(void *p_instance)'),
    findWait: lib.func('bool NDIlib_find_wait_for_sources(void *p_instance, uint32_t timeout_in_ms)'),
    findGetSources: lib.func('const NDIlib_source_t *NDIlib_find_get_current_sources(void *p_instance, uint32_t *p_no_sources)'),
    recvCreate: lib.func('void *NDIlib_recv_create_v3(const NDIlib_recv_create_v3_t *p_create_settings)'),
    recvDestroy: lib.func('void NDIlib_recv_destroy(void *p_instance)'),
    recvCapture: lib.func('int NDIlib_recv_capture_v3(void *p_instance, NDIlib_video_frame_v2_t *p_video_data, void *p_audio_data, void *p_metadata_data, uint32_t timeout_in_ms)'),
    recvFreeVideo: lib.func('void NDIlib_recv_free_video_v2(void *p_instance, const NDIlib_video_frame_v2_t *p_video_data)'),
    sendCreate: lib.func('void *NDIlib_send_create(const NDIlib_send_create_t *p_create_settings)'),
    sendDestroy: lib.func('void NDIlib_send_destroy(void *p_instance)'),
    sendVideo: lib.func('void NDIlib_send_send_video_v2(void *p_instance, const NDIlib_video_frame_v2_t *p_video_data)')
  };
}

/**
 * Load and initialise the NDI runtime. Returns a binding object:
 * {
 *   available, reason, libPath, version,
 *   findSources(waitMs) -> [{ name, url }],
 *   createReceiver(source) -> receiver | null,
 *   createSender(name) -> sender | null,
 *   shutdown()
 * }
 * receiver.capture(timeoutMs) -> { kind: 'video', width, height,
 *   stride, fourCC, data: Buffer } | { kind: 'none' | 'error' |
 *   'status' | 'audio' | 'metadata' }
 * sender.sendVideo({ data, width, height, stride, fpsN, fpsD })
 */
function loadNdi() {
  let koffi;
  try {
    koffi = require('koffi');
  } catch (e) {
    return { available: false, reason: 'ffi-missing', version: null };
  }

  let lib = null;
  let libPath = null;
  for (const candidate of candidateLibPaths()) {
    try {
      // Bare names (no separator) go through the OS loader search;
      // explicit paths must exist first to keep the errors honest.
      if (candidate.includes(path.sep) && !fs.existsSync(candidate)) continue;
      lib = koffi.load(candidate);
      libPath = candidate;
      break;
    } catch (e) {
      /* try the next candidate */
    }
  }
  if (!lib) return { available: false, reason: 'runtime-missing', version: null };

  let api;
  try {
    api = declareApi(koffi, lib);
    if (!api.initialize()) {
      return { available: false, reason: 'init-failed', version: null, libPath };
    }
  } catch (e) {
    return { available: false, reason: 'init-failed', version: null, libPath };
  }

  let version = null;
  try { version = api.version(); } catch (e) { /* version is a nicety */ }

  let findInstance = null;
  let destroyed = false;

  function ensureFind() {
    if (!findInstance) {
      findInstance = api.findCreate({ show_local_sources: true, p_groups: null, p_extra_ips: null });
    }
    return findInstance;
  }

  return {
    available: true,
    reason: 'ok',
    libPath,
    version: typeof version === 'string' ? version : null,

    findSources(waitMs = 0) {
      const inst = ensureFind();
      if (!inst) return [];
      try {
        if (waitMs > 0) api.findWait(inst, waitMs);
        const countPtr = koffi.alloc('uint32_t', 1);
        const arrPtr = api.findGetSources(inst, countPtr);
        const count = koffi.decode(countPtr, 'uint32_t');
        if (!arrPtr || !count) return [];
        const decoded = koffi.decode(arrPtr, 'NDIlib_source_t', count);
        const list = Array.isArray(decoded) ? decoded : [decoded];
        return list
          .filter((s) => s && s.p_ndi_name)
          .map((s) => ({ name: String(s.p_ndi_name), url: s.p_url_address ? String(s.p_url_address) : '' }));
      } catch (e) {
        return [];
      }
    },

    createReceiver(source) {
      if (!source || !source.name) return null;
      let inst = null;
      try {
        inst = api.recvCreate({
          source_to_connect_to: { p_ndi_name: source.name, p_url_address: source.url || null },
          color_format: RECV_COLOR_FORMAT_BGRX_BGRA,
          recv_bandwidth: RECV_BANDWIDTH_HIGHEST,
          allow_video_fields: false,
          p_ndi_recv_name: 'Scrinus'
        });
      } catch (e) {
        return null;
      }
      if (!inst) return null;
      let gone = false;
      return {
        capture(timeoutMs = 30) {
          if (gone) return { kind: 'error' };
          const framePtr = koffi.alloc('NDIlib_video_frame_v2_t', 1);
          let type;
          try {
            type = api.recvCapture(inst, framePtr, null, null, timeoutMs);
          } catch (e) {
            return { kind: 'error' };
          }
          if (type === FRAME_TYPE_NONE) return { kind: 'none' };
          if (type === FRAME_TYPE_ERROR) return { kind: 'error' };
          if (type !== FRAME_TYPE_VIDEO) return { kind: type === 2 ? 'audio' : type === 3 ? 'metadata' : 'status' };
          try {
            const frame = koffi.decode(framePtr, 'NDIlib_video_frame_v2_t');
            const width = frame.xres | 0;
            const height = frame.yres | 0;
            const stride = frame.line_stride_in_bytes | 0;
            if (!width || !height || !frame.p_data) return { kind: 'error' };
            const bytes = stride > 0 ? stride * height : width * 4 * height;
            const raw = koffi.decode(frame.p_data, 'uint8_t', bytes);
            const data = Buffer.from(raw);
            return { kind: 'video', width, height, stride: stride || width * 4, fourCC: frame.FourCC >>> 0, data };
          } catch (e) {
            return { kind: 'error' };
          } finally {
            try { api.recvFreeVideo(inst, framePtr); } catch (e) { /* frame already freed */ }
          }
        },
        destroy() {
          if (gone) return;
          gone = true;
          try { api.recvDestroy(inst); } catch (e) { /* already gone */ }
        }
      };
    },

    createSender(name) {
      let inst = null;
      try {
        inst = api.sendCreate({
          p_ndi_name: String(name || 'Scrinus Program'),
          p_groups: null,
          clock_video: false, // the renderer pump paces the frames
          clock_audio: false
        });
      } catch (e) {
        return null;
      }
      if (!inst) return null;
      let gone = false;
      return {
        sendVideo({ data, width, height, stride, fpsN = 30, fpsD = 1 }) {
          if (gone || !data || !width || !height) return false;
          try {
            api.sendVideo(inst, {
              xres: width,
              yres: height,
              FourCC: FOURCC_BGRA,
              frame_rate_N: fpsN,
              frame_rate_D: fpsD,
              picture_aspect_ratio: width / height,
              frame_format_type: FRAME_FORMAT_PROGRESSIVE,
              timecode: SEND_TIMECODE_SYNTHESIZE,
              p_data: data,
              line_stride_in_bytes: stride || width * 4,
              p_metadata: null,
              timestamp: 0n
            });
            return true;
          } catch (e) {
            return false;
          }
        },
        destroy() {
          if (gone) return;
          gone = true;
          try { api.sendDestroy(inst); } catch (e) { /* already gone */ }
        }
      };
    },

    shutdown() {
      if (destroyed) return;
      destroyed = true;
      try { if (findInstance) api.findDestroy(findInstance); } catch (e) { /* gone */ }
      findInstance = null;
      try { api.destroy(); } catch (e) { /* gone */ }
    }
  };
}

module.exports = { loadNdi, candidateLibPaths, FOURCC_BGRA, FOURCC_BGRX };
