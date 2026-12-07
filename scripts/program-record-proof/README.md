# Full Program recording proof (2026-12-07)

A real-browser proof for Workstream 1 (Full Program recording),
extended the same day for the Program AUDIO stream (owner: "Add
the program audio stream"). It drives the production
`ProgramRecorder` + `ProgramVideoBridge` in headless Chromium:

1. A slide + ticker go live on the real `liveStore`; Record starts
   in the default `program` mode.
2. A synthetic camera feed (magenta field from a canvas stream) is
   cut to the fake Studio Program surface; the bridge classifies it
   as a frames source and pumps it to the recorder's capture
   surface, exactly as it does to a real output window.
3. The recorder stops; the saved `.webm` is posted back to the
   harness server (`recording.webm`, git-ignored by inspection —
   delete it after a run).
4. The driver frame-samples the saved file with ffmpeg:
   - t=1.0s (slide phase): the slide's white title text is present
     and there is no camera colour.
   - t=3.8s (camera phase): the frame is dominated by the camera's
     magenta field AND still carries the ticker's amber border —
     the overlay renders over the video in the recording.
5. A second, longer recording samples `performance.memory` after
   warmup: heap growth over 12s of compositor painting must stay
   under 40 MB.

## Audio phases (2026-12-07)

The harness stubs ONLY the platform boundary (`getUserMedia` /
`getDisplayMedia`) with synthetic sources; every line of the real
capture path runs — acquisition, the gain → analyser →
destination chain, the merge into the recording stream,
MediaRecorder, rollover:

- **B (microphone tone):** a 440 Hz tone via the stubbed mic.
  In-page: `audioIncluded`, state `live`, level > 0.1. The driver
  ffprobes the saved file: an audio stream exists and
  `volumedetect` reads the tone (mean > −50 dB, max > −20 dB).
- **C (rollover):** `_rolloverSegment()` fired mid-recording (the
  exact call the 30-minute timer makes): both saved parts carry
  the tone.
- **D (no source):** the stubbed mic refuses. The recording still
  starts, `audioState` is `unavailable`, `audioNotice` is set in
  plain words, and the saved file has NO audio stream.
- **E (computer sound, web):** the stubbed display capture hands
  over a tone audio track; the file carries the tone.
- **F (silent source):** a live but silent track flips the state
  to `silent` after the 3-second window — flagged, never hidden.
- Phase A (audio off) also asserts the video-only file has no
  audio stream.

## Run

```sh
node scripts/program-record-proof/server.mjs &
SCRINUS_CHROME=/path/to/chromium FFMPEG=ffmpeg node scripts/program-record-proof/drive.mjs
```

Exits 0 and prints `"ok": true` when every assertion holds.
Verified passing 2026-12-07 (slide white=3048 sampled px, camera
magenta=206820, ticker amber=640, heap growth ~0 MB over 12s).
Audio verified passing 2026-12-07 (tone mean ≈ −11 dB in the mic,
rollover-part and system files; silent/no-source paths flagged as
specified).
