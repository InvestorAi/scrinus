# KERYX Security & Privacy Architecture

## 1. Church Data Privacy & Sanctuary Sovereignty

Church teachings, prayers, confidential leadership notes, and altar moments are sacred and private. KERYX enforces:
1. **Local-First Processing**: Scripture search and all church data run locally on the church media PC. One honest exception: live transcription uses the browser's speech-recognition service — in Chrome, that recognition is performed on Google's servers, so pulpit audio leaves the machine while listening is on. Listening is always operator-started, never automatic. (Corrected 2026-12-03 — an earlier version of this document claimed transcription is fully local; the shipped code does not support that claim.)
2. **Local Storage**: Church data is stored in the browser's IndexedDB (with a localStorage fallback), isolated within the application boundary. This storage is **not encrypted** — protect it with the media PC's own device security (OS account password, disk encryption). (Corrected 2026-12-03 — an earlier version of this document described this storage as encrypted; it is not.)
3. **No Unaudited AI Actions**: AI cannot silently modify the live broadcast feed unless the operator has explicitly armed **Automatic Autopilot Mode** with strict confidence thresholds.

## 2. Granular Role-Based Access Control (RBAC)

> **Implementation status (2026-12-03):** the capability model below is the design target. A `PermissionsEngine` exists in the source code but is **not yet wired into the shipped application** — role switching in the current release is presentational and does not yet enforce these tokens. Do not rely on it to prevent operator errors until enforcement ships.

KERYX prevents unauthorized volunteer or operator errors through granular capability tokens:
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

