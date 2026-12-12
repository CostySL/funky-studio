# MrFreeman's Funky Studio — project notes for Claude

Read this first. It is the memory of the project, so work never starts over.
Owner preference: **keep replies concise**, plain language, show results rather than process.

## What it is
A free, offline Windows desktop video editor for TikTok / YouTube Shorts, plus a screen recorder.
Electron 33 + React 18 + TypeScript + Vite, native ffmpeg. No cloud, no subscription. Current version: see `package.json` (0.11.0 at time of writing).

## Where things live
- Live app folder on the owner's main PC: `D:\MrFreeman's Funky Studio` (older folder `D:\Vid Editor` still holds some data; settings are pinned to `%APPDATA%\Vid Editor`).
- Claude works in a cloud sandbox copy and delivers by copying changed files into that folder (device bridge, `force=true`, stage under `/mnt/user-data/outputs/stage/<relpath>` then commit, then delete the stage folder). Deliver only changed files.
- Owner runs `build-app.bat` to rebuild and `make-installer.bat` to make the offline installer (`installer-out\MrFreemans-Funky-Studio-Setup-<version>.exe`).

## Code map
- `shared/` pure, testable logic used by both sides (no Electron): `types.ts` (Settings, Project, Api), `exportGraph.ts` (builds the ffmpeg filter graph), `project.ts`, `timeline.ts`, `captions.ts`, `cleanup.ts` (Remove tab), `gif.ts`, `emojis.ts`, `slideshow.ts`, `transitions.ts` (41), `themes.ts` (20), `voices.ts`, `recording.ts` (screen recording maths and ffmpeg args), `recommend.ts` (encoder choice).
- `electron/` main process: `main.ts` (window, IPC), `preload.ts` (`window.api`), `media.ts`, `export.ts`, `ffmpeg.ts`, `hardware.ts`, `tts.ts` (Kokoro voices in a child process), `whisper.ts` (auto captions), `recording.ts` (recorder engine), `settings.ts`, `paths.ts`.
- `src/` React UI: `App.tsx` (left sidebar: Editor, Media, System, Settings, Recording, Themes, About), `views/`, `panels/` (right-side editor tabs, alphabetical: Animations, Audio, Clip, Export, Pictures, Remove, Text, Voice, Watermark), `editor/` (Timeline, Preview, Overlays, Inspector), `recordingAudio.ts`.
- `scripts/` packaging (`package.js`), installer builder (`make-installer.js`), voice prep. `installer/installer.nsi` NSIS script.
- `test/` unit tests and real-ffmpeg end-to-end tests. `.smoke/` UI smoke test (local only).

## Rules that bite
- IPC pattern: add the method to `Api` in `shared/types.ts`, `ipcMain.handle` in `electron/main.ts` (or the module's init), and the `preload.ts` entry.
- Data root (`electron/paths.ts`): when packaged it is the exe folder, unless the exe sits in a folder named `release`, then the project folder. `vendor/`, `data`, `projects`, `sounds`, `exports`, `recordings` live there.
- Settings merge saved JSON over defaults in `electron/settings.ts`; recording settings are sanitised by `sanitizeRecording`.
- If `vendor/.bundled` exists (installer builds), voices, captions and slow-motion default to on.
- Clip `cleanup` (Remove tab) times are in SOURCE seconds; the filter is applied before fit/crop/zoom.
- Media size already accounts for rotation metadata.
- File names delivered to the user: letters, digits, spaces and `. _ -` only.
- Installer: per-user, no admin, installs to `%LOCALAPPDATA%\Programs\MrFreemans Funky Studio`, keeps projects, sounds, exports, recordings and data on uninstall. 2 GB limit checked by the script. Packager name has no apostrophe.

## Features and how they work (short)
- Editing: multi-track timeline, split/join/copy/paste, speed and slow motion, transitions, colour looks, motion, Pictures slideshow.
- Captions: plain and TikTok-style, auto captions (whisper.cpp), hidden captions (spoken only), Kokoro offline voices (6).
- Animations tab: emojis and user GIFs (loop / once / freeze, size, speed, opacity, quality).
- Remove tab: up to 4 boxes per clip, Fill (delogo) / Blur / Bar, colour-pick fill with grow, per-box time range, "check this frame", replacement caption. The editor preview shows an approximate live version.
- Export: GPU auto-detect (NVENC / AMF / libx264), presets, proxies for smooth preview.
- Recording page (0.11): whole screen / one window / drawn area, 30–360 fps, 720p–4K, size estimate and recommendation, sound modes (computer / mic / both / none), global shortcuts (Ctrl+Shift+R/P/S defaults), countdown and red dot hidden from capture, 5-second test. Output `Recording{N}_{dd-mm-yyyy}_{HHhMM}_{res}_{fps}fps.mp4` in `recordings`.
  - Picture: ffmpeg `ddagrab` (GPU capture) → hardware H.264, written as fragmented MP4 pieces. Pause ends a piece; stop joins pieces without re-encoding.
  - 0.12.0: sync = picture and sound are stopped together, each piece's real lengths are measured (`recording-sync.log` in `%APPDATA%\Vid Editor`), the sound is trimmed (early) or given real leading silence via adelay (late; a start-time note is ignored by some players; 0.12.1). Red dot shows real output size; file name uses real output height. Brightness boost (Off/Low/Medium/High = gamma 1/1.25/1.6/2.2, default Low) is a `lutyuv` curve on the normal path; on the GPU path (>60 fps) it is applied at stop by re-encoding with the hardware encoder. >120 fps uses lighter NVENC/AMF modes. 0.12.2: optional H.265 (hevc_nvenc/hevc_amf, ~70% bitrate, `hvc1` tag, falls back to H.264), spatial AQ only in the brightening pass (0.12.3: in live capture it stopped recording to start on the owner's RTX 5080 laptop driver; capture now retries with plain encoder settings and writes `recording-error.log`), and when the GPU-path boost is on the capture is 1.5x bitrate and the brightening pass uses the slow sharp mode (p5/quality). 0.12.4: the real cause of "recording won't start" was `scale_d3d11` failing ("Could not create the texture 80070057") at 2304x1440 on the owner's RTX 5080 laptop; added a Native size (height setting 0 = screen's own size, no scaling) and a GPU fallback ladder: sized resize -> native size -> raw frames (no filter) -> CPU path. `recording-error.log` has the ffmpeg text. Not yet verified on real hardware.
  - Sound: recorded in the editor window (WebAudio + MediaRecorder; system sound via Electron loopback of the Windows default output), sent to main in chunks, muxed with each piece.
  - Overlays are click-through windows loaded from the same page by hash (`#rec-region`, `#rec-countdown`, `#rec-dot`).

