/**
 * SCRINUS Sermon Intelligence Engine
 * Automated notes, summaries, content repurposing (social, devotional), and multi-format exports.
 */

import { aiStore } from '../../stores/aiStore.js';
import { appStore } from '../../stores/appStore.js';
import { eventBus } from '../../core/eventBus.js';
import { GeminiClient } from './geminiClient.js';
import { extractScriptureMentions, verifyGeneratedSummary, isProjectableDetection } from './scriptureVerification.js';

export class SermonIntelligence {
  static generateNotes(transcriptSegments) {
    const texts = (transcriptSegments || [])
      .map((s) => (s.text || '').trim())
      .filter(Boolean);

    // Nothing captured yet → NO notes. Guidance copy belongs to the UI
    // empty state, never to generated note objects: placeholder cards
    // dressed as sermon notes read as captured content (owner report,
    // 2026-12-05 — the same disease as the canned summary fallbacks
    // purged below).
    if (texts.length === 0) {
      return [];
    }

    // Scripture mentions across the transcript, classified under the
    // owner's scripture law (2026-12-06): VERIFIED verse-level anchors,
    // chapter mentions labelled as mentions, and unverifiable
    // references dropped entirely. The previous loose regex listed raw
    // chapter mentions ("Matthew 5", "Psalm 114") as "Anchor
    // Scriptures" — and would have listed the nonexistent "Psalm
    // 114:9" as one too. Extraction now runs through the same
    // verification module (and the same spoken-form parser) as the
    // detector, so the notes can never assert what the detector would
    // not confirm.
    const mentions = extractScriptureMentions(texts);

    // Find questions asked by preacher
    const spokenQuestion = texts.find((t) => t.includes('?') || /\b(how can|why do|who is|where are|what is|how do)\b/i.test(t));
    const leadQuote = texts[texts.length - 1] || '' ;

    // Core Thesis: the preacher's own words ONLY. The previous build
    // wrapped the quote in invented commentary tails — fabricated
    // interpretation presented as the sermon's thesis. Purged
    // 2026-12-05; the canned wordings are deliberately not quoted
    // here so the smoke guard can assert their total absence.
    const coreThesis = leadQuote || texts[0];

    // Anchor Scriptures: verified verse-level references ONLY. The
    // fallback detection must itself be a confirmed, text-carrying
    // detection — never a raw first detection of any status.
    const confirmedDetection = (aiStore.detectedScriptures || []).find((d) => isProjectableDetection(d));
    const anchorScriptures = mentions.anchors.length > 0
      ? mentions.anchors.map((a) => a.reference).join('; ')
      : (confirmedDetection ? confirmedDetection.reference : 'None detected in this session');

    // Practical Application: REMOVED 2026-12-05. It was a canned line
    // (keyword-switched between four stock sentences) presented as a
    // note from the sermon — the preacher never said it. Notes are
    // built from captured speech only.
    //
    // Reflection Question: only when the preacher actually asked one,
    // quoted verbatim — never a stock question, never an invented tail.
    const reflectionQuestion = spokenQuestion ? spokenQuestion.trim() : '';

    const notes = [
      { id: 'note_ai_thesis', category: 'Core Thesis', content: coreThesis },
      { id: 'note_ai_anchors', category: 'Anchor Scriptures', content: anchorScriptures }
    ];

    // Chapter mentions are recorded honestly as mentions — a book and
    // chapter were named, but no verse was specified, so nothing here
    // is presented as an anchor scripture.
    if (mentions.chapterMentions.length > 0) {
      notes.push({
        id: 'note_ai_chapter_mentions',
        category: 'Chapter Mentions',
        content: mentions.chapterMentions.map((cm) => `${cm.reference} — chapter mentioned, no verse specified`).join('; ')
      });
    }

    // Extract outline points & specific ministerial declarations from spoken segments
    const extractedPoints = [];
    texts.forEach((t, idx) => {
      const tLower = t.toLowerCase();
      // Numbered or designated outline points
      if (/\b(point\s+(?:one|two|three|four|five|\d+)|number\s+(?:one|two|three|four|five|\d+)|firstly|secondly|thirdly|first key|second key|third key|principle is|remember that|lesson is)\b/i.test(tLower)) {
        extractedPoints.push({
          id: `note_pt_${idx}`,
          category: 'Key Sermon Point',
          content: t
        });
      }
      // Prophetic declarations
      else if (/\b(i declare|i prophesy|in the name of jesus|god is releasing|let there be|no weapon formed|amen)\b/i.test(tLower)) {
        extractedPoints.push({
          id: `note_dec_${idx}`,
          category: 'Prophetic Declaration',
          content: t
        });
      }
    });

    // If no explicit numbered points were detected, pick the most recent substantive speech segments as pulpit notes
    if (extractedPoints.length === 0 && texts.length > 0) {
      texts.slice(-3).forEach((t, idx) => {
        if (t.length >= 20 && !t.includes('?')) {
          extractedPoints.push({
            id: `note_insight_${idx}`,
            category: `Pulpit Note ${idx + 1}`,
            content: t
          });
        }
      });
    }

    // Add extracted points (up to 4 items)
    extractedPoints.slice(0, 4).forEach((pt) => notes.push(pt));

    // Reflection Question — only when the preacher actually asked one.
    if (reflectionQuestion) {
      notes.push({ id: 'note_ai_question', category: 'Reflection Question', content: reflectionQuestion });
    }

    return notes;
  }

