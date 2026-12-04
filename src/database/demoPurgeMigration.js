/**
 * DemoPurgeMigration — one-time removal of the pre-cleanup demo seed records
 * from EXISTING installs (design pass WS1, 2026-12-04).
 *
 * The morning production pass removed all demo content from the code and
 * from fresh installs, but deliberately never touched data already stored
 * in an operator's browser. Installs created before that pass still hold
 * the old seed rows: the seeded songs, custom scriptures, service plan,
 * output screens, the "Walking By Faith" deck, seeded media assets and —
 * defensively — the four in-code historical sermons and the legacy
 * well-known-verse bank, if any of them were ever persisted.
 *
 * Surgical by construction: a row is removed only when BOTH its exact seed
 * id AND a seed fingerprint field (ccli / title / name / reference) match
 * the historical seed definition. User-created records use timestamp ids,
 * so they can never collide; even a record that merely shares a seed title
 * (different id, or same id with edited fingerprint fields) survives.
 *
 * Idempotent. Runs on every boot until its version flag is set, and a
 * post-sync recheck (same boot, flag ignored) guards against account sync
 * resurrecting rows from a stale server copy: the recheck runs after the
 * first sync cycle, and the next push then uploads the cleaned store.
 *
 * The purge core works over a minimal { getAll, delete } store interface
 * so the smoke suite can prove it in Node against an in-memory store.
 */
import { TABLE_NAMES } from './schema.js';
import { LEGACY_SEED_VERSE_IDS } from './seedData.js';

export const DEMO_PURGE_MIGRATION_VERSION = 1;
const FLAG_KEY = `scrinus.migrations.demoPurge.v${DEMO_PURGE_MIGRATION_VERSION}`;
const STORE_PREFIX = 'scrinus.store.';
const LEGACY_STORE_PREFIX = 'keryx.store.';
const APP_STATE_KEYS = ['scrinus.app.state.v2', 'keryx.app.state.v2', 'keryx.app.state.v1'];
const LEGACY_SEED_CHURCH_NAME = 'Grace City Community Church';
const LEGACY_SEED_CHURCH_EMAIL = 'media@gracecity.org';

/**
 * Seed fingerprints transcribed from the pre-cleanup seed code
 * (git history: src/database/seedData.js, src/features/media/mediaView.js,
 * src/ai/churchBrain.js before the 2026-12-04 production pass).
 * match(row) is evaluated only for the row carrying the exact seed id.
 */
