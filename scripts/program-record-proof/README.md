# Full Program recording proof (2026-12-07)

A real-browser proof for Workstream 1 (Full Program recording). It
drives the production `ProgramRecorder` + `ProgramVideoBridge` in
headless Chromium:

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

## Run

```sh
node scripts/program-record-proof/server.mjs &
SCRINUS_CHROME=/path/to/chromium FFMPEG=ffmpeg node scripts/program-record-proof/drive.mjs
```

Exits 0 and prints `"ok": true` when every assertion holds.
Verified passing 2026-12-07 (slide white=3048 sampled px, camera
magenta=206820, ticker amber=640, heap growth ~0 MB over 12s).
