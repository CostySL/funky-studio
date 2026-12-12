// Types and constants shared by the Electron main process and the React UI.

export type EncoderId =
  | 'h264_nvenc' | 'hevc_nvenc' | 'av1_nvenc'
  | 'h264_amf' | 'hevc_amf' | 'av1_amf'
  | 'libx264' | 'libx265';

export const PROBE_ENCODERS: EncoderId[] = [
  'h264_nvenc', 'hevc_nvenc', 'av1_nvenc',
  'h264_amf', 'hevc_amf', 'av1_amf',
  'libx264', 'libx265',
];

export type ProxyHeight = 480 | 540 | 720 | 1080;

export interface Settings {
  cacheDir: string;          // base folder; the app only ever writes inside <cacheDir>\VidEditorCache
  cacheLimitGB: number;
  soundsDir: string;
  projectsDir: string;
  ttsEnabled: boolean;
  captionsEnabled: boolean;
  slowMoEnabled: boolean;
  whisperModel: 'tiny.en' | 'base.en' | 'small.en';
  autoProxy: boolean;        // create proxies automatically on import when a clip needs one
  lastProject: string;       // path of the project to reopen on launch
  exportDir: string;         // default folder for exported videos
  ttsVoice: string;          // Kokoro voice id, e.g. 'af_heart'
  ttsSpeed: number;          // 0.7 (slow) .. 1.4 (fast), 1 = normal
  ttsQuality: 'standard' | 'high';  // standard ~90 MB model, high ~330 MB
  encoderOverride: 'auto' | EncoderId;
  proxyOverride: 'auto' | ProxyHeight;
  ffmpegPath: string;        // optional custom ffmpeg.exe; empty = use the managed download
  theme: string;             // colour theme id, see shared/themes.ts
  recording: RecordingSettings;
}

import type { DisplayInfo, RecAudio, RecKeys, RecRegion, RecState, RecordingSettings } from './recording';

export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'other';

export interface GpuInfo {
  name: string;
  vendor: GpuVendor;
  vramGB: number | null;
  driverVersion: string;
}

export interface HardwareInfo {
  cpuModel: string;
  cpuThreads: number;
  ramGB: number;
  gpus: GpuInfo[];
  os: string;
}

export interface EncoderProbe {
  id: EncoderId;
  available: boolean;
  error?: string;
}

export interface SystemScan {
  hardware: HardwareInfo;
  probes: EncoderProbe[] | null; // null when ffmpeg is not installed yet
  scannedAt: string;
}

export interface Recommendation {
  tier: 'high' | 'mid' | 'low';
  h264: EncoderId;
  hevc: EncoderId;
  av1: EncoderId | null;
  hardwareEncoding: boolean;
  proxyHeight: ProxyHeight;
  previewScale: 'full' | 'half' | 'quarter';
  proxyJobs: number;
  notes: string[];
}

export interface FfmpegStatus {
  installed: boolean;
  path: string | null;
  version: string | null;
  source: 'managed' | 'custom' | null;
  error?: string;
}

export interface InstallProgress {
  phase: 'download' | 'extract' | 'verify' | 'done' | 'error';
  received: number;
  total: number;
  message?: string;
}

export interface CacheInfo {
  dir: string;
  bytes: number;
}

export type MediaKind = 'video' | 'audio' | 'image';

export type AspectId = '16:9' | '9:16' | '1:1' | '4:5'; // legacy, replaced by presets

export type PresetId = 'tiktok' | 'shorts' | 'reels' | 'yt1080' | 'yt1440' | 'yt4k' | 'square' | 'portrait45';
export type FitMode = 'crop' | 'blur' | 'letterbox';
export type Corner = 'tl' | 'tr' | 'bl' | 'br';

export interface TextStyle {
  look: 'plain' | 'tiktok';  // tiktok = big bold caption with the current word highlighted
  font: string;
  size: number;              // percent of canvas height
  color: string;             // #RRGGBB
  highlight: string;         // active word colour (tiktok look)
  bold: boolean;
  outline: boolean;
  box: boolean;              // dark box behind the text
  x: number;                 // centre of the text, 0..1 of canvas width
  y: number;                 // centre of the text, 0..1 of canvas height
}

export interface CaptionWord { text: string; start: number; end: number }