  static generateSummary(transcriptSegments) {
    const texts = (transcriptSegments || [])
      .map((s) => (s.text || '').trim())
      .filter(Boolean);

    // HONESTY RULE (owner report, 2026-12-05): a summary is built ONLY
    // from captured speech. The previous build returned a canned
    // "summary" for an empty session (stock title, stock one-liner,
    // stock key points) and, for real sessions, still padded the
    // result with invented lines — a stock sermon title, a stock
    // Romans-8:28 one-liner, a fully canned "detailed" paragraph,
    // and stock key points when fewer than three segments existed.
    // All purged (the canned wordings are deliberately not quoted
    // here so the smoke guard can assert their total absence):
    // every field below is extracted verbatim from the transcript,
    // and an empty session yields an EMPTY summary so consumers
    // render their honest empty states.
    if (texts.length === 0) {
      return { title: '', oneLiner: '', detailed: '', keyPoints: [] };
    }

    const lastQuote = texts[texts.length - 1];

    // Title from the opening spoken line — verbatim, trimmed to a
    // title's length; never an invented sermon title.
    let title = texts[0].replace(/[.!?]+$/, '');
    if (title.length >= 70) {
      title = title.split(/\s+/).slice(0, 8).join(' ') + '…';
    }

    // One-liner: the preacher's most recent words, quoted as-is.
    const oneLiner = lastQuote ? `"${lastQuote}"` : '';

    // Detailed: an extractive digest of what was actually said — the
    // opening segments in the preacher's own words, length-capped.
    let detailed = texts.slice(0, 3).join(' ');
    if (detailed.length > 360) {
      detailed = detailed.slice(0, 357).trimEnd() + '…';
    }

    // Key points: extracted segments only — never padded with stock
    // lines when the sermon was short.
    const keyPoints = texts.slice(0, 4).map((t, i) => `${i + 1}. ${t}`);

    return {
      title,
      oneLiner,
      detailed,
      keyPoints
    };
  }

