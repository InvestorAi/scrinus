/**
 * SCRINUS Multi-Output Display Engine View
 * Independent routing for Main Auditorium, Stage Confidence Monitor, Lobby, and Livestream.
 */

import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { liveStore } from '../../stores/liveStore.js';
import { eventBus } from '../../core/eventBus.js';
import { esc } from '../../core/html.js';
import { VERSE_STAGE_CSS, verseStageHTML, resolveVerseTheme } from '../bible/verseStage.js';
import { PlanService } from '../../core/plans.js';
import { ProgramVideoBridge } from '../../core/programVideoBridge.js';

/**
 * Verse-stage renderer shared by the output documents (as JS source
 * interpolated into their inline scripts): rebuilds the designed
 * verse stage into `host` from a LIVE_STATE payload, mirroring
 * verseStageHTML in the app. DOM API + textContent only.
 */
const VERSE_STAGE_RENDER_JS = `
          function verseLenClass(text) {
            var len = (text || '').length;
            if (len <= 90) return 'vs-len-s';
            if (len <= 190) return 'vs-len-m';
            return 'vs-len-l';
          }
          function renderVerseStageInto(host, s) {
            if (!host) return;
            host.innerHTML = '';
            var cl = (s && s.currentLive) || {};
            if (cl.type !== 'scripture') return;
            var t = cl.verseTheme || {};
            var stage = document.createElement('div');
            stage.className = 'verse-stage ' + verseLenClass(cl.text || '');
            stage.setAttribute('data-layout', cl.verseLayout === 'lower-third' ? 'lower-third' : 'hero');
            stage.setAttribute('data-refpos', cl.verseRefPos === 'bottom' ? 'bottom' : 'top');
            stage.style.background = t.bg || 'radial-gradient(120% 120% at 50% 0%, #14386b 0%, #0a1f3d 48%, #050b1a 100%)';
            stage.style.setProperty('--vs-ink', t.ink || '#f7f4ea');
            stage.style.setProperty('--vs-accent', t.accent || '#d9a441');
            stage.style.setProperty('--vs-soft', t.soft || 'rgba(247, 244, 234, 0.68)');
            var ref = cl.title || '';
            var ver = cl.version || '';
            var m = ref.match(/^(.*?)\\s*\\(([A-Za-z]{2,5})\\)\\s*$/);
            if (m) { ref = m[1].trim(); if (!ver) ver = m[2].toUpperCase(); }
            var inner = document.createElement('div');
            inner.className = 'verse-stage-inner';
            var refRow = document.createElement('div');
            refRow.className = 'verse-stage-ref';
            var rule1 = document.createElement('span'); rule1.className = 'verse-stage-rule';
            var refText = document.createElement('span'); refText.className = 'verse-stage-ref-text'; refText.textContent = ref;
            var rule2 = document.createElement('span'); rule2.className = 'verse-stage-rule';
            refRow.appendChild(rule1); refRow.appendChild(refText); refRow.appendChild(rule2);
            var p = document.createElement('p');
            p.className = 'verse-stage-text';
            p.textContent = cl.text || '';
            inner.appendChild(refRow);
            inner.appendChild(p);
            var labels = { WEB: 'World English Bible', KJV: 'King James Version' };
            var verLabel = labels[ver] || ver;
            if (verLabel) {
              var v = document.createElement('div');
              v.className = 'verse-stage-version';
              v.textContent = verLabel;
              inner.appendChild(v);
            }
            stage.appendChild(inner);
            host.appendChild(stage);
          }
`;

/**
 * Program-video receiver shared by the output documents (JS source).
 * When a camera or media input holds Program, the main window's
 * ProgramVideoBridge announces a PROGRAM_SOURCE over the display bus
 * and pumps the live picture here: ImageBitmap frames for local
 * sources, a direct element feed for phone/remote sources. Slides
 * never use this layer. The host document arbitrates its other
 * layers through window.__pvBlackout / window.__pvOnApply and by
 * calling pvApply() after LIVE_STATE updates. Inert in a document
 * with no opener and no surface flag, so a stray copy of this
 * document can never be hijacked by the live video path. The ONE
 * deliberate exception is the Program recorder's Full Program
 * capture surface (2026-12-07): the recorder builds its surface
 * with PV_SURFACE set and registers the surface window with the
 * bridge itself, so the surface receives exactly the frames the
 * bridge pumps — the recording then holds the camera picture the
 * congregation sees, not just the slide layer.
 */
/**
 * Composition + logo-placement renderer shared by the output
 * documents (JS source, interpolated into their inline scripts).
 * Mirrors the app-side geometry in core/cardTransform.js and
 * core/churchLogo.js — the documents are standalone and cannot
 * import those modules. Renders the layout zones + the overlay on
 * live from the LIVE_STATE composition payload, and positions the
 * logo bug from the payload's churchLogo settings.
 */
