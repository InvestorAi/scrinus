/*
 * SCRINUS output-window runtime (audience Main screen, Stage display,
 * and the Program recorder's capture surface).
 *
 * This used to be inline <script> text inside document.write() /
 * srcdoc documents. Those documents inherit the console's Content
 * Security Policy, so inline script there forced the whole app to
 * keep CSP 'unsafe-inline' for scripts. As a same-origin file it runs
 * under script-src 'self' with no inline allowance (2026-12-29).
 * The opening document carries only a JSON data block
 * (#scrinus-output-config: surface + initial LIVE_STATE snapshot);
 * live updates keep arriving on the 'scrinus_display_bus'
 * BroadcastChannel exactly as before.
 */
(function () {
  'use strict';
  var configEl = document.getElementById('scrinus-output-config');
  var config = { surface: 'main', state: null };
  try { config = JSON.parse(configEl ? configEl.textContent : '{}'); } catch (e) { /* keep defaults */ }
  window.PV_SURFACE = config.surface || 'main';

  /* Verse-stage renderer: rebuilds the designed verse stage into
     `host` from a LIVE_STATE payload. DOM API + textContent only. */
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

  /* Layout composition renderer (zones + overlay on live). */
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

  /* Program video layer (camera/media pumped from the Studio). */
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

  function bootMain() {
    // Real-time synchronization bus
    const TICKER_CPS = { slow: 7, normal: 12, fast: 20 };
    let lastState = config.state;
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
    function renderStage(s) { renderVerseStageInto(document.getElementById('screen-stage'), s); }
    window.__pvBlackout = function () { return !!(lastState && (lastState.isBlackout || lastState.isClear)); };
    window.__pvOnApply = function (active) {
      var box = document.getElementById('slide-box');
      if (box) box.style.visibility = active ? 'hidden' : '';
      // The logo overlay's stand-down rule depends on whether
      // the pumped frames hold Program — re-evaluate it here.
      renderOverlays(lastState);
    };
    window.PV_SURFACE = config.surface;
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
  }

  function bootStage() {
    // The clock ticker feeds ONLY the staged Clock card — the
    // time exists on this screen solely as that card's content.
    const updateClock = () => { const el = document.getElementById('stage-clock-time'); if (el) el.textContent = new Date().toLocaleTimeString(); };
    setInterval(updateClock, 1000);
    updateClock();

    // Main-area arbitration: the live Program picture (video
    // layer) wins, then the verse stage for scripture, then the
    // presenter notes. The staged Clock card rides above the
    // content layers as its own element.
    var stageLast = config.state;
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
  }

  if (config.surface === 'stage') bootStage();
  else bootMain();
})();
