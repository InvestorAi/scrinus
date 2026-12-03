# KERYX API & Automation Specification

> **Implementation status (implemented 2026-12-03):** the HTTP API below is **live** in the broadcast server. Architecture: the application state lives in the operator's browser, so the server acts as a relay — the running KERYX app (the "console") holds a server-sent-events channel to the server, API calls are forwarded to it, and its answers return to the caller. Every response therefore reflects the console's real live state. When no console is connected, control calls fail honestly with `503 console_offline` instead of pretending to succeed, and `GET /api/v1/live/status` serves the console's latest pushed state. The events in section 2 are delivered over `GET /api/v1/events` (SSE).

KERYX exposes an event-driven automation interface for external hardware, companion mobile apps, stream switchers (Stream Deck, Companion, OBS), and church management systems.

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

### Meetings (implemented 2026-12-03)
Small-group video meetings on the church LAN, Zoom-style. The console creates a room (Remote → Meetings) and displays a code + QR; participants open the join page on any device, type their name, and join with camera and microphone. **Architecture:** media flows peer-to-peer in a WebRTC mesh — the server relays only the signaling (SDP offers/answers and ICE candidates) over a per-peer SSE channel, the same relay pattern as the Control API. There is no SFU and no cloud media server, which is exactly why the honest scale is small groups (about 2–6 participants) on the local network; rooms exist only in the local server's memory, expire 2 hours after creation, and disappear once the last participant has left. A dropped signaling stream gets a 30-second reconnect grace window before the seat is released; an explicit leave is immediate. Endpoints:
- `POST /api/v1/meetings/create` `{ name }`: Creates a room `{ code, host_token, name, meeting_path, expires_in_seconds }`. The host token belongs to the console that created the room.
- `GET /meeting/{code}`: Serves the participant web app with the code baked in.
- `POST /api/v1/meetings/join` `{ code, peer_name }`: Joins the room → `{ peer_id, token, room, peers }` (the peers already present, so the joiner can offer to each). Existing participants are notified (`peer-joined`); unknown/expired room → `404 meeting_not_found`.
- `GET /api/v1/meetings/stream?code=&peer_id=&token=`: The peer's SSE channel — receives `ready`, `signal` (relayed WebRTC messages, `{ from, data }`), `peer-joined`, `peer-left` and `meeting-ended` events. Bad token → `401 unauthorized`.
- `POST /api/v1/meetings/signal` `{ code, peer_id, token, to, data }`: Relays one signaling message to another participant. Unknown target → `404 peer_not_found`; target mid-reconnect → `409 peer_not_connected`.
- `POST /api/v1/meetings/leave` `{ code, peer_id, token }`: Leaves immediately; remaining participants are notified (`peer-left`) and consoles receive a `meeting.peer-left` event.
- `GET /api/v1/meetings/participants?code=&host_token=` (or a participant's `peer_id` + `token`): Current participant list — what the console panel renders.
- `POST /api/v1/meetings/end` `{ code, host_token }`: Host ends the room for everyone (`meeting-ended`).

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
KERYX emits real-time events on its local event bus (WebSocket emission is part of the specification above and is not yet implemented):
- `service.started`, `service.ended`
- `scripture.detected`, `scripture.live`
- `sermon.started`, `sermon.ended`
- `transcript.updated`
- `presentation.live`
- `emergency.triggered`

