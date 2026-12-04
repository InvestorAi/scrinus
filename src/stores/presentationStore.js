/**
 * SCRINUS Presentation Store
 * Presentation decks, slide canvas models, aspect ratio settings, and slide element layers.
 */

import { liveStore } from './liveStore.js';
import { eventBus } from '../core/eventBus.js';
import { db } from '../database/db.js';
import { TABLE_NAMES } from '../database/schema.js';

// The working deck lives in the presentations table under this fixed row
// id (one current deck per device). Decks used to exist only in memory —
// every reload silently reset the editor to a blank deck (audit §4.5,
// 2026-12-04).
const DECK_ROW_ID = 'current_deck';

// A fresh install opens the editor on a blank, unsaved deck — one empty
// slide the operator can start typing on. No sample sermon deck is shipped
// or persisted. (Production pass, 2026-12-04.)
function blankPresentation() {
  return {
    id: 'pres_untitled',
    title: 'Untitled Presentation',
    speaker: '',
    aspectRatio: '16:9',
    theme: 'dark-broadcast',
    slides: [
      {
        id: 'slide_1',
        title: 'Title Slide',
        type: 'title',
        bgType: 'color',
        bgColor: '#0a1f3d',
        elements: [
          { type: 'heading', text: '' },
          { type: 'subheading', text: '' }
        ],
        notes: ''
      }
    ]
  };
}

class PresentationStore {
  constructor() {
    this.currentPresentation = blankPresentation();
    this.activeSlideIndex = 0;
    this.aspectRatio = '16:9';
    this.theme = 'dark-broadcast';
    this.listeners = new Set();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this.listeners.forEach((listener) => listener(this.getState()));
    eventBus.emit('presentation:changed', this.getState());
    this.persistDeck();
  }

  /**
   * Debounced save of the working deck to IndexedDB. Every mutation path
   * in this store funnels through notify(), so the deck on disk is never
   * more than a keystroke behind — and a reload restores it exactly.
   */
  persistDeck() {
    // Boot-order guard: until the saved deck has been loaded, a stray
    // notify() (e.g. from the first render) must never overwrite it with
    // the blank starter deck.
    if (!this._deckLoaded) return;
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(async () => {
      try {
        await db.set(TABLE_NAMES.PRESENTATIONS, {
          id: DECK_ROW_ID,
          deckId: this.currentPresentation.id,
          title: this.currentPresentation.title,
          speaker: this.currentPresentation.speaker || '',
          aspectRatio: this.aspectRatio,
          theme: this.currentPresentation.theme || 'dark-broadcast',
          slides: this.currentPresentation.slides,
          activeSlideIndex: this.activeSlideIndex,
          savedAt: new Date().toISOString()
        });
      } catch (e) {
        console.warn('[SCRINUS Decks] Could not persist the working deck:', e);
      }
    }, 400);
  }

  /**
   * Restore the saved working deck (called once at boot, after db.init()).
   * No saved row → the blank starter deck stands; nothing is invented.
   */
  async loadPersistedDeck() {
    let restored = false;
    try {
      const row = await db.getById(TABLE_NAMES.PRESENTATIONS, DECK_ROW_ID);
      if (row && Array.isArray(row.slides) && row.slides.length > 0) {
        restored = true;
        this.currentPresentation = {
          id: row.deckId || 'pres_untitled',
          title: row.title || 'Untitled Presentation',
          speaker: row.speaker || '',
          aspectRatio: row.aspectRatio || '16:9',
          theme: row.theme || 'dark-broadcast',
          slides: row.slides
        };
        this.aspectRatio = row.aspectRatio || this.aspectRatio;
        this.activeSlideIndex = Math.min(Math.max(0, row.activeSlideIndex || 0), row.slides.length - 1);
      }
    } catch (e) {
      console.warn('[SCRINUS Decks] Saved deck could not be restored:', e);
    } finally {
      this._deckLoaded = true;
    }
    // The shell (and possibly the Present view itself) renders before the
    // database finishes opening, so a view already on screen may be
    // showing the blank starter deck. Announce the restore so the router
    // re-renders whatever is current with the real deck.
    if (restored) eventBus.emit('view:refresh');
  }