const OUTPUT_COMPOSITION_JS = `
          function compNormT(t) {
            t = t || {};
            function cl(v, lo, hi, d) { v = Number(v); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; }
            return {
              zoom: cl(t.zoom, 30, 200, 100),
              pad: cl(t.pad, 0, 40, 0),
              pos: ['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'free'].indexOf(t.pos) >= 0 ? t.pos : 'center',
              x: cl(t.x, 0, 100, 50),
              y: cl(t.y, 0, 100, 50)
            };
          }
          function compIsDefaultT(t) { var n = compNormT(t); return n.zoom === 100 && n.pad === 0 && n.pos === 'center'; }
          function compState(s) {
            var c = s && s.composition;
            if (!c || !c.zones) return null;
            return c;
          }
          function compositionIsActive(s) {
            var c = compState(s);
            if (!c) return false;
            if (c.layout && c.layout !== 'single') return true;
            if (c.overlay) return true;
            var z0 = c.zones && c.zones[0];
            return !!(z0 && !compIsDefaultT(z0.transform));
          }
          function zoneInnerCssText(t) {
            var n = compNormT(t);
            if (n.zoom === 100 && n.pad === 0) return '';
            return 'position:absolute; inset:' + n.pad + '%; transform:scale(' + (n.zoom / 100) + '); transform-origin:center center;';
          }
          function overlayBoxCssText(t) {
            var n = compNormT(t);
            var w = Math.min(95, 40 * n.zoom / 100);
            var base = 'position:absolute; width:' + w + '%;';
            if (n.pos === 'free') return base + ' left:' + n.x + '%; top:' + n.y + '%; transform:translate(-50%,-50%);';
            if (n.pos === 'top-left') return base + ' left:' + n.pad + '%; top:' + n.pad + '%;';
            if (n.pos === 'top-right') return base + ' right:' + n.pad + '%; top:' + n.pad + '%;';
            if (n.pos === 'bottom-left') return base + ' left:' + n.pad + '%; bottom:' + n.pad + '%;';
            if (n.pos === 'bottom-right') return base + ' right:' + n.pad + '%; bottom:' + n.pad + '%;';
            return base + ' left:50%; top:50%; transform:translate(-50%,-50%);';
          }
          // Position a logo bug element from the payload settings
          // (corner presets inset by pad %, or a free centre point),
          // width-driven with a height cap fitted from the artwork's
          // own aspect — proportional scale only, never stretched.
          // dropPx shifts a top-right bug down (the stage Clock card
          // shares that corner while it is staged).
          function applyLogoPlacement(el, settings, dropPx) {
            if (!el || !settings) return;
            var size = Math.min(250, Math.max(40, Number(settings.size) || 100));
            var pad = Math.min(15, Math.max(0, Number(settings.pad == null ? 2.5 : settings.pad)));
            var pos = settings.pos || 'top-right';
            var widthPct = Math.min(60, 17 * size / 100);
            el.style.width = widthPct + '%';
            el.style.height = 'auto';
            el.style.maxWidth = 'none';
            el.style.maxHeight = 'none';
            el.style.left = 'auto'; el.style.right = 'auto'; el.style.top = 'auto'; el.style.bottom = 'auto';
            el.style.transform = 'none';
            if (el.complete && el.naturalWidth > 0 && el.naturalHeight > 0) {
              var vw = window.innerWidth || 1280;
              var vh = window.innerHeight || 720;
              var hPx = (vw * widthPct / 100) * (el.naturalHeight / el.naturalWidth);
              var capPx = vh * 0.16 * size / 100;
              if (hPx > capPx) { el.style.height = capPx + 'px'; el.style.width = 'auto'; }
            }
            if (pos === 'free') {
              el.style.left = (Number(settings.x) || 50) + '%';
              el.style.top = (Number(settings.y) || 50) + '%';
              el.style.transform = 'translate(-50%,-50%)';
            } else if (pos === 'top-left') {
              el.style.left = pad + '%'; el.style.top = pad + '%';
            } else if (pos === 'bottom-left') {
              el.style.left = pad + '%'; el.style.bottom = pad + '%';
            } else if (pos === 'bottom-right') {
              el.style.right = pad + '%'; el.style.bottom = pad + '%';
            } else {
              el.style.right = pad + '%';
              el.style.top = dropPx ? dropPx + 'px' : pad + '%';
            }
          }
          function zoneContentEl(item, framesActive) {
            var wrap = document.createElement('div');
            wrap.style.cssText = 'position:absolute; inset:0; overflow:hidden;';
            if (!item) return wrap;
            var slide = item.slide;
            if (slide && slide.type === 'scripture') {
              var vh = document.createElement('div');
              vh.style.cssText = 'position:absolute; inset:0;';
              wrap.appendChild(vh);
              renderVerseStageInto(vh, { currentLive: slide });
              return wrap;
            }
            if (slide) {
              var tb = document.createElement('div');
              tb.className = 'comp-zone-text';
              if (slide.type === 'announcement') {
                var eb = document.createElement('div');
                eb.className = 'comp-zone-eyebrow';
                eb.textContent = 'ANNOUNCEMENT';
                tb.appendChild(eb);
              }
              if (slide.title) { var h = document.createElement('div'); h.className = 'comp-zone-title'; h.textContent = slide.title; tb.appendChild(h); }
              if (slide.text) { var p = document.createElement('div'); p.className = 'comp-zone-body'; p.textContent = slide.text; tb.appendChild(p); }
              wrap.appendChild(tb);
              return wrap;
            }
            var mediaUrl = item.imageUrl || item.videoUrl || item.url || '';
            var isVideo = item.type === 'video' || item.mediaType === 'video' || !!item.videoUrl;
            var isImage = item.type === 'image' || item.mediaType === 'image' || !!item.imageUrl;
            if (item.frameCarried && framesActive) return wrap;
            if (item.type === 'phone-camera' && item.url) {
              var fimg = document.createElement('img');
              fimg.src = item.url;
              fimg.style.cssText = 'width:100%; height:100%; object-fit:cover; display:block;';
              wrap.appendChild(fimg);
              return wrap;
            }
            if (isImage && mediaUrl) {
              var im = document.createElement('img');
              im.src = mediaUrl;
              im.style.cssText = 'width:100%; height:100%; object-fit:cover; display:block;';
              wrap.appendChild(im);
              return wrap;
            }
            if (isVideo && mediaUrl) {
              var vd = document.createElement('video');
              vd.src = mediaUrl;
              vd.autoplay = true; vd.muted = true; vd.loop = true; vd.playsInline = true;
              vd.style.cssText = 'width:100%; height:100%; object-fit:cover; display:block;';
              wrap.appendChild(vd);
              var pr = vd.play(); if (pr && pr.catch) pr.catch(function () {});
              return wrap;
            }
            var ph = document.createElement('div');
            ph.className = 'comp-zone-placeholder';
            ph.textContent = item.title || '';
            wrap.appendChild(ph);
            return wrap;
          }
          // Render the composition (zones grid + overlay) into host.
          // Returns true when the composition is active. Frames from
          // the bridge show through the zones whose items they
          // carry; the document renders the rest itself.
          function renderCompositionInto(host, s, framesActive) {
            if (!host) return false;
            var active = compositionIsActive(s) && !s.isBlackout && !s.isClear && !s.isStageDisplayOff;
            if (!active) { host.style.display = 'none'; host.innerHTML = ''; return false; }
            var c = compState(s);
            var layout = c.layout || 'single';
            var count = { single: 1, twos: 2, threes: 3, more: 4 }[layout] || 1;
            host.style.display = 'block';
            host.innerHTML = '';
            var grid = document.createElement('div');
            grid.className = 'comp-grid layout-' + layout;
            for (var i = 0; i < count; i++) {
              var item = c.zones[i] || null;
              var zone = document.createElement('div');
              zone.className = 'comp-zone';
              zone.style.gridArea = 'z' + i;
              var inner = document.createElement('div');
              inner.className = 'comp-zone-inner';
              var css = item ? zoneInnerCssText(item.transform) : '';
              if (css) inner.style.cssText = css;
              inner.appendChild(zoneContentEl(item, framesActive));
              zone.appendChild(inner);
              grid.appendChild(zone);
            }
            host.appendChild(grid);
            if (c.overlay) {
              var anyZoneFrames = false;
              for (var j = 0; j < count; j++) { if (c.zones[j] && c.zones[j].frameCarried) anyZoneFrames = true; }
              var carried = framesActive && c.overlay.frameCarried && anyZoneFrames;
              if (!carried) {
                var box = document.createElement('div');
                box.className = 'comp-overlay-box';
                box.style.cssText = overlayBoxCssText(c.overlay.transform);
                box.appendChild(zoneContentEl(c.overlay, framesActive));
                host.appendChild(box);
              }
            }
            return true;
          }
`;