export interface TextItem {
  id: string;
  kind: 'caption' | 'text';
  text: string;
  start: number;
  end: number;
  style: TextStyle;
  voiceClipId?: string;      // audio clip made from this caption by text to speech
  slide?: boolean;           // made by the Pictures tab
  hidden?: boolean;          // kept on the timeline but not drawn on the video
  words?: CaptionWord[];     // exact word timings in seconds from the start of this caption (auto captions)
}

export type TransitionType = string;   // an id from shared/transitions, or 'random'

/** A transition from the previous clip into this one. Only applies when the two clips touch. */
export interface ClipTransition { type: TransitionType; dur: number }

export interface ClipFx {
  brightness: number;   // -1..1, 0 = none
  contrast: number;     // 0..2, 1 = none
  saturation: number;   // 0..3, 1 = none
  warmth: number;       // -1 (cool) .. 1 (warm)
  sharpen: number;      // 0..1
  blur: number;         // 0..1
  vignette: number;     // 0..1
}

export interface Keyframe { t: number; s: number; x: number; y: number; r: number; ease?: 'linear' | 'smooth' }

export interface SlideshowItem { mediaId: string; seconds?: number; caption?: string }

export interface Slideshow {
  items: SlideshowItem[];
  sounds: string[];                       // media ids, played one after another
  lengthMode: 'sound' | 'custom';
  length: number;                         // seconds, when lengthMode is 'custom'
  motion: 'none' | 'zoom' | 'random';
  transition: string;                     // 'none', 'random' or a transition id
  transitionDur: number;
  fit: FitMode;
  soundVolume: number;                    // 0..2
}

export interface WatermarkImage {
  path: string;
  corner: Corner;
  scale: number;             // 1..10, where 1 = 5% of the video width
  opacity: number;           // 0..1
  margin: number;            // percent of the shorter canvas side
  whole: boolean;            // true = whole video
  start: number;
  end: number;
}

export interface WatermarkText {
  text: string;
  font: string;
  color: string;
  corner: Corner;
  scale: number;             // 1..10
  opacity: number;
  margin: number;
  whole: boolean;
  start: number;
  end: number;
}

export interface EmojiItem {
  id: string;
  emoji: string;             // id from shared/emojis
  start: number;
  end: number;
  x: number;                 // centre, 0..1 of canvas width
  y: number;                 // centre, 0..1 of canvas height
  size: number;              // percent of canvas width
}

/** An animated GIF laid over the video. The file is read from `path` (like the watermark image). */
export interface GifItem {
  id: string;
  path: string;
  name: string;
  w: number; h: number;      // pixels of the GIF itself
  dur: number;               // seconds for one pass of the GIF
  start: number;
  end: number;
  x: number;                 // centre, 0..1 of canvas width
  y: number;                 // centre, 0..1 of canvas height
  size: number;              // percent of canvas width
  play: 'loop' | 'once' | 'hold';   // repeat | play once then disappear | play once then freeze on the last frame
  speed: number;             // 0.25..3
  opacity: number;           // 0.1..1
  quality: 'original' | 'clean' | 'sharp';
}

export interface GifInfo { path: string; name: string; w: number; h: number; dur: number }

export interface Track {
  id: string;
  kind: 'video' | 'audio';
  name: string;
}

/** One piece of media placed on the timeline. start/duration are timeline seconds; in/out are source seconds. */
/** A box over burned-in text (or a logo) that Remove repairs. Position is a fraction of the original video frame. */
export interface CleanupRegion {
  id: string;
  x: number; y: number; w: number; h: number;   // 0..1 of the source frame
  method: 'fill' | 'blur' | 'bar';
  from?: number | null;                         // source-media seconds; null/undefined = from the start of the clip
  to?: number | null;                           // source-media seconds; null/undefined = to the end of the clip
  color?: string | null;                        // '#RRGGBB' caption colour: when set, only those letter pixels are repaired
  tolerance: number;                            // 0..100, how close a pixel must be to `color`
  grow: number;                                 // 0..8, widen the letter mask (outlines, glows)
  bar?: string;                                 // '#RRGGBB' bar colour (method 'bar')
}

