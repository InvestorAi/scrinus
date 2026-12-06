import {
  aiStore
} from "./chunk-RXOXVMPP.js";
import {
  GeminiClient
} from "./chunk-6PCHRG2U.js";
import {
  appStore,
  eventBus
} from "./chunk-C2MLPW4X.js";

// src/features/ai/sermonIntelligence.js
var SermonIntelligence = class {
  static generateNotes(transcriptSegments) {
    const texts = (transcriptSegments || []).map((s) => (s.text || "").trim()).filter(Boolean);
    if (texts.length === 0) {
      return [];
    }
    const raw = texts.join(" ");
    const scriptureRegex = /\b(?:Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1\s*Samuel|2\s*Samuel|1\s*Kings|2\s*Kings|1\s*Chronicles|2\s*Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1\s*Corinthians|2\s*Corinthians|Galatians|Ephesians|Philippians|Colossians|1\s*Thessalonians|2\s*Thessalonians|1\s*Timothy|2\s*Timothy|Titus|Philemon|Hebrews|James|1\s*Peter|2\s*Peter|1\s*John|2\s*John|3\s*John|Jude|Revelation)\s+\d+(?::\d+)?\b/gi;
    const detectedScriptures = [...new Set(raw.match(scriptureRegex) || [])];
    const spokenQuestion = texts.find((t) => t.includes("?") || /\b(how can|why do|who is|where are|what is|how do)\b/i.test(t));
    const leadQuote = texts[texts.length - 1] || "";
    const coreThesis = leadQuote || texts[0];
    const anchorScriptures = detectedScriptures.length > 0 ? detectedScriptures.join("; ") : aiStore.detectedScriptures?.[0]?.reference || "None detected in this session";
    const reflectionQuestion = spokenQuestion ? spokenQuestion.trim() : "";
    const notes = [
      { id: "note_ai_thesis", category: "Core Thesis", content: coreThesis },
      { id: "note_ai_anchors", category: "Anchor Scriptures", content: anchorScriptures }
    ];
    const extractedPoints = [];
    texts.forEach((t, idx) => {
      const tLower = t.toLowerCase();
      if (/\b(point\s+(?:one|two|three|four|five|\d+)|number\s+(?:one|two|three|four|five|\d+)|firstly|secondly|thirdly|first key|second key|third key|principle is|remember that|lesson is)\b/i.test(tLower)) {
        extractedPoints.push({
          id: `note_pt_${idx}`,
          category: "Key Sermon Point",
          content: t
        });
      } else if (/\b(i declare|i prophesy|in the name of jesus|god is releasing|let there be|no weapon formed|amen)\b/i.test(tLower)) {
        extractedPoints.push({
          id: `note_dec_${idx}`,
          category: "Prophetic Declaration",
          content: t
        });
      }
    });
    if (extractedPoints.length === 0 && texts.length > 0) {
      texts.slice(-3).forEach((t, idx) => {
        if (t.length >= 20 && !t.includes("?")) {
          extractedPoints.push({
            id: `note_insight_${idx}`,
            category: `Pulpit Note ${idx + 1}`,
            content: t
          });
        }
      });
    }
    extractedPoints.slice(0, 4).forEach((pt) => notes.push(pt));
    if (reflectionQuestion) {
      notes.push({ id: "note_ai_question", category: "Reflection Question", content: reflectionQuestion });
    }
    return notes;
  }
  static generateSummary(transcriptSegments) {
    const texts = (transcriptSegments || []).map((s) => (s.text || "").trim()).filter(Boolean);
    if (texts.length === 0) {
      return { title: "", oneLiner: "", detailed: "", keyPoints: [] };
    }
    const lastQuote = texts[texts.length - 1];
    let title = texts[0].replace(/[.!?]+$/, "");
    if (title.length >= 70) {
      title = title.split(/\s+/).slice(0, 8).join(" ") + "\u2026";
    }
    const oneLiner = lastQuote ? `"${lastQuote}"` : "";
    let detailed = texts.slice(0, 3).join(" ");
    if (detailed.length > 360) {
      detailed = detailed.slice(0, 357).trimEnd() + "\u2026";
    }
    const keyPoints = texts.slice(0, 4).map((t, i) => `${i + 1}. ${t}`);
    return {
      title,
      oneLiner,
      detailed,
      keyPoints
    };
  }
  /**
   * Asynchronous Cloud AI Sermon Synthesis via Google Gemini
   */
  static async generateSummaryWithGemini(transcriptSegments) {
    const texts = (transcriptSegments || []).map((s) => s.text?.trim()).filter(Boolean);
    if (texts.length === 0) return this.generateSummary([]);
    if (!GeminiClient.isAvailable()) {
      return this.generateSummary(transcriptSegments);
    }
    const raw = texts.join("\n");
    const prompt = `You are a professional Christian theological research assistant and church media director.
Analyze this live sermon transcript:

---
${raw.slice(-4e3)}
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
        const cleaned = responseText.replace(/```json/g, "").replace(/```/g, "").trim();
        const parsed = JSON.parse(cleaned);
        if (parsed.title && parsed.keyPoints) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn("[SCRINUS Sermon Intelligence Gemini Warning]:", e);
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
    const title = sermonTitle || summary.title || "";
    const points = Array.isArray(summary.keyPoints) ? summary.keyPoints.filter(Boolean) : [];
    const leadRef = detectedScriptures && detectedScriptures[0];
    const preacher = pastorName || "the preacher";
    if (!title && points.length === 0 && !leadRef) {
      const empty = "Nothing to repurpose yet \u2014 capture a sermon with the AI Note Taker first, and this will be drafted from what was actually preached.";
      return { facebook: empty, instagram: empty, carousel: [], shortsScript: empty, whatsapp: empty, prayerPoints: [] };
    }
    const pointLines = points.slice(0, 3).map((pt, i) => `${i + 1}. ${pt}`).join("\n");
    const leadQuote = leadRef ? `\u{1F4D6} "${leadRef.text}" (${leadRef.reference})` : "";
    const carousel = [{ slide: 1, text: (title || "FROM THIS WEEK\u2019S MESSAGE").toUpperCase() }];
    points.slice(0, 3).forEach((pt, i) => carousel.push({ slide: i + 2, text: `Point ${i + 1}: ${pt}` }));
    if (leadRef) carousel.push({ slide: carousel.length + 1, text: `Scripture: ${leadRef.reference}` });
    carousel.push({ slide: carousel.length + 1, text: "Save & share this reminder with someone who needs it today." });
    return {
      facebook: `${leadQuote ? leadQuote + "\n\n" : ""}In this message${title ? `, "${title},"` : ""} ${preacher} shared from the Word.${points.length ? "\n\nKey points:\n" + pointLines : ""}

Catch the full teaching at church this week. #SundaySermon`,
      instagram: `${title ? `"${title}"

` : ""}${points.length ? "Truths from the Word:\n" + pointLines + "\n\n" : ""}Drop an "AMEN" if this speaks to you today! #ChurchOnline #SundaySermon`,
      carousel,
      shortsScript: `[Hook: 0-3s] ${points[0] || title || "A word from this week\u2019s message."}

[Body: 3-30s] ${summary.detailed || summary.oneLiner || ""}

[Call to Action: 30-45s] Share this with someone who needs it today.`,
      whatsapp: `*Weekly Devotional${title ? ` \u2014 ${title}` : ""}*

Beloved church family,

${summary.oneLiner || summary.detailed || ""}${leadRef ? `

${leadRef.reference}: "${leadRef.text}"` : ""}

Have a blessed week in His peace!`,
      prayerPoints: points.slice(0, 3).map((pt) => `Pray into this: ${pt}`)
    };
  }
  static exportAsMarkdown() {
    const { church } = appStore.getState();
    const { summary, notes, transcriptSegments, detectedScriptures } = aiStore.getState();
    let md = `# SERMON INTELLIGENCE REPORT

`;
    md += `**Church:** ${church?.name || "Your Church"}
`;
    md += `**Preacher:** ${church?.pastor ? "Pastor " + church.pastor : "\u2014"}
`;
    md += `**Date:** ${(/* @__PURE__ */ new Date()).toLocaleDateString()}
`;
    md += `**Sermon Title:** ${summary.title || "Untitled Sermon"}

`;
    md += `---

`;
    md += `## 1. Executive Summary

${summary.detailed || ""}

`;
    if (summary.keyPoints && summary.keyPoints.length > 0) {
      md += `### Key Takeaways:
`;
      summary.keyPoints.forEach((kp) => {
        md += `- ${kp}
`;
      });
      md += `
`;
    }
    md += `## 2. Key Sermon Points & Action Notes

`;
    const liveNotes = this.generateNotes(transcriptSegments);
    const activeNotes = liveNotes.length > 0 ? liveNotes : notes;
    activeNotes.forEach((n, i) => {
      md += `### ${i + 1}. ${n.category.toUpperCase()}
${n.content}

`;
    });
    md += `## 3. Detected Scriptures

`;
    detectedScriptures.forEach((d) => {
      md += `- **${d.reference}** (${d.translation}) \u2014 *${d.type}* (${d.confidence}% confidence)
  > "${d.text}"

`;
    });
    md += `## 4. Verbatim Pulpit Transcript

`;
    transcriptSegments.forEach((s) => {
      md += `**[${s.timestamp}] ${s.speaker}:** ${s.text}

`;
    });
    md += `---
*Generated by SCRINUS AI Ministry OS*
`;
    return md;
  }
  static exportAsPlainText() {
    return this.exportAsMarkdown().replace(/#/g, "").replace(/\*\*/g, "").replace(/>/g, "");
  }
  static downloadFile(filename, content, type = "text/plain") {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
    eventBus.emit("toast:notify", {
      type: "success",
      title: "Export Downloaded",
      message: `Saved ${filename} to your device.`
    });
  }
  static printReport() {
    const win = window.open("", "ScrinusSermonPrint", "width=800,height=900");
    if (!win) return;
    const content = this.exportAsMarkdown().replace(/\n/g, "<br/>");
    win.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Sermon Notes Export - SCRINUS</title>
        <style>
          body { font-family: 'Georgia', serif; line-height: 1.6; padding: 40px; color: #111; }
          h1, h2, h3 { font-family: 'Helvetica Neue', sans-serif; }
          hr { border: 0; border-top: 1px solid #ccc; margin: 20px 0; }
        </style>
      </head>
      <body>
        <div>${content}</div>
        <script>
          window.onload = () => { window.print(); };
        <\/script>
      </body>
      </html>
    `);
    win.document.close();
  }
};

export {
  SermonIntelligence
};
