# MrFreeman's Funky Studio

Local video editor for Windows (Electron + React + TypeScript + FFmpeg).

## Run it as a normal program (recommended)

Double-click **`build-app.bat`**. It installs what it needs, builds `MrFreemans Funky Studio.exe` with its own icon, and puts a **MrFreeman's Funky Studio** shortcut on your Desktop. After that you just open the shortcut, no PowerShell needed.

The program is built into `release\MrFreemans Funky Studio-win32-x64\`. It uses the same folders as the development version (your ffmpeg download, projects, sounds, cache and settings), so nothing needs to be set up again.

Whenever you receive an update, extract it over this folder and run `build-app.bat` again to rebuild the program.

## Run it from PowerShell (for development)

Open PowerShell and run:

```powershell
cd "D:\Vid Editor"
npm install
npm run dev
```

The first `npm install` takes a few minutes (it downloads Electron). After that, `npm run dev` starts the app.

## First launch

1. The **System** page opens. Click **Download and install FFmpeg** (about 200 MB, once).
2. When it finishes, the app scans your hardware and tests every encoder (NVENC / AMF / CPU).
3. Open **Settings** to choose the cache, sounds and projects folders.

Default folders (all inside `D:\Vid Editor`): `data\` (cache), `sounds\`, `projects\`, `vendor\ffmpeg\`.

## Media (step 2)

- **Import files…** or drag files onto the Media page. Files are referenced where they are, never copied or changed.
- Each clip gets a thumbnail, a waveform (if it has audio) and, when needed, an editing **proxy**.
- A proxy is made automatically for 4K, 1440p, 60+ fps, HEVC, HDR/10-bit and variable frame rate clips (turn this off in Settings).
  Proxies are 720p on your machine, capped at 60 fps, H.264, and encoded on the GPU (NVENC / AMF), falling back to CPU.
- Select a clip to play it. Switch between **Proxy** and **Original** to compare.
- If a file is moved or renamed it shows **File missing** with a **Relink…** button.

## Editor (step 3)

Drag clips from the media list (left) onto the timeline, or double-click / press **+** to append them.

| Action | How |
| --- | --- |
| Play / pause | Space |
| Move the playhead | Click or drag the ruler, or click empty timeline space. Left / Right = 1 frame, Shift+Left / Right = 1 second, Home / End |
| Select | Click. **Ctrl+click** adds or removes. **Shift+click** selects a range. **Drag a box** around clips. **Ctrl+A** selects all |
| Move | Drag a clip (snaps to other clips and the playhead; toggle Snap in the toolbar) |
| Trim | Drag a clip's left or right edge |
| Split | S, at the playhead |
| Join | Fuses pieces of the same footage that were split apart |
| **Merge** | Select 2 to 10 clips on one track, press **M** or the Merge button. They are laid back to back with no gaps and locked together as one block |
| Ungroup | Frees a merged block |
| Delete | Del. Shift+Del also closes the gap |
| Undo / redo | Ctrl+Z / Ctrl+Y |
| Zoom | Ctrl + mouse wheel, + / -, the slider, or Fit |

Projects autosave to your projects folder as `.vidproj` files and reopen on launch.

## Sound, text, voice, watermarks and export (steps 4 to 6)

The panel on the right has five tabs.

- **Audio**: add music from your sounds folder (Add button, or drag audio from the media list). Select a sound on the timeline to set its volume (0 to 200%), **loop it until the end of the video** (with a smooth crossfade where it restarts), and fade it out. The original sound of a video clip has its own volume and a mute option. The video's length is set by the video clips, so a long song is cut off at the end and a short one can loop.
- **Text**: add captions or free text, edit the wording, timing, font, size, colour, outline, box and position. Two looks: plain subtitle, or TikTok style (3 words at a time, active word highlighted). **Paste script** turns each line into a caption. Drag the blocks on the Text row to retime them.
- **Voice**: turn on text to speech, pick a Windows voice and speed, then **Generate voice-over** to have each caption spoken at its start time on the Voice row.
- **Watermark**: one image and one text watermark. Choose the corner, size from 1x to 10x (1x = 5% of the video width), opacity, distance from the edge, and whether it shows for the whole video or only part of it.
- **Export**: pick the platform (TikTok, Shorts, Reels, YouTube 1080p / 1440p / 4K, square, 4:5), how to handle a video that doesn't match the shape (crop with an adjustable position, blurred edges, or black bars), frame rate, H.264 / HEVC / AV1, and loudness. The preview and the exported file use exactly the same framing. **Safe zones** shows the areas the platform's own buttons cover.

Everything is saved in the project file, which autosaves.

## Clip tab, Emoji tab and auto captions (v0.5)

- **Clip tab** (select a video clip): speed 0.25x to 8x (below 1x needs "Slow motion" turned on in Settings), looks (9 presets plus brightness, contrast, saturation, warmth, sharpen, blur, vignette), motion (slow zoom, pan, punch in, shake) and a transition into the clip from the one before it (17 styles, only when the two clips touch). Transitions keep the video the same length. The preview shows looks and motion; transitions appear in the exported video.
- **Audio tab**: "Lower the music while someone is talking" ducks the music under the original sound and the voice-over.
- **Emoji tab**: five animated emojis (crying, surprised, laughing, thinking, rolling on the floor). Click one to add it at the playhead, drag it anywhere on the video, drag its corner handle or use the size slider, set when it shows. More can be added later by dropping a sprite sheet in `public/emoji` and a line in `shared/emojis.ts`.
- **Auto captions** (Settings: turn on "Auto captions"): Text tab, Auto captions. The first use downloads the speech engine (whisper.cpp) and the English model, then it works offline. Captions get exact word timing, so the TikTok look highlights each word as it is spoken.

## Copy, paste, duplicate, repeat

Select a clip (or several, or a merged block), then **Copy / Paste** (Ctrl+C / Ctrl+V) at the playhead as many times as you like, **Duplicate** (Ctrl+D) for one copy right after it, or **Repeat ×N** for N copies in one go. Later clips move along so nothing is overwritten, and a paste inside a clip goes to the end of that clip. Copies keep trim, speed, look, motion and sound. Text and emoji copy and paste too.

## Voices (v0.6)

Text to speech now uses Kokoro, a neural voice that sounds much more natural than the old Windows voices. Six voices: Heart, Bella, Nicole (female) and Fenrir, Michael, Puck (male). Everything runs on your computer. `build-app.bat` installs the voice engine once (needs internet). The first time you press **Hear a sample** or **Generate voice-over**, the app asks to download the voice model (about 90 MB; 330 MB if you pick High quality in Settings). After that it works offline. The old Windows voices (David, Zira) were removed.

## Pictures tab and transitions (v0.7)
Pictures tab: add one or more pictures and one or more sounds, press **Build slideshow**. The video is as long as the sounds, and the pictures share that time equally (or give any picture its own seconds). Pictures can have a caption, be reordered, shuffled or reversed. Choose picture shape (Blur / Crop / Bars), slow zoom or varied motion, and a transition. **Update slideshow** rebuilds it after changes; voice, text, watermark and emoji you added elsewhere stay.
Transitions: 41 styles in groups (Fades, Wipes, Slides, Shapes, Doors and slices, Effects), each with an animated sample, plus **Random**. **Use this style on every cut** applies one style everywhere. The preview shows a plain cut; transitions appear in the export.

## Look and feel (v0.8)
- The app is now called **MrFreeman's Funky Studio**. Your settings, projects and folders are untouched. The old "Vid Editor" Desktop shortcut and `release\Vid Editor-win32-x64` folder are no longer used and can be deleted.
- Editor tabs are a vertical icon column on the right, always fully visible.
- **−** next to **+** on each media item removes it from the list (the file on your computer is never deleted). Unused files go straight away with an Undo bar; files used on the timeline ask first.
- **Hidden captions:** untick "Show on the video" on a caption (Text tab), or tick "Speak the captions but don't show them" (Voice tab) to hide them all. Hidden captions stay on the timeline (faded) and are still read by the voice, but they are not in the preview or the exported video.
- **Themes** (left menu): 20 looks in three groups (Light, Dark, Bold), applied instantly and remembered.
- **About** (left menu): a short intro, what the app does, and credits.

## Remove tab (v0.9)
Hides or replaces a caption, logo or watermark that is burned into a video clip.
1. Click the video clip, open **Remove** (above Export). A frame from the clip appears.
2. Drag a box over the caption. Up to 4 boxes per clip.
3. Pick **Fill** (repairs the area from its surroundings, best on plain backgrounds), **Blur** or **Bar**. For Fill you can **Pick colour** on the letters so only the letters are repaired, and widen it with **Grow**.
4. Choose **Whole clip** or **Part of the clip** (from / to on the timeline).
5. **Check this frame** shows the exact result for that frame (same filters as export). The live preview does not show the effect, like transitions.
6. Optional: type new text and press **Add my own caption here**. It becomes an ordinary caption (with a dark box behind it) that you can move, restyle, hide or speak.

It uses only ffmpeg, no extra downloads. Boxes are saved with the clip and follow it when it is trimmed, split, copied or sped up.

## Animations tab (v0.10)
The old Emoji tab is now **Animations**, with two sections: **Emojis** and **GIFs**. The tabs on the right are in alphabetical order.
- **+ Add GIF…** picks one or more .gif files and puts them on the video at the playhead (own row on the timeline). Drag to place, drag the corner to resize.
- Size buttons (Small / Medium / Large / Full width) or an exact slider, speed 0.25x to 3x, see-through, position, From / Until.
- **Loop**, **Play once** (then it disappears) or **Play once, freeze** (stays on the last frame).
- **Picture quality**: Original, Cleaner (smoother resizing and less GIF dither shimmer) or Cleaner + sharper. Applied on export; the transparent parts stay transparent.
- The preview always repeats a GIF; the exported video follows your choices. GIF files are read from where they are on disk (like the watermark image), so keep them there.

## Recording (v0.11)
Open **Recording** in the left menu (between Settings and Themes).
- Record the **whole screen** (pick the monitor), **one window** or a **drawn area**. Output is MP4 in the `recordings` folder, named `Recording3_12-12-2026_14h05_1440p_240fps.mp4` (number, date, time of day, size, frame rate; the highest number is the newest).
- Resolution 720p / 1080p / 1440p / 4K and 30 / 60 / 144 / 240 / 360 fps. Options above your screen's size or refresh rate are greyed out. A recommendation is shown for your screen, and an estimate of the file size (per minute and for 10 minutes) updates as you choose.
- Sound: computer sound only (the microphone is never opened), microphone only, both mixed, or none. Computer sound is the Windows default output.
- Shortcut keys (defaults Ctrl+Shift+R start, Ctrl+Shift+P pause or resume, Ctrl+Shift+S stop) work even when the app is minimised or a game is in front. Change them on the page.
- A 3-2-1 countdown and a red dot with a timer appear on the screen but are kept out of the video.
- The **5-second test** records with your settings, counts repeated frames and deletes the clip. Recording uses the graphics-card encoder (NVIDIA or AMD) when there is one; without it the size is limited to 1080p at 60 fps.
- Pause makes separate pieces that are joined (without re-encoding) when you stop. Pieces are saved to disk as you go.
- Uninstalling keeps the `recordings` folder.

## Installer for other computers (v0.10.1)
Other PCs do not need Node.js, npm or any build. Make one installer on the computer where the app already works:
1. Open the program once (from `release\MrFreemans Funky Studio-win32-x64`) and make sure ffmpeg, the voices and automatic captions are set up (Settings and the Voice tab).
2. Double-click **make-installer.bat**. It builds the program fresh, adds ffmpeg, the voices, the caption engine and its model, and writes `installer-out\MrFreemans-Funky-Studio-Setup-<version>.exe`.
3. Copy that one file to any Windows PC and double-click it. It installs for the current user (no administrator needed), adds a Desktop icon and Start menu entry, and every feature works straight away, with no downloads.
Uninstalling removes the program but keeps your projects, sounds, exports, recordings and cache folders.
If the build stops while "Packaging app", the Electron download is blocked on that network: put `electron-v33.4.11-win32-x64.zip` in a folder and run `set ELECTRON_ZIP_DIR=<that folder>` before `npm run package` ("Plan B").

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the app with live reload |
| `npm start` | Build and run the production version |
| `npm test` | Run the unit tests |
| `node test/export.e2e.js` | Render a test project end to end (needs ffmpeg and ffprobe on the PATH) |
| `npm run typecheck` | Check the TypeScript |

## Build progress

- [x] Step 1: skeleton, hardware detection, FFmpeg, settings
- [x] Step 2: media import, proxies, thumbnails, waveforms
- [x] Step 3: timeline and preview player
- [x] Step 4: text, captions, watermarks, audio tracks
- [x] Step 5: export presets and render pipeline
- [x] Step 6a: text to speech (Windows voices)
- [ ] Step 6b: automatic captions from speech, higher quality voices
- [ ] Step 7: slow motion, transitions, keyframes, filters