export const DEMO_SEED_ROWS = [
  {
    table: TABLE_NAMES.SONGS,
    rows: [
      { id: 'song_way_maker', match: (r) => r.ccli === '7115744' || r.title === 'Way Maker' },
      { id: 'song_goodness_of_god', match: (r) => r.ccli === '7117726' || r.title === 'Goodness of God' },
      { id: 'song_great_are_you_lord', match: (r) => r.ccli === '6460220' || r.title === 'Great Are You Lord' },
      { id: 'song_amazing_grace', match: (r) => r.ccli === '4768436' || r.title === 'Amazing Grace (My Chains Are Gone)' }
    ]
  },
  {
    table: TABLE_NAMES.CUSTOM_SCRIPTURES,
    rows: [
      { id: 'custom_scrip_1', match: (r) => r.reference === 'Romans 8:28' && String(r.translation || '').includes('TPT-Custom') },
      { id: 'custom_scrip_2', match: (r) => r.reference === 'Psalm 23:1-3' && String(r.translation || '').includes('AMPC-Custom') }
    ]
  },
  {
    table: TABLE_NAMES.SERVICE_ITEMS,
    rows: [
      { id: 'item_1', match: (r) => r.title === 'Pre-Service Countdown' },
      { id: 'item_2', match: (r) => r.title === 'Opening Prayer & Welcome' },
      { id: 'item_3', match: (r) => r.title === 'Praise & Worship Set' },
      { id: 'item_4', match: (r) => r.title === 'Pastoral Prayer & Intercession' },
      { id: 'item_5', match: (r) => r.title === 'Ministry Announcements & Offering' },
      { id: 'item_6', match: (r) => r.title === 'Sermon: Walking By Faith' },
      { id: 'item_7', match: (r) => r.title === 'Altar Call & Ministry Response' },
      { id: 'item_8', match: (r) => r.title === 'Benediction & Closing' }
    ]
  },
  {
    table: TABLE_NAMES.OUTPUT_SCREENS,
    rows: [
      { id: 'out_main', match: (r) => r.name === 'Main Screen' },
      { id: 'out_stage', match: (r) => r.name === 'Stage Display' },
      { id: 'out_lobby', match: (r) => r.name === 'Lobby & Overflow' },
      { id: 'out_stream', match: (r) => r.name === 'Livestream Broadcast' }
    ]
  },
  {
    table: TABLE_NAMES.PRESENTATIONS,
    rows: [
      { id: 'pres_walking_by_faith', match: (r) => r.title === 'Walking By Faith In Difficult Seasons' }
    ]
  },
  {
    table: TABLE_NAMES.MEDIA_ASSETS,
    rows: [
      { id: 'med_1', match: (r) => r.name === 'Deep Nebula Motion Background' },
      { id: 'med_2', match: (r) => r.name === 'Golden Warm Particles Loop' },
      { id: 'med_3', match: (r) => r.name === 'Grace City Official Logo High-Res' },
      { id: 'med_4', match: (r) => r.name === 'Communion Bread & Cup Still' },
      { id: 'med_5', match: (r) => r.name === 'Pre-Service Ambient Pad Instrumental' },
      { id: 'med_6', match: (r) => r.name === 'Weekly Church News Reel September' }
    ]
  },
  {
    // Defensive: the four historical sermons were an in-code constant in
    // the old build; purge them too IF they were ever persisted.
    table: TABLE_NAMES.SERMONS,
    rows: [
      { id: 'sermon_1', match: (r) => r.title === 'Walking By Faith In Difficult Seasons' },
      { id: 'sermon_2', match: (r) => r.title === 'The God Who Sees: Living In Sovereign Care' },
      { id: 'sermon_3', match: (r) => r.title === 'Anchor of the Soul: The Covenant of Peace' },
      { id: 'sermon_4', match: (r) => r.title === 'Spiritual Gifts & The Edification of the Body' }
    ]
  }
];

/** Tables whose localStorage mirrors may hold legacy-prefix seed copies. */
const PURGED_TABLES = DEMO_SEED_ROWS.map((g) => g.table);

function defaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Pure purge core: removes fingerprinted seed rows from `store`
 * (anything with async getAll(table) / delete(table, id)).
 * Returns { removed: { <table>: count }, total }.
 */
export async function purgeDemoSeeds(store) {
  const removed = {};
  let total = 0;
  for (const group of DEMO_SEED_ROWS) {
    let rows = [];
    try {
      rows = (await store.getAll(group.table)) || [];
    } catch {
      rows = [];
    }
    let count = 0;
    for (const def of group.rows) {
      const row = rows.find((r) => r && r.id === def.id);
      if (row && def.match(row)) {
        await store.delete(group.table, def.id);
        count += 1;
      }
    }
    if (count > 0) removed[group.table] = count;
    total += count;
  }
  // Legacy well-known-verse bank: id-keyed only — the ids live in the
  // dedicated legacy namespace and can never collide with bundled-Bible
  // rows (bv_…) or user records (custom scriptures are a separate table).
  // Per-id lookups: never materialize the full 62k-row verse table.
  try {
    let count = 0;
    for (const id of LEGACY_SEED_VERSE_IDS) {
      let exists = false;
      if (typeof store.getById === 'function') {
        exists = !!(await store.getById(TABLE_NAMES.BIBLE_VERSES, id));
      } else {
        const verses = (await store.getAll(TABLE_NAMES.BIBLE_VERSES)) || [];
        exists = verses.some((v) => v && v.id === id);
      }
      if (exists) {
        await store.delete(TABLE_NAMES.BIBLE_VERSES, id);
        count += 1;
      }
    }
    if (count > 0) removed[TABLE_NAMES.BIBLE_VERSES] = count;
    total += count;
  } catch { /* reference table unavailable — nothing to purge */ }
  return { removed, total };
}