  /**
   * Asynchronous Cloud AI Sermon Synthesis via the platform relay
   */
  static async generateSummaryWithGemini(transcriptSegments) {
    const texts = (transcriptSegments || []).map((s) => s.text?.trim()).filter(Boolean);
    if (texts.length === 0) return this.generateSummary([]);

    if (!GeminiClient.isAvailable()) {
      return this.generateSummary(transcriptSegments);
    }

    const raw = texts.join('\n');
    const prompt = `You are a professional Christian theological research assistant and church media director.
Analyze this live sermon transcript:

---
${raw.slice(-4000)}
---

Generate a JSON object with:
{
  "title": "Inspiring, theological 3-6 word sermon title",
  "oneLiner": "One powerful summary quote or thesis (under 25 words)",
  "detailed": "3-4 sentence pastoral synthesis of what was taught and how it applies",
  "keyPoints": ["3-5 clear, impactful homiletical bullet points"]
}
Return ONLY valid JSON.`;

    try {
      const responseText = await GeminiClient.generateText(prompt, { temperature: 0.4 });
      if (responseText) {
        const cleaned = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(cleaned);
        if (parsed.title && parsed.keyPoints) {
          // The model's words are not scripture authority (2026-12-06):
          // every reference it writes is verified against the bundled
          // Bible before the summary is stored, and any reference that
          // does not exist — or whose quotation is not the bundled
          // text — is marked unverified rather than presented as fact.
          return verifyGeneratedSummary(parsed);
        }
      }
    } catch (e) {
      console.warn('[SCRINUS Sermon Intelligence Live AI Warning]:', e);
    }

    return this.generateSummary(transcriptSegments);
  }

  /**
   * Build shareable content from the sermon that was ACTUALLY captured in
   * this session (aiStore summary, key points and detected scriptures).
   * Before the 2026-12-04 production pass this returned a fixed, fabricated
   * recap of a sermon that was never preached, no matter what was captured —
   * that demo content is gone; with nothing captured yet, honest empty
   * copy is returned instead.
   */
  static generateRepurposedContent(sermonTitle, pastorName) {
    const { summary, detectedScriptures } = aiStore.getState();
    const title = sermonTitle || summary.title || '';
    const points = Array.isArray(summary.keyPoints) ? summary.keyPoints.filter(Boolean) : [];
    // Only a confirmed, text-carrying detection may be quoted into
    // shared content — an unverified detection is never quoted.
    const leadRef = (detectedScriptures || []).find((d) => isProjectableDetection(d)) || null;
    const preacher = pastorName || 'the preacher';

    if (!title && points.length === 0 && !leadRef) {
      const empty = 'Nothing to repurpose yet — capture a sermon with the AI Note Taker first, and this will be drafted from what was actually preached.';
      return { facebook: empty, instagram: empty, carousel: [], shortsScript: empty, whatsapp: empty, prayerPoints: [] };
    }

    const pointLines = points.slice(0, 3).map((pt, i) => `${i + 1}. ${pt}`).join('\n');
    const leadQuote = leadRef ? `\u{1F4D6} "${leadRef.text}" (${leadRef.reference})` : '';
    const carousel = [{ slide: 1, text: (title || 'FROM THIS WEEK\u2019S MESSAGE').toUpperCase() }];
    points.slice(0, 3).forEach((pt, i) => carousel.push({ slide: i + 2, text: `Point ${i + 1}: ${pt}` }));
    if (leadRef) carousel.push({ slide: carousel.length + 1, text: `Scripture: ${leadRef.reference}` });
    carousel.push({ slide: carousel.length + 1, text: 'Save & share this reminder with someone who needs it today.' });

    return {
      facebook: `${leadQuote ? leadQuote + '\n\n' : ''}In this message${title ? `, "${title},"` : ''} ${preacher} shared from the Word.${points.length ? '\n\nKey points:\n' + pointLines : ''}\n\nCatch the full teaching at church this week. #SundaySermon`,
      instagram: `${title ? `"${title}"\n\n` : ''}${points.length ? 'Truths from the Word:\n' + pointLines + '\n\n' : ''}Drop an "AMEN" if this speaks to you today! #ChurchOnline #SundaySermon`,
      carousel,
      shortsScript: `[Hook: 0-3s] ${points[0] || title || 'A word from this week\u2019s message.'}\n\n[Body: 3-30s] ${summary.detailed || summary.oneLiner || ''}\n\n[Call to Action: 30-45s] Share this with someone who needs it today.`,
      whatsapp: `*Weekly Devotional${title ? ` \u2014 ${title}` : ''}*\n\nBeloved church family,\n\n${summary.oneLiner || summary.detailed || ''}${leadRef ? `\n\n${leadRef.reference}: "${leadRef.text}"` : ''}\n\nHave a blessed week in His peace!`,
      prayerPoints: points.slice(0, 3).map((pt) => `Pray into this: ${pt}`)
    };
  }

