/**
 * SCRINUS Audit Logger
 * Records operator broadcast actions and AI detection decisions for ministry accountability.
 */

import { db } from '../database/db.js';
import { TABLE_NAMES } from '../database/schema.js';

export class AuditLogger {
  static MAX_ENTRIES = 1000;
  static PRUNE_EVERY = 50;
  static _sincePrune = 0;

  static async log({ user, action, resource, details = '', prevState = null, newState = null }) {
    const entry = {
      id: 'audit_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
      timestamp: new Date().toISOString(),
      userName: user ? user.name : 'System Operator',
      userRole: user ? user.role : 'System',
      action,
      resource,
      details,
      prevState,
      newState
    };

    console.log(`[SCRINUS AUDIT] [${entry.timestamp}] ${entry.userName} (${entry.userRole}): ${entry.action} -> ${entry.resource}`);
    try {
      await db.set(TABLE_NAMES.AUDIT_LOGS, entry);
      // Retention cap: the log previously grew without bound, and on the
      // localStorage fallback engine every entry rewrites the whole table —
      // unchecked growth eventually exhausts the storage quota and settings
      // stop persisting. Prune to the newest MAX_ENTRIES, checked cheaply
      // every PRUNE_EVERY writes (audit 2026-12-04).
      AuditLogger._sincePrune = (AuditLogger._sincePrune || 0) + 1;
      if (AuditLogger._sincePrune >= AuditLogger.PRUNE_EVERY) {
        AuditLogger._sincePrune = 0;
        const all = await db.getAll(TABLE_NAMES.AUDIT_LOGS);
        if (all.length > AuditLogger.MAX_ENTRIES) {
          const excess = all
            .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp))
            .slice(0, all.length - AuditLogger.MAX_ENTRIES);
          for (const old of excess) {
            try { await db.delete(TABLE_NAMES.AUDIT_LOGS, old.id); } catch (e) { /* best-effort prune */ }
          }
        }
      }
    } catch (err) {
      console.warn('[SCRINUS AUDIT] Failed to persist audit log:', err);
    }
    return entry;
  }

  static async getRecent(limit = 50) {
    const logs = await db.getAll(TABLE_NAMES.AUDIT_LOGS);
    return logs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, limit);
  }
}