export interface Clip {
  id: string;
  mediaId: string;
  trackId: string;
  start: number;
  in: number;
  out: number;
  speed: number;
  groupId?: string; // clips sharing a groupId were merged and move together
  volume?: number;    // 0..2, default 1
  loop?: boolean;     // audio: repeat until the end of the video
  crossfade?: boolean; // audio loop: blend each repeat into the next (default true)
  fadeOut?: boolean;  // audio: fade out over the last 2 seconds (default true)
  fx?: ClipFx;                  // video look
  motion?: Keyframe[];          // zoom / pan / rotate over the clip
  transition?: ClipTransition;  // from the previous clip into this one
  slide?: boolean;              // made by the Pictures tab; rebuilt when the slideshow is updated
  cleanup?: CleanupRegion[];    // Remove tab: caption / logo repair boxes, applied to the original frame
}

export interface Project {
  version: 1;
  name: string;
  fps: number;
  aspect?: AspectId;         // legacy field, converted to a preset on load
  preset: PresetId;
  fit: FitMode;
  cropX: number;             // 0..1, horizontal position when fit = crop
  tracks: Track[];
  clips: Clip[];
  texts: TextItem[];
  watermarkImage: WatermarkImage | null;
  watermarkText: WatermarkText | null;
  emojis: EmojiItem[];
  gifs?: GifItem[];
  slideshow?: Slideshow;     // settings of the Pictures tab
  hideCaptions?: boolean;    // captions are not drawn on the video, but the voice still reads them
  duck?: boolean;            // lower the music while the voice or original sound is speaking
}

export interface ExportOptions {
  presetId: PresetId;
  fps: 24 | 30 | 60;
  codec: 'h264' | 'hevc' | 'av1';
  normalize: boolean;        // loudness to -14 LUFS (YouTube / TikTok level)
}

export interface ExportProgress {
  phase: 'rendering' | 'done' | 'error' | 'cancelled';
  pct: number;               // 0..1
  etaSec: number | null;
  speed: number | null;      // x realtime
  encoder?: EncoderId;
  message?: string;
}

export interface ExportResult {
  ok: boolean;
  path?: string;
  encoder?: EncoderId;
  seconds?: number;
  warnings?: string[];
  error?: string;
}

export interface SoundFile {
  path: string;
  name: string;
  sizeBytes: number;
}

export interface TtsStatus { runtime: boolean; model: boolean; installed: boolean; quality: 'standard' | 'high' }
export interface TtsProgress { phase: 'download' | 'loading' | 'done' | 'error'; pct: number; message?: string }

export type TtsResult =
  | { ok: true; mediaId: string; durationSec: number }
  | { ok: false; error: string };

export interface LoadedProject {
  path: string;
  project: Project;
}

export interface AssetState {
  status: 'none' | 'queued' | 'working' | 'ready' | 'error';
  progress: number; // 0..1
  error?: string;
  version: number;  // changes whenever the file is rewritten (used to bust image caches)
}

export interface MediaItem {
  id: string;
  path: string;
  name: string;
  kind: MediaKind;
  sizeBytes: number;
  durationSec: number;
  width: number;   // display size, after rotation
  height: number;
  fps: number;
  vfr: boolean;
  videoCodec: string | null;
  pixFmt: string | null;
  bitDepth: number;
  hdr: boolean;
  rotation: number;
  hasAudio: boolean;
  audioCodec: string | null;
  audioChannels: number;
  sampleRate: number;
  addedAt: string;
  internal?: boolean; // generated by the app (voice-over audio): hidden from the media lists
  missing: boolean;
  needsProxy: boolean;
  proxyReasons: string[];
  thumb: AssetState;
  proxy: AssetState;
  waveform: AssetState;
}

export interface ImportResult {
  added: number;
  skipped: { name: string; reason: string }[];
}

export interface RecInfo {
  displays: DisplayInfo[];
  encoder: EncoderId | null;       // best H.264 encoder found, null when ffmpeg is missing
  hardwareEncoder: boolean;
  ddagrab: boolean;                // the fast screen reader exists in this ffmpeg
  ffmpeg: boolean;
  freeBytes: number;               // free space where recordings are saved
  dir: string;
}
export interface RecWindow { id: string; title: string; x: number; y: number; w: number; h: number }
export interface RecTestResult { ok: boolean; frames: number; dropped: number; fps: number; message: string }
export interface RecAudioCmd { cmd: 'start' | 'stop'; seg: number; audio: RecAudio; micId: string; systemGain: number; micGain: number }

