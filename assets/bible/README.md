# Bundled Bible data — provenance and verification

Internal documentation for the offline Bible data assets shipped with
SCRINUS (`kjv.json`, `web.json`). These files are served as separate
static assets and seeded into the app's local database on first use; they
are not part of the JS bundle.

## Sources

Both translations were sourced from **eBible.org** (the eBible
project, Michael P. Johnson), in its Verse-Per-Line (VPL) distribution:

- KJV — `https://ebible.org/Scriptures/eng-kjv_vpl.zip`
  (`eng-kjv_vpl.txt`), the King James Version (1769 text).
- WEB — `https://ebible.org/Scriptures/eng-web_vpl.zip`
  (`eng-web_vpl.txt`), the World English Bible, from its publisher.

Retrieved 4 December 2026.

## Licence status

- **KJV**: public domain (outside UK Crown letters-patent claims, which
  do not apply to this use; the text itself is a 1769 work).
- **WEB**: dedicated to the public domain by its publisher (eBible.org
  states the World English Bible is not copyrighted).

No copyrighted translation (NIV, ESV, NLT, AMP, …) is bundled, offered
in the app's translation pickers, or substituted silently.

## Transformations applied during conversion

The VPL files contain more than the 66-book Protestant canon and some
print apparatus. The conversion (documented, wording-preserving):

1. **Canon filter** — deuterocanonical/apocryphal books present in the
   source files (Tobit, Judith, Wisdom, Sirach, 1–4 Maccabees, etc.)
   are excluded. SCRINUS bundles the 66-book canon only.
2. **KJV brackets** — square brackets marking translator-supplied words
   (e.g. "[was]") are removed, keeping the words themselves.
3. **KJV pilcrows** — the "¶" paragraph marks of the printed edition
   are removed; they are paragraph apparatus, not wording.

Verse text is otherwise byte-for-byte the source text, including psalm
superscriptions that the editions print as part of verse 1.

## Verification performed (4 December 2026)

- **Structure**: both files contain exactly 66 books and 1,189
  chapters; per-book chapter counts match the standard canon table for
  all 66 books in both translations; every chapter's verses are
  contiguous from 1 with no gaps.
- **Totals**: KJV = **31,102 verses** (the standard KJV count).
  WEB = **31,103 verse slots** — the difference is the Romans doxology:
  this WEB edition prints it at Romans 14:24–26 (and leaves 16:25 as an
  empty slot, exactly as in the source file) while the KJV prints it at
  Romans 16:25–27. Verified line-by-line against the source VPL.
- **KJV authenticity**: full-text comparison against an independent
  digitisation (scrollmapper/bible_databases KJV): 30,272 of 31,102
  verses identical after normalisation, a further 662 identical at word
  level (punctuation differs), and the remaining 168 are known printing
  variants (Psalm 119 acrostic headings, proper-name hyphenation and
  spelling variants between KJV printings). No wording corruption.
- **WEB authenticity**: spot checks against an independent WEB service
  (bible-api.com): Genesis 1:1, Proverbs 3:5, Proverbs 3:6, Obadiah 1:3,
  Jude 1:25, Nehemiah 3:1 and Revelation 22:21 match exactly; John 3:16
  and Romans 8:28 differ only by the publisher's later wording
  revisions, and Psalm 23:1 by the printed superscription.
  Proverbs 3:5–6 in this data is the genuine WEB text ("Trust in
  Yahweh with all your heart, and don't lean on your own
  understanding.") — not the KJV text the retired well-known-verse bank
  used to mislabel as WEB.
