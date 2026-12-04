# SCRINUS API & Automation Specification

> **Implementation status (implemented 2026-12-03):** the HTTP API below is **live** in the broadcast server. Architecture: the application state lives in the operator's browser, so the server acts as a relay — the running SCRINUS app (the "console") holds a server-sent-events channel to the server, API calls are forwarded to it, and its answers return to the caller. Every response therefore reflects the console's real live state. When no console is connected, control calls fail honestly with `503 console_offline` instead of pretending to succeed, and `GET /api/v1/live/status` serves the console's latest pushed state. The events in section 2 are delivered over `GET /api/v1/events` (SSE).

SCRINUS exposes an event-driven automation interface for external hardware, companion mobile apps, stream switchers (Stream Deck, Companion, OBS), and church management systems.

> **Control API key (added 2026-12-04):** the console channel (`/api/v1/console/*`), the control relay (`/api/v1/live/*`, `/api/v1/bible/*`, `/api/v1/ai/*`), the public event stream (`/api/v1/events`) and `POST /api/v1/pairing/start` are open on a trusted church LAN. If the server is reachable beyond the LAN, set the environment variable `SCRINUS_CONTROL_KEY` on the server and the same value in the console (Admin → HTTP Control API): those routes then require the key — header `x-scrinus-control-key` on requests, or `?key=` on the SSE streams — and refuse everyone else with `401 control_key_required`. `GET /api/v1/health` reports the active mode as `control_auth: "key" | "open"`. Meeting and phone routes keep their own per-room/per-pairing tokens and are unaffected. Pairing, meeting create/join and upload routes are also rate-limited per caller address.

### Phone Companion (implemented 2026-12-03)
A phone pairs with an installation by scanning the QR code the console generates (Remote → Phone Companion) — the pairing is per-installation, created by the local server, with no cloud account. Endpoints:
- `POST /api/v1/pairing/start`: Creates a pairing `{ code, token, pair_path, expires_in_seconds }` (code expires in 10 minutes if unclaimed).
- `GET /pair/{code}`: Serves the phone web app with the code baked in.
- `POST /api/v1/pairing/claim` `{ code, phone_name }`: The phone claims the pairing and receives its token; consoles are notified (`phone.connected`).
- `POST /api/v1/phone/media` (header `x-phone-token`) `{ kind: photo|video, data_url }`: Saves the capture under `phone-media/` and notifies consoles (`phone.media`); the operator can send it live or save it to the Media Library.
- `POST /api/v1/phone/frame` (header `x-phone-token`) `{ data_url }`: Pushes a live camera frame.
- `GET /api/v1/phone/feed.jpg?code=&token=`: Latest live frame. `GET /api/v1/phone/feed.mjpeg?code=&token=`: The same feed as an MJPEG stream for live output.
- `GET /api/v1/phone/media-list?code=&token=`: Captures received under a pairing.
- `POST /api/v1/phone/frame-live` `{ code, token }`: Saves the current live frame as media.

### Meetings (implemented 2026-12-03; v2 the same day; internet meetings later that day)
Small-group video meetings, Zoom-style — on the church LAN, or over the internet when the server is deployed at a public address. The console creates a room (Remote → Meetings) and displays a code + QR; participants open the join page on any device, type their name, and join with camera and microphone. **Architecture:** media flows peer-to-peer in a WebRTC mesh — the server relays only the signaling (SDP offers/answers and ICE candidates) over a per-peer SSE channel, the same relay pattern as the Control API. There is no SFU and no cloud media server, which is exactly why the honest scale is small groups (about 2–6 participants); rooms exist only in the server's memory, expire 2 hours after creation, and disappear once the last participant has left. A dropped signaling stream gets a 30-second reconnect grace window before the seat is released; an explicit leave is immediate.