export interface Api {
  recInfo(): Promise<RecInfo>;
  recWindows(): Promise<RecWindow[]>;
  recPickRegion(display: number): Promise<RecRegion | null>;
  recRegionDone(rect: { x: number; y: number; w: number; h: number } | null): Promise<void>;
  recStart(): Promise<RecState>;
  recPause(): Promise<RecState>;
  recStop(): Promise<RecState>;
  recState(): Promise<RecState>;
  recTest(): Promise<RecTestResult>;
  recKeys(keys: RecKeys): Promise<{ ok: boolean; failed: string[] }>;
  recOpenFolder(): Promise<void>;
  recChunk(seg: number, data: ArrayBuffer): Promise<void>;
  onRecState(cb: (s: RecState) => void): () => void;
  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  pickFolder(title: string, defaultPath?: string): Promise<string | null>;
  pickFile(title: string, filterName: string, extensions: string[]): Promise<string | null>;
  cachedScan(): Promise<SystemScan | null>;
  scanSystem(): Promise<SystemScan>;
  ffmpegStatus(): Promise<FfmpegStatus>;
  installFfmpeg(): Promise<FfmpegStatus>;
  onFfmpegProgress(cb: (p: InstallProgress) => void): () => void;
  cacheInfo(): Promise<CacheInfo>;
  clearCache(): Promise<CacheInfo>;
  openPath(p: string): Promise<void>;
  showInFolder(p: string): Promise<void>;
  pathForFile(file: File): string;

  projectLoadLast(): Promise<LoadedProject | null>;
  projectOpen(): Promise<LoadedProject | null>;
  projectSave(project: Project, path: string | null): Promise<string>;

  soundsList(): Promise<SoundFile[]>;
  mediaImportOne(path: string): Promise<MediaItem | null>;
  pickWatermarkImage(): Promise<{ path: string; url: string } | null>;
  imageUrl(path: string): Promise<string | null>;
  ttsStatus(): Promise<TtsStatus>;
  ttsInstall(): Promise<TtsStatus>;
  onTtsProgress(cb: (p: TtsProgress) => void): () => void;
  ttsSpeak(text: string): Promise<TtsResult>;
  whisperStatus(): Promise<WhisperStatus>;
  whisperInstall(): Promise<WhisperStatus>;
  whisperTranscribe(project: Project): Promise<WhisperResult>;
  whisperCancel(): Promise<void>;
  onWhisperProgress(cb: (p: WhisperProgress) => void): () => void;
  exportChoosePath(defaultName: string): Promise<string | null>;
  exportStart(project: Project, opts: ExportOptions, outPath: string): Promise<ExportResult>;
  exportCancel(): Promise<void>;
  onExportProgress(cb: (p: ExportProgress) => void): () => void;

  mediaList(): Promise<MediaItem[]>;
  mediaPickAndImport(): Promise<ImportResult>;
  mediaPickKind(kind: 'image' | 'audio'): Promise<MediaItem[]>;
  mediaImport(paths: string[]): Promise<ImportResult>;
  mediaRemove(id: string): Promise<void>;
  mediaRelink(id: string, newPath: string): Promise<ImportResult>;
  mediaMakeProxy(id: string): Promise<void>;
  mediaWaveform(id: string): Promise<number[] | null>;
  gifPick(): Promise<GifInfo[]>;
  cleanupFrame(id: string, sec: number, regions: CleanupRegion[]): Promise<string | null>;
  onMediaChanged(cb: (item: MediaItem) => void): () => void;
  onMediaRemoved(cb: (id: string) => void): () => void;
}

// ---------- automatic captions (whisper.cpp) ----------
export interface WhisperStatus { installed: boolean; engine: boolean; model: boolean; modelName: string; dir: string }
export interface WhisperProgress { phase: 'download' | 'extract' | 'transcribe' | 'done' | 'error'; pct: number; message?: string }
export interface SpokenCaption { text: string; start: number; end: number; words: CaptionWord[] }
export interface WhisperResult { ok: boolean; captions?: SpokenCaption[]; error?: string }