const PROGRAM_VIDEO_JS = `
          var pvMode = null;
          function pvIsActive() {
            if (!pvMode) return false;
            if (window.__pvBlackout && window.__pvBlackout()) return false;
            return true;
          }
          function pvApply() {
            var active = pvIsActive();
            var c = document.getElementById('pv-canvas');
            var im = document.getElementById('pv-img');
            var vd = document.getElementById('pv-video');
            if (c) c.style.display = active && pvMode.kind === 'frames' ? 'block' : 'none';
            if (im) im.style.display = active && pvMode.kind === 'url' && pvMode.media === 'img' ? 'block' : 'none';
            if (vd) vd.style.display = active && pvMode.kind === 'url' && pvMode.media === 'video' ? 'block' : 'none';
            if (active && pvMode.kind === 'url') {
              if (pvMode.media === 'img' && im && im.getAttribute('src') !== pvMode.url) im.src = pvMode.url;
              if (pvMode.media === 'video' && vd) {
                if (vd.getAttribute('src') !== pvMode.url) vd.src = pvMode.url;
                if (vd.paused) { var pr = vd.play(); if (pr && pr.catch) pr.catch(function () {}); }
              }
            } else if (vd && !vd.paused) {
              try { vd.pause(); } catch (e) {}
            }
            var f = active && pvMode.filter ? pvMode.filter : '';
            [c, im, vd].forEach(function (el) { if (el) el.style.filter = f; });
            if (window.__pvOnApply) window.__pvOnApply(active);
          }
          if (window.opener || window.PV_SURFACE) {
            var pvBc = new BroadcastChannel('scrinus_display_bus');
            var pvLastFrameAt = 0;
            var pvRequest = function () {
              try { pvBc.postMessage({ type: 'PROGRAM_SOURCE_REQUEST', payload: { role: window.PV_SURFACE || '' } }); } catch (e) {}
            };
            pvBc.onmessage = function (e) {
              if (e.data && e.data.type === 'PROGRAM_SOURCE') {
                var next = e.data.payload || null;
                if (next && next.kind === 'frames' && !(pvMode && pvMode.kind === 'frames')) pvLastFrameAt = Date.now();
                pvMode = next;
                pvApply();
              }
            };
            pvRequest();
            // Orphan recovery (owner live test, 2026-12-08): frames are
            // pumped only to windows the bridge has REGISTERED, and
            // registration happens in the app window that opened this
            // one. If that app window reloads while this output stays
            // open, this document keeps following the bus (content,
            // power, all state updates) but no frames ever arrive — the stage
            // sits on an empty video layer while the operator's toggles
            // all appear to work. So: while a frames source is live and
            // no frame has arrived for a while, re-request the source
            // WITH this surface's role — the bridge answers, and when
            // it holds no live window for the role it asks the app to
            // re-adopt this existing window (never a rewrite, never a
            // new window) and the pump resumes.
            setInterval(function () {
              if (pvMode && pvMode.kind === 'frames' && Date.now() - pvLastFrameAt > 2500) pvRequest();
            }, 1500);
            window.addEventListener('message', function (e) {
              var d = e.data;
              if (!d || d.type !== 'SCRINUS_PROGRAM_FRAME' || !d.bitmap) return;
              pvLastFrameAt = Date.now();
              var c = document.getElementById('pv-canvas');
              if (!c) return;
              var bmp = d.bitmap;
              try {
                if (c.width !== bmp.width || c.height !== bmp.height) { c.width = bmp.width; c.height = bmp.height; }
                c.getContext('2d').drawImage(bmp, 0, 0);
              } catch (err) {}
              try { bmp.close(); } catch (err) {}
            });
          }
`;

/**
 * The audience output document — the ONE composition the congregation
 * sees (verse stage / title / text, ticker, alerts, blackout). Built
 * here once and used by BOTH the real output window (openMainWindow)
 * and the Program recorder's capture surface, so a recording can
 * never drift from what is actually on air. The document syncs itself
 * through the same 'scrinus_display_bus' LIVE_STATE broadcasts the
 * live store posts on every state change.
 */
