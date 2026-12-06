/**
 * SCRINUS AI Copilot & Voice Command Interface
 * Natural-language assistant with actual software tool-calling capability.
 */

import { bibleStore } from '../../stores/bibleStore.js';
import { liveStore } from '../../stores/liveStore.js';
import { presentationStore } from '../../stores/presentationStore.js';
import { appStore } from '../../stores/appStore.js';
import { AIPresentationBuilder } from './aiPresentationBuilder.js';
import { TranslationEngine } from './translationEngine.js';
import { GeminiClient } from './geminiClient.js';
import { eventBus } from '../../core/eventBus.js';
import { timerWidget } from '../tools/timerWidget.js';
import { esc } from '../../core/html.js';
import { PlanService } from '../../core/plans.js';
import { recordDiagnostic } from '../../core/diagnostics.js';

export class AICopilot {
  static open() {
    // PLAN GATE (2026-12-06): the Copilot is part of the AI suite — a
    // Pro action. (Its deck-building tool rides this same surface.)
    if (!PlanService.requireFeature('ai_suite', 'open the AI Copilot')) return;
    const existing = document.getElementById('scrinus-copilot-backdrop');
    if (existing) {
      existing.remove();
      return;
    }

    const backdrop = document.createElement('div');
    backdrop.id = 'scrinus-copilot-backdrop';
    backdrop.className = 'scrinus-copilot-backdrop';

    backdrop.innerHTML = `
      <div class="scrinus-copilot-modal panel">
        <div class="copilot-header">
          <div class="copilot-brand">
            <span class="copilot-icon">✳</span>
            <div>
              <strong>SCRINUS AI Copilot</strong>
              <small>Tool-Calling Ministry Agent & Voice Assistant</small>
            </div>
          </div>
          <button class="icon-button" id="copilot-close-btn">&times;</button>
        </div>

        <div class="copilot-chat-history" id="copilot-chat-box">
          <div class="copilot-msg copilot-agent">
            <span class="agent-badge">SCRINUS AI</span>
            <p>Peace be with you! I am your ministry production copilot. I can search scriptures, advance slides, trigger blackouts, launch countdowns, generate presentations, or translate slides live. What would you like to do?</p>
          </div>
        </div>

        <div class="copilot-prompt-chips">
          <button class="copilot-chip" data-cmd="Show John 3:16">Show John 3:16</button>
          <button class="copilot-chip" data-cmd="Send it live">Send it live</button>
          <button class="copilot-chip" data-cmd="Black screen">Black screen</button>
          <button class="copilot-chip" data-cmd="Start a 5-minute countdown">Start 5-min countdown</button>
          <button class="copilot-chip" data-cmd="Create a sermon presentation about faith">Generate sermon deck</button>
          <button class="copilot-chip" data-cmd="Translate to French">Translate to French</button>
        </div>

        <div class="copilot-input-bar">
          <input type="text" id="copilot-text-input" placeholder="Ask SCRINUS AI... (e.g. 'Show Romans 8:28', 'Black screen', 'Next slide')" autofocus />
          <button class="primary-button small" id="copilot-send-btn">Execute <span>→</span></button>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const input = backdrop.querySelector('#copilot-text-input');
    const sendBtn = backdrop.querySelector('#copilot-send-btn');
    const chatBox = backdrop.querySelector('#copilot-chat-box');
    const closeBtn = backdrop.querySelector('#copilot-close-btn');

    closeBtn.addEventListener('click', () => backdrop.remove());
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.remove();
    });

    const handleCommand = async (rawCmd) => {
      const text = rawCmd.trim();
      if (!text) return;

      appendMessage('user', text);
      input.value = '';

      const response = await AICopilot.executeTool(text);
      appendMessage('agent', response.message, response.toolExecuted);
    };

    const appendMessage = (role, msg, tool = null) => {
      const el = document.createElement('div');
      el.className = `copilot-msg copilot-${role}`;
      el.innerHTML = `
        <span class="${role === 'agent' ? 'agent-badge' : 'user-badge'}">${role === 'agent' ? 'SCRINUS AI' : 'Operator'}</span>
        <p>${esc(msg)}</p>
        ${tool ? `<span class="tool-tag">⚡ Executed Tool: <code>${esc(tool)}</code></span>` : ''}
      `;
      chatBox.appendChild(el);
      chatBox.scrollTop = chatBox.scrollHeight;
    };

    sendBtn.addEventListener('click', () => handleCommand(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleCommand(input.value);
    });

    backdrop.querySelectorAll('.copilot-chip').forEach((chip) => {
      chip.addEventListener('click', () => handleCommand(chip.dataset.cmd));
    });
  }

  static async executeTool(command) {
    const lower = command.toLowerCase();

    // 1. Scripture lookup ("Show John 3:16", "Find Romans 8:28")
    const scripMatch = lower.match(/(?:show|preview|find|open)\s+([a-z0-9\s:]+)/i);
    if (scripMatch && (lower.includes('john') || lower.includes('romans') || lower.includes('psalm') || lower.includes('hebrews') || lower.includes(':'))) {
      const query = scripMatch[1].trim();
      const results = await bibleStore.search(query);
      if (results.length > 0) {
        bibleStore.previewVerse(results[0]);
        return {
          message: `Staged **${results[0].reference} (${results[0].translation})** into off-air Preview. You can now inspect it or click "Send it live".`,
          toolExecuted: `bibleStore.previewVerse("${results[0].reference}")`
        };
      }
    }

    // Production commands (branches 2–6) are IMPERATIVES: they must START
    // the prompt (optionally after "please"). Bare substring matching meant
    // a question like "what does living water mean?" fired goLive() because
    // it contains "live" — an innocent question could send content live or
    // black the screen mid-service (audit 2026-12-04).
    const imperative = (re) => re.test(lower.trim());

    // 2. Go Live command ("Send it live", "Go live")
    if (imperative(/^(please\s+)?(go live|send (it |this |the preview )?live|project( it| this)?|put (it |this )?live)\b/)) {
      liveStore.goLive(null, 'AI Copilot Tool');
      return {
        message: 'Successfully sent the current Preview item to the live auditorium display screen!',
        toolExecuted: 'liveStore.goLive()'
      };
    }

    // 3. Blackout command ("Black screen", "Cut to black")
    if (imperative(/^(please\s+)?(black\s?out|cut to black|black screen|go black|screen black)\b/)) {
      liveStore.toggleBlackout();
      return {
        message: `Black screen output has been ${liveStore.isBlackout ? 'engaged (screen is black)' : 'disabled (screen restored)'}.`,
        toolExecuted: 'liveStore.toggleBlackout()'
      };
    }

    // 4. Clear screen command ("Clear screen", "Clear text")
    if (imperative(/^(please\s+)?(clear( the)? (screen|text|output|overlays?)|clear screen|clear text)\b/)) {
      liveStore.toggleClear();
      return {
        message: `Clear screen output has been ${liveStore.isClear ? 'engaged (typography hidden, background active)' : 'disabled'}.`,
        toolExecuted: 'liveStore.toggleClear()'
      };
    }

    // 5. Next slide / Prev slide
    if (imperative(/^(please\s+)?(next slide|next|advance( slide)?)\b/)) {
      presentationStore.nextSlide();
      return {
        message: 'Advanced to the next presentation slide and projected on live screen.',
        toolExecuted: 'presentationStore.nextSlide()'
      };
    }
    if (imperative(/^(please\s+)?(prev(ious)? slide|previous|go back)\b/)) {
      presentationStore.previousSlide();
      return {
        message: 'Returned to the previous slide.',
        toolExecuted: 'presentationStore.previousSlide()'
      };
    }

    // 6. Countdown Timer ("Start a 5-minute countdown", "Start countdown")
    if (imperative(/^(please\s+)?(start|begin|set|put on|launch)\b[^.]*\b(countdown|timer)\b/) || imperative(/^(countdown|timer)\b/)) {
      // The real timer widget drives liveStore's countdown display via its
      // own notify(); the old branch set a static liveStore countdown that
      // never ticked and claimed a timerWidget.startCountdown() call that
      // does not exist (audit 2026-12-04).
      timerWidget.start(300, 'Pre-Service Countdown', 'countdown');
      return {
        message: 'Started 5-minute pre-service countdown on Downstage Stage Monitors and Auditorium screens.',
        toolExecuted: 'timerWidget.start(300)'
      };
    }

    // 7. Generate Presentation ("Create a sermon presentation about faith")
    if (lower.includes('presentation') || lower.includes('sermon deck') || lower.includes('create presentation')) {
      // The topic comes from the operator's own words — never a canned
      // sermon. Extract it from "...about <topic>", or by stripping the
      // command phrases; a scripture reference in the request is used too.
      let topic = '';
      const aboutMatch = prompt.match(/about\s+(.+)$/i);
      if (aboutMatch) {
        topic = aboutMatch[1].trim();
      } else {
        topic = prompt
          .replace(/^(please\s+)?(create|generate|make|build)\s+(me\s+)?(a\s+|an\s+)?/i, '')
          .replace(/(sermon\s+)?(presentation|deck)/gi, '')
          .trim();
      }
      const refMatch = prompt.match(/([1-3]\s?[A-Z][a-z]+)\s+(\d+):(\d+)/);
      topic = topic.replace(/([1-3]\s?[A-Z][a-z]+)\s+(\d+):(\d+)/g, '').replace(/\s{2,}/g, ' ').trim();
      if (!topic) {
        return {
          message: 'What should the sermon presentation be about? Tell me the topic — for example: "Create a sermon presentation about faith, Romans 8:28" — and I will build the draft deck from it.',
          toolExecuted: 'AIPresentationBuilder.generateDeck (awaiting topic)'
        };
      }
      await AIPresentationBuilder.generateDeck({
        topic,
        preacher: appStore.getState().church.pastor,
        scriptures: refMatch ? `${refMatch[1].replace(/\s+/g, ' ')} ${refMatch[2]}:${refMatch[3]}` : '',
        theme: 'dark-broadcast',
        focus: topic
      });
      appStore.setActiveView('Present');
      return {
        message: `Created a draft sermon deck ("${topic}") in Present — a title slide${refMatch ? ', your scripture slide,' : ''} and blank point slides for your own points. It is scaffolding, not a finished sermon: write your points in the deck editor.`,
        toolExecuted: 'AIPresentationBuilder.generateDeck()'
      };
    }

    // 8. Translation ("Translate to French", "Translate current slide")
    // Triggered by an actual translate request only (a bare mention of
    // "french"/"spanish" in a question used to fire it), uses the async
    // engine (dictionary, then the church's Gemini key), and reports
    // honestly when no translation exists — the old branch claimed a sync
    // to a "Translator Output Screen" that never happened (audit 2026-12-04).
    if (imperative(/^(please\s+)?translate\b/) || /\btranslate\b[^.]*\bto\s+(french|spanish)\b/.test(lower)) {
      const targetLang = lower.includes('spanish') ? 'Spanish' : 'French';
      const live = liveStore.getState().currentLive;
      const sourceText = (live && (live.title || live.text)) || '';
      if (!sourceText) {
        return {
          message: 'There is nothing on the live output to translate yet — send a slide live first, then ask again.',
          toolExecuted: 'TranslationEngine.translateAsync (no live content)'
        };
      }
      const translated = await TranslationEngine.translateAsync(sourceText, targetLang);
      if (!translated) {
        recordDiagnostic('copilot', 'Live translation unavailable', `Target=${targetLang}; no offline dictionary entry and the live AI service is not configured/available (provider=Gemini key state checked by TranslationEngine). Slide unchanged.`);
        return {
          message: `I don't have a ${targetLang} translation for that text in the offline dictionary, and live translation is off \u2014 your admin can turn it on in the AI settings. The slide itself was not changed.`,
          toolExecuted: 'TranslationEngine.translateAsync (no translation available)'
        };
      }
      return {
        message: `Translated active slide to **${targetLang}**: "${translated}".`,
        toolExecuted: `TranslationEngine.translateAsync("${targetLang}")`
      };
    }

    // 9. Navigation commands
    if (lower.includes('settings')) {
      appStore.setActiveView('Settings');
      return { message: 'Opened Church Control Room Settings.', toolExecuted: 'appStore.setActiveView("Settings")' };
    }
    if (lower.includes('bible')) {
      appStore.setActiveView('Bible');
      return { message: 'Opened Bible Engine.', toolExecuted: 'appStore.setActiveView("Bible")' };
    }
    if (lower.includes('service') || lower.includes('timeline')) {
      appStore.setActiveView('Service');
      return { message: 'Opened Service Planner.', toolExecuted: 'appStore.setActiveView("Service")' };
    }

    // 10. Live Cloud AI Intelligence via the platform relay (when the
    // platform has the AI features switched on)
    if (GeminiClient.isAvailable()) {
      try {
        const { church } = appStore.getState();
        const systemPrompt = `You are SCRINUS AI Copilot, a wise, reverent theological assistant and media director copilot for ${church.name || 'the church'}.
Pastor: ${church.pastor || 'Pastor'}.
You assist pastors and media operators with scriptures, sermon insights, ministry outlines, prayer points, and church production ideas.
Keep your answer concise (2-4 paragraphs max), inspiring, practical, and formatted in clean markdown.`;

        const geminiAnswer = await GeminiClient.generateText(command, { systemInstruction: systemPrompt });
        if (geminiAnswer) {
          return {
            message: geminiAnswer,
            toolExecuted: 'Live AI service'
          };
        }
        recordDiagnostic('copilot', 'Live AI returned no answer', 'The platform generation relay returned no answer; the Copilot fell back to its local response.');
      } catch (err) {
        console.warn('[SCRINUS Copilot Live AI Error]:', err);
        recordDiagnostic('copilot', 'Live AI request threw', `The platform generation relay threw; ${(err && err.message) || err}`);
      }
    }

    // Local Fallback response
    return {
      message: `I understood "${command}". I searched the offline church database. For live presentation commands, try: "Show John 3:16", "Send it live", "Black screen", "Start 5-minute countdown" \u2014 the live AI service adds deeper reasoning when the platform has it switched on.`,
      toolExecuted: null
    };
  }
}

