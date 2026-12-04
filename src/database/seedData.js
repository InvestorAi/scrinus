/**
 * SCRINUS Reference Data
 * The public-domain Bible translations bundled with the product (the offline
 * Bible itself — real product content, not sample data).
 *
 * Production rule (2026-12-04): a fresh install starts EMPTY. There is no
 * seeded library content — no songs, no service plans, no presentations, no
 * custom scriptures, no media. Churches add their own real content.
 */

export const SEED_BIBLES = [
  {
    // Every IndexedDB store uses keyPath 'id' — a seed row without one makes
    // put() throw and aborts the whole seed transaction (audit 2026-12-04).
    id: 'WEB',
    code: 'WEB',
    name: 'World English Bible',
    language: 'English',
    isDefault: true,
    copyright: 'Public Domain'
  },
  {
    id: 'KJV',
    code: 'KJV',
    name: 'King James Version',
    language: 'English',
    isDefault: false,
    copyright: 'Public Domain'
  }
];

// The 33-record subset seed (SEED_VERSES) was RETIRED on 2026-12-04: the
// full KJV + WEB text now ships as data assets (assets/bible/*.json) and is
// seeded into bible_verses by BibleData.seedDatabase(). Only the legacy
// row ids remain, so the full-Bible seeder can delete the old subset rows
// from existing installs (they would otherwise duplicate full-text rows
// in library search). No verse text lives here any more.
export const LEGACY_SEED_VERSE_IDS = [
  'v_john_3_16',
  'v_john_3_17',
  'v_john_1_1',
  'v_john_14_6',
  'v_john_10_10',
  'v_rom_8_28',
  'v_rom_8_31',
  'v_rom_10_17',
  'v_rom_12_1',
  'v_rom_12_2',
  'v_ps_23_1',
  'v_ps_23_2',
  'v_ps_23_3',
  'v_ps_23_4',
  'v_ps_91_1',
  'v_ps_100_1',
  'v_ps_119_105',
  'v_isa_40_31',
  'v_isa_41_10',
  'v_heb_11_1',
  'v_heb_11_6',
  'v_heb_12_2',
  'v_phil_4_13',
  'v_phil_4_6',
  'v_phil_4_7',
  'v_2cor_5_7',
  'v_2cor_12_9',
  'v_prov_3_5',
  'v_prov_3_6',
  'v_gen_1_1',
  'v_gen_1_3',
  'v_matt_6_33',
  'v_matt_28_19'
];
