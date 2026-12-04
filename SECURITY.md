# SCRINUS Security & Privacy Architecture

## 0. Server & Content Hardening (audit 2026-12-04)

- **Static access policy**: the broadcast server never serves the project internals — `.git`, dotfiles, `src/`, `scripts/`, `node_modules/`, `server/` (including `server/accounts.js`), server code, package files and Markdown docs are all refused (403).
- **Uploaded files** (Phone Companion media, meeting chat files) are served with a sandboxed Content-Security-Policy and `X-Content-Type-Options: nosniff`; active types (HTML/SVG/scripts) are forced to download, never rendered in the server's origin. Meeting chat files are deleted from disk when their room ends.
- **Control plane**: the console channel and HTTP Control API relay are LAN-trusted by design; setting `SCRINUS_CONTROL_KEY` on the server (and the same key in Admin → HTTP Control API) makes them key-gated for internet-exposed servers. Pairing, meeting create/join and upload routes carry per-address rate limits, and all token comparisons are timing-safe.
- **Rendering**: all user-, guest-, speech- and sync-supplied content is escaped before it reaches `innerHTML` anywhere in the console, the output windows and the broadcast bar.
- **Response hygiene**: every server response carries `nosniff`, `X-Frame-Options: SAMEORIGIN` and a strict referrer policy (the public site sends the same via its host configuration); API failures never include internal error text.

## 1. Church Data Privacy & Sanctuary Sovereignty

Church teachings, prayers, confidential leadership notes, and altar moments are sacred and private. SCRINUS enforces:
1. **Local-First Processing**: Scripture search and all church data run locally on the church media PC. Live transcription is the one exception, and **the operator chooses where the audio goes** (Settings → AI & Intelligence → Speech Transcription Provider):
   - **Browser provider (default)**: transcription uses the browser's built-in speech-recognition service — in Chrome, that recognition is performed on Google's servers, so pulpit audio is sent to the browser vendor's speech service while listening is on.
   - **Groq provider (optional)**: the microphone is recorded on this machine and sent in short chunks (about 5 seconds) to Groq's Whisper API for transcription, using the operator's own free Groq API key.
   No other audio leaves the device, and no audio is sent anywhere while listening is off. Listening is always operator-started, never automatic. Provider API keys (Gemini, Groq) are stored only in this browser's localStorage on this machine. (Updated 2026-12-03 — an earlier version of this document claimed transcription is fully local, and a later correction described only the browser route; the shipped code now supports both routes above, and the operator picks which one is used.)
2. **Local Storage**: Church data is stored in the browser's IndexedDB (with a localStorage fallback), isolated within the application boundary. This storage is **not encrypted** — protect it with the media PC's own device security (OS account password, disk encryption). (Corrected 2026-12-03 — an earlier version of this document described this storage as encrypted; it is not.)
3. **No Unaudited AI Actions**: AI cannot silently modify the live broadcast feed unless the operator has explicitly armed **Automatic Autopilot Mode** with strict confidence thresholds.

## 2. Granular Role-Based Access Control (RBAC)

> **Implementation status (2026-12-03):** enforcement is **live**. The `PermissionsEngine` ships in the application bundle and guards: sending content to the live screen, the logo screen and lower-third overlays (`can_control_live`); AI autopilot changes (`can_manage_ai`); and sermon exports/printing (`can_export_sermons`). Denials are recorded in the operator audit log and explained to the operator on screen. One deliberate exception: the **safety controls — blackout, clear, freeze and the emergency override — are never gated**, because they can only hide or hold content, and a safety control that asks permission is not a safety control. `can_control_outputs` is defined for the remote/API layer; on-screen outputs follow the live feed, so `can_control_live` is the operative gate inside the app.

SCRINUS prevents unauthorized volunteer or operator errors through granular capability tokens:
- `can_control_live`: Ability to send content to the main auditorium screen.
- `can_control_outputs`: Ability to re-route physical display ports and NDI matrixes.
- `can_manage_ai`: Ability to configure autopilot thresholds and audio models.
- `can_export_sermons`: Ability to download full sermon transcripts and notes.

## 3. Operator Audit Logging

Every critical live broadcast decision is recorded with:
- Timestamp (ISO 8601)
- Operator Name & Role
- Action Name (e.g. `GO_LIVE`, `BLACKOUT_ENABLED`, `AI_SCRIPTURE_APPROVED`)
- Target Resource
- Previous State vs New State
Logs are accessible in the local database and Settings > Advanced & Logs.

