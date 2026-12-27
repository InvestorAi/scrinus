/**
 * SCRINUS Song Library & Lyric Advancement View
 * Worship songs, structured sections (Verse, Chorus, Bridge), and live lyric broadcast.
 */

import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { liveStore } from '../../stores/liveStore.js';
import { eventBus } from '../../core/eventBus.js';
import { Modal } from '../../components/modal.js';
import { esc } from '../../core/html.js';

export class SongsView {
  static render() {
    return `
      <section class="page songs-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">WORSHIP PRESENTATION</span>
            <h1>Song Library & Lyrics</h1>
            <p class="subheading">Manage praise and worship lyrics structured by Verse, Chorus, Bridge, and Ending. Advance lyrics live during service.</p>
          </div>
          <div class="heading-actions">
            <button class="primary-button" id="btn-create-song">
              <span>＋</span> Add New Song
            </button>
            <button class="secondary-button" id="btn-song-setlist">
              Build Worship Setlist
            </button>
            <button class="secondary-button" id="btn-song-import">
              Import Songs
            </button>
            <button class="secondary-button" id="btn-song-export">
              Export Library
            </button>
            <input type="file" id="song-import-file" class="sr-only" tabindex="-1" aria-hidden="true"
              accept=".txt,.md,.cho,.chordpro,.crd,.xml,.json,text/plain,text/markdown,application/json,text/xml" />
          </div>
        </div>

        <div class="songs-workspace-grid">
          <!-- Left Column: Song List & Filter -->
          <div class="songs-list-panel panel">
            <div class="panel-header">
              <div>
                <span class="eyebrow">CHURCH REPERTOIRE</span>
                <h3>Songs</h3>
              </div>
              <span class="offline-label"><i></i> Cached Offline</span>
            </div>

            <div class="song-search-wrap">
              <label class="sr-only" for="song-search-input">Search songs by title, artist, or lyric phrase</label>
              <input type="text" id="song-search-input" placeholder="Search by title, artist, or lyric phrase..." />
            </div>

            <div class="songs-catalog" id="songs-catalog-list">
              <div class="loading-state">Loading songs...</div>
            </div>
          </div>

          <!-- Right Column: Active Song Lyric Staging & Advancement -->
          <div class="song-stager-panel panel">
            <div class="panel-header" id="active-song-header">
              <div>
                <span class="eyebrow">ACTIVE WORSHIP SELECTION</span>
                <h2 id="active-song-title">No song selected</h2>
                <small id="active-song-artist">Pick a song from your library</small>
              </div>
              <div class="heading-actions">
                <button class="secondary-button small" id="btn-active-song-edit">Edit Details</button>
                <button class="secondary-button small" id="btn-active-song-preview">Preview First Verse</button>
                <button class="primary-button small" id="btn-active-song-live">Go Live <span>→</span></button>
              </div>
            </div>

            <div class="song-sections-flow" id="song-sections-container">
              <div class="loading-state">Loading sections...</div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  static async attachEvents(container) {
    const catalogList = container.querySelector('#songs-catalog-list');
    const sectionsContainer = container.querySelector('#song-sections-container');
    const searchInput = container.querySelector('#song-search-input');

    let allSongs = await db.getAll(TABLE_NAMES.SONGS);
    let currentSong = allSongs[0] || null;
    let activeSectionIndex = 0;

    const renderSections = () => {
      if (!currentSong) {
        sectionsContainer.innerHTML = '<div class="empty-state-notice">Select or add a song to begin.</div>';
        return;
      }

      container.querySelector('#active-song-title').textContent = currentSong.title;
      container.querySelector('#active-song-artist').textContent = `${currentSong.artist || 'Unknown'} · Key: ${currentSong.key || 'C'} · ${currentSong.tempo || '70 BPM'}${currentSong.ccli ? ` · CCLI ${currentSong.ccli}` : ''}`;

      sectionsContainer.innerHTML = (currentSong.sections || [])
        .map(
          (sec, idx) => `
        <div class="lyric-section-card ${idx === activeSectionIndex ? 'active-section' : ''}" data-idx="${idx}" tabindex="0" role="button" aria-pressed="${idx === activeSectionIndex}" aria-label="Preview ${esc(sec.name)}">
          <div class="lyric-section-tag">
            <span class="section-type ${esc(sec.type)}">${esc(sec.name)}</span>
            <kbd>${idx + 1}</kbd>
          </div>
          <div class="lyric-lines">${esc(sec.lyrics).replace(/\n/g, '<br />')}</div>
          <div class="lyric-actions">
            <button class="secondary-button small sec-btn-preview">Preview</button>
            <button class="primary-button small sec-btn-live">Go Live <span>→</span></button>
          </div>
        </div>
      `
        )
        .join('');

      sectionsContainer.querySelectorAll('.lyric-section-card').forEach((card) => {
        const idx = parseInt(card.dataset.idx, 10);
        const sec = currentSong.sections[idx];

        card.addEventListener('click', (e) => {
          if (e.target.tagName.toLowerCase() === 'button') return;
          activeSectionIndex = idx;
          renderSections();
          sendSectionToPreview(sec);
        });
        card.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          if (e.target.tagName.toLowerCase() === 'button') return;
          e.preventDefault();
          activeSectionIndex = idx;
          renderSections();
          sendSectionToPreview(sec);
        });

        card.querySelector('.sec-btn-preview')?.addEventListener('click', () => {
          activeSectionIndex = idx;
          renderSections();
          sendSectionToPreview(sec);
        });

        card.querySelector('.sec-btn-live')?.addEventListener('click', () => {
          activeSectionIndex = idx;
          renderSections();
          sendSectionToLive(sec);
        });
      });
    };

    // Build Worship Setlist — adds the chosen songs to the Service timeline
    // as Worship moments (previously this button had no handler at all).
    container.querySelector('#btn-song-setlist')?.addEventListener('click', () => {
      if (!allSongs || allSongs.length === 0) {
        eventBus.emit('toast:notify', { type: 'info', title: 'No Songs Yet', message: 'Add songs to your library first, then build a setlist from them.' });
        return;
      }
      Modal.open({
        title: 'Build Worship Setlist',
        content: `
          <p style="margin-bottom:10px;">Pick the songs for this service. They will be added to the <strong>Service timeline</strong> as Worship moments, in the order listed.</p>
          <div class="setlist-picker-list">
            ${allSongs.map((song, i) => `
              <label style="display:flex; gap:10px; align-items:center; padding:8px 10px; border:1px solid rgba(255,255,255,0.08); border-radius:8px; margin-bottom:6px; cursor:pointer;">
                <input type="checkbox" class="setlist-song-check" value="${esc(song.title)}" ${i < 5 ? 'checked' : ''} />
                <span><strong>${esc(song.title)}</strong> <small style="color:#94a3b8;">${esc(song.artist || '')}</small></span>
              </label>`).join('')}
          </div>`,
        confirmText: 'Add to Service Timeline',
        onConfirm: async () => {
          const picked = [...document.querySelectorAll('.setlist-song-check:checked')].map((c) => c.value);
          if (picked.length === 0) {
            eventBus.emit('toast:notify', { type: 'warning', title: 'Nothing Picked', message: 'Tick at least one song for the setlist.' });
            return;
          }
          for (const title of picked) {
            const song = allSongs.find((x) => x.title === title);
            await db.set(TABLE_NAMES.SERVICE_ITEMS, {
              id: 'item_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
              title: `Worship — ${title}`,
              time: '',
              type: 'Worship',
              duration: '5m',
              notes: song ? [song.artist, song.key ? `Key ${song.key}` : ''].filter(Boolean).join(' · ') : '',
              status: 'Ready'
            });
          }
          eventBus.emit('toast:notify', { type: 'success', title: 'Setlist Added', message: `${picked.length} song(s) added to the Service timeline. Open Service to arrange them.` });
        }
      });
    });

    const sendSectionToPreview = (sec) => {
      liveStore.setPreview({
        type: 'lyrics',
        title: `${currentSong.title} — ${sec.name}`,
        subtitle: `${currentSong.artist} · Worship`,
        text: sec.lyrics,
        speakerNotes: `Section: ${sec.name} (${currentSong.key})`
      }, 'Song Stager');
    };

    const sendSectionToLive = (sec) => {
      const liveTitle = `${currentSong.title} — ${sec.name}`;
      liveStore.goLive({
        type: 'lyrics',
        title: liveTitle,
        subtitle: `${currentSong.artist} · Worship`,
        text: sec.lyrics,
        speakerNotes: `Section: ${sec.name} (${currentSong.key})`
      }, 'Song Stager');
      // CCLI usage log: one entry per song actually taken live from this
      // library. goLive can be refused (permissions / emergency), so log
      // only when the live output really carries this section now.
      if (liveStore.getState().currentLive?.title === liveTitle) {
        db.set(TABLE_NAMES.SONG_USAGE, {
          id: 'usage_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
          songId: currentSong.id,
          songTitle: currentSong.title,
          ccli: currentSong.ccli || '',
          section: sec.name,
          at: new Date().toISOString(),
          context: 'Songs — Song Stager'
        }).catch(() => {});
      }
    };

    const renderCatalog = (filter = '') => {
      const lower = filter.toLowerCase();
      const filtered = allSongs.filter(
        (s) => s.title.toLowerCase().includes(lower) || s.artist.toLowerCase().includes(lower)
      );

      if (filtered.length === 0) {
        catalogList.innerHTML = '<div class="empty-state-notice">No songs yet — add your first song.</div>';
        return;
      }

      catalogList.innerHTML = filtered
        .map(
          (s) => `
        <div class="song-item-row ${currentSong && currentSong.id === s.id ? 'selected' : ''}" data-id="${esc(s.id)}" tabindex="0" role="button" aria-pressed="${!!(currentSong && currentSong.id === s.id)}" aria-label="Select ${esc(s.title)}">
          <div class="song-icon">♫</div>
          <div class="song-item-info">
            <strong>${esc(s.title)}</strong>
            <small>${esc(s.artist)} · ${s.sections.length} sections${s.ccli ? ` · CCLI ${esc(s.ccli)}` : ''}</small>
          </div>
          <span class="song-key-badge">${esc(s.key || 'C')}</span>
        </div>
      `
        )
        .join('');

      catalogList.querySelectorAll('.song-item-row').forEach((row) => {
        const pick = () => {
          const id = row.dataset.id;
          currentSong = allSongs.find((s) => s.id === id);
          activeSectionIndex = 0;
          renderCatalog(searchInput ? searchInput.value : '');
          renderSections();
        };
        row.addEventListener('click', pick);
        row.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); }
        });
      });
    };

    searchInput?.addEventListener('input', (e) => {
      renderCatalog(e.target.value);
    });

    // Edit Details: title/artist/key/tempo/CCLI for the selected song.
    // Lyrics sections are deliberately NOT edited here (this form never
    // rewrites them), so adding a CCLI number to an existing song can
    // never damage its lyrics.
    container.querySelector('#btn-active-song-edit')?.addEventListener('click', () => {
      if (!currentSong) {
        eventBus.emit('toast:notify', { type: 'info', title: 'No Song Selected', message: 'Pick a song from the library first.' });
        return;
      }
      const song = currentSong;
      Modal.open({
        title: 'Edit Song Details',
        content: `
          <div class="song-create-form">
            <div class="form-grid">
              <label>Song Title
                <input id="modal-song-title" value="${esc(song.title)}" required />
              </label>
              <label>Artist / Collective
                <input id="modal-song-artist" value="${esc(song.artist || '')}" />
              </label>
            </div>
            <div class="form-grid">
              <label>Musical Key
                <input id="modal-song-key" value="${esc(song.key || '')}" />
              </label>
              <label>Tempo / BPM
                <input id="modal-song-bpm" value="${esc(song.tempo || '')}" />
              </label>
            </div>
            <label>CCLI Number <small style="color:#94a3b8;">(optional — recorded in the song usage report each time this song is taken live)</small>
              <input id="modal-song-ccli" value="${esc(song.ccli || '')}" placeholder="e.g. 7056543" />
            </label>
          </div>
        `,
        confirmText: 'Save Details',
        onConfirm: async () => {
          const title = document.getElementById('modal-song-title')?.value?.trim();
          if (!title) {
            eventBus.emit('toast:notify', { type: 'warning', title: 'Title Required', message: 'Please enter a song title.' });
            return;
          }
          const updated = {
            ...song,
            title,
            artist: document.getElementById('modal-song-artist')?.value?.trim() || song.artist,
            key: document.getElementById('modal-song-key')?.value?.trim() || song.key,
            tempo: document.getElementById('modal-song-bpm')?.value?.trim() || song.tempo,
            ccli: document.getElementById('modal-song-ccli')?.value?.trim() || ''
          };
          await db.set(TABLE_NAMES.SONGS, updated);
          const idx = allSongs.findIndex((s) => s.id === updated.id);
          if (idx >= 0) allSongs[idx] = updated;
          currentSong = updated;
          renderCatalog(searchInput ? searchInput.value : '');
          renderSections();
          eventBus.emit('toast:notify', { type: 'success', title: 'Song Updated', message: `${title} details saved.` });
        }
      });
    });

    container.querySelector('#btn-active-song-preview')?.addEventListener('click', () => {
      if (currentSong && currentSong.sections[0]) {
        sendSectionToPreview(currentSong.sections[0]);
      }
    });

    container.querySelector('#btn-active-song-live')?.addEventListener('click', () => {
      if (currentSong && currentSong.sections[activeSectionIndex]) {
        sendSectionToLive(currentSong.sections[activeSectionIndex]);
      }
    });

    container.querySelector('#btn-create-song')?.addEventListener('click', () => {
      Modal.open({
        title: 'Add Worship Song',
        content: `
          <div class="song-create-form">
            <div class="form-grid">
              <label>Song Title
                <input id="modal-song-title" placeholder="e.g. Build My Life" required />
              </label>
              <label>Artist / Collective
                <input id="modal-song-artist" placeholder="e.g. Housefires / Pat Barrett" required />
              </label>
            </div>
            <div class="form-grid">
              <label>Musical Key
                <input id="modal-song-key" placeholder="e.g. D" />
              </label>
              <label>Tempo / BPM
                <input id="modal-song-bpm" placeholder="e.g. 68 BPM" />
              </label>
            </div>
            <label>CCLI Number <small style="color:#94a3b8;">(optional — recorded in the song usage report each time this song is taken live)</small>
              <input id="modal-song-ccli" placeholder="e.g. 7056543" />
            </label>
            <label>Verse 1 Lyrics
              <textarea id="modal-song-v1" rows="3" placeholder="Type or paste the verse lyrics..." style="width:100%; border:1px solid #d1d9d7; border-radius:4px; padding:10px; font-family:inherit;"></textarea>
            </label>
            <label>Chorus Lyrics
              <textarea id="modal-song-ch" rows="3" placeholder="Type or paste the chorus lyrics..." style="width:100%; border:1px solid #d1d9d7; border-radius:4px; padding:10px; font-family:inherit;"></textarea>
            </label>
          </div>
        `,
        confirmText: 'Save Song',
        onConfirm: async () => {
          const title = document.getElementById('modal-song-title')?.value?.trim();
          const artist = document.getElementById('modal-song-artist')?.value?.trim();
          const key = document.getElementById('modal-song-key')?.value?.trim() || 'C';
          const tempo = document.getElementById('modal-song-bpm')?.value?.trim() || '70 BPM';
          const ccli = document.getElementById('modal-song-ccli')?.value?.trim() || '';
          const v1 = document.getElementById('modal-song-v1')?.value?.trim();
          const ch = document.getElementById('modal-song-ch')?.value?.trim();

          if (!title) {
            eventBus.emit('toast:notify', { type: 'warning', title: 'Title Required', message: 'Please enter a song title.' });
            return;
          }

          const sections = [];
          if (v1) sections.push({ id: 'sec_' + Date.now() + '_1', name: 'Verse 1', type: 'verse', lyrics: v1 });
          if (ch) sections.push({ id: 'sec_' + Date.now() + '_2', name: 'Chorus', type: 'chorus', lyrics: ch });
          if (sections.length === 0) {
            sections.push({ id: 'sec_' + Date.now() + '_1', name: 'Verse 1', type: 'verse', lyrics: 'Enter lyrics here...' });
          }

          const newSong = {
            id: 'song_' + Date.now(),
            title,
            artist: artist || 'Church Worship Team',
            key,
            tempo,
            ccli,
            tags: ['Worship'],
            sections
          };

          await db.set(TABLE_NAMES.SONGS, newSong);
          allSongs.push(newSong);
          currentSong = newSong;
          activeSectionIndex = 0;
          renderCatalog();
          renderSections();
          eventBus.emit('toast:notify', { type: 'success', title: 'Song Added', message: `${title} added to library.` });
        }
      });
    });


    // ---- Song import / export (2026-12-27) ----
    // Imports the church's OWN lyric files, parsed on this device:
    // plain text / Markdown with [Verse 1] [Chorus] headings (or blank
    // lines between sections), ChordPro ({title:}, {artist:}, {key:},
    // {start_of_chorus}… chords in [brackets] are stripped), OpenLyrics
    // XML, and Scrinus library JSON (the Export format below, one song
    // or many). No licensed catalogue is fetched or claimed — the file
    // the operator picks is the only source. Duplicates (same title and
    // artist, case-insensitive) are skipped and reported, never doubled.
    const MAX_IMPORT_BYTES = 512 * 1024;
    const MAX_IMPORT_SONGS = 200;
    const cleanLine = (v, n = 200) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const sectionType = (name) => {
      const n = String(name || '').toLowerCase();
      if (n.includes('chorus')) return 'chorus';
      if (n.includes('bridge')) return 'bridge';
      if (n.includes('pre')) return 'pre-chorus';
      if (n.includes('ending') || n.includes('outro') || n.includes('tag')) return 'ending';
      if (n.includes('intro')) return 'intro';
      return 'verse';
    };
    const makeSections = (raw) => raw
      .map((sec, i) => ({
        id: 'sec_' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2, 6),
        name: cleanLine(sec.name, 60) || `Section ${i + 1}`,
        type: sectionType(sec.name),
        lyrics: String(sec.lyrics || '').replace(/\r\n/g, '\n').trim().slice(0, 8000)
      }))
      .filter((sec) => sec.lyrics)
      .slice(0, 40);
    const normaliseSong = (raw, fallbackTitle) => {
      if (!raw || typeof raw !== 'object') return null;
      const sections = makeSections(Array.isArray(raw.sections) ? raw.sections : []);
      if (!sections.length) return null;
      return {
        id: 'song_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
        title: cleanLine(raw.title, 160) || fallbackTitle || 'Untitled Song',
        artist: cleanLine(raw.artist, 160) || 'Church Worship Team',
        key: cleanLine(raw.key, 20) || 'C',
        tempo: cleanLine(raw.tempo, 30) || '70 BPM',
        ccli: cleanLine(raw.ccli, 30),
        tags: ['Worship', 'Imported'],
        sections
      };
    };
    const parseTextSong = (text, fallbackTitle) => {
      const lines = text.replace(/\r\n/g, '\n').split('\n');
      let title = '', artist = '', key = '', tempo = '', ccli = '';
      const sections = [];
      let current = null;
      const push = () => { if (current && current.lyrics.trim()) sections.push(current); current = null; };
      for (const rawLine of lines) {
        const line = rawLine.trim();
        const meta = line.match(/^(title|artist|author|key|tempo|bpm|ccli)\s*:\s*(.+)$/i);
        if (meta && !sections.length && !current) {
          const v = meta[2].trim();
          const k = meta[1].toLowerCase();
          if (k === 'title') title = v;
          else if (k === 'artist' || k === 'author') artist = v;
          else if (k === 'key') key = v;
          else if (k === 'ccli') ccli = v;
          else tempo = /bpm/i.test(v) ? v : `${v} BPM`;
          continue;
        }
        const head = line.match(/^\[([^\]]{1,60})\]$/) || line.match(/^#{1,3}\s+(.{1,60})$/);
        if (head && /(verse|chorus|bridge|pre|intro|ending|outro|tag|refrain)/i.test(head[1])) {
          push();
          current = { name: head[1].trim(), lyrics: '' };
          continue;
        }
        if (!line) {
          // A blank line ends an unheaded section; headed sections keep going.
          if (current && !current.headed && current.lyrics.trim()) push();
          else if (current) current.lyrics += '\n';
          continue;
        }
        if (!current) current = { name: `Verse ${sections.length + 1}`, lyrics: '' };
        if (head) current.headed = true;
        current.lyrics += (current.lyrics ? '\n' : '') + rawLine.replace(/\s+$/, '');
      }
      push();
      return normaliseSong({ title, artist, key, tempo, ccli, sections }, fallbackTitle);
    };
    const parseChordPro = (text, fallbackTitle) => {
      let title = '', artist = '', key = '', tempo = '', ccli = '';
      const sections = [];
      let current = null;
      const push = () => { if (current && current.lyrics.trim()) sections.push(current); current = null; };
      for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
        const dir = rawLine.trim().match(/^\{\s*([a-z_]+)\s*(?::\s*([^}]*))?\}$/i);
        if (dir) {
          const name = dir[1].toLowerCase();
          const value = (dir[2] || '').trim();
          if (name === 'title' || name === 't') title = value;
          else if (name === 'artist' || name === 'composer' || name === 'author') artist = value;
          else if (name === 'key') key = value;
          else if (name === 'tempo') tempo = /bpm/i.test(value) ? value : `${value} BPM`;
          else if (name === 'ccli') ccli = value;
          else if (name.startsWith('start_of_')) {
            push();
            const kind = name.replace('start_of_', '').replace(/_/g, ' ');
            current = { name: value || kind.replace(/\b\w/g, (c) => c.toUpperCase()), lyrics: '' };
          } else if (name.startsWith('end_of_')) push();
          else if (name === 'comment' || name === 'c') {
            if (/(verse|chorus|bridge|pre|intro|ending|outro|tag|refrain)/i.test(value)) {
              push();
              current = { name: value, lyrics: '' };
            }
          }
          continue;
        }
        const lyric = rawLine.replace(/\[[^\]]{1,12}\]/g, '').replace(/\s+$/, '');
        if (!lyric.trim()) { if (current) current.lyrics += '\n'; continue; }
        if (!current) current = { name: `Verse ${sections.length + 1}`, lyrics: '' };
        current.lyrics += (current.lyrics ? '\n' : '') + lyric;
      }
      push();
      return normaliseSong({ title, artist, key, tempo, ccli, sections }, fallbackTitle);
    };
    const parseOpenLyrics = (text, fallbackTitle) => {
      // Browser DOMParser does not resolve external entities; text is
      // read with textContent only and re-escaped on render by esc().
      const doc = new DOMParser().parseFromString(text, 'text/xml');
      if (doc.querySelector('parsererror')) return null;
      const pick = (sel) => doc.querySelector(sel)?.textContent?.trim() || '';
      const sections = [...doc.querySelectorAll('lyrics verse')].map((verse, i) => {
        const name = verse.getAttribute('name') || `Verse ${i + 1}`;
        const lyrics = [...verse.querySelectorAll('lines')].map((l) =>
          [...l.childNodes].map((n) => (n.nodeName === 'br' ? '\n' : n.textContent || '')).join('')
        ).join('\n').trim();
        return { name: name.replace(/^v(\d+)$/i, 'Verse $1').replace(/^c(\d*)$/i, 'Chorus $1').trim(), lyrics };
      });
      return normaliseSong({
        title: pick('properties titles title'),
        artist: pick('properties authors author'),
        key: pick('properties key'),
        tempo: pick('properties tempo'),
        ccli: pick('properties ccliNo'),
        sections
      }, fallbackTitle);
    };
    const parseImport = (text, fileName) => {
      const fallbackTitle = cleanLine(fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '), 160);
      const lower = fileName.toLowerCase();
      if (lower.endsWith('.json')) {
        const data = JSON.parse(text);
        const list = Array.isArray(data) ? data : (Array.isArray(data?.songs) ? data.songs : [data]);
        return list.slice(0, MAX_IMPORT_SONGS).map((raw) => normaliseSong(raw, fallbackTitle)).filter(Boolean);
      }
      if (lower.endsWith('.xml')) {
        const song = parseOpenLyrics(text, fallbackTitle);
        return song ? [song] : [];
      }
      if (/\.(cho|chordpro|crd)$/.test(lower) || /^\s*\{/.test(text)) {
        const song = parseChordPro(text, fallbackTitle);
        return song ? [song] : [];
      }
      const song = parseTextSong(text, fallbackTitle);
      return song ? [song] : [];
    };

    const importInput = container.querySelector('#song-import-file');
    container.querySelector('#btn-song-import')?.addEventListener('click', () => {
      Modal.open({
        title: 'Import Songs',
        content: `
          <p style="margin-bottom:10px;">Bring in lyric files your church already has. Scrinus reads them on this device — nothing is uploaded.</p>
          <ul style="margin:0 0 10px 18px;line-height:1.7;">
            <li><strong>Text / Markdown</strong> — put <code>[Verse 1]</code>, <code>[Chorus]</code> headings above each part, or leave a blank line between parts. Optional first lines: <code>Title:</code>, <code>Artist:</code>, <code>Key:</code>, <code>CCLI:</code></li>
            <li><strong>ChordPro</strong> (.cho) — title, artist and key are read; chords are removed from the lyrics.</li>
            <li><strong>OpenLyrics</strong> (.xml) — verses and chorus as stored in the file.</li>
            <li><strong>Scrinus JSON</strong> — a library you exported from Scrinus, one song or many.</li>
          </ul>
          <p style="margin:0;">Songs already in the library (same title and artist) are skipped, so importing twice does not double your library.</p>`,
        confirmText: 'Choose File',
        onConfirm: () => importInput?.click()
      });
    });
    importInput?.addEventListener('change', async () => {
      const file = importInput.files && importInput.files[0];
      importInput.value = '';
      if (!file) return;
      if (file.size > MAX_IMPORT_BYTES) {
        eventBus.emit('toast:notify', { type: 'warning', title: 'File Too Large', message: 'Song files are limited to 512 KB. Split a big library file and import it in parts.' });
        return;
      }
      let songs = [];
      try {
        songs = parseImport(await file.text(), file.name);
      } catch (e) {
        songs = [];
      }
      if (!songs.length) {
        eventBus.emit('toast:notify', { type: 'warning', title: 'Nothing Imported', message: 'Scrinus could not find song lyrics in that file. Check it is a text, ChordPro, OpenLyrics or Scrinus JSON file with lyrics inside.' });
        return;
      }
      const known = new Set(allSongs.map((x) => `${String(x.title).toLowerCase()}|${String(x.artist || '').toLowerCase()}`));
      let added = 0, skipped = 0;
      for (const song of songs) {
        const key = `${song.title.toLowerCase()}|${song.artist.toLowerCase()}`;
        if (known.has(key)) { skipped++; continue; }
        known.add(key);
        await db.set(TABLE_NAMES.SONGS, song);
        allSongs.push(song);
        added++;
        if (added === 1) { currentSong = song; activeSectionIndex = 0; }
      }
      renderCatalog(searchInput ? searchInput.value : '');
      renderSections();
      eventBus.emit('toast:notify', {
        type: added ? 'success' : 'info',
        title: added ? 'Songs Imported' : 'Already In Library',
        message: `${added} song(s) added${skipped ? `, ${skipped} skipped as duplicates` : ''}. Open a song to check its sections before Sunday.`
      });
    });
    container.querySelector('#btn-song-export')?.addEventListener('click', () => {
      if (!allSongs.length) {
        eventBus.emit('toast:notify', { type: 'info', title: 'No Songs Yet', message: 'Add or import songs first, then export the library.' });
        return;
      }
      const payload = {
        format: 'scrinus-song-library',
        version: 1,
        exportedAt: new Date().toISOString(),
        songs: allSongs.map(({ title, artist, key, tempo, ccli, sections }) => ({
          title, artist, key, tempo, ccli,
          sections: (sections || []).map(({ name, type, lyrics }) => ({ name, type, lyrics }))
        }))
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `scrinus-songs-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      eventBus.emit('toast:notify', { type: 'success', title: 'Library Exported', message: `${allSongs.length} song(s) saved as a JSON file on this device. Import it on another computer to move the library.` });
    });

    renderCatalog();
    renderSections();
  }
}

