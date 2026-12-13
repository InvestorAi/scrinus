/**
 * SCRINUS AI Presentation Builder
 * Automatically drafts complete sermon presentation decks from topics, scriptures, and homiletic points.
 */

import { presentationStore } from '../../stores/presentationStore.js';
import { appStore } from '../../stores/appStore.js';
import { db } from '../../database/db.js';
import { TABLE_NAMES } from '../../database/schema.js';
import { Modal } from '../../components/modal.js';
import { eventBus } from '../../core/eventBus.js';
import { PlanService } from '../../core/plans.js';
import { esc } from '../../core/html.js';

export class AIPresentationBuilder {
  static open() {
    // PLAN GATE (2026-12-06): AI deck building is part of the AI suite (Pro).
    if (!PlanService.requireFeature('ai_suite', 'open the AI presentation builder')) return;
    const { church } = appStore.getState();

    const formHtml = `
      <div class="ai-pres-builder-modal">
        <div class="ai-builder-intro">
          <div class="builder-icon">✳</div>
          <div>
            <strong>AI Sermon Deck Architect</strong>
            <p>Generate a broadcast presentation draft from your topic — title slide, your scripture anchors, and blank point slides ready for your own points.</p>
          </div>
        </div>

        <div class="form-grid" style="margin-top:16px;">
          <label>Sermon Topic / Title
            <input id="builder-topic" placeholder="e.g. Your sermon title" required />
          </label>
          <label>Preacher Name
            <input id="builder-preacher" placeholder="Preacher Name" value="${esc(church.pastor)}" required />
          </label>
        </div>

        <div class="form-grid">
          <label>Anchor Scripture References (Comma-separated)
            <input id="builder-scriptures" placeholder="e.g. Romans 8:28, Hebrews 11:1" required />
          </label>
          <label>Visual Theme Mode
            <select id="builder-theme">
              <option value="dark-broadcast" selected>Swiss Broadcast Dark (LED Wall Optimized)</option>
              <option value="radiant-gold">Radiant Amber & Charcoal</option>
              <option value="deep-sapphire">Deep Sapphire Sanctuary</option>
            </select>
          </label>
        </div>

        <label>Primary Homiletic Focus & Subtitle
          <input id="builder-focus" placeholder="e.g. The one idea the congregation should leave with" />
        </label>
      </div>
    `;

    Modal.open({
      title: 'AI Presentation Generator',
      content: formHtml,
      confirmText: 'Generate Deck ✳',
      width: '640px',
      onConfirm: async () => {
        const topic = document.getElementById('builder-topic')?.value?.trim() || 'Untitled Sermon';
        const preacher = document.getElementById('builder-preacher')?.value?.trim() || church.pastor;
        const scriptures = document.getElementById('builder-scriptures')?.value?.trim() || '';
        const theme = document.getElementById('builder-theme')?.value || 'dark-broadcast';
        const focus = document.getElementById('builder-focus')?.value?.trim() || '';

        await this.generateDeck({ topic, preacher, scriptures, theme, focus });
      }
    });
  }

