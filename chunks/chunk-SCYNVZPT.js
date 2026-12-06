import {
  timerWidget
} from "./chunk-QDJHEGKY.js";
import {
  AIPresentationBuilder
} from "./chunk-AMPGNPWM.js";
import {
  GeminiClient
} from "./chunk-RMMBDV5X.js";
import {
  recordDiagnostic
} from "./chunk-Z2HQC5F6.js";
import {
  presentationStore
} from "./chunk-PWOTBNQQ.js";
import {
  PlanService
} from "./chunk-DFC6C65C.js";
import {
  bibleStore
} from "./chunk-4HOYB5OX.js";
import {
  liveStore
} from "./chunk-U5ROA3TM.js";
import {
  esc
} from "./chunk-BNP2EWNS.js";
import {
  appStore
} from "./chunk-YVOVRRP2.js";

// src/features/ai/translationEngine.js
var DICTIONARY = {
  French: {
    "John 3:16": "Car Dieu a tant aim\xE9 le monde qu\u2019il a donn\xE9 son Fils unique, afin que quiconque croit en lui ne p\xE9risse point, mais qu\u2019il ait la vie \xE9ternelle.",
    "Romans 8:28": "Nous savons, du reste, que toutes choses concourent au bien de ceux qui aiment Dieu, de ceux qui sont appel\xE9s selon son dessein.",
    "Psalm 23:1": "L\u2019\xC9ternel est mon berger: je ne manquerai de rien.",
    "Hebrews 11:1": "Or la foi est une ferme assurance des choses qu\u2019on esp\xE8re, une d\xE9monstration de celles qu\u2019on ne voit pas.",
    "2 Corinthians 5:7": "Car nous marchons par la foi et non par la vue."
  },
  Spanish: {
    "John 3:16": "Porque de tal manera am\xF3 Dios al mundo, que ha dado a su Hijo unig\xE9nito, para que todo aquel que en \xE9l cree, no se pierda, mas tenga vida eterna.",
    "Romans 8:28": "Y sabemos que a los que aman a Dios, todas las cosas les ayudan a bien, esto es, a los que conforme a su prop\xF3sito son llamados.",
    "Psalm 23:1": "Jehov\xE1 es mi pastor; nada me faltar\xE1.",
    "Hebrews 11:1": "Es, pues, la fe la certeza de lo que se espera, la convicci\xF3n de lo que no se ve.",
    "2 Corinthians 5:7": "Porque por fe andamos, no por vista."
  },
  Yoruba: {
    "John 3:16": "Nitori \u1ECCl\u1ECDrun f\u1EB9 araye to b\u1EB9 g\u1EB9, ti o fi \u1ECCm\u1ECD b\xEDbi r\u1EB9\u0300 kan\u1E63o\u1E63o funni, ki \u1EB9nik\u1EB9ni ti o ba gb\xE0 a gb\u1ECD m\xE1 ba \u1E63egb\xE9, \u1E63ugb\u1ECDn ki o le ni iye ainip\u1EB9kun.",
    "Romans 8:28": "Awa si m\u1ECD\u0300 pe ohun gbogbo ni i \u1E63i\u1E63\u1EB9 p\u1ECD\u0300 si rere fun aw\u1ECDn ti o f\u1EB9 \u1ECCl\u1ECDrun, ani fun aw\u1ECDn ti a p\xE8 g\u1EB9g\u1EB9 bi ipinnu r\u1EB9\u0300.",
    "Psalm 23:1": "Oluwa ni olu\u1E63\u1ECD-agutan mi; emi k\xEC yio \u1E63e alaini.",
    "Hebrews 11:1": "Nj\u1EB9 igbagb\u1ECD\u0301 ni idaniloju ohun ti a nreti, \u1EB9r\xED aw\u1ECDn ohun ti a k\xF2 ri."
  },
  Swahili: {
    "John 3:16": "Kwa maana jinsi hii Mungu aliupenda ulimwengu, hata akamtoa Mwanawe pekee, ili kila mtu amwaminiye asipotee, bali awe na uzima wa milele.",
    "Romans 8:28": "Nasi twajua ya kuwa katika mambo yote Mungu hufanya kazi pamoja na wale wampendao katika kuwapatia mema.",
    "Psalm 23:1": "Bwana ndiye mchungaji wangu; sitapungukiwa na kitu.",
    "Hebrews 11:1": "Basi imani ni kuwa na hakika ya mambo yatarajiwayo, ni bayana ya mambo yasiyoonekana.",
    "Faith is not the absence of crisis, but the unwavering assurance of God\u2019s constant character and sovereign direction.": "Imani si kutokuwepo kwa shida, bali ni utulivu wa hakika katika wema na mwongozo wa Mungu.",
    "And we know that all things work together for good to them that love God.": "Nasi twajua ya kuwa katika mambo yote Mungu hufanya kazi pamoja na wale wampendao katika kuwapatia mema."
  },
  Portuguese: {
    "John 3:16": "Porque Deus amou o mundo de tal maneira que deu o seu Filho unig\xEAnito, para que todo aquele que nele cr\xEA n\xE3o pere\xE7a, mas tenha a vida eterna.",
    "Romans 8:28": "E sabemos que todas as coisas cooperam para o bem daqueles que amam a Deus, daqueles que s\xE3o chamados segundo o seu prop\xF3sito.",
    "Psalm 23:1": "O Senhor \xE9 o meu pastor; nada me faltar\xE1.",
    "Hebrews 11:1": "Ora, a f\xE9 \xE9 a certeza de coisas que se esperam, a convic\xE7\xE3o de fatos que se n\xE3o veem.",
    "Faith is not the absence of crisis, but the unwavering assurance of God\u2019s constant character and sovereign direction.": "A f\xE9 n\xE3o \xE9 a aus\xEAncia de crises, mas a convic\xE7\xE3o inabal\xE1vel no car\xE1ter constante e na dire\xE7\xE3o soberana de Deus.",
    "And we know that all things work together for good to them that love God.": "E sabemos que todas as coisas cooperam para o bem daqueles que amam a Deus."
  },
  Igbo: {
    "John 3:16": "N\u2019ihi na Chineke h\u1EE5r\u1EE5 \u1EE5wa n\u2019anya nke ukwuu nke na O nyere \u1ECCkpara \u1ECC m\u1EE5r\u1EE5 naan\u1ECB ya, ka onye \u1ECD b\u1EE5la nke kwere na Ya wee ghara ila n\u2019iyi kama nwee nd\u1EE5 ebigh\u1ECB ebi.",
    "Romans 8:28": "Any\u1ECB makwaara na ihe niile na-ar\u1EE5k\u1ECD \u1ECDr\u1EE5 \u1ECDn\u1EE5 maka \u1ECDd\u1ECBmma nke nd\u1ECB h\u1EE5r\u1EE5 Chineke n\u2019anya.",
    "Psalm 23:1": "Onyenwe any\u1ECB b\u1EE5 onye \u1ECDz\u1EE5z\u1EE5 at\u1EE5r\u1EE5 m; \u1ECD d\u1ECBgh\u1ECB ihe ga-ak\u1ECD m.",
    "Hebrews 11:1": "Ugbu a, okwukwe b\u1EE5 inwe nt\u1EE5kwas\u1ECB obi n\u2019ihe a na-at\u1EE5 anya ya na nkwenye doro anya nke ihe a na-ah\u1EE5gh\u1ECB anya.",
    "Faith is not the absence of crisis, but the unwavering assurance of God\u2019s constant character and sovereign direction.": "Okwukwe ab\u1EE5gh\u1ECB enwegh\u1ECB nsogbu, kama \u1ECD b\u1EE5 nt\u1EE5kwas\u1ECB obi siri ike n\u2019\u1ECBd\u1ECB mma Chineke na nduzi Ya.",
    "And we know that all things work together for good to them that love God.": "Any\u1ECB maara na ihe niile na-ar\u1EE5k\u1ECD \u1ECDr\u1EE5 \u1ECDn\u1EE5 maka \u1ECDd\u1ECBmma nke nd\u1ECB h\u1EE5r\u1EE5 Chineke n\u2019anya."
  },
  Hausa: {
    "John 3:16": "Gama Allah ya yi \u0199aunar duniya har ya bayar da Maka\u0257aicin \u018Aansa, domin duk wanda ya ba da gaskiya gare shi kada ya hallaka, sai dai ya sami rai na har abada.",
    "Romans 8:28": "Mun sani kuma cewa dukan abu yana aiki tare domin alherin wa\u0257anda suke \u0199aunar Allah.",
    "Psalm 23:1": "Ubangiji shi ne makiyayina; ba zan rasa kome ba.",
    "Hebrews 11:1": "To, bangaskiya ita ce tabbatar da abubuwan da ake bege, shaida ce kuma ta abubuwan da ba a gani ba.",
    "Faith is not the absence of crisis, but the unwavering assurance of God\u2019s constant character and sovereign direction.": "Bangaskiya ba ita ce rashin matsala ba, amma tabbaci ne ga madawamin ikon Allah da nufinsa.",
    "And we know that all things work together for good to them that love God.": "Mun sani kuma cewa dukan abu yana aiki tare domin alherin wa\u0257anda suke \u0199aunar Allah."
  },
  Arabic: {
    "John 3:16": "\u0644\u0623\u064E\u0646\u064E\u0651\u0647\u064F \u0647\u0643\u064E\u0630\u064E\u0627 \u0623\u064E\u062D\u064E\u0628\u064E\u0651 \u0627\u0644\u0644\u0647\u064F \u0627\u0644\u0652\u0639\u064E\u0627\u0644\u064E\u0645\u064E \u062D\u064E\u062A\u064E\u0651\u0649 \u0628\u064E\u0630\u064E\u0644\u064E \u0627\u0628\u0652\u0646\u064E\u0647\u064F \u0627\u0644\u0652\u0648\u064E\u062D\u0650\u064A\u062F\u064E\u060C \u0644\u0650\u0643\u064E\u064A\u0652 \u0644\u0627\u064E \u064A\u064E\u0647\u0652\u0644\u0650\u0643\u064E \u0643\u064F\u0644\u064F\u0651 \u0645\u064E\u0646\u0652 \u064A\u064F\u0624\u0652\u0645\u0650\u0646\u064F \u0628\u0650\u0647\u0650\u060C \u0628\u064E\u0644\u0652 \u062A\u064E\u0643\u064F\u0648\u0646\u064F \u0644\u064E\u0647\u064F \u0627\u0644\u0652\u062D\u064E\u064A\u064E\u0627\u0629\u064F \u0627\u0644\u0623\u064E\u0628\u064E\u062F\u0650\u064A\u064E\u0651\u0629\u064F.",
    "Romans 8:28": "\u0648\u064E\u0646\u064E\u062D\u0652\u0646\u064F \u0646\u064E\u0639\u0652\u0644\u064E\u0645\u064F \u0623\u064E\u0646\u064E\u0651 \u0643\u064F\u0644\u064E\u0651 \u0627\u0644\u0623\u064E\u0634\u0652\u064A\u064E\u0627\u0621\u0650 \u062A\u064E\u0639\u0652\u0645\u064E\u0644\u064F \u0645\u064E\u0639\u064B\u0627 \u0644\u0650\u0644\u0652\u062E\u064E\u064A\u0652\u0631\u0650 \u0644\u0650\u0644\u064E\u0651\u0630\u0650\u064A\u0646\u064E \u064A\u064F\u062D\u0650\u0628\u064F\u0651\u0648\u0646\u064E \u0627\u0644\u0644\u0647\u064E.",
    "Psalm 23:1": "\u0627\u0644\u0631\u064E\u0651\u0628\u064F\u0651 \u0631\u064E\u0627\u0639\u0650\u064A\u064E\u0651 \u0641\u064E\u0644\u0627\u064E \u064A\u064F\u0639\u0652\u0648\u0650\u0632\u064F\u0646\u0650\u064A \u0634\u064E\u064A\u0652\u0621\u064C.",
    "Hebrews 11:1": "\u0648\u064E\u0623\u064E\u0645\u064E\u0651\u0627 \u0627\u0644\u0625\u0650\u064A\u0645\u064E\u0627\u0646\u064F \u0641\u064E\u0647\u064F\u0648\u064E \u0627\u0644\u062B\u0650\u0651\u0642\u064E\u0629\u064F \u0628\u0650\u0645\u064E\u0627 \u064A\u064F\u0631\u0652\u062C\u064E\u0649 \u0648\u064E\u0627\u0644\u0625\u0650\u064A\u0642\u064E\u0627\u0646\u064F \u0628\u0650\u0623\u064F\u0645\u064F\u0648\u0631\u064D \u0644\u0627\u064E \u062A\u064F\u0631\u064E\u0649.",
    "Faith is not the absence of crisis, but the unwavering assurance of God\u2019s constant character and sovereign direction.": "\u0627\u0644\u0625\u064A\u0645\u0627\u0646 \u0644\u064A\u0633 \u063A\u064A\u0627\u0628 \u0627\u0644\u0623\u0632\u0645\u0629\u060C \u0628\u0644 \u0627\u0644\u064A\u0642\u064A\u0646 \u0627\u0644\u062B\u0627\u0628\u062A \u0641\u064A \u0635\u0644\u0627\u062D \u0627\u0644\u0644\u0647 \u0648\u062A\u062F\u0628\u064A\u0631\u0647 \u0627\u0644\u0625\u0644\u0647\u064A.",
    "And we know that all things work together for good to them that love God.": "\u0648\u0646\u062D\u0646 \u0646\u0639\u0644\u0645 \u0623\u0646 \u0643\u0644 \u0627\u0644\u0623\u0634\u064A\u0627\u0621 \u062A\u0639\u0645\u0644 \u0645\u0639\u0627\u064B \u0644\u0644\u062E\u064A\u0631 \u0644\u0644\u0630\u064A\u0646 \u064A\u062D\u0628\u0648\u0646 \u0627\u0644\u0644\u0647."
  },
  German: {
    "John 3:16": "Denn also hat Gott die Welt geliebt, dass er seinen eingeborenen Sohn gab, damit alle, die an ihn glauben, nicht verloren werden, sondern das ewige Leben haben.",
    "Romans 8:28": "Wir wissen aber, dass denen, die Gott lieben, alle Dinge zum Besten dienen.",
    "Psalm 23:1": "Der Herr ist mein Hirte, mir wird nichts mangeln.",
    "Hebrews 11:1": "Es ist aber der Glaube eine feste Zuversicht auf das, was man hofft, und ein Nichtzweifeln an dem, was man nicht sieht.",
    "Faith is not the absence of crisis, but the unwavering assurance of God\u2019s constant character and sovereign direction.": "Glaube ist nicht die Abwesenheit von Krisen, sondern die unersch\xFCtterliche Gewissheit von Gottes Treue und Souver\xE4nit\xE4t.",
    "And we know that all things work together for good to them that love God.": "Wir wissen aber, dass denen, die Gott lieben, alle Dinge zum Besten dienen."
  },
  Mandarin: {
    "John 3:16": "\u795E\u7231\u4E16\u4EBA\uFF0C\u751A\u81F3\u5C06\u4ED6\u7684\u72EC\u751F\u5B50\u8D50\u7ED9\u4ED6\u4EEC\uFF0C\u53EB\u4E00\u5207\u4FE1\u4ED6\u7684\uFF0C\u4E0D\u81F3\u706D\u4EA1\uFF0C\u53CD\u5F97\u6C38\u751F\u3002",
    "Romans 8:28": "\u6211\u4EEC\u6653\u5F97\u4E07\u4E8B\u90FD\u4E92\u76F8\u6548\u529B\uFF0C\u53EB\u7231\u795E\u7684\u4EBA\u5F97\u76CA\u5904\uFF0C\u5C31\u662F\u6309\u4ED6\u65E8\u610F\u88AB\u53EC\u7684\u4EBA\u3002",
    "Psalm 23:1": "\u8036\u548C\u534E\u662F\u6211\u7684\u7267\u8005\uFF0C\u6211\u5FC5\u4E0D\u81F4\u7F3A\u4E4F\u3002",
    "Hebrews 11:1": "\u4FE1\u5C31\u662F\u6240\u671B\u4E4B\u4E8B\u7684\u5B9E\u5E95\uFF0C\u662F\u672A\u89C1\u4E4B\u4E8B\u7684\u786E\u636E\u3002",
    "Faith is not the absence of crisis, but the unwavering assurance of God\u2019s constant character and sovereign direction.": "\u4FE1\u5FC3\u4E0D\u662F\u6CA1\u6709\u5371\u673A\uFF0C\u800C\u662F\u5BF9\u4E0A\u5E1D\u6C38\u6052\u5C5E\u6027\u4E0E\u4E3B\u6743\u65E8\u610F\u7684\u575A\u5B9A\u628A\u63E1\u3002",
    "And we know that all things work together for good to them that love God.": "\u6211\u4EEC\u6653\u5F97\u4E07\u4E8B\u90FD\u4E92\u76F8\u6548\u529B\uFF0C\u53EB\u7231\u795E\u7684\u4EBA\u5F97\u76CA\u5904\u3002"
  }
};
var TranslationEngine = class {
  /**
   * Synchronous dictionary translation. Returns the translated string, or
   * null when this text has no real translation in the local dictionary.
   * It previously returned the ORIGINAL English text with a foreign-language
   * prefix pasted on ("Traducción (ES): <english>") — a fabricated
   * translation that went on air labelled as translated (audit 2026-12-04).
   * Callers must handle null honestly (show the original, or nothing).
   */
  static translate(text, targetLang = "Spanish") {
    if (!text) return "";
    if (targetLang === "English") return text;
    const langDict = DICTIONARY[targetLang];
    const clean = text.trim();
    if (langDict && langDict[clean]) {
      return langDict[clean];
    }
    if (langDict) {
      for (const [k, v] of Object.entries(langDict)) {
        if (k.length >= 20 && clean.includes(k)) {
          return v;
        }
      }
    }
    return null;
  }
  static async translateAsync(text, targetLang = "Spanish") {
    if (!text) return "";
    if (targetLang === "English") return text;
    const local = this.translate(text, targetLang);
    if (local) {
      return local;
    }
    if (GeminiClient.isAvailable()) {
      try {
        const prompt2 = `Translate the following church presentation text or scripture into ${targetLang}. Return ONLY the direct translation without explanations or quotes:

${text}`;
        const translated = await GeminiClient.generateText(prompt2, { temperature: 0.3 });
        if (translated && translated.trim()) {
          return translated.trim();
        }
      } catch (e) {
      }
    }
    return null;
  }
};