export function buildOutputDocumentHTML(state, options = {}) {
    // Clear Screen (liveStore.isClear) blanks the content exactly like
    // blackout does — the output documents previously never read
    // isClear at all, so the Clear action (Studio button, keyboard C,
    // command palette, remote) changed nothing on the real screen
    // (owner fault report, 2026-12-08).
    const screenBlank = state.isBlackout || state.isClear;
    const liveText = screenBlank ? '' : state.currentLive.text || state.currentLive.title || '';

    // Scripture renders the shared verse stage (2026-12-06 design
    // pass): the theme snapshot + layout ride the live payload, so the
    // auditorium window shows exactly the design the operator picked
    // in the console — no separate hardcoded output styling.
    const initialStageHTML = state.currentLive.type === 'scripture'
      ? verseStageHTML({
          reference: state.currentLive.title || '',
          text: liveText,
          version: state.currentLive.version || '',
          theme: resolveVerseTheme(state.currentLive.verseTheme),
          layout: state.currentLive.verseLayout || 'hero',
          refPos: state.currentLive.verseRefPos === 'bottom' ? 'bottom' : 'top'
        })
      : '';
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <title>SCRINUS Live Output (Auditorium Projection)</title>
        <style>
          /* FULL-BLEED RULE (owner, 2026-12-08): the output adds
             NOTHING of its own around content — no backdrop wash, no
             border/frame, no padding box. Slides, images and video
             render edge to edge exactly as they are; the empty state
             is plain black. (Scripture's verse stage was already
             fixed inset-0 and keeps its own designed background —
             that background is the content's, not the output's.) */
          body { background:#000; color:#fff; font-family:'Inter', sans-serif; margin:0; height:100vh; display:flex; align-items:center; justify-content:center; padding:0; box-sizing:border-box; text-align:center; overflow:hidden; user-select:none; }
          .slide-box { width:100%; margin:0; transition:opacity 0.25s ease; }
          h1 { font-size:4.2vw; margin:0 0 24px 0; letter-spacing:-0.03em; line-height:1.2; font-weight:800; color:#fff; }
          p { font-size:2.8vw; color:#d2dedc; line-height:1.4; margin:0; font-weight:500; }
          .blackout { opacity:0 !important; }
          /* Scripture mode: the shared verse stage fills the window
             (VERSE_STAGE_CSS injected below); the plain title/text
             elements step aside. */
          #screen-stage { display:none; position:fixed; inset:0; z-index:5; }
          body.scripture-mode #screen-stage { display:block; }
          body.scripture-mode #screen-title, body.scripture-mode #screen-text { display:none; }
          ${VERSE_STAGE_CSS}
          #screen-eyebrow { display:none; font-size:1.1vw; font-weight:800; letter-spacing:0.35em; color:#f5b83d; margin-bottom:18px; }
          /* Announcements (owner, 2026-12-08: "remove that background
             entirely"): the announcement text renders on plain black
             exactly as typed — NO scene background of any kind behind
             it: no gradient, no glow, no backdrop. The eyebrow is a
             text label only and carries no fill. The same holds for
             every non-scripture text content (songs, titles, notices):
             all of it renders through this same bare title/text path.
             The only designed background in this document is the
             scripture verse stage's own (content-level, below). */
          body.announcement-mode #screen-eyebrow { display:block; }
          /* Program video layer: the live Program picture (camera /
             media) pumped from the Studio — beneath the ticker and
             alert overlays, above the slide surface. */
          #pv-canvas, #pv-img, #pv-video { display:none; position:fixed; inset:0; width:100%; height:100%; object-fit:cover; background:#000; z-index:4; }
          /* Church logo bug (◆ Logo switch): the church's own logo
             artwork in the top-right corner, above the slide and
             video layers, below the ticker and alert. Proportional
             scale only — the artwork is never stretched. */
          #logo-overlay { display:none; position:fixed; top:3%; right:2.5%; max-width:17%; max-height:16%; width:auto; height:auto; z-index:15; pointer-events:none; }
          /* Layout composition (zones + overlay on live): rendered
             from the LIVE_STATE composition payload; the grid
             geometry matches the Studio Program monitor exactly. */
          #composition { display:none; position:fixed; inset:0; z-index:6; }
          .comp-grid { position:absolute; inset:0; display:grid; gap:0; }
          .comp-grid.layout-single { grid-template-columns:1fr; grid-template-rows:1fr; grid-template-areas:'z0'; }
          .comp-grid.layout-twos { grid-template-columns:1fr 1fr; grid-template-rows:1fr; grid-template-areas:'z0 z1'; }
          .comp-grid.layout-threes { grid-template-columns:1fr 1fr; grid-template-rows:1fr 1fr; grid-template-areas:'z0 z1' 'z0 z2'; }
          .comp-grid.layout-more { grid-template-columns:1fr 1fr; grid-template-rows:1fr 1fr; grid-template-areas:'z0 z1' 'z2 z3'; }
          .comp-zone { position:relative; overflow:hidden; }
          .comp-zone-inner { position:absolute; inset:0; }
          .comp-zone-text { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:4%; container-type:inline-size; }
          .comp-zone-eyebrow { font-size:4cqw; font-weight:800; letter-spacing:0.35em; color:#f5b83d; margin-bottom:0.6em; }
          .comp-zone-title { font-size:9cqw; font-weight:800; letter-spacing:-0.02em; line-height:1.15; color:#fff; }
          .comp-zone-body { font-size:6.5cqw; font-weight:500; line-height:1.4; color:#d2dedc; white-space:pre-wrap; }
          .comp-zone-placeholder { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; color:#5b6b72; background:#05080a; font-size:14px; font-weight:600; text-align:center; padding:4%; }
          .comp-overlay-box { z-index:8; }
          /* Footer ticker: scrolling crawl fed only by church-entered
             announcements flagged for the ticker (liveStore.activeTicker). */
          #ticker-bar { display:none; position:fixed; left:0; right:0; bottom:0; height:52px; background:#0a0f12; border-top:2px solid #f5b83d; overflow:hidden; z-index:20; }
          #ticker-track { display:inline-flex; white-space:nowrap; height:52px; align-items:center; animation-name:tickerScroll; animation-timing-function:linear; animation-iteration-count:infinite; will-change:transform; }
          .ticker-chunk { font-size:22px; font-weight:600; color:#f3f4f6; padding-right:5em; }
          @keyframes tickerScroll { from { transform:translateX(0); } to { transform:translateX(-50%); } }
          /* Audience alert: sits ABOVE the ticker (higher z-index, offset
             bottom) so it takes visual precedence without stopping it. */
          #alert-overlay { display:none; position:fixed; left:50%; bottom:76px; transform:translateX(-50%); max-width:82%; background:#991b1b; color:#fff; border:2px solid #fca5a5; border-radius:10px; padding:18px 30px; z-index:30; box-shadow:0 12px 40px rgba(0,0,0,0.6); align-items:center; gap:14px; }
          #alert-overlay .alert-badge { background:#fff; color:#991b1b; font-size:13px; font-weight:900; letter-spacing:0.12em; padding:4px 10px; border-radius:9999px; white-space:nowrap; }
          #alert-text { font-size:2vw; font-weight:700; line-height:1.3; }
        </style>
      </head>
      <body class="${state.currentLive.type === 'scripture' ? 'scripture-mode' : ''} ${state.currentLive.type === 'announcement' ? 'announcement-mode' : ''}">
        <div class="slide-box ${screenBlank ? 'blackout' : ''}" id="slide-box">
          <div id="screen-eyebrow">ANNOUNCEMENT</div>
          <h1 id="screen-title">${screenBlank ? '' : esc(state.currentLive.title || '')}</h1>
          <p id="screen-text">${esc(liveText)}</p>
          <div id="screen-stage">${initialStageHTML}</div>
        </div>
        <div id="composition"></div>
        <canvas id="pv-canvas"></canvas>
        <img id="pv-img" alt="" />
        <video id="pv-video" autoplay muted playsinline loop></video>
        <img id="logo-overlay" alt="" />
        <div id="alert-overlay"><span class="alert-badge">PLEASE NOTE</span><span id="alert-text"></span></div>
        <div id="ticker-bar"><div id="ticker-track"></div></div>
        <script>
          // Real-time synchronization bus
          const TICKER_CPS = { slow: 7, normal: 12, fast: 20 };
          let lastState = ${JSON.stringify(state).replace(/<\//g, '<\\/')};
          function renderOverlays(s) {
            if (!s) return;
            const tickerBar = document.getElementById('ticker-bar');
            const track = document.getElementById('ticker-track');
            const t = s.activeTicker;
            if (t && t.text && !s.isBlackout && !s.isClear) {
              tickerBar.style.display = 'block';
              if (track.dataset.text !== t.text || track.dataset.speed !== (t.speed || 'normal')) {
                track.dataset.text = t.text;
                track.dataset.speed = t.speed || 'normal';
                track.innerHTML = '';
                for (let i = 0; i < 2; i++) {
                  const sp = document.createElement('span');
                  sp.className = 'ticker-chunk';
                  sp.textContent = t.text;
                  track.appendChild(sp);
                }
                const cps = TICKER_CPS[t.speed] || TICKER_CPS.normal;
                track.style.animationDuration = Math.max(8, Math.round(t.text.length / cps)) + 's';
                track.style.animationName = 'none';
                void track.offsetWidth;
                track.style.animationName = 'tickerScroll';
              }
            } else {
              tickerBar.style.display = 'none';
            }
            const alertEl = document.getElementById('alert-overlay');
            const a = s.activeAlert;
            if (a && a.text && !s.isBlackout && !s.isClear && (!a.expiresAt || a.expiresAt > Date.now())) {
              alertEl.style.display = 'flex';
              document.getElementById('alert-text').textContent = a.text;
            } else {
              alertEl.style.display = 'none';
            }
            // Church logo bug: shown while the ◆ Logo switch is on
            // and the church has a logo set; hidden under Blackout /
            // Clear like every other Program overlay. The artwork
            // URL rides the LIVE_STATE payload (churchLogoUrl).
            // While a pumped video composition holds Program the
            // frames already carry the bug (the bridge paints it),
            // so this document's own overlay stands down — the logo
            // must never draw twice.
            const logoEl = document.getElementById('logo-overlay');
            if (logoEl) {
              const lgSet = s.churchLogo || null;
              const lg = (lgSet && lgSet.url) || s.churchLogoUrl || '';
              if (lg && logoEl.getAttribute('src') !== lg) logoEl.src = lg;
              const pvFrames = (typeof pvMode !== 'undefined') && pvMode && pvMode.kind === 'frames' && pvIsActive();
              const showLogo = !!(s.isLogo && lg && !s.isBlackout && !s.isClear && !pvFrames);
              logoEl.style.display = showLogo ? 'block' : 'none';
              if (showLogo) applyLogoPlacement(logoEl, lgSet || { pos: 'top-right', size: 100, pad: 2.5 }, 0);
            }
            // Layout composition (zones + overlay on live): while a
            // composition is active it owns the screen — the legacy
            // slide box and verse stage stand down (the pumped
            // frames, when flowing, show through the zones the
            // bridge carries).
            const compHost = document.getElementById('composition');
            if (compHost) {
              const framesActive = (typeof pvMode !== 'undefined') && pvMode && pvMode.kind === 'frames' && pvIsActive();
              const compActive = renderCompositionInto(compHost, s, framesActive);
              const sbox = document.getElementById('slide-box');
              const sstage = document.getElementById('screen-stage');
              if (compActive) {
                if (sbox) sbox.style.visibility = 'hidden';
                if (sstage) sstage.style.display = 'none';
              } else {
                if (sbox && !(typeof pvIsActive === 'function' && pvIsActive())) sbox.style.visibility = '';
                if (sstage) sstage.style.display = '';
              }
            }
          }
          // Verse stage rebuild: the shared renderer (mirrors
          // verseStageHTML in the app) re-renders the identical
          // designed stage from the payload's theme snapshot.
          ${VERSE_STAGE_RENDER_JS}
          ${OUTPUT_COMPOSITION_JS}
          function renderStage(s) { renderVerseStageInto(document.getElementById('screen-stage'), s); }
          window.__pvBlackout = function () { return !!(lastState && (lastState.isBlackout || lastState.isClear)); };
          window.__pvOnApply = function (active) {
            var box = document.getElementById('slide-box');
            if (box) box.style.visibility = active ? 'hidden' : '';
            // The logo overlay's stand-down rule depends on whether
            // the pumped frames hold Program — re-evaluate it here.
            renderOverlays(lastState);
          };
          window.PV_SURFACE = ${options.programSurface ? "'recorder'" : "'main'"};
          ${PROGRAM_VIDEO_JS}
          renderStage(lastState);
          renderOverlays(lastState);
          // Local expiry sweep: a timed alert disappears on time even if a
          // state message is missed (the store also clears + broadcasts it).
          setInterval(() => renderOverlays(lastState), 500);
          const bc = new BroadcastChannel('scrinus_display_bus');
          bc.onmessage = (e) => {
            if (e.data && e.data.type === 'LIVE_STATE') {
              const s = e.data.payload;
              lastState = s;
              const box = document.getElementById('slide-box');
              const titleEl = document.getElementById('screen-title');
              const textEl = document.getElementById('screen-text');
              if (s.isBlackout || s.isClear) {
                box.classList.add('blackout');
              } else {
                box.classList.remove('blackout');
                document.body.classList.toggle('scripture-mode', s.currentLive?.type === 'scripture');
                document.body.classList.toggle('announcement-mode', s.currentLive?.type === 'announcement');
                if (titleEl) titleEl.textContent = s.currentLive?.title || '';
                if (textEl) textEl.textContent = s.currentLive?.text || '';
              }
              renderStage(s);
              renderOverlays(s);
              pvApply();
            }
          };
        </script>
      </body>
      </html>
    `;
}

export class OutputsView {
  static render() {
    return `
      <section class="page outputs-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">MULTI-SCREEN ENGINE</span>
            <h1>Output Routing & Displays</h1>
            <p class="subheading">Route independent content to Auditorium Projectors, Pastor's Confidence Stage Monitor, Lobby Screens, and Livestream.</p>
          </div>
          <div class="heading-actions">
            <button class="secondary-button" id="out-btn-launch-stage">
              <span>🖥</span> Open Stage Display Window ${PlanService.badgeHtml('stage_display')}
            </button>
            <button class="primary-button" id="out-btn-launch-main">
              <span>📽</span> Open Main Screen Window
            </button>
          </div>
        </div>

        <!-- Displays Routing Table Panel -->
        <div class="outputs-grid panel">
          <div class="panel-header">
            <div>
              <span class="eyebrow">PHYSICAL & VIRTUAL OUTPUTS</span>
              <h3>Active Screen Matrix</h3>
            </div>
          </div>

          <div class="screens-table-wrap">
            <table class="scrinus-table">
              <thead>
                <tr>
                  <th>Display Target</th>
                  <th>Hardware Device</th>
                  <th>Resolution</th>
                  <th>Current Routing Assignment</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody id="outputs-table-body">
                <tr data-target="main">
                  <td><strong>Auditorium Main Screen</strong><small>Center LED Wall / Projector</small></td>
                  <td>Display #1 (HDMI / DP)</td>
                  <td>1920x1080 (16:9)</td>
                  <td>
                    <select class="output-route-select" data-screen="main">
                      <option selected>Live Slide / Scripture / Lyrics</option>
                      <option>Black Screen</option>
                      <option>Church Logo Loop</option>
                    </select>
                  </td>
                  <td><span class="status-pill online">Online</span></td>
                  <td><button class="secondary-button small btn-test-screen" data-target="main">Identify</button></td>
                </tr>
                <tr data-target="stage">
                  <td><strong>Stage Display (Confidence)</strong><small>Downstage Presenter Monitor</small></td>
                  <td>Display #2 (HDMI / SDI)</td>
                  <td>1920x1080 (16:9)</td>
                  <td>
                    <select class="output-route-select" data-screen="stage">
                      <option selected>Speaker Notes</option>
                      <option>Auditorium Mirror</option>
                      <option>Sermon Outline Only</option>
                    </select>
                  </td>
                  <td><span class="status-pill online">Online</span></td>
                  <td><button class="secondary-button small btn-test-screen" data-target="stage">Identify</button></td>
                </tr>
                <tr data-target="lobby">
                  <td><strong>Lobby & Overflow Foyer</strong><small>Welcome Area TV Network</small></td>
                  <td>Display #3 (NDI Network)</td>
                  <td>1920x1080 (16:9)</td>
                  <td>
                    <select class="output-route-select" data-screen="lobby">
                      <option selected>Welcome Announcements & Countdown</option>
                      <option>Auditorium Live Feed</option>
                    </select>
                  </td>
                  <td><span class="status-pill standby">Standby</span></td>
                  <td><button class="secondary-button small btn-test-screen" data-target="lobby">Identify</button></td>
                </tr>
                <tr data-target="stream">
                  <td><strong>Livestream Video Feed</strong><small>OBS Studio / vMix / RTMP Output</small></td>
                  <td>Virtual NDI Alpha Channel</td>
                  <td>1920x1080 (60 FPS)</td>
                  <td>
                    <select class="output-route-select" data-screen="stream">
                      <option selected>Lower Thirds & Scripture Overlays (Transparent)</option>
                      <option>Full Screen Presentation</option>
                    </select>
                  </td>
                  <td><span class="status-pill online">Armed</span></td>
                  <td><button class="secondary-button small btn-test-screen" data-target="stream">Test</button></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Audience Alerts: the ONE control home for on-screen alert
             messages on the congregation output. Presets are templates
             with a blank ({name}) the operator fills — never prefilled
             with invented content. -->
        <div class="panel audience-alerts-panel">
          <div class="panel-header">
            <div>
              <span class="eyebrow">AUDIENCE ALERTS</span>
              <h3>On-Screen Alert Messages ${PlanService.badgeHtml('studio_alerts')}</h3>
            </div>
            <span class="offline-label" id="alert-status"><i></i> No alert on screen</span>
          </div>
          <p style="margin:0 0 12px; color:#94a3b8; font-size:13px; line-height:1.6;">
            An alert appears over the congregation output, above the footer ticker, and clears itself when its time runs out.
            Pick a preset and fill in the blank, or write your own message.
          </p>
          <div class="alerts-form">
            <label>Message preset
              <select id="alert-preset">
                <option value="custom">Custom message…</option>
                <option value="nursery">Nursery call</option>
                <option value="vehicle">Vehicle announcement</option>
                <option value="usher">See an usher</option>
              </select>
            </label>
            <label id="alert-name-wrap" style="display:none;"><span id="alert-name-label">Name</span>
              <input id="alert-name" placeholder="Type it exactly as it should appear" />
            </label>
            <label id="alert-custom-wrap">Your message
              <textarea id="alert-text" rows="2" placeholder="Type the alert exactly as the congregation should read it..."></textarea>
            </label>
            <label>Show for
              <select id="alert-duration">
                <option value="15">15 seconds</option>
                <option value="30" selected>30 seconds</option>
                <option value="60">60 seconds</option>
                <option value="0">Until I dismiss it</option>
              </select>
            </label>
          </div>
          <p id="alert-preview" style="margin:10px 0 0; font-size:13px; color:#e2e8f0;"></p>
          <div style="display:flex; gap:10px; margin-top:12px;">
            <button class="primary-button" id="btn-alert-show">Show Alert on Screen</button>
            <button class="secondary-button" id="btn-alert-dismiss">Dismiss Alert</button>
          </div>
        </div>

        <!-- Live Stage Confidence Monitor Preview Box -->
        <div class="stage-monitor-preview-section">
          <div class="section-header compact">
            <div>
              <span class="eyebrow">CONFIDENCE MONITOR SIMULATOR</span>
              <h3>What the Pastor Sees on Stage</h3>
            </div>
          </div>

          <div class="stage-monitor-sim panel" id="stage-monitor-sim">
            <div class="stage-sim-main">
              <span class="sim-label">PRESENTER NOTES</span>
              <div class="stage-notes-box" id="sim-notes-val">
                ${liveStore.getState().currentLive.type === 'standby' ? '' : esc(liveStore.getState().currentLive.speakerNotes || liveStore.getState().currentLive.text || '')}
              </div>
            </div>
            <!-- The time reaches this screen ONLY as the staged Clock
                 card (owner, 2026-12-08): the simulator mirrors the real
                 Stage Display — the card shows while the operator has it
                 staged from the Studio dock, as content in its own card,
                 never as baked clock/queue chrome. -->
            <div class="sim-stage-clock" id="sim-stage-clock" style="display:${liveStore.getState().stageClockStaged ? 'block' : 'none'};">
              <span id="sim-stage-clock-time">--:--:--</span>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  static attachEvents(container) {
    // --- Audience alerts panel -------------------------------------------
    const ALERT_TEMPLATES = {
      nursery: { label: "Child's name", text: 'Will the parent or guardian of {name} please come to the nursery.' },
      vehicle: { label: 'Vehicle plate number', text: 'Will the owner of the vehicle with plate number {name} please see an usher outside.' },
      usher: { label: "Person's name", text: 'Will {name} please see an usher at the main entrance.' }
    };
    const presetSel = container.querySelector('#alert-preset');
    const nameWrap = container.querySelector('#alert-name-wrap');
    const nameInput = container.querySelector('#alert-name');
    const nameLabel = container.querySelector('#alert-name-label');
    const customWrap = container.querySelector('#alert-custom-wrap');
    const textInput = container.querySelector('#alert-text');
    const durationSel = container.querySelector('#alert-duration');
    const previewEl = container.querySelector('#alert-preview');
    const statusEl = container.querySelector('#alert-status');

    const composeAlert = () => {
      const preset = presetSel?.value || 'custom';
      if (preset === 'custom') return { preset, text: (textInput?.value || '').trim() };
      const tpl = ALERT_TEMPLATES[preset];
      const name = (nameInput?.value || '').trim();
      if (!tpl) return { preset, text: '' };
      if (!name) return { preset, text: '', missing: tpl.label };
      return { preset, text: tpl.text.replace('{name}', name) };
    };
    const refreshAlertForm = () => {
      const preset = presetSel?.value || 'custom';
      const isCustom = preset === 'custom';
      if (nameWrap) nameWrap.style.display = isCustom ? 'none' : '';
      if (customWrap) customWrap.style.display = isCustom ? '' : 'none';
      if (!isCustom && nameLabel && ALERT_TEMPLATES[preset]) nameLabel.textContent = ALERT_TEMPLATES[preset].label;
      const composed = composeAlert();
      if (previewEl) {
        previewEl.textContent = isCustom
          ? ''
          : (composed.text ? `Alert will read: “${composed.text}”` : `Fill in the ${ALERT_TEMPLATES[preset]?.label.toLowerCase() || 'blank'} to complete this preset.`);
      }
    };
    const refreshAlertStatus = () => {
      const active = liveStore.getState().activeAlert;
      if (statusEl) {
        statusEl.innerHTML = active
          ? `<i></i> On screen now: “${esc(active.text)}”${active.expiresAt ? ` · clears ${esc(new Date(active.expiresAt).toLocaleTimeString())}` : ' · until dismissed'}`
          : '<i></i> No alert on screen';
      }
    };
    presetSel?.addEventListener('change', refreshAlertForm);
    nameInput?.addEventListener('input', refreshAlertForm);
    container.querySelector('#btn-alert-show')?.addEventListener('click', () => {
      // PLAN GATE (2026-12-06): on-screen alerts are a Standard action.
      if (!PlanService.requireFeature('studio_alerts', 'show an on-screen alert')) return;
      const composed = composeAlert();
      if (composed.missing) {
        eventBus.emit('toast:notify', { type: 'warning', title: 'Blank Not Filled', message: `Type the ${composed.missing.toLowerCase()} first — presets are never sent with the blank left in.` });
        return;
      }
      if (!composed.text) {
        eventBus.emit('toast:notify', { type: 'warning', title: 'No Message', message: 'Write the alert message first.' });
        return;
      }
      liveStore.setAlert({ text: composed.text, preset: composed.preset }, parseInt(durationSel?.value || '30', 10));
      refreshAlertStatus();
      eventBus.emit('toast:notify', { type: 'success', title: 'Alert On Screen', message: 'The alert is showing on the congregation output.' });
    });
    container.querySelector('#btn-alert-dismiss')?.addEventListener('click', () => {
      liveStore.clearAlert();
      refreshAlertStatus();
    });
    if (OutputsView._alertUnsub) OutputsView._alertUnsub();
    OutputsView._alertUnsub = liveStore.subscribe(refreshAlertStatus);
    refreshAlertForm();
    refreshAlertStatus();

    container.querySelector('#out-btn-launch-stage')?.addEventListener('click', () => {
      this.openStageWindow();
    });

    container.querySelector('#out-btn-launch-main')?.addEventListener('click', () => {
      this.openMainWindow();
    });

    container.querySelectorAll('.btn-test-screen').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sent = liveStore.flashTestPattern('screen');
        eventBus.emit('toast:notify', {
          type: 'info',
          title: 'Screen Test Pattern',
          message: sent
            ? `Test pattern flashed on open output windows (${btn.dataset.target.toUpperCase()} routing is indicative — all open windows receive the display bus).`
            : 'Could not reach the display bus in this browser.'
        });
      });
    });

    // Simulator Clock card ticker: the time exists in the simulator
    // ONLY inside the staged Clock card, mirroring the real Stage
    // Display (owner, 2026-12-08). The card's visibility follows
    // liveStore.stageClockStaged; the 1s ticker feeds its time.
    const simClockCard = container.querySelector('#sim-stage-clock');
    const simClockTime = container.querySelector('#sim-stage-clock-time');
    const refreshSimClock = () => {
      if (simClockCard) simClockCard.style.display = liveStore.getState().stageClockStaged ? '' : 'none';
    };
    const updateTime = () => {
      if (simClockTime) simClockTime.textContent = new Date().toLocaleTimeString();
    };
    if (OutputsView._simClockUnsub) OutputsView._simClockUnsub();
    OutputsView._simClockUnsub = liveStore.subscribe(refreshSimClock);
    refreshSimClock();
    // One clock ticker only: the interval handle was previously dropped,
    // so every visit to Outputs leaked another 1s interval pinning the
    // detached DOM (audit 2026-12-04).
    if (OutputsView._clockInterval) clearInterval(OutputsView._clockInterval);
    OutputsView._clockInterval = setInterval(updateTime, 1000);
    updateTime();
  }

  static openStageWindow() {
    // PLAN GATE (2026-12-06): the stage/confidence display is the
    // church's SECOND screen — a Standard action (Free includes one
    // screen output, the main window). Every caller (Outputs button,
    // Studio bottom bar) funnels through here.
    if (!PlanService.requireFeature('stage_display', 'open the stage display')) return null;
    const stageWindow = window.open('', 'ScrinusStageDisplay', 'width=960,height=540');
    if (!stageWindow) {
      alert('Please allow popups to open the separate Stage Display.');
      return;
    }

    const state = liveStore.getState();
    const notes = state.currentLive.type === 'standby' ? '' : (state.currentLive.speakerNotes || state.currentLive.text || '');

    stageWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>SCRINUS Stage Display (Live Foldback)</title>
        <style>
          /* FULL-BLEED RULE (owner, 2026-12-08): the output adds
             NOTHING of its own around content — no backdrop wash, no
             border/frame, no padding box, and NO CHROME AT ALL: no
             on-air header, no title line, no next-in-queue footer,
             no sync status, and no baked-in clock. What is staged is
             what shows, filling the whole screen exactly as it is;
             the empty state is plain black. The ONE element the
             screen can add is the Clock card, and only while the
             operator has that card staged from the Studio dock — it
             renders as its own distinct card, never as chrome. */
          body { background:#000; color:#fff; font-family:sans-serif; margin:0; padding:0; box-sizing:border-box; height:100vh; user-select:none; overflow:hidden; }
          .stage-main { position:fixed; inset:0; margin:0; }
          .notes { font-size:32px; line-height:1.4; color:#e0e8e7; font-weight:500; overflow-y:auto; height:100%; box-sizing:border-box; }
          /* Program layers in the main area: the live Program picture
             (camera/media) or the verse stage, above the notes. */
          #pv-canvas, #pv-img, #pv-video { display:none; position:absolute; inset:0; width:100%; height:100%; object-fit:cover; background:#000; z-index:3; }
          #stage-verse { display:none; position:absolute; inset:0; z-index:2; }
          /* The staged Clock card: its own card element in the
             top-right corner, shown only while the Clock card is
             staged (liveStore.stageClockStaged). Solid card styling
             of its own — it borrows no backdrop from the output. */
          #stage-clock { display:none; position:absolute; top:28px; right:28px; z-index:6; background:#101c26; border:2px solid #33505f; border-radius:16px; padding:16px 26px; box-shadow:0 10px 30px rgba(0,0,0,0.55); text-align:center; }
          #stage-clock-time { font-size:44px; font-weight:bold; color:#ffffff; font-family:monospace; letter-spacing:0.02em; }
          /* Church logo bug (◆ Logo switch): the church's own logo
             artwork in the top-right corner, proportional scale
             only. The corner is shared with the staged Clock card —
             while the card is shown the bug drops below it rather
             than covering it. */
          #stage-logo { display:none; position:absolute; top:28px; right:28px; max-width:15%; max-height:15%; width:auto; height:auto; z-index:7; pointer-events:none; }
          #stage-logo.below-clock { top:136px; }
          /* Layout composition (zones + overlay on live), rendered
             from the LIVE_STATE composition payload — same grid
             geometry as the audience output and the Studio. */
          #stage-composition { display:none; position:absolute; inset:0; z-index:4; }
          .comp-grid { position:absolute; inset:0; display:grid; gap:0; }
          .comp-grid.layout-single { grid-template-columns:1fr; grid-template-rows:1fr; grid-template-areas:'z0'; }
          .comp-grid.layout-twos { grid-template-columns:1fr 1fr; grid-template-rows:1fr; grid-template-areas:'z0 z1'; }
          .comp-grid.layout-threes { grid-template-columns:1fr 1fr; grid-template-rows:1fr 1fr; grid-template-areas:'z0 z1' 'z0 z2'; }
          .comp-grid.layout-more { grid-template-columns:1fr 1fr; grid-template-rows:1fr 1fr; grid-template-areas:'z0 z1' 'z2 z3'; }
          .comp-zone { position:relative; overflow:hidden; }
          .comp-zone-inner { position:absolute; inset:0; }
          .comp-zone-text { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:4%; container-type:inline-size; }
          .comp-zone-eyebrow { font-size:4cqw; font-weight:800; letter-spacing:0.35em; color:#f5b83d; margin-bottom:0.6em; }
          .comp-zone-title { font-size:9cqw; font-weight:800; letter-spacing:-0.02em; line-height:1.15; color:#fff; }
          .comp-zone-body { font-size:6.5cqw; font-weight:500; line-height:1.4; color:#d2dedc; white-space:pre-wrap; }
          .comp-zone-placeholder { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; color:#5b6b72; background:#05080a; font-size:14px; font-weight:600; text-align:center; padding:4%; }
          .comp-overlay-box { z-index:8; }
          /* Content blanking on the stage screen: Clear Screen
             (isClear) and the Stage Display power switch
             (isStageDisplayOff) hide every content layer, the
             staged Clock card included. */
          body.stage-blank .stage-main > * { display:none !important; }
          ${VERSE_STAGE_CSS}
        </style>
      </head>
      <body>
        <div class="stage-main">
          <canvas id="pv-canvas"></canvas>
          <img id="pv-img" alt="" />
          <video id="pv-video" autoplay muted playsinline loop></video>
          <div id="stage-verse"></div>
          <div id="stage-composition"></div>
          <div class="notes" id="notes">${esc(notes)}</div>
          <img id="stage-logo" alt="" />
          <div id="stage-clock"><span id="stage-clock-time">--:--:--</span></div>
        </div>
        <script>
          // The clock ticker feeds ONLY the staged Clock card — the
          // time exists on this screen solely as that card's content.
          const updateClock = () => { const el = document.getElementById('stage-clock-time'); if (el) el.textContent = new Date().toLocaleTimeString(); };
          setInterval(updateClock, 1000);
          updateClock();

          // Main-area arbitration: the live Program picture (video
          // layer) wins, then the verse stage for scripture, then the
          // presenter notes. The staged Clock card rides above the
          // content layers as its own element.
          var stageLast = ${JSON.stringify(state).replace(/<\//g, '<\\/')};
          window.PV_SURFACE = 'stage';
          window.__pvBlackout = function () { return !!(stageLast && (stageLast.isBlackout || stageLast.isClear || stageLast.isStageDisplayOff)); };
          window.__pvOnApply = function () { applyStageLayers(); };
          function applyStageLayers() {
            var pv = pvIsActive();
            var s = stageLast;
            // Clear Screen / Stage Display OFF: no content layers at
            // all — the congregation-side content is gone from this
            // screen until the operator restores it.
            var blank = !!(s && (s.isClear || s.isStageDisplayOff));
            document.body.classList.toggle('stage-blank', blank);
            var isScripture = !!(s && s.currentLive && s.currentLive.type === 'scripture' && !s.isBlackout);
            var verseHost = document.getElementById('stage-verse');
            var notesEl = document.getElementById('notes');
            // Layout composition: while a composition is active it
            // owns the main area (the presenter sees the exact
            // arrangement going out) — verse stage and notes stand
            // down. Pumped frames show through the carried zones.
            var compHost = document.getElementById('stage-composition');
            var compFrames = pv && pvMode && pvMode.kind === 'frames';
            var compActive = false;
            if (compHost) compActive = !blank && renderCompositionInto(compHost, s || {}, compFrames);
            if (verseHost) verseHost.style.display = (!blank && !pv && !compActive && isScripture) ? 'block' : 'none';
            if (notesEl) notesEl.style.display = (!blank && !pv && !compActive && !isScripture) ? '' : 'none';
            if (!blank && !pv && !compActive && isScripture) renderVerseStageInto(verseHost, s);
            // The Clock card shows only while it is staged, and
            // hides with everything else under Blackout / Clear /
            // Stage Display Off — the staged flag itself is untouched
            // by those switches, so the card returns when they lift.
            var clockEl = document.getElementById('stage-clock');
            var clockShown = (!blank && !(s && s.isBlackout) && !!(s && s.stageClockStaged));
            if (clockEl) clockEl.style.display = clockShown ? 'block' : 'none';
            // Church logo bug: mirrors the audience output (shown
            // while ◆ Logo is on and a logo is set; hidden under
            // Blackout / Clear / Stage Display Off). While a pumped
            // video composition holds the main area the frames
            // already carry the bug, so this element stands down;
            // while the Clock card shares its corner it drops
            // below the card.
            var logoEl = document.getElementById('stage-logo');
            if (logoEl) {
              var lgSet = (s && s.churchLogo) || null;
              var lg = (lgSet && lgSet.url) || (s && s.churchLogoUrl) || '';
              if (lg && logoEl.getAttribute('src') !== lg) logoEl.src = lg;
              var pvFrames = pv && pvMode && pvMode.kind === 'frames';
              var showLogo = !blank && !(s && s.isBlackout) && !!(s && s.isLogo) && !!lg && !pvFrames;
              logoEl.style.display = showLogo ? 'block' : 'none';
              if (showLogo) applyLogoPlacement(logoEl, lgSet || { pos: 'top-right', size: 100, pad: 2.5 }, clockShown ? 136 : 0);
            }
          }
          ${VERSE_STAGE_RENDER_JS}
          ${OUTPUT_COMPOSITION_JS}
          ${PROGRAM_VIDEO_JS}
          applyStageLayers();

          // Real-time synchronization bus
          const bc = new BroadcastChannel('scrinus_display_bus');
          bc.onmessage = (e) => {
            if (e.data && e.data.type === 'LIVE_STATE') {
              const s = e.data.payload;
              stageLast = s;
              const notesEl = document.getElementById('notes');
              if (notesEl) notesEl.textContent = s.currentLive?.type === 'standby' ? '' : (s.currentLive?.speakerNotes || s.currentLive?.text || '');
              pvApply();
              applyStageLayers();
            }
          };
        </script>
      </body>
      </html>
    `);
    stageWindow.document.close();
    ProgramVideoBridge.registerOutputWindow(stageWindow, 'stage');
    return stageWindow;
  }

  static openMainWindow() {
    const mainWindow = window.open('', 'ScrinusMainAuditoriumScreen', 'width=1280,height=720');
    if (!mainWindow) {
      alert('Please allow popups to open the separate Auditorium Screen.');
      return null;
    }

    const state = liveStore.getState();
    mainWindow.document.write(buildOutputDocumentHTML(state));
    mainWindow.document.close();
    ProgramVideoBridge.registerOutputWindow(mainWindow, 'main');
    return mainWindow;
  }
}

/**
 * Orphan re-adoption (owner live test, 2026-12-08): if the app window
 * reloads while an output window stays open, the bridge in the fresh
 * app instance has never registered that window, so it would follow
 * the bus forever without receiving pumped camera frames. The output
 * document's watchdog re-requests its source WITH its role; the
 * bridge then calls this handler, which looks the EXISTING window up
 * by its fixed name and — only when the returned window really holds
 * an output document (pv-canvas marker; the stage also carries its
 * clock card element) — registers it as-is. The document is never rewritten
 * and no new window is ever created for display: a probe that comes
 * back blank was created by the probe itself and is closed again.
 */
ProgramVideoBridge.setOutputAdoptionHandler((role) => {
  const name = role === 'stage' ? 'ScrinusStageDisplay' : 'ScrinusMainAuditoriumScreen';
  let win = null;
  try { win = window.open('', name); } catch (e) { /* popups unavailable */ }
  if (!win) return;
  try {
    const doc = win.document;
    const isOutput = !!(doc && doc.getElementById && doc.getElementById('pv-canvas')
      && (role !== 'stage' || doc.getElementById('stage-clock')));
    if (isOutput) {
      ProgramVideoBridge.registerOutputWindow(win, role);
    } else if (doc && doc.URL === 'about:blank' && !doc.body?.children.length) {
      win.close();
    }
  } catch (e) { /* window gone or foreign — nothing to adopt */ }
});

