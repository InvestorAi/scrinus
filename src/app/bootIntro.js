/**
 * SCRINUS Boot Intro (owner, 2026-12-05: "Animate this logo and add
 * effects to it — After Effects and Alight Motion kind of effects…
 * when a user is visiting the frontend they should see a show of
 * the animated logo, in seconds, before the frontend.")
 *
 * REDO (owner, 2026-12-06: the first cut "is not animating properly"
 * and was "losing some details" — its lockup was split into
 * clip-path layers at hand-measured bands and given a glitch pass,
 * so slices of the artwork could be cut or displaced mid-show).
 * The standing rule governs this version: the logo artwork is
 * NEVER distorted, redrawn, sliced or degraded — only clean motion
 * AROUND the intact artwork. Both images are presented whole, as
 * single <img> elements; the only animated properties are opacity
 * and whole-element transform (fade / rise / settle), plus a shine
 * streak that sweeps OVER the lockup without touching it.
 *
 *   0.00–1.05s  the S mark (whole artwork) rises, fades in, holds
 *               and fades COMPLETELY out — one single animation arc
 *   1.15–1.80s  only then does the FULL lockup (whole artwork, one
 *               image) fade in and settle, alone on the stage
 *   1.95–2.55s  a light-shine streak sweeps across the lockup
 *   2.55–2.90s  hold — the complete lockup, crisp and still
 *   2.90–3.32s  crossfade out into the app
 *
 * The two artworks are NEVER visible at the same time (owner,
 * 2026-12-06: "The logo is double here" — the old crossfade kept
 * the centred, oversized mark on stage while the lockup faded in
 * beneath it, so the mark's silhouette echoed around the lockup
 * as a second, offset logo).
 *
 * Safety rails: click / tap / any key skips instantly; a hard cap
 * removes the overlay at 4s no matter what; if the logo artwork
 * fails to load the overlay removes itself and the boot proceeds
 * exactly as before (the previous static behaviour); the app is
 * never blocked — bootstrap runs concurrently underneath.
 * Artwork: the existing files, used as-is —
 * assets/scrinus-mark-transparent.png and
 * assets/scrinus-lockup-white.png (the brand's own white lockup
 * variant, same 1529×448 artwork: the navy lockup is illegible on
 * the intro's near-black stage — frame captures of the first redo
 * showed the wordmark as a dark silhouette — while nothing about
 * the artwork itself changes).
 */

const MARK_SRC = '/assets/scrinus-mark-transparent.png';
const LOCKUP_SRC = '/assets/scrinus-lockup-white.png';
const LOCKUP_LIGHT_SRC = '/assets/scrinus-lockup-transparent.png';
const EXIT_AT_MS = 2950;   // calm v7 timing, same as landing intro   // choreography ends, exit transition begins
const REMOVE_AFTER_EXIT_MS = 600;
const HARD_CAP_MS = 3900;  // the overlay can never trap the user
const ASSET_WAIT_CAP_MS = 900;

export function startBootIntro() {
  try {
    if (window.__scrinusBootIntroPlayed) return;
    window.__scrinusBootIntroPlayed = true;
    if (document.getElementById('scrinus-boot-intro')) return;

    const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    const overlay = document.createElement('div');
    overlay.id = 'scrinus-boot-intro';
    overlay.className = 'boot-intro' + (reduced ? ' boot-reduced' : '');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.innerHTML = `
      <video class="boot-intro-video boot-video-light" autoplay muted loop playsinline preload="auto" poster="/assets/scrinus-intro-v7-light-poster.jpg" aria-hidden="true"><source src="/assets/scrinus-intro-v7-light.mp4" type="video/mp4"></video>
      <video class="boot-intro-video boot-video-dark" autoplay muted loop playsinline preload="auto" poster="/assets/scrinus-intro-v7-dark-poster.jpg" aria-hidden="true"><source src="/assets/scrinus-intro-v7-dark.mp4" type="video/mp4"></video>
      <div class="boot-intro-stage">
        <img class="boot-intro-mark" src="${MARK_SRC}" alt="" draggable="false" />
        <div class="boot-intro-lockup">
          <img class="boot-lockup-img boot-lockup-dark" src="${LOCKUP_SRC}" alt="" draggable="false" />
          <img class="boot-lockup-img boot-lockup-light" src="${LOCKUP_LIGHT_SRC}" alt="" draggable="false" />
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.querySelectorAll('video').forEach((v) => { const pr = v.play(); if (pr) pr.catch(() => {}); });

    let removed = false;
    let exitStarted = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      window.removeEventListener('pointerdown', skip, true);
      window.removeEventListener('keydown', skip, true);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    };
    const finish = () => {
      if (exitStarted || removed) return;
      exitStarted = true;
      overlay.classList.add('boot-exit');
      setTimeout(remove, REMOVE_AFTER_EXIT_MS);
    };
    const skip = () => finish();

    window.addEventListener('pointerdown', skip, true);
    window.addEventListener('keydown', skip, true);
    setTimeout(finish, EXIT_AT_MS);
    setTimeout(remove, HARD_CAP_MS);

    // Asset gate: play only when the artwork is actually available;
    // any load failure removes the overlay and the boot continues
    // exactly as it did before the intro existed.
    let markOk = false;
    let lockupOk = false;
    let played = false;
    const maybePlay = () => {
      if (played || removed) return;
      if (markOk && lockupOk) {
        played = true;
        overlay.classList.add('boot-play');
        if (reduced) setTimeout(finish, 450);
      }
    };
    const fail = () => { remove(); };
    const probe = (src, onOk) => {
      const img = new Image();
      img.onload = onOk;
      img.onerror = fail;
      img.src = src;
    };
    probe(MARK_SRC, () => { markOk = true; maybePlay(); });
    probe(LOCKUP_SRC, () => { lockupOk = true; maybePlay(); });
    probe(LOCKUP_LIGHT_SRC, () => {});
    // If the artwork is slow but not failed, start the show anyway
    // at the wait cap (the <img> elements stream in); if it later
    // errors, the browser shows the lockup area empty for a moment —
    // the hard cap still ends the intro on time.
    setTimeout(maybePlayForce, ASSET_WAIT_CAP_MS);
    function maybePlayForce() {
      if (!played && !removed) {
        played = true;
        overlay.classList.add('boot-play');
        if (reduced) setTimeout(finish, 450);
      }
    }
  } catch (err) {
    // The intro must never break the boot.
    try {
      const el = document.getElementById('scrinus-boot-intro');
      if (el && el.parentNode) el.parentNode.removeChild(el);
    } catch (e) { /* nothing more to do */ }
  }
}