// src/features/ai/aiCopilot.js
var AICopilot = class _AICopilot {
  static open() {
    if (!PlanService.requireFeature("ai_suite", "open the AI Copilot")) return;
    const existing = document.getElementById("scrinus-copilot-backdrop");
    if (existing) {
      existing.remove();
      return;
    }
    const backdrop = document.createElement("div");
    backdrop.id = "scrinus-copilot-backdrop";
    backdrop.className = "scrinus-copilot-backdrop";
    backdrop.innerHTML = `
      <div class="scrinus-copilot-modal panel">
        <div class="copilot-header">
          <div class="copilot-brand">
            <span class="copilot-icon">\u2733</span>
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
          <button class="primary-button small" id="copilot-send-btn">Execute <span>\u2192</span></button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    const input = backdrop.querySelector("#copilot-text-input");
    const sendBtn = backdrop.querySelector("#copilot-send-btn");
    const chatBox = backdrop.querySelector("#copilot-chat-box");
    const closeBtn = backdrop.querySelector("#copilot-close-btn");
    closeBtn.addEventListener("click", () => backdrop.remove());
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.remove();
    });
    const handleCommand = async (rawCmd) => {
      const text = rawCmd.trim();
      if (!text) return;
      appendMessage("user", text);
      input.value = "";
      const response = await _AICopilot.executeTool(text);
      appendMessage("agent", response.message, response.toolExecuted);
    };
    const appendMessage = (role, msg, tool = null) => {
      const el = document.createElement("div");
      el.className = `copilot-msg copilot-${role}`;
      el.innerHTML = `
        <span class="${role === "agent" ? "agent-badge" : "user-badge"}">${role === "agent" ? "SCRINUS AI" : "Operator"}</span>
        <p>${esc(msg)}</p>
        ${tool ? `<span class="tool-tag">\u26A1 Executed Tool: <code>${esc(tool)}</code></span>` : ""}
      `;
      chatBox.appendChild(el);
      chatBox.scrollTop = chatBox.scrollHeight;
    };
    sendBtn.addEventListener("click", () => handleCommand(input.value));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleCommand(input.value);
    });
    backdrop.querySelectorAll(".copilot-chip").forEach((chip) => {
      chip.addEventListener("click", () => handleCommand(chip.dataset.cmd));
    });
  }
  static async executeTool(command) {
    const lower = command.toLowerCase();
    const scripMatch = lower.match(/(?:show|preview|find|open)\s+([a-z0-9\s:]+)/i);
    if (scripMatch && (lower.includes("john") || lower.includes("romans") || lower.includes("psalm") || lower.includes("hebrews") || lower.includes(":"))) {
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
    const imperative = (re) => re.test(lower.trim());
    if (imperative(/^(please\s+)?(go live|send (it |this |the preview )?live|project( it| this)?|put (it |this )?live)\b/)) {
      liveStore.goLive(null, "AI Copilot Tool");
      return {
        message: "Successfully sent the current Preview item to the live auditorium display screen!",
        toolExecuted: "liveStore.goLive()"
      };
    }
    if (imperative(/^(please\s+)?(black\s?out|cut to black|black screen|go black|screen black)\b/)) {
      liveStore.toggleBlackout();
      return {
        message: `Black screen output has been ${liveStore.isBlackout ? "engaged (screen is black)" : "disabled (screen restored)"}.`,
        toolExecuted: "liveStore.toggleBlackout()"
      };
    }
    if (imperative(/^(please\s+)?(clear( the)? (screen|text|output|overlays?)|clear screen|clear text)\b/)) {
      liveStore.toggleClear();
      return {
        message: `Clear screen output has been ${liveStore.isClear ? "engaged (typography hidden, background active)" : "disabled"}.`,
        toolExecuted: "liveStore.toggleClear()"
      };
    }
    if (imperative(/^(please\s+)?(next slide|next|advance( slide)?)\b/)) {
      presentationStore.nextSlide();
      return {
        message: "Advanced to the next presentation slide and projected on live screen.",
        toolExecuted: "presentationStore.nextSlide()"
      };
    }
    if (imperative(/^(please\s+)?(prev(ious)? slide|previous|go back)\b/)) {
      presentationStore.previousSlide();
      return {
        message: "Returned to the previous slide.",
        toolExecuted: "presentationStore.previousSlide()"
      };
    }
    if (imperative(/^(please\s+)?(start|begin|set|put on|launch)\b[^.]*\b(countdown|timer)\b/) || imperative(/^(countdown|timer)\b/)) {
      timerWidget.start(300, "Pre-Service Countdown", "countdown");
      return {
        message: "Started 5-minute pre-service countdown on Downstage Stage Monitors and Auditorium screens.",
        toolExecuted: "timerWidget.start(300)"
      };
    }
    if (lower.includes("presentation") || lower.includes("sermon deck") || lower.includes("create presentation")) {
      let topic = "";
      const aboutMatch = prompt.match(/about\s+(.+)$/i);
      if (aboutMatch) {
        topic = aboutMatch[1].trim();
      } else {
        topic = prompt.replace(/^(please\s+)?(create|generate|make|build)\s+(me\s+)?(a\s+|an\s+)?/i, "").replace(/(sermon\s+)?(presentation|deck)/gi, "").trim();
      }
      const refMatch = prompt.match(/([1-3]\s?[A-Z][a-z]+)\s+(\d+):(\d+)/);
      topic = topic.replace(/([1-3]\s?[A-Z][a-z]+)\s+(\d+):(\d+)/g, "").replace(/\s{2,}/g, " ").trim();
      if (!topic) {
        return {
          message: 'What should the sermon presentation be about? Tell me the topic \u2014 for example: "Create a sermon presentation about faith, Romans 8:28" \u2014 and I will build the draft deck from it.',
          toolExecuted: "AIPresentationBuilder.generateDeck (awaiting topic)"
        };
      }
      await AIPresentationBuilder.generateDeck({
        topic,
        preacher: appStore.getState().church.pastor,
        scriptures: refMatch ? `${refMatch[1].replace(/\s+/g, " ")} ${refMatch[2]}:${refMatch[3]}` : "",
        theme: "dark-broadcast",
        focus: topic
      });
      appStore.setActiveView("Present");
      return {
        message: `Created a draft sermon deck ("${topic}") in Present \u2014 a title slide${refMatch ? ", your scripture slide," : ""} and blank point slides for your own points. It is scaffolding, not a finished sermon: write your points in the deck editor.`,
        toolExecuted: "AIPresentationBuilder.generateDeck()"
      };
    }
    if (imperative(/^(please\s+)?translate\b/) || /\btranslate\b[^.]*\bto\s+(french|spanish)\b/.test(lower)) {
      const targetLang = lower.includes("spanish") ? "Spanish" : "French";
      const live = liveStore.getState().currentLive;
      const sourceText = live && (live.title || live.text) || "";
      if (!sourceText) {
        return {
          message: "There is nothing on the live output to translate yet \u2014 send a slide live first, then ask again.",
          toolExecuted: "TranslationEngine.translateAsync (no live content)"
        };
      }
      const translated = await TranslationEngine.translateAsync(sourceText, targetLang);
      if (!translated) {
        recordDiagnostic("copilot", "Live translation unavailable", `Target=${targetLang}; no offline dictionary entry and the live AI service is not configured/available (provider=Gemini key state checked by TranslationEngine). Slide unchanged.`);
        return {
          message: `I don't have a ${targetLang} translation for that text in the offline dictionary, and live translation is off \u2014 your admin can turn it on in the AI settings. The slide itself was not changed.`,
          toolExecuted: "TranslationEngine.translateAsync (no translation available)"
        };
      }
      return {
        message: `Translated active slide to **${targetLang}**: "${translated}".`,
        toolExecuted: `TranslationEngine.translateAsync("${targetLang}")`
      };
    }
    if (lower.includes("settings")) {
      appStore.setActiveView("Settings");
      return { message: "Opened Church Control Room Settings.", toolExecuted: 'appStore.setActiveView("Settings")' };
    }
    if (lower.includes("bible")) {
      appStore.setActiveView("Bible");
      return { message: "Opened Bible Engine.", toolExecuted: 'appStore.setActiveView("Bible")' };
    }
    if (lower.includes("service") || lower.includes("timeline")) {
      appStore.setActiveView("Service");
      return { message: "Opened Service Planner.", toolExecuted: 'appStore.setActiveView("Service")' };
    }
    if (GeminiClient.isAvailable()) {
      try {
        const { church } = appStore.getState();
        const systemPrompt = `You are SCRINUS AI Copilot, a wise, reverent theological assistant and media director copilot for ${church.name || "the church"}.
Pastor: ${church.pastor || "Pastor"}.
You assist pastors and media operators with scriptures, sermon insights, ministry outlines, prayer points, and church production ideas.
Keep your answer concise (2-4 paragraphs max), inspiring, practical, and formatted in clean markdown.`;
        const geminiAnswer = await GeminiClient.generateText(command, { systemInstruction: systemPrompt });
        if (geminiAnswer) {
          return {
            message: geminiAnswer,
            toolExecuted: "Live AI service"
          };
        }
        recordDiagnostic("copilot", "Live AI returned no answer", `Provider=Gemini; model=${GeminiClient.getModel()}; the Copilot fell back to its local response.`);
      } catch (err) {
        recordDiagnostic("copilot", "Live AI request threw", `Provider=Gemini; model=${GeminiClient.getModel()}; ${err && err.message || err}`);
      }
    }
    return {
      message: `I understood "${command}". I searched the offline church database. For live presentation commands, try: "Show John 3:16", "Send it live", "Black screen", "Start 5-minute countdown" \u2014 or ask your admin to turn on the live AI service in the AI settings for deeper reasoning.`,
      toolExecuted: null
    };
  }
};

export {
  TranslationEngine,
  AICopilot
};