**ICE / STUN / TURN:** the meeting page builds every peer connection with public STUN servers built in (`stun.l.google.com:19302`, `stun1.l.google.com:19302`, `stun.cloudflare.com:3478`), so connections work across the internet, not just on a LAN: STUN helps each side find a direct path to the other, and most home networks connect directly. The operator can additionally save their **own** TURN server in Settings → Streaming (`scrinus.turn.url` / `scrinus.turn.username` / `scrinus.turn.credential`, localStorage on the operator's device); when set, the meeting page on that device adds it to `iceServers`. TURN relays media for strict networks (some offices, hotels, mobile carriers) where no direct path exists. SCRINUS provides no TURN service — without one, most networks connect and some do not; that is stated plainly in Settings and not oversold.

**Remote (internet) hosting mode:** the console does not have to run on the same server as the meeting. With a **Public Meetings Server URL** saved in Settings (`scrinus.meetings.publicUrl`), the Meetings panel offers "Internet (public server)": create / participants / admit / deny / remove / lock / mute-all / poll / end calls go to that base URL, the join link and QR are built from it, and live room events arrive over the host-stream endpoint below (the remote console has no console channel on that server). The API is fully CORS-open (preflight allows POST and echoes requested headers) because this cross-origin use is legitimate; every route still demands its token. Local mode is unchanged.

**Host authority** for every host endpoint below comes in two forms: the console's `host_token` (the Remote view's Meetings panel), or the credentials of a *host peer* — a participant who joined the meeting page presenting that token (`/meeting/{code}#h={host_token}`, the panel's "Join as host" link). A host peer is admitted immediately and bypasses the waiting room and the lock.

**Waiting room (lobby):** when a room is created with `lobby: true`, a regular join returns `{ state: "waiting" }`. A waiting peer may open its stream (to hear the verdict) but is invisible to the meeting: it cannot signal (`403 peer_waiting`), chat, or receive media until admitted. Admission delivers the full room state (participants, chat history, open poll, whiteboard, recording state) in an `admitted` stream event; denial sends a `denied` event and destroys the seat, invalidating the token.

**Chat:** messages are relayed by the server and stored per room (last 100). A late joiner receives the history in the join/admission payload. Files up to 10 MB are saved under `meeting-media/` and served back at `/meeting-media/{file}`; the chat message carries a link/thumbnail. Chat lives and dies with the room — it is not stored anywhere else.

**Recording** is local to the recording participant's device (the Zoom free-tier model): their browser composites the visible grid on a canvas, mixes the audio it can hear, and downloads a `.webm` when they stop. The server never sees the recording; it only broadcasts the recording *state* (via the `recording` event below) so every participant sees the indicator.

Endpoints:
- `POST /api/v1/meetings/create` `{ name, lobby? }`: Creates a room `{ code, host_token, name, lobby, meeting_path, expires_in_seconds }`. The host token belongs to the console that created the room.
- `GET /meeting/{code}`: Serves the participant web app with the code baked in.
- `POST /api/v1/meetings/join` `{ code, peer_name, host_token? }`: Joins the room. Locked room (and no valid host token) → `403 meeting_locked`. With the waiting room on → `{ peer_id, token, state: "waiting" }`. Otherwise → `{ peer_id, token, state: "admitted", is_host, room, peers, chat, poll, whiteboard, recording }`. Existing participants are notified (`peer-joined`); unknown/expired room → `404 meeting_not_found`.
- `GET /api/v1/meetings/stream?code=&peer_id=&token=`: The peer's SSE channel — receives `ready`, `signal` (relayed WebRTC messages, `{ from, data }`), `peer-joined`, `peer-left` and `meeting-ended`, plus the v2 events: `chat`, `hand`, `reaction`, `share-start`, `share-stop`, `recording`, `poll`, `whiteboard`, `lock`, `mute-request`, `removed`, `admitted`, `denied`, and `waiting` (host peers only: the current waiting list). Bad token → `401 unauthorized`.
- `POST /api/v1/meetings/signal` `{ code, peer_id, token, to, data }`: Relays one signaling message to another admitted participant. Sender waiting → `403 peer_waiting`; unknown/not-admitted target → `404 peer_not_found`; target mid-reconnect → `409 peer_not_connected`.
- `POST /api/v1/meetings/leave` `{ code, peer_id, token }`: Leaves immediately; remaining participants are notified (`peer-left`) and consoles receive a `meeting.peer-left` event.
- `POST /api/v1/meetings/admit` (host) `{ code, host_token | peer_id + token, target_id }`: Admits a waiting peer (`admitted` event + room state to them, `peer-joined` to everyone else).
- `POST /api/v1/meetings/deny` (host) `{ ..., target_id }`: Refuses a waiting peer (`denied` event; seat and token destroyed). Denying someone already inside → `400 not_waiting` (use remove).
- `POST /api/v1/meetings/remove` (host) `{ ..., target_id }`: Removes a participant (`removed` event to them, `peer-left` to the rest); their token stops working at once (`401` afterwards).
- `POST /api/v1/meetings/lock` (host) `{ ..., locked }`: Locks/unlocks the room; joins while locked → `403 meeting_locked`. Everyone present receives a `lock` event.
- `POST /api/v1/meetings/mute-all` (host) `{ code, host_token | peer_id + token }`: Sends a `mute-request` event to every admitted participant. Honest by design: in a mesh each client owns its microphone, so this *asks* — the meeting page honours it, mutes, and tells the participant who asked.
- `POST /api/v1/meetings/chat` `{ code, peer_id, token, text }`: Posts a chat message (≤1000 chars) → `201 { message }`, broadcast to all admitted peers as a `chat` event. Waiting peer → `403 peer_waiting`.
- `POST /api/v1/meetings/chat-file` `{ code, peer_id, token, file_name, data_url }`: Shares a file (≤10 MB) in chat; saved under `meeting-media/` and broadcast as a `chat` event with `kind: "file"`. Oversize → `413 file_too_large`.
- `POST /api/v1/meetings/event` `{ code, peer_id, token, event, data }`: The whitelisted room-event relay. `hand` `{ raised }` (state kept on the peer, shown in participant lists), `reaction` `{ emoji }`, `share-start` / `share-stop` `{ stream_id }` (screen-share announcements — the share itself is an extra WebRTC stream), `recording` `{ recording }` (recording state broadcast to everyone), `whiteboard-stroke` `{ stroke: { color, width, points } }` (points normalised 0–1; strokes are stored, capped at 300, and replayed to late joiners) and `whiteboard-clear`. Unknown event → `400 unknown_event`.
- `POST /api/v1/meetings/poll/create` (host) `{ ..., question, options }`: Creates a poll (question + 2–5 options), replacing any previous one; broadcast as a `poll` event with live tallies.
- `POST /api/v1/meetings/poll/vote` `{ code, peer_id, token, option }`: Casts the peer's one vote; the server tallies and broadcasts the updated `poll` state. Second vote → `409 already_voted`; voting with no open poll → `409 poll_closed`.
- `POST /api/v1/meetings/poll/close` (host) `{ code, host_token | peer_id + token }`: Closes the poll and broadcasts the final tallies.
- `GET /api/v1/meetings/participants?code=&host_token=` (or a participant's `peer_id` + `token`): `{ room, participants, waiting, recording, poll }` — admitted participants (with `hand_raised` / `is_host`), the waiting list, recording state and poll tallies; what the console panel renders.
- `GET /api/v1/meetings/host-stream?code=&host_token=`: The host's own SSE channel, for a host who is **not** a participant — above all a console running the meeting on a remote/public server. Auth is the `host_token` alone: unknown room → `404 meeting_not_found`; bad token → `401 unauthorized`. On connect it sends a `ready` event with a room snapshot (`room`, `participants`, `waiting`, `recording`, `poll`); after that, every room event the consoles receive (`meeting.peer-joined`, `meeting.peer-left`, `meeting.waiting-updated`, `meeting.chat`, `meeting.hand`, `meeting.share`, `meeting.poll`, `meeting.lock`, `meeting.mute-all`, `meeting.recording`, `meeting.ended`) is mirrored here in the same `event: meeting` / `{ event, payload }` envelope. The stream closes when the room ends or empties.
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