/**
 * Scrub the legacy-prefix localStorage mirrors (`keryx.store.*`): the db
 * layer only maintains the current-prefix mirror, so a legacy mirror could
 * otherwise re-seed purged rows through the mirror-reconcile path on a
 * later boot. Removes fingerprinted seed rows; leaves everything else.
 */
export function scrubLegacyMirrors(ls) {
  if (!ls) return 0;
  let touched = 0;
  for (const table of PURGED_TABLES) {
    const group = DEMO_SEED_ROWS.find((g) => g.table === table);
    for (const prefix of [LEGACY_STORE_PREFIX, STORE_PREFIX]) {
      try {
        const raw = ls.getItem(prefix + table);
        if (!raw) continue;
        const rows = JSON.parse(raw);
        if (!Array.isArray(rows)) continue;
        const kept = rows.filter((r) => {
          if (!r || !r.id) return true;
          const def = group.rows.find((d) => d.id === r.id);
          return !(def && def.match(r));
        });
        if (kept.length !== rows.length) {
          ls.setItem(prefix + table, JSON.stringify(kept));
          touched += rows.length - kept.length;
        }
      } catch { /* unreadable mirror — leave it alone */ }
    }
  }
  return touched;
}

/**
 * Blank the exact fictional seed church profile inside any stored app
 * state (current + legacy keys), so a fallback read can never resurrect
 * "Grace City Community Church". Mirrors the load-time guard in appStore:
 * only the exact name+email pair is treated as the seed.
 */
export function scrubSeedChurchProfile(ls, blankChurch) {
  if (!ls || !blankChurch) return 0;
  let touched = 0;
  for (const key of APP_STATE_KEYS) {
    try {
      const raw = ls.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const church = parsed && parsed.church;
      if (church && church.name === LEGACY_SEED_CHURCH_NAME && church.email === LEGACY_SEED_CHURCH_EMAIL) {
        parsed.church = JSON.parse(JSON.stringify(blankChurch));
        ls.setItem(key, JSON.stringify(parsed));
        touched += 1;
      }
    } catch { /* unparsable state — leave it alone */ }
  }
  return touched;
}

export class DemoPurgeMigration {
  /**
   * Boot entry point. `store` defaults to the app db (imported lazily by
   * the caller to keep this module Node-importable for the smoke suite).
   */
  static async run(store, opts = {}) {
    const ls = opts.storage !== undefined ? opts.storage : defaultStorage();
    let alreadyDone = false;
    try {
      alreadyDone = !!(ls && ls.getItem(FLAG_KEY));
    } catch { alreadyDone = false; }
    if (alreadyDone) return { skipped: true, removed: {}, total: 0 };

    const { removed, total } = await purgeDemoSeeds(store);
    const mirrorsScrubbed = scrubLegacyMirrors(ls);
    const profilesScrubbed = opts.blankChurch ? scrubSeedChurchProfile(ls, opts.blankChurch) : 0;

    try {
      ls && ls.setItem(FLAG_KEY, JSON.stringify({
        version: DEMO_PURGE_MIGRATION_VERSION,
        at: new Date().toISOString(),
        removed, mirrorsScrubbed, profilesScrubbed
      }));
    } catch { /* flag write failed — the purge simply re-runs next boot */ }
    return { skipped: false, removed, total, mirrorsScrubbed, profilesScrubbed };
  }

  /**
   * Post-first-sync recheck: re-runs the raw purge ignoring the version
   * flag, so rows resurrected by a sync pull from a stale server copy are
   * removed again in the same boot (the next push uploads the clean store).
   */
  static async recheck(store) {
    return purgeDemoSeeds(store);
  }
}