## Testing (run before every delivery)
`npm run typecheck`, `npm test`, then manually: `npm run build:electron && node test/cleanup.e2e.js && node test/gif.e2e.js` (also `export`, `slideshow`, `emoji` e2e), `npx vite build`, and the UI smoke test (esbuild bundle of `.smoke/ui.tsx`, run with node; needs `.smoke/xhr-sync-worker.js` stub).
The sandbox has no Windows or GPU: ffmpeg end-to-end tests work there, real capture does not.

## Not yet verified on real Windows (check these when problems are reported)
- Screen recording end to end: ddagrab capture, NVENC/AMF encoding, system-sound loopback, global hotkeys, overlay hiding via `setContentProtection`, window and region modes.
- Multi-monitor mapping between Electron displays and ddagrab `output_idx` is a best guess (the "Wrong monitor recorded?" option shifts it).
- Window mode records the window's rectangle at start; it does not follow the window.
- Offline installer run on a clean PC; voice engine on a clean PC (a "code 1" error was reported and not yet diagnosed; the real cause is now written to `voice-error.log` in `%APPDATA%\Vid Editor`).
- Second PC packaging stopped silently (probably blocked Electron download; see README "Plan B").

## Ideas discussed but not built
H.265 recording option, following a window as it moves, 3D/VTuber avatars (discussed only), an Auto-remove watermark detector.