  getState() {
    return {
      currentPresentation: this.currentPresentation,
      activeSlideIndex: this.activeSlideIndex,
      activeSlide: this.getActiveSlide(),
      aspectRatio: this.aspectRatio,
      theme: this.theme
    };
  }

  getActiveSlide() {
    return this.currentPresentation.slides[this.activeSlideIndex] || this.currentPresentation.slides[0];
  }

  setActiveSlideIndex(index) {
    if (index >= 0 && index < this.currentPresentation.slides.length) {
      this.activeSlideIndex = index;
      const slide = this.getActiveSlide();
      this.notify();
      this.previewSlide(slide);
    }
  }

  previewSlide(slide) {
    liveStore.setPreview({
      type: 'presentation_slide',
      title: slide.title,
      subtitle: `${this.currentPresentation.title} · Slide ${this.activeSlideIndex + 1}`,
      text: slide.elements.map((e) => e.text).join('\n\n'),
      elements: slide.elements,
      slideType: slide.type,
      bgColor: slide.bgColor,
      speakerNotes: slide.notes || ''
    }, 'Presentation Editor');
  }

  sendSlideLive(slide) {
    liveStore.goLive({
      type: 'presentation_slide',
      title: slide.title,
      subtitle: `${this.currentPresentation.title} · Slide ${this.activeSlideIndex + 1}`,
      text: slide.elements.map((e) => e.text).join('\n\n'),
      elements: slide.elements,
      slideType: slide.type,
      bgColor: slide.bgColor,
      speakerNotes: slide.notes || ''
    }, 'Presentation Editor');
  }

  nextSlide() {
    if (this.activeSlideIndex < this.currentPresentation.slides.length - 1) {
      this.setActiveSlideIndex(this.activeSlideIndex + 1);
      this.sendSlideLive(this.getActiveSlide());
    }
  }

  previousSlide() {
    if (this.activeSlideIndex > 0) {
      this.setActiveSlideIndex(this.activeSlideIndex - 1);
      this.sendSlideLive(this.getActiveSlide());
    }
  }

  addSlide(type = 'point') {
    const newSlide = {
      id: 'slide_' + Date.now(),
      title: `Slide ${this.currentPresentation.slides.length + 1}`,
      type,
      bgType: 'color',
      bgColor: '#141e24',
      elements: [
        { type: 'heading', text: 'New Teaching Point' },
        { type: 'body', text: 'Click here to edit sermon notes or presentation body copy.' }
      ],
      notes: 'Notes for speaker display'
    };
    this.currentPresentation.slides.push(newSlide);
    this.activeSlideIndex = this.currentPresentation.slides.length - 1;
    this.notify();
  }

  duplicateSlide(index) {
    const target = this.currentPresentation.slides[index];
    if (!target) return;
    const cloned = JSON.parse(JSON.stringify(target));
    cloned.id = 'slide_' + Date.now();
    cloned.title += ' (Copy)';
    this.currentPresentation.slides.splice(index + 1, 0, cloned);
    this.activeSlideIndex = index + 1;
    this.notify();
  }

  deleteSlide(index) {
    if (this.currentPresentation.slides.length <= 1) return;
    this.currentPresentation.slides.splice(index, 1);
    if (this.activeSlideIndex >= this.currentPresentation.slides.length) {
      this.activeSlideIndex = this.currentPresentation.slides.length - 1;
    }
    this.notify();
  }

  updateActiveSlideElements(elements) {
    const slide = this.getActiveSlide();
    if (slide) {
      slide.elements = elements;
      this.notify();
      this.previewSlide(slide);
    }
  }

  updateActiveSlideNotes(notes) {
    const slide = this.getActiveSlide();
    if (slide) {
      slide.notes = notes;
      this.notify();
    }
  }

  setAspectRatio(ratio) {
    this.aspectRatio = ratio;
    this.notify();
  }
}

export const presentationStore = new PresentationStore();