  static exportAsMarkdown() {
    const { church } = appStore.getState();
    const { summary, notes, transcriptSegments, detectedScriptures } = aiStore.getState();

    let md = `# SERMON INTELLIGENCE REPORT\n\n`;
    md += `**Church:** ${church?.name || 'Your Church'}\n`;
    md += `**Preacher:** ${church?.pastor ? 'Pastor ' + church.pastor : '—'}\n`;
    md += `**Date:** ${new Date().toLocaleDateString()}\n`;
    md += `**Sermon Title:** ${summary.title || 'Untitled Sermon'}\n\n`;
    md += `---\n\n`;

    md += `## 1. Executive Summary\n\n${summary.detailed || ''}\n\n`;
    if (summary.keyPoints && summary.keyPoints.length > 0) {
      md += `### Key Takeaways:\n`;
      summary.keyPoints.forEach(kp => {
        md += `- ${kp}\n`;
      });
      md += `\n`;
    }

    md += `## 2. Key Sermon Points & Action Notes\n\n`;
    const liveNotes = this.generateNotes(transcriptSegments);
    const activeNotes = liveNotes.length > 0 ? liveNotes : notes;
    activeNotes.forEach((n, i) => {
      md += `### ${i + 1}. ${n.category.toUpperCase()}\n${n.content}\n\n`;
    });

    md += `## 3. Detected Scriptures\n\n`;
    detectedScriptures.forEach((d) => {
      if (isProjectableDetection(d)) {
        md += `- **${d.reference}** (${d.translation}) — *${d.type}* (${d.confidence}% confidence)\n  > "${d.text}"\n\n`;
      } else {
        // Unverified detections are listed without any quoted text —
        // an empty or invented quotation must never reach an export.
        md += `- **${d.reference}** — not verified in the bundled Bible (no text shown)\n\n`;
      }
    });

    md += `## 4. Verbatim Pulpit Transcript\n\n`;
    transcriptSegments.forEach((s) => {
      md += `**[${s.timestamp}] ${s.speaker}:** ${s.text}\n\n`;
    });

    md += `---\n*Generated by SCRINUS AI Ministry OS*\n`;
    return md;
  }

  static exportAsPlainText() {
    return this.exportAsMarkdown().replace(/#/g, '').replace(/\*\*/g, '').replace(/>/g, '');
  }

  static downloadFile(filename, content, type = 'text/plain') {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);

    eventBus.emit('toast:notify', {
      type: 'success',
      title: 'Export Downloaded',
      message: `Saved ${filename} to your device.`
    });
  }

  static printReport() {
    const win = window.open('', 'ScrinusSermonPrint', 'width=800,height=900');
    if (!win) return;
    const content = this.exportAsMarkdown().replace(/\n/g, '<br/>');

    // External stylesheet + opener-triggered print: this window
    // inherits the console CSP, so inline style/script here would
    // force 'unsafe-inline' on the whole app (2026-12-29).
    win.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Sermon Notes Export - SCRINUS</title>
        <link rel="stylesheet" href="/assets/print-report.css" />
      </head>
      <body>
        <div>${content}</div>
      </body>
      </html>
    `);
    win.document.close();
    var printWhenReady = function () {
      try {
        if (win.document.readyState === 'complete') { win.focus(); win.print(); return; }
      } catch (e) { return; }
      setTimeout(printWhenReady, 50);
    };
    printWhenReady();
  }
}

