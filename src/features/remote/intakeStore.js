/**
 * SCRINUS Intake State — which received files have been filed, and where.
 *
 * Intake items themselves live on the SCRINUS server that received them
 * (phone-media index, per pairing session). What the CONSOLE remembers
 * locally is small bookkeeping: for each item id, the destination it was
 * filed to, under what title, and when — so the inbox can show an honest
 * "Filed → Songs" badge instead of offering the same item as new
 * forever.
 *
 * The state is scoped to the current workspace (church) identity:
 * records are kept under `scrinus.intake.<workspaceId>`, so when the
 * accounts phase scopes pairing + intake per church account, each
 * workspace reads only its own filing history. No single-church
 * assumption is baked in — the workspace id is supplied by the caller
 * from app state.
 */

const KEY_PREFIX = 'scrinus.intake.';
const LEGACY_KEY_PREFIX = 'keryx.intake.';

function keyFor(workspaceId) {
  return KEY_PREFIX + (workspaceId || 'default');
}

function readAll(workspaceId) {
  try {
    const raw = localStorage.getItem(keyFor(workspaceId)) || localStorage.getItem(LEGACY_KEY_PREFIX + (workspaceId || 'default'));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

function writeAll(workspaceId, records) {
  try {
    localStorage.setItem(keyFor(workspaceId), JSON.stringify(records));
  } catch (e) { /* storage unavailable: badges simply won't persist */ }
}

export class IntakeStore {
  /** The filing record for one intake item, or null when unfiled. */
  static getFiled(workspaceId, itemId) {
    return readAll(workspaceId)[itemId] || null;
  }

  /** All filing records for the workspace: { [itemId]: record }. */
  static getAllFiled(workspaceId) {
    return readAll(workspaceId);
  }

  /** Record that an item was filed to a destination. Returns the record. */
  static markFiled(workspaceId, itemId, { destination, title }) {
    const records = readAll(workspaceId);
    records[itemId] = { destination, title: title || '', filedAt: new Date().toISOString() };
    writeAll(workspaceId, records);
    return records[itemId];
  }
}
