# Scrinus for Windows — Desktop Shell

The installed Windows app for SCRINUS (PRD v1: `~/workspace/scrinus-desktop/prd-v1.md`).
It is a thin Electron shell around the real Scrinus web build — the
installed app and the website are the same product, byte for byte.

## How it works

- `main.js` starts an embedded local server (`server.js`, zero
  dependencies) that serves the packaged web build (`../dist`) from
  `127.0.0.1` on an ephemeral port, then loads `/app.html` from it.
  A local HTTP origin — not `file://` — keeps the app's absolute
  asset paths, ES-module chunks, Bible fetch and media streaming
  behaving exactly as they do on the web.
- The shell answers the app's display-capture requests itself
  (`setDisplayMediaRequestHandler`):
  - **System sound (loopback):** when the app's AI listener uses the
    "This computer's sound" source, it arms loopback via the preload
    bridge first; the shell answers with the primary screen +
    WASAPI loopback audio of the default output device.
  - **Screen/window recording:** the app lists sources (thumbnails
    included) and shows its own picker; the shell answers the
    capture request with the chosen source.
- Output windows (main auditorium screen, stage display) open
  fullscreen on a second display when one is connected.
- Recordings save through the native save dialog (default:
  Videos → Scrinus Recordings).
- Updates: electron-updater against GitHub Releases of
  `InvestorAi/scrinus`. Checked after launch and every 6 hours,
  downloaded in the background, applied only when the operator
  restarts the app. Offline or no release → silent, no interruption.
- First run shows the app's welcome: import a `.scrinus` data file
  (exported from the browser's Admin → Data), sign in, or start
  fresh. Provider keys are never in that file and are never handled
  by the shell.

The shell stores nothing but a one-line "welcomed" marker in its
userData folder. All church data lives in the app itself.

## Develop

```bash
# from the repo root — build the web app first
npm run build

# then, in this folder
npm install
npm start          # runs the shell against ../dist
```

Headless boot check (used in the sandbox):

```bash
SCRINUS_DESKTOP_SELFTEST=1 xvfb-run -a npx electron . --no-sandbox
# prints [SELFTEST] probe {...} and exits 0 when the bridge is
# present, the bundle serves and the app rendered.
```

## Build the Windows installer

On a Windows machine (or the GitHub Actions workflow below):

```bash
npm run build:icons   # build/icon.png + build/icon.ico from assets/scrinus-app-icon.png
npm run pack          # electron-builder → release/ (NSIS installer, publish off)
```

The installer is per-user (no admin rights), offers a folder
choice, and creates Desktop + Start Menu shortcuts named "Scrinus".
It is **unsigned** at launch (PRD §5.7): Windows SmartScreen shows
"Windows protected your PC" once — **More info → Run anyway**.

## Release + auto-update flow

1. Bump `version` in this folder's `package.json`.
2. Tag the repo commit `v<version>` and push the tag.
3. The `desktop-windows` GitHub Actions workflow builds on
   `windows-latest` and publishes the installer + update metadata
   (`latest.yml`) to a GitHub Release of the same name.
4. Installed apps find the release on their next check, download in
   the background, and offer the restart. Nothing is forced.

## ⚠️ One manual step: upload the workflow file

The automation token used for this repo cannot create files under
`.github/workflows/` (it lacks the `workflow` scope — the same
standing constraint as `smoke.yml`). The workflow is written and
sitting in the repo working tree, **untracked**:

```
.github/workflows/desktop-windows.yml
```

The owner uploads it once, by hand:

1. Open https://github.com/InvestorAi/scrinus → **Add file →
   Create new file**.
2. Name it exactly: `.github/workflows/desktop-windows.yml`
3. Paste the file's contents (from the working tree) and commit it
   directly to `main`.
4. From then on: **Actions → Build Scrinus for Windows → Run
   workflow** builds the installer on demand (download it from the
   run's Artifacts), and pushing a `v*` tag publishes a Release that
   installed apps auto-update from.
