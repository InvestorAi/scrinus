# SCRINUS API & Automation Specification

> **Implementation status (implemented 2026-12-03):** the HTTP API below is **live** in the broadcast server. Architecture: the application state lives in the operator's browser, so the server acts as a relay — the running SCRINUS app (the "console") holds a server-sent-events channel to the server, API calls are forwarded to it, and its answers return to the caller. Every response therefore reflects the console's real live state. When no console is connected, control calls fail honestly with `503 console_offline` instead of pretending to succeed, and `GET /api/v1/live/status` serves the console's latest pushed state. The events in section 2 are delivered over `GET /api/v1/events` (SSE).

SCRINUS exposes an event-driven automation interface for external hardware, companion mobile apps, stream switchers (Stream Deck, Companion, OBS), and church management systems.

> **Authentication:** some operator and control endpoints require authentication. Credentials are configured and managed by the platform administrator, and requests without valid credentials are refused. Guest-facing surfaces (such as the meeting join and phone pairing pages) work without operator credentials; meeting and phone features use their own per-session credentials, issued when a room or pairing is created. Pairing, meeting creation/joining and upload endpoints are rate-limited.

### Developer API (implemented 2026-12-13)

The public, per-church API for church websites and tools. Public guide: `/developers` on the website. A church's owner/admins create API keys in **Admin → Integrations → Developer API Keys** (name + read or read-and-write access, max 10 active keys; the secret `sk_scrinus_…` is shown once and only its SHA-256 hash is stored; lists show name, prefix, scopes, created/last-used/revoked). Callers send `Authorization: Bearer <key>` or `X-Api-Key: <key>` to `/api/v1/developer/*` on the accounts server. The key is bound to one church account and no route takes an account parameter, so a key cannot reach another church's library.

Plan shape (per church, never per seat): Free reads at 60 requests/minute per key; Standard writes too at 300/minute; Pro/Founding write at 600/minute. Writes and stream-readiness need Standard+ (`403 plan_upgrade_required` with `currentPlan`/`requiredPlan`). Read-only keys writing get `403 insufficient_scope`. Every response carries `X-RateLimit-Limit/-Remaining/-Reset`; over-limit is `429 rate_limited` with `Retry-After`. No/invalid/revoked key is `401`; a suspended church's keys are `403 account_suspended`. Errors are `{ ok:false, error, message }` in plain wording, with no provider names or internals.

Endpoints (all under `/api/v1/developer`):
- `GET /church`, `GET /key` — church profile; key name/scopes/plan/rate limit.
- `GET /songs` (`?q=`, `?limit=` ≤200, `?offset=`, returns `total`), `GET /songs/{id}` (with lyric sections), `POST /songs`, `DELETE /songs/{id}`.
- `GET /service-items` (service plan timeline, running order), `POST /service-items`, `DELETE /service-items/{id}`.
- `GET /announcements`, `POST /announcements`, `DELETE /announcements/{id}` (announcements joined the synced library stores with this API, same last-write-wins rule).
- `GET /custom-scriptures`, `POST /custom-scriptures`, `DELETE /custom-scriptures/{id}`.
- `GET /media` — media metadata only (files stay on the importing device; read-only by design).
- `GET /bible/lookup?reference=John+3:16&translation=WEB|KJV` — single verse, range (≤50 verses) or whole chapter, from the bundled public-domain texts; a verse that does not exist is `404`, another translation is `400` and never substituted.
- `GET /bible/search?q=&translation=` — full-text search, up to 25 verses.
- `GET /meetings` — the church's live ScrinusMeet rooms (rooms created through the API, plus console-created rooms when the operator belongs to exactly one church). Host tokens are never listed.
- `POST /meetings` — create a room (`name`, `lobby`); returns join path/URL and the host token once. Rooms live 2 hours.
- `GET /stream-status` — Standard+; broadcast destination readiness (configured state only; stream keys and ingest URLs never travel through this API).

Library writes land in the church's synced stores with fresh stamps, so the app pulls them on its next sync cycle. Key management routes (church session, owner/admin only): `GET/POST /api/v1/accounts/api-keys`, `DELETE /api/v1/accounts/api-keys/{id}?accountId=`. There is no platform-admin surface for church API keys, the same rule as stream keys. Live Studio control is not part of the developer surface — it stays on the control API below.

### Phone Companion (implemented 2026-12-03)
A phone pairs with an installation by scanning the QR code the console generates (Remote → Phone Companion) — the pairing is per-installation, created by the local server, with no cloud account. A pairing expires if it is not claimed promptly. Once paired, the phone is authorised for that installation only. Endpoints:
- `POST /api/v1/pairing/start`: Creates a new pairing for one phone.
- `GET /pair/{code}`: Serves the phone web app with the pairing code baked in.
- `POST /api/v1/pairing/claim`: The phone claims the pairing and is authorised for the installation; consoles are notified (`phone.connected`).
- `POST /api/v1/phone/media` (paired phone): Sends a photo or video capture; it is saved under `phone-media/` and consoles are notified (`phone.media`). The operator can send it live or save it to the Media Library.
- `POST /api/v1/phone/frame` (paired phone): Pushes a live camera frame.
- `GET /api/v1/phone/feed.jpg` (paired phone): Latest live frame. `GET /api/v1/phone/feed.mjpeg`: The same feed as an MJPEG stream for live output.
- `GET /api/v1/phone/media-list` (paired phone): Captures received under a pairing.
- `POST /api/v1/phone/frame-live` (paired phone): Saves the current live frame as media.

