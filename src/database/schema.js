/**
 * SCRINUS Database Schema & Entity Definitions
 * Strongly typed relational entity models for offline-first church operations.
 */

export const SCHEMA_VERSION = 2;

export const TABLE_NAMES = {
  ORGANIZATIONS: 'organizations',
  CHURCHES: 'churches',
  CAMPUSES: 'campuses',
  USERS: 'users',
  ROLES: 'roles',
  PERMISSIONS: 'permissions',
  SERVICES: 'services',
  SERVICE_ITEMS: 'service_items',
  PRESENTATIONS: 'presentations',
  SLIDES: 'slides',
  SONGS: 'songs',
  SONG_SECTIONS: 'song_sections',
  BIBLE_TRANSLATIONS: 'bible_translations',
  BIBLE_BOOKS: 'bible_books',
  BIBLE_VERSES: 'bible_verses',
  CUSTOM_SCRIPTURES: 'custom_scriptures',
  SCRIPTURE_QUEUE: 'scripture_queue',
  MEDIA_ASSETS: 'media_assets',
  SERMONS: 'sermons',
  TRANSCRIPTS: 'transcripts',
  TRANSCRIPT_SEGMENTS: 'transcript_segments',
  AI_NOTES: 'ai_notes',
  AI_SUMMARIES: 'ai_summaries',
  SCRIPTURE_DETECTIONS: 'scripture_detections',
  AI_EVENTS: 'ai_events',
  OUTPUT_SCREENS: 'output_screens',
  TEMPLATES: 'templates',
  SETTINGS: 'settings',
  AUDIT_LOGS: 'audit_logs',

  // Church announcements library (title + body + ticker flag). Operator-
  // entered only — never seeded with sample announcements.
  ANNOUNCEMENTS: 'announcements',

  // Song usage log for CCLI reporting: one row per song taken live from
  // the Songs library (title, CCLI if set, timestamp, service context).
  SONG_USAGE: 'song_usage'
};

export const DEFAULT_ROLES = [
  {
    id: 'role_owner',
    name: 'Owner',
    description: 'Full organizational authority and church administrative ownership',
    permissions: ['*']
  },
  {
    id: 'role_admin',
    name: 'Admin',
    description: 'Church workspace administration: API keys, integrations, team, data and settings',
    permissions: ['*']
  },
  {
    id: 'role_pastor',
    name: 'Pastor',
    description: 'Sermon preparation, Bible research, notes, sermon archive, presentation approval',
    permissions: [
      'can_view_dashboard',
      'can_manage_bible',
      'can_manage_custom_scriptures',
      'can_edit_presentations',
      'can_manage_services',
      'can_manage_sermons',
      'can_export_sermons',
      'can_manage_ai',
      'can_view_analytics'
    ]
  },
  {
    id: 'role_media_director',
    name: 'Media Director',
    description: 'Full live production, screen routing, livestream, media, and presentations',
    permissions: [
      'can_view_dashboard',
      'can_manage_services',
      'can_edit_presentations',
      'can_control_live',
      'can_control_outputs',
      'can_manage_media',
      'can_manage_bible',
      'can_manage_songs',
      'can_manage_stream',
      'can_manage_ai',
      'can_manage_settings'
    ]
  },
  {
    id: 'role_presentation_operator',
    name: 'Presentation Operator',
    description: 'Live control room operator: preview, live, lyrics, scriptures, detection queue',
    permissions: [
      'can_view_dashboard',
      'can_control_live',
      'can_control_outputs',
      'can_view_bible',
      'can_view_songs',
      'can_view_media',
      'can_manage_custom_scriptures',
      'can_approve_ai_scriptures'
    ]
  },
  {
    id: 'role_worship_leader',
    name: 'Worship Leader',
    description: 'Songs library, lyrics structuring, setlists, and worship presentations',
    permissions: [
      'can_view_dashboard',
      'can_manage_songs',
      'can_edit_presentations',
      'can_view_bible'
    ]
  },
  {
    id: 'role_volunteer',
    name: 'Volunteer',
    description: 'Simple live slide advancement and assigned service tasks with safe boundaries',
    permissions: [
      'can_view_dashboard',
      'can_control_live'
    ]
  }
];

/**
 * Legacy naming migration (owner direction, 2026-12-04): the church-level
 * administration tier used to be called "Super Admin" (role
 * `role_super_admin`, permission `can_access_super_admin`). That name now
 * belongs ONLY to the platform owner — the one Super Admin. The church
 * tier is "Admin" (role `role_admin`, permission `can_access_admin`).
 * Installs created before the rename may carry the legacy values in
 * stored user records and role tables; these maps translate them on load
 * so nobody loses access in the rename.
 */
export const LEGACY_ROLE_ID_MAP = {
  role_super_admin: 'role_admin'
};

export const LEGACY_PERMISSION_ID_MAP = {
  can_access_super_admin: 'can_access_admin'
};

export function migrateRoleId(roleId) {
  return LEGACY_ROLE_ID_MAP[roleId] || roleId;
}

export function migratePermissionId(permissionId) {
  return LEGACY_PERMISSION_ID_MAP[permissionId] || permissionId;
}

/**
 * App RBAC role id (schema DEFAULT_ROLES) → the friendly label the product
 * shows for it. The account owner is "Admin (Owner)" and the church admin
 * tier is "Admin" — the same words the accounts side uses via
 * membershipRoleLabel (adminView.js); every other role shows its plain
 * DEFAULT_ROLES name. Raw role ids (e.g. "role_owner") must never reach the
 * screen: route every user-visible role display through this helper.
 * Display only — stored ids are unchanged.
 */
export function appRoleLabel(roleId) {
  const id = migrateRoleId(roleId || 'role_owner');
  switch (id) {
    case 'role_owner': return 'Admin (Owner)';
    case 'role_admin': return 'Admin';
    default: {
      const def = DEFAULT_ROLES.find((r) => r.id === id);
      if (def) return def.name;
      // Unknown id: prettify rather than print the raw stored value.
      return id.replace(/^role_/, '').replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
    }
  }
}

export const ALL_PERMISSIONS = [
  { id: 'can_manage_users', label: 'Manage Users & Permissions' },
  { id: 'can_manage_church', label: 'Manage Church Profile & Campuses' },
  { id: 'can_manage_bible', label: 'Manage Bible Translations & Books' },
  { id: 'can_manage_custom_scriptures', label: 'Create & Edit Custom Scriptures' },
  { id: 'can_manage_songs', label: 'Manage Worship Songs & Lyrics' },
  { id: 'can_manage_media', label: 'Manage Media Asset Library' },
  { id: 'can_manage_services', label: 'Plan & Build Service Timelines' },
  { id: 'can_edit_presentations', label: 'Create & Edit Presentation Slides' },
  { id: 'can_control_live', label: 'Control Live Broadcast & Outputs' },
  { id: 'can_control_outputs', label: 'Configure Display Screen Routing' },
  { id: 'can_manage_ai', label: 'Configure AI Speech & Autopilot Modes' },
  { id: 'can_approve_ai_scriptures', label: 'Approve AI Detected Scriptures' },
  { id: 'can_manage_stream', label: 'Control Livestream & Recording' },
  { id: 'can_manage_sermons', label: 'Manage Sermon Archive & Transcripts' },
  { id: 'can_export_sermons', label: 'Export Sermon Notes & Summaries' },
  { id: 'can_view_analytics', label: 'View Ministry & Service Analytics' },
  { id: 'can_manage_settings', label: 'Manage System & Control Room Settings' },
  { id: 'can_access_admin', label: 'Access Admin (API keys, integrations & data)' }
];

