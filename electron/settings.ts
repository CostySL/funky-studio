import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { DEFAULT_THEME, THEMES } from '../shared/themes';
import { DEFAULT_VOICE, clampSpeed, isVoice } from '../shared/voices';
import type { Settings } from '../shared/types';
import { sanitizeRecording } from '../shared/recording';
import { dataRoot } from './paths';

let current: Settings;
let file = '';

/** Folder the app lives in (D:\Vid Editor when run with npm). Used for default data locations. */
export function appRoot(): string {
  return dataRoot({ packaged: app.isPackaged, execPath: process.execPath, appPath: app.getAppPath() });
}

export function userFile(name: string): string {
  return path.join(app.getPath('userData'), name);
}

function defaults(): Settings {
  const root = appRoot();
  // The installer ships ffmpeg, the voices and the caption engine and leaves this marker, so those features start switched on.
  const bundled = fs.existsSync(path.join(root, 'vendor', '.bundled'));
  return {
    cacheDir: path.join(root, 'data'),
    cacheLimitGB: 50,
    soundsDir: path.join(root, 'sounds'),
    projectsDir: path.join(root, 'projects'),
    ttsEnabled: bundled,
    captionsEnabled: bundled,
    slowMoEnabled: bundled,
    whisperModel: 'base.en',
    autoProxy: true,
    lastProject: '',
    exportDir: path.join(root, 'exports'),
    ttsVoice: DEFAULT_VOICE,
    ttsSpeed: 1,
    ttsQuality: 'standard',
    encoderOverride: 'auto',
    proxyOverride: 'auto',
    ffmpegPath: '',
    theme: DEFAULT_THEME,
    recording: sanitizeRecording(undefined, path.join(root, 'recordings')),
  };
}

export function initSettings(): Settings {
  file = userFile('settings.json');
  let saved: Partial<Settings> = {};
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* first run or unreadable file: use defaults */ }
  current = { ...defaults(), ...saved };
  if (!isVoice(current.ttsVoice)) current.ttsVoice = DEFAULT_VOICE;      // older versions stored a Windows voice name
  if (!THEMES.some(t => t.id === current.theme)) current.theme = DEFAULT_THEME;
  current.ttsSpeed = clampSpeed(Number(current.ttsSpeed));
  current.recording = sanitizeRecording(saved.recording, path.join(appRoot(), 'recordings'));
  ensureDirs(current);
  persist();
  return current;
}

export function getSettings(): Settings {
  return current;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  current = { ...current, ...patch };
  if (patch.recording) current.recording = sanitizeRecording(patch.recording, path.join(appRoot(), 'recordings'));
  ensureDirs(current);
  persist();
  return current;
}

/** All cache files live in this subfolder, so "Clear cache" can never touch anything else. */
export function cacheRoot(s: Settings = current): string {
  return path.join(s.cacheDir, 'VidEditorCache');
}

function ensureDirs(s: Settings): void {
  for (const dir of [cacheRoot(s), s.soundsDir, s.projectsDir, s.exportDir, s.recording.dir]) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch { /* folder may be on a missing drive; UI will show it */ }
  }
}

function persist(): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(current, null, 2));
}