### Meetings (implemented 2026-12-03; v2 the same day; internet meetings later that day)
Small-group video meetings, Zoom-style — on the church LAN, or over the internet when the server is deployed at a public address. The console creates a room (Remote → Meetings) and displays a code + QR; participants open the join page on any device, type their name, and join with camera and microphone. **Architecture:** media flows peer-to-peer in a WebRTC mesh — the server relays only the signaling (SDP offers/answers and ICE candidates) over a per-peer SSE channel, the same relay pattern as the Control API. There is no SFU and no cloud media server, which is exactly why the honest scale is small groups (about 2–6 participants); rooms exist only in the server's memory, expire at the host church plan length after creation (Free 60 minutes; Standard and above 2 hours), and disappear once the last participant has left. On a server with church accounts configured, starting a room requires a signed-in church account session (or the platform control key); guests join by link/code with no account. A self-hosted server with accounts not configured stays in open LAN mode. A dropped signaling stream gets a 30-second reconnect grace window before the seat is released; an explicit leave is immediate.

**ICE / STUN / TURN:** the meeting page builds every peer connection with public STUN servers built in (`stun.l.google.com:19302`, `stun1.l.google.com:19302`, `stun.cloudflare.com:3478`), so connections work across the internet, not just on a LAN: STUN helps each side find a direct path to the other, and most home networks connect directly. The operator can additionally save their **own** TURN server in Settings → Streaming; when set, the meeting page on that device adds it to its connection configuration. TURN relays media for strict networks (some offices, hotels, mobile carriers) where no direct path exists. SCRINUS provides no TURN service — without one, most networks connect and some do not; that is stated plainly in Settings and not oversold.

**Remote (internet) hosting mode:** the console does not have to run on the same server as the meeting. With a **Public Meetings Server URL** saved in Settings, the Meetings panel offers "Internet (public server)": create / participants / admit / deny / remove / lock / mute-all / poll / end calls go to that base URL, the join link and QR are built from it, and live room events arrive over the host-stream endpoint below (the remote console has no console channel on that server). The API accepts the cross-origin calls this mode needs, because that use is legitimate; every call still requires the credentials issued for the room. Local mode is unchanged.

