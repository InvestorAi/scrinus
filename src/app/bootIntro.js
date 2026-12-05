/**
 * SCRINUS Boot Intro (owner, 2026-12-05: "Animate this logo and add
 * effects to it — After Effects and Alight Motion kind of effects…
 * when a user is visiting the frontend they should see a show of
 * the animated logo, in seconds, before the frontend.")
 *
 * A ~3-second animated logo show that plays ONCE per app load while
 * the app boots underneath:
 *   0.00–0.75s  the S mark assembles in over a brand-gradient glow
 *   0.62–1.30s  the full lockup wipes in (wordmark sweep)
 *   1.35–1.63s  ONE motion-glitch pass (clip-path slice offsets on
 *               layered copies — the artwork itself is never
 *               redrawn, recoloured or distorted)
 *   1.62–2.17s  a light-shine streak sweeps across the lockup
 *   1.88–2.38s  the tagline region fades up
 *   2.38–2.90s  hold
 *   2.90–3.35s  crossfade/scale out into the app
 *
 * Safety rails: click / tap / any key skips instantly; a hard cap
 * removes the overlay at 4s no matter what; if the logo artwork
 * fails to load the overlay removes itself and the boot proceeds
 * exactly as before (the previous static behaviour); the app is
 * never blocked — bootstrap runs concurrently underneath.
 * Artwork: the existing files, used as-is —
 * assets/scrinus-mark-transparent.png and
 * assets/scrinus-lockup-transparent.png. The lockup is presented in
 * three clip-path layers of the SAME image (mark column / wordmark
 * / tagline, split at the artwork's own empty bands: mark < 28.9%
 * width, wordmark/tagline > 31.3% width, tagline below 76% height)
 * so each part can take its beat without touching a pixel.
 */

const MARK_SRC = '/assets/scrinus-mark-transparent.png';
const LOCKUP_SRC = '/assets/scrinus-lockup-transparent.png';
const EXIT_AT_MS = 2900;   // choreography ends, exit transition begins
const REMOVE_AFTER_EXIT_MS = 420;
const HARD_CAP_MS = 4000;  // the overlay can never trap the user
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
      <div class="boot-intro-glow"></div>
      <div class="boot-intro-stage">
        <img class="boot-intro-mark" src="${MARK_SRC}" alt="" draggable="false" />
        <div class="boot-intro-lockup">
          <img class="boot-layer boot-layer-mark" src="${LOCKUP_SRC}" alt="" draggable="false" />
          <img class="boot-layer boot-layer-word" src="${LOCKUP_SRC}" alt="" draggable="false" />
          <img class="boot-layer boot-layer-tag" src="${LOCKUP_SRC}" alt="" draggable="false" />
          <img class="boot-layer boot-glitch boot-glitch-a" src="${LOCKUP_SRC}" alt="" draggable="false" />
          <img class="boot-layer boot-glitch boot-glitch-b" src="${LOCKUP_SRC}" alt="" draggable="false" />
          <div class="boot-shine"></div>
        </div>
      </div>`;
    document.body.appendChild(overlay);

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
