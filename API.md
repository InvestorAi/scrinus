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