**Host authority:** host actions require the host credential issued to the console that created the room (the Remote view's Meetings panel holds it). A participant who joins with host credentials — the panel's "Join as host" link — is treated as a host peer: admitted immediately, bypassing the waiting room and the lock.

**Waiting room (lobby):** when a room is created with `lobby: true`, a regular join returns `{ state: "waiting" }`. A waiting peer may open its stream (to hear the verdict) but is invisible to the meeting: it cannot signal, chat, or receive media until admitted. Admission delivers the full room state (participants, chat history, open poll, whiteboard, recording state) in an `admitted` stream event; denial sends a `denied` event and ends the invitation.

**Chat:** messages are relayed by the server and stored per room (last 100). A late joiner receives the history in the join/admission payload. Files up to 10 MB are saved under `meeting-media/` and served back at `/meeting-media/{file}`; the chat message carries a link/thumbnail. Chat lives and dies with the room — it is not stored anywhere else.

**Recording** is local to the recording participant's device (the Zoom free-tier model): their browser composites the visible grid on a canvas, mixes the audio it can hear, and downloads a `.webm` when they stop. The server never sees the recording; it only broadcasts the recording *state* (via the `recording` event below) so every participant sees the indicator.

Endpoints:
- `POST /api/v1/meetings/create`: Creates a room (with an optional waiting room) and returns its join details plus `expires_in_seconds` at the host plan length. On an accounts-configured server the caller must present a signed-in church session (`Authorization: Bearer …`) or the platform control key; otherwise the reply is `401 sign_in_required`. Guests need no account to join. The host credential belongs to the console that created the room.
- `GET /meeting/{code}`: Serves the participant web app with the code baked in.
- `POST /api/v1/meetings/join`: Joins a room with the room code and a display name. A locked room refuses new joins unless the caller presents host credentials. With the waiting room on, the caller joins as *waiting*; otherwise they are admitted and receive the room state (participants, chat history, open poll, whiteboard, recording state). Existing participants are notified (`peer-joined`). Unknown or expired rooms are refused.
- `GET /api/v1/meetings/stream`: The participant's SSE channel — receives `ready`, `signal` (relayed WebRTC messages), `peer-joined`, `peer-left` and `meeting-ended`, plus the v2 events: `chat`, `hand`, `reaction`, `share-start`, `share-stop`, `recording`, `poll`, `whiteboard`, `lock`, `mute-request`, `removed`, `admitted`, `denied`, and `waiting` (host peers only: the current waiting list).
- `POST /api/v1/meetings/signal`: Relays one signaling message to another admitted participant. Waiting participants cannot signal, and messages to unknown or not-admitted participants are refused, as are messages to a participant who is mid-reconnect.
- `POST /api/v1/meetings/leave`: Leaves immediately; remaining participants are notified (`peer-left`) and consoles receive a `meeting.peer-left` event.
- `POST /api/v1/meetings/admit` (host): Admits a waiting peer (`admitted` event + room state to them, `peer-joined` to everyone else).
- `POST /api/v1/meetings/deny` (host): Refuses a waiting peer (`denied` event; their invitation ends). Someone already inside cannot be denied — use remove.
- `POST /api/v1/meetings/remove` (host): Removes a participant (`removed` event to them, `peer-left` to the rest); their access ends at once.
- `POST /api/v1/meetings/lock` (host): Locks/unlocks the room; new joins are refused while locked. Everyone present receives a `lock` event.
- `POST /api/v1/meetings/mute-all` (host): Sends a `mute-request` event to every admitted participant. Honest by design: in a mesh each client owns its microphone, so this *asks* — the meeting page honours it, mutes, and tells the participant who asked.
- `POST /api/v1/meetings/chat`: Posts a chat message (≤1000 chars), broadcast to all admitted peers as a `chat` event. Waiting peers cannot post.
- `POST /api/v1/meetings/chat-file`: Shares a file (≤10 MB) in chat; saved under `meeting-media/` and broadcast as a `chat` event with `kind: "file"`. Oversize files are refused.
- `POST /api/v1/meetings/event`: The whitelisted room-event relay. `hand` (state kept on the peer, shown in participant lists), `reaction`, `share-start` / `share-stop` (screen-share announcements — the share itself is an extra WebRTC stream), `recording` (recording state broadcast to everyone), `whiteboard-stroke` (points normalised 0–1; strokes are stored, capped at 300, and replayed to late joiners) and `whiteboard-clear`. Events outside the whitelist are refused.
- `POST /api/v1/meetings/poll/create` (host): Creates a poll (question + 2–5 options), replacing any previous one; broadcast as a `poll` event with live tallies.
- `POST /api/v1/meetings/poll/vote`: Casts the peer's one vote; the server tallies and broadcasts the updated `poll` state. A second vote, or voting with no open poll, is refused.
- `POST /api/v1/meetings/poll/close` (host): Closes the poll and broadcasts the final tallies.
- `GET /api/v1/meetings/participants`: The room state the console panel renders — admitted participants (with hand-raised and host flags), the waiting list, recording state and poll tallies.
- `GET /api/v1/meetings/host-stream`: The host's own SSE channel, for a host who is **not** a participant — above all a console running the meeting on a remote/public server. On connect it sends a `ready` event with a room snapshot; after that, every room event the consoles receive (`meeting.peer-joined`, `meeting.peer-left`, `meeting.waiting-updated`, `meeting.chat`, `meeting.hand`, `meeting.share`, `meeting.poll`, `meeting.lock`, `meeting.mute-all`, `meeting.recording`, `meeting.ended`) is mirrored here in the same `event: meeting` envelope. The stream closes when the room ends or empties.
- `POST /api/v1/meetings/end` (host): Ends the room for everyone (`meeting-ended`), including anyone still waiting.

## 1. Local Control API Endpoints

### Presentation & Broadcast Control
- `POST /api/v1/live/transition`: Transitions staged preview item to Live screen.
- `POST /api/v1/live/black`: Toggles blackout mode.
- `POST /api/v1/live/clear`: Toggles clear screen mode.
- `POST /api/v1/live/freeze`: Toggles video freeze.
- `POST /api/v1/live/emergency`: Activates emergency override.
- `GET /api/v1/live/status`: Returns current preview and live on-air payloads.

### Bible & Scripture
- `GET /api/v1/bible/search?q={query}`: Searches offline Bible repository.
- `POST /api/v1/bible/preview`: Staged scripture reference into Preview.
- `POST /api/v1/bible/live`: Sends scripture reference directly to Live output.

### AI & Speech Intelligence
> Note: speech transcription itself is a client-side operator setting, not an API feature — the operator selects the browser's built-in recognition (default) or Groq Whisper with their own Groq API key in Settings → AI & Intelligence. The endpoints below only observe/control the resulting pipeline.
- `POST /api/v1/ai/listening/toggle`: Starts or pauses audio capture.
- `GET /api/v1/ai/detections`: Retrieves current detection queue with confidence scores.
- `POST /api/v1/ai/detections/{id}/approve`: Sends detected scripture to Live screen.
- `GET /api/v1/ai/transcript`: Retrieves real-time pulpit speech transcript.

## 2. Webhook Events
SCRINUS emits real-time events on its local event bus (WebSocket emission is part of the specification above and is not yet implemented):
- `service.started`, `service.ended`
- `scripture.detected`, `scripture.live`
- `sermon.started`, `sermon.ended`
- `transcript.updated`
- `presentation.live`
- `emergency.triggered`