  static async generateDeck({ topic, preacher, scriptures, theme, focus }) {
    const scripList = (scriptures || '').split(',').map((s) => s.trim()).filter(Boolean);
    const primaryRef = scripList[0] || '';
    const secondaryRef = scripList[1] || '';

    // Scripture text comes ONLY from the bundled offline Bible. A verse
    // that is not bundled shows an honest notice — never another verse's
    // text wearing this reference (the previous behaviour).
    const allVerses = await db.getAll(TABLE_NAMES.BIBLE_VERSES);
    const lookupVerse = (ref) => allVerses.find((v) => v.reference.toLowerCase() === ref.toLowerCase()) || {
      reference: ref,
      text: 'This verse is not included in the bundled offline Bible yet.'
    };
    const v1 = primaryRef ? lookupVerse(primaryRef) : null;
    const v2 = secondaryRef ? lookupVerse(secondaryRef) : null;

    const bgColors = {
      'dark-broadcast': { base: '#101a1e', point: '#141e24', accent: '#df654e' },
      'radiant-gold': { base: '#1b1712', point: '#261f18', accent: '#c7913e' },
      'deep-sapphire': { base: '#0e1724', point: '#142033', accent: '#3b82f6' }
    }[theme] || { base: '#101a1e', point: '#141e24', accent: '#df654e' };

    // The deck is honest scaffolding built from the user's own inputs:
    // their title, their scripture references (real bundled text), and
    // blank point slides for them to write. Earlier versions shipped a
    // fixed canned sermon ('Crisis Reveals What Anchors Your Soul', ...)
    // regardless of the requested topic — that fabrication is removed.
    const slides = [
      {
        id: 'slide_ai_1',
        title: 'Title Slide',
        type: 'title',
        bgType: 'color',
        bgColor: bgColors.base,
        elements: [
          { type: 'eyebrow', text: 'SUNDAY SERVICE TEACHING' },
          { type: 'heading', text: topic },
          { type: 'subheading', text: `Pastor ${preacher} · ${focus}` }
        ],
        notes: `Opening welcome. Acknowledge worship and introduce the theme: ${topic}.`
      },
      ...(v1 ? [{
        id: 'slide_ai_2',
        title: `${v1.reference} Foundation`,
        type: 'scripture',
        bgType: 'color',
        bgColor: bgColors.base,
        elements: [
          { type: 'reference', text: `${v1.reference} (WEB)` },
          { type: 'quote', text: v1.text }
        ],
        notes: 'Read the passage aloud. Have the congregation recite together.'
      }] : []),
      {
        id: 'slide_ai_3',
        title: 'Point 1',
        type: 'point',
        bgType: 'color',
        bgColor: bgColors.point,
        elements: [
          { type: 'pointNumber', text: '01' },
          { type: 'heading', text: 'Point 1' },
          { type: 'body', text: `Write the first main point of "${topic}" here — edit this slide in the deck editor.` }
        ],
        notes: 'Scaffolding slide: replace the heading and body with your own first point.'
      },
      ...(v2 ? [{
        id: 'slide_ai_4',
        title: `${v2.reference} Anchor`,
        type: 'scripture',
        bgType: 'color',
        bgColor: bgColors.base,
        elements: [
          { type: 'reference', text: `${v2.reference} (WEB)` },
          { type: 'quote', text: v2.text }
        ],
        notes: 'Read the passage aloud, then draw out its connection to the teaching.'
      }] : []),
      {
        id: 'slide_ai_5',
        title: 'Point 2',
        type: 'point',
        bgType: 'color',
        bgColor: bgColors.point,
        elements: [
          { type: 'pointNumber', text: '02' },
          { type: 'heading', text: 'Point 2' },
          { type: 'body', text: `Write the second main point of "${topic}" here — edit this slide in the deck editor.` }
        ],
        notes: 'Scaffolding slide: replace the heading and body with your own second point.'
      },
      {
        id: 'slide_ai_6',
        title: 'Point 3',
        type: 'point',
        bgType: 'color',
        bgColor: bgColors.point,
        elements: [
          { type: 'pointNumber', text: '03' },
          { type: 'heading', text: 'Point 3' },
          { type: 'body', text: `Write the third main point of "${topic}" here — edit this slide in the deck editor.` }
        ],
        notes: 'Scaffolding slide: replace the heading and body with your own third point.'
      },
      {
        id: 'slide_ai_7',
        title: 'Key Reflection',
        type: 'quote',
        bgType: 'color',
        bgColor: bgColors.base,
        elements: [
          { type: 'eyebrow', text: 'KEY REFLECTION' },
          { type: 'quote', text: `Add the one sentence you want the congregation to remember from "${topic}".` }
        ],
        notes: 'Scaffolding slide: add your reflection sentence, then allow a moment of silent prayer.'
      },
      {
        id: 'slide_ai_8',
        title: 'Closing & Prayer',
        type: 'callToAction',
        bgType: 'color',
        bgColor: bgColors.base,
        elements: [
          { type: 'heading', text: 'Closing & Prayer' },
          { type: 'body', text: 'Add your closing call and prayer focus here.' }
        ],
        notes: 'Scaffolding slide: add the closing call. Signal the worship team when ready.'
      }
    ];

    const newDeck = {
      id: 'pres_' + Date.now(),
      title: topic,
      speaker: preacher,
      aspectRatio: '16:9',
      theme,
      slides
    };

    presentationStore.currentPresentation = newDeck;
    presentationStore.activeSlideIndex = 0;
    presentationStore.notify();
    presentationStore.previewSlide(slides[0]);

    eventBus.emit('toast:notify', {
      type: 'success',
      title: 'Presentation Draft Created',
      message: `Created a ${slides.length}-slide draft deck: "${topic}". Point slides are scaffolding — write your points in the deck editor.`
    });

    eventBus.emit('view:refresh');
  }
}

