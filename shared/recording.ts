// Screen recording: settings, size estimates, recommendations, file names and the ffmpeg command lines.
// Everything here is plain functions so it can be tested without Windows or a graphics card.
import type { EncoderId } from './types';

export type RecMode = 'screen' | 'window' | 'region';
export type RecAudio = 'none' | 'system' | 'mic' | 'both';
export type RecLevel = 'standard' | 'high' | 'veryhigh';
export type RecCodec = 'h264' | 'h265';
export type RecBright = 'off' | 'low' | 'medium' | 'high';

export interface RecKeys { start: string; pause: string; stop: string }

export interface RecRegion { display: number; x: number; y: number; w: number; h: number }   // physical pixels inside that display

export interface RecordingSettings {
  dir: string;               // where recordings are saved
  mode: RecMode;
  display: number;           // Electron display id used by 'screen' (and as the home of a region)
  windowTitle: string;       // last picked window, shown in the page
  region: RecRegion | null;  // last drawn region
  fps: number;
  height: number;            // target height: 720 | 1080 | 1440 | 2160
  level: RecLevel;
  audio: RecAudio;
  micId: string;             // '' = the default microphone
  systemGain: number;        // 0..1.5
  micGain: number;           // 0..1.5
  cursor: boolean;
  countdown: number;         // seconds, 0..5
  minimize: boolean;         // minimise the editor while recording
  addToMedia: boolean;       // also put the finished file in the Media list
  codec: RecCodec;           // H.264 plays everywhere; H.265 is sharper at the same size (graphics-card encoders only)
  brightness: RecBright;     // lifts dark recordings (gamma boost on the picture)
  syncMs: number;            // nudge the sound later (+) or earlier (-) against the picture
  outputShift: number;       // fixes "wrong monitor" on multi-monitor setups
  keys: RecKeys;
}

export const REC_FPS = [30, 60, 144, 240, 360];
export const REC_NATIVE = 0;   // height setting meaning "the screen's own size, no scaling"
export const REC_HEIGHTS = [720, 1080, 1440, 2160];
export const REC_LEVELS: { v: RecLevel; label: string; hint: string }[] = [
  { v: 'standard', label: 'Standard', hint: 'Smallest files. Fine for most clips.' },
  { v: 'high', label: 'High', hint: 'Good balance of sharpness and size.' },
  { v: 'veryhigh', label: 'Very high', hint: 'Sharpest, and the largest files.' },
];
export const DEFAULT_KEYS: RecKeys = { start: 'Control+Shift+R', pause: 'Control+Shift+P', stop: 'Control+Shift+S' };

export function defaultRecording(dir: string): RecordingSettings {
  return {
    dir, mode: 'screen', display: 0, windowTitle: '', region: null, fps: 60, height: 1080, level: 'high',
    audio: 'system', micId: '', systemGain: 1, micGain: 1, cursor: true, countdown: 3, minimize: true,
    addToMedia: false, codec: 'h264', brightness: 'low', syncMs: 0, outputShift: 0, keys: { ...DEFAULT_KEYS },
  };
}

const num = (v: unknown, d: number, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Fixes up whatever was saved so a hand-edited or older settings file can never break the recorder. */
export function sanitizeRecording(raw: unknown, dir: string): RecordingSettings {
  const d = defaultRecording(dir);
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<RecordingSettings>;
  const k = (r.keys ?? {}) as Partial<RecKeys>;
  const reg = r.region && typeof r.region === 'object' ? r.region : null;
  return {
    dir: typeof r.dir === 'string' && r.dir.trim() ? r.dir : d.dir,
    mode: (['screen', 'window', 'region'] as const).includes(r.mode as RecMode) ? (r.mode as RecMode) : d.mode,
    display: num(r.display, d.display, 0, 1e9),
    windowTitle: typeof r.windowTitle === 'string' ? r.windowTitle : '',
    region: reg && [reg.display, reg.x, reg.y, reg.w, reg.h].every(n => typeof n === 'number' && Number.isFinite(n)) && reg.w >= 16 && reg.h >= 16 ? { display: reg.display, x: reg.x, y: reg.y, w: reg.w, h: reg.h } : null,
    fps: REC_FPS.includes(r.fps as number) ? (r.fps as number) : d.fps,
    height: r.height === REC_NATIVE || REC_HEIGHTS.includes(r.height as number) ? (r.height as number) : d.height,
    level: (['standard', 'high', 'veryhigh'] as const).includes(r.level as RecLevel) ? (r.level as RecLevel) : d.level,
    codec: r.codec === 'h265' ? 'h265' : 'h264',
    brightness: (['off', 'low', 'medium', 'high'] as const).includes(r.brightness as RecBright) ? (r.brightness as RecBright) : d.brightness,
    audio: (['none', 'system', 'mic', 'both'] as const).includes(r.audio as RecAudio) ? (r.audio as RecAudio) : d.audio,
    micId: typeof r.micId === 'string' ? r.micId : '',
    systemGain: num(r.systemGain, 1, 0, 1.5),
    micGain: num(r.micGain, 1, 0, 1.5),
    cursor: typeof r.cursor === 'boolean' ? r.cursor : d.cursor,
    countdown: Math.round(num(r.countdown, d.countdown, 0, 5)),
    minimize: typeof r.minimize === 'boolean' ? r.minimize : d.minimize,
    addToMedia: typeof r.addToMedia === 'boolean' ? r.addToMedia : d.addToMedia,
    syncMs: Math.round(num(r.syncMs, 0, -500, 500)),
    outputShift: Math.round(num(r.outputShift, 0, 0, 16)),
    keys: {
      start: typeof k.start === 'string' && k.start ? k.start : DEFAULT_KEYS.start,
      pause: typeof k.pause === 'string' && k.pause ? k.pause : DEFAULT_KEYS.pause,
      stop: typeof k.stop === 'string' && k.stop ? k.stop : DEFAULT_KEYS.stop,
    },
  };
}

// ---------- displays ----------

export interface DisplayInfo {
  id: number;
  label: string;
  x: number; y: number;       // top-left on the desktop, physical pixels
  w: number; h: number;       // physical pixels
  hz: number;
  scale: number;
  primary: boolean;
  hdr?: boolean;              // Windows HDR looks to be on for this screen (recordings come out dark)
}

/** Heights the screen can really give (no point recording 4K from a 1080p screen). The smallest is always allowed. */
export function allowedHeights(nativeH: number): number[] {
  const ok = REC_HEIGHTS.filter(h => h <= nativeH + 8);
  return ok.length ? ok : [REC_HEIGHTS[0]];
}

/** Frame rates the screen can really give: no more than it refreshes. */
export function allowedFps(hz: number): number[] {
  const ok = REC_FPS.filter(f => f <= Math.round(hz) + 1);
  return ok.length ? ok : [REC_FPS[0]];
}

// ---------- size ----------

const BPP: Record<RecLevel, number> = { standard: 0.06, high: 0.10, veryhigh: 0.16 };   // bits per pixel, H.264 on game footage

export const HEVC_FACTOR = 0.7;   // H.265 looks the same as H.264 at about 70% of the bitrate
export function bitrateMbps(w: number, h: number, fps: number, level: RecLevel, hevc = false): number {
  const raw = (w * h * fps * BPP[level] * (hevc ? HEVC_FACTOR : 1)) / 1e6;
  return Math.round(Math.min(200, Math.max(4, raw)) * 10) / 10;
}

export const mbPerMinute = (mbps: number): number => Math.round((mbps * 60) / 8);

export interface SizeEstimate { mbps: number; mbPerMin: number; gbPer10Min: number }
export function estimateSize(w: number, h: number, fps: number, level: RecLevel, hevc = false): SizeEstimate {
  const mbps = bitrateMbps(w, h, fps, level, hevc);
  const mbPerMin = mbPerMinute(mbps);
  return { mbps, mbPerMin, gbPer10Min: Math.round((mbPerMin * 10) / 100) / 10 };
}

export function sizeText(e: SizeEstimate): string {
  const per = e.mbPerMin >= 1000 ? `${(e.mbPerMin / 1000).toFixed(1)} GB` : `${e.mbPerMin} MB`;
  return `About ${per} a minute, so roughly ${e.gbPer10Min.toFixed(1)} GB for 10 minutes.`;
}

/** Minutes of recording that fit in the free space (with a small safety margin). */
export function minutesLeft(freeBytes: number, e: SizeEstimate): number {
  if (!(freeBytes > 0) || e.mbPerMin <= 0) return 0;
  return Math.floor((freeBytes * 0.95) / (e.mbPerMin * 1e6));
}

// ---------- picture size ----------

const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

/** Output picture size: scale down to the chosen height, never up, keep the shape. */
export function outputSize(srcW: number, srcH: number, targetH: number): { w: number; h: number } {
  if (targetH === REC_NATIVE) return { w: even(srcW), h: even(srcH) };
  const s = srcH > targetH ? targetH / srcH : 1;
  return { w: even(srcW * s), h: even(srcH * s) };
}

export function resolutionLabel(h: number): string {
  if (h >= 2100 && h <= 2200) return '4k';
  return `${h}p`;
}

// ---------- recommendation ----------

export interface RecRecommendation { height: number; fps: number; level: RecLevel; why: string }

export function recommendRec(nativeH: number, hz: number, encoder: EncoderId | null): RecRecommendation {
  const hardware = !!encoder && encoder !== 'libx264' && encoder !== 'libx265';
  const heights = allowedHeights(nativeH);
  const fpsOk = allowedFps(hz);
  if (!hardware) {
    const height = heights.filter(h => h <= 1080).pop() ?? heights[0];
    const fps = fpsOk.includes(30) ? 30 : fpsOk[0];
    return { height, fps, level: 'standard', why: 'No graphics-card video encoder was found, so recording would use the processor and slow a game down. Keep it light: 1080p at 30 fps.' };
  }
  const height = heights.filter(h => h <= 1440).pop() ?? heights[0];
  const fps = fpsOk.includes(60) ? 60 : fpsOk[fpsOk.length - 1];
  const high = fpsOk.length > 2
    ? ' Your screen can do more, but 60 fps is smooth, keeps files small and costs your game the least. Pick 144 or 240 only for slow motion.'
    : '';
  return { height, fps, level: 'high', why: `Your graphics card can encode video, so recording barely affects a game.${high}` };
}

// ---------- names ----------

const pad = (n: number): string => String(n).padStart(2, '0');

export function dateText(d: Date): string {
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}

/** Time of day as 14h05, so recordings from the same day sort and read in the order they were made. */
export const timeText = (d: Date): string => `${pad(d.getHours())}h${pad(d.getMinutes())}`;

export function recordingName(n: number, d: Date, height: number, fps: number): string {
  return `Recording${n}_${dateText(d)}_${timeText(d)}_${resolutionLabel(height)}_${fps}fps.mp4`;
}

/** The next free number: one more than the highest "RecordingN_" already in the folder. */
export function nextRecordingNumber(names: string[]): number {
  let max = 0;
  for (const n of names) {
    const m = /^Recording(\d+)_/i.exec(n);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max + 1;
}

// ---------- ffmpeg ----------

export const REC_BRIGHT: { v: RecBright; label: string; gamma: number; hint: string }[] = [
  { v: 'off', label: 'Off', gamma: 1, hint: 'Exactly what the screen sends.' },
  { v: 'low', label: 'Low', gamma: 1.25, hint: 'A small lift. Good first try.' },
  { v: 'medium', label: 'Medium', gamma: 1.6, hint: 'For recordings that look clearly darker than the screen.' },
  { v: 'high', label: 'High', gamma: 2.2, hint: 'For very dark recordings. Bright areas may look washed out.' },
];
export const brightGamma = (b: RecBright | undefined): number => REC_BRIGHT.find(x => x.v === b)?.gamma ?? 1;

/** Brightens the picture with a curve that keeps black as black and white as white (video range 16-235). Empty when off. */
export function brightFilter(gamma: number): string {
  if (!(gamma > 1.001)) return '';
  const g = Math.round(gamma * 1000) / 1000;
  return `lutyuv=y='clip(16+219*pow(max(val-16\\,0)/219\\,${f(1 / g)})\\,16\\,235)'`;
}

/** The last "time=00:00:12.34" in ffmpeg's text output, in seconds (or 0). Fragmented files carry no length, so we read it by copying to nowhere. */
export function lastTimeSec(text: string): number {
  const all = [...text.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  const m = all[all.length - 1];
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

/** How much earlier the sound started than the picture (seconds). Both end together when stopped, so the difference in length is the head start. */
export function soundLead(videoSec: number, audioSec: number): number {
  if (!(videoSec > 0) || !(audioSec > 0)) return 0;
  const d = audioSec - videoSec;
  return Math.abs(d) > 10 ? 0 : Math.round(d * 1000) / 1000;
}

const f = (n: number): string => (Math.round(n * 1000) / 1000).toString();

/**
 * hwFrames: the picture is still on the graphics card (d3d11), so no pixel format may be forced.
 * final: a second, careful pass (used when brightening afterwards), so it can take its time and use a slower, sharper mode.
 */
export function recEncoderArgs(enc: EncoderId, mbps: number, fps: number, hwFrames = false, o: { hevc?: boolean; final?: boolean; safe?: boolean } = {}): string[] {
  const b = `${f(mbps)}M`, mr = `${f(mbps * 1.5)}M`, buf = `${f(mbps * 2)}M`, g = String(Math.max(2, Math.round(fps * 2)));
  const px = hwFrames ? [] : ['-pix_fmt', 'yuv420p'];
  const fast = fps > 120 && !o.final && !o.safe;   // very high frame rates: a lighter encoder mode so the card keeps up while a game is running
  const aq = o.final ? ['-spatial_aq', '1'] : [];   // only in the careful second pass: a driver that dislikes it must never stop a live recording
  const hw = enc === 'h264_nvenc' || enc === 'h264_amf';
  if (o.hevc && hw) {
    if (enc === 'h264_nvenc') return ['-c:v', 'hevc_nvenc', '-preset', o.final ? 'p5' : fast ? 'p2' : 'p4', ...(fast ? ['-bf', '0'] : []), ...aq, '-rc', 'vbr', '-b:v', b, '-maxrate', mr, '-bufsize', buf, '-g', g, '-profile:v', 'main', '-tag:v', 'hvc1', ...px];
    return ['-c:v', 'hevc_amf', '-quality', o.final ? 'quality' : fast ? 'speed' : 'balanced', '-rc', 'vbr_peak', '-b:v', b, '-maxrate', mr, '-bufsize', buf, '-g', g, '-profile:v', 'main', '-tag:v', 'hvc1', ...px];
  }
  switch (enc) {
    case 'h264_nvenc': return ['-c:v', 'h264_nvenc', '-preset', o.final ? 'p5' : fast ? 'p2' : 'p4', ...(fast ? ['-bf', '0'] : []), ...aq, '-rc', 'vbr', '-b:v', b, '-maxrate', mr, '-bufsize', buf, '-g', g, '-profile:v', 'high', ...px];
    case 'h264_amf': return ['-c:v', 'h264_amf', '-quality', o.final ? 'quality' : fast ? 'speed' : 'balanced', '-rc', 'vbr_peak', '-b:v', b, '-maxrate', mr, '-bufsize', buf, '-g', g, '-profile:v', 'high', ...px];
    default: return ['-c:v', 'libx264', '-preset', o.final ? 'medium' : 'veryfast', '-b:v', b, '-maxrate', mr, '-bufsize', buf, '-g', g, '-profile:v', 'high', '-pix_fmt', 'yuv420p'];
  }
}

export interface CaptureRect { x: number; y: number; w: number; h: number }

export interface CaptureJob {
  backend: 'ddagrab' | 'gdigrab';
  outputIdx: number;            // DXGI output (ddagrab)
  display: { x: number; y: number; w: number; h: number };   // the monitor, physical pixels on the desktop
  rect: CaptureRect | null;     // area inside that monitor, or null for the whole monitor
  fps: number;
  cursor: boolean;
  outW: number; outH: number;
  mbps: number;
  encoder: EncoderId;
  out: string;
  fmt8?: boolean;               // ask Windows for ordinary 8-bit colour (otherwise it may hand over linear 16-bit, which turns dark)
  hevc?: boolean;               // H.265 instead of H.264 (graphics-card encoders)
  raw?: boolean;                // graphics-card frames go straight to the encoder, no resize or conversion step
  safe?: boolean;               // plainest encoder settings (used when the first start-up failed)
  bright?: number;              // gamma boost (1 = none); applied here on the normal path, afterwards on the graphics-card path
  gpu?: boolean;                // resize and convert on the graphics card (ddagrab + scale_d3d11 + hardware encoder)
}

/** Just the part that reads the screen. Tests swap this for a test picture and keep the rest. */
export function captureInput(j: CaptureJob): { input: string[]; filter: string } {
  // Always convert with an explicit matrix and range, then tag the file the same way, so players show the colours as they were on screen.
  const bf = brightFilter(j.bright ?? 1) ? ',' + brightFilter(j.bright ?? 1) : '';
  const scale = (_srcW: number, _srcH: number): string => `,scale=${j.outW}:${j.outH}:flags=bilinear:out_color_matrix=bt709:out_range=tv`;
  if (j.backend === 'gdigrab') {
    const r = j.rect ?? { x: 0, y: 0, w: j.display.w, h: j.display.h };
    return {
      input: ['-f', 'gdigrab', '-framerate', String(j.fps), '-draw_mouse', j.cursor ? '1' : '0', '-offset_x', String(j.display.x + r.x), '-offset_y', String(j.display.y + r.y), '-video_size', `${r.w}x${r.h}`, '-i', 'desktop'],
      filter: `format=bgra${scale(r.w, r.h)},format=yuv420p${bf}`,
    };
  }
  const gpuPath = !!j.gpu && j.backend === 'ddagrab';
  const same = j.outW === (j.rect?.w ?? j.display.w) && j.outH === (j.rect?.h ?? j.display.h);
  const crop = j.rect ? `:video_size=${j.rect.w}x${j.rect.h}:offset_x=${j.rect.x}:offset_y=${j.rect.y}` : '';
  const sw = j.rect?.w ?? j.display.w, sh = j.rect?.h ?? j.display.h;
  return {
    input: ['-f', 'lavfi', '-i', `ddagrab=output_idx=${j.outputIdx}:framerate=${j.fps}:draw_mouse=${j.cursor ? 1 : 0}${j.fmt8 ? ':output_fmt=8bit' : ''}${crop}`],
    filter: gpuPath ? (j.raw ? '' : same ? 'scale_d3d11=format=nv12' : `scale_d3d11=width=${j.outW}:height=${j.outH}:format=nv12`) : `hwdownload,format=bgra${scale(sw, sh)},format=yuv420p${bf}`,
  };
}

/** One piece of a recording: picture only. Sound is recorded by the app and joined afterwards. */
export function captureArgs(j: CaptureJob, override?: { input: string[]; filter: string }): string[] {
  const c = override ?? captureInput(j);
  return [
    '-hide_banner', '-y', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1',
    ...c.input,
    ...(c.filter ? ['-vf', c.filter] : []),
    ...recEncoderArgs(j.encoder, j.mbps, j.fps, !!j.gpu && j.backend === 'ddagrab' && !override, { hevc: j.hevc, safe: j.safe }),
    '-r', String(j.fps), '-fps_mode', 'cfr',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-an', '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    j.out,
  ];
}

export interface MuxOpts {
  lead?: number;      // seconds the sound started before the picture (negative: after)
  gamma?: number;     // brighten the picture now (re-encodes it); used when the picture was captured on the graphics card
  encoder?: EncoderId; mbps?: number; fps?: number; hevc?: boolean;
}

/** Joins one piece of picture with its sound (if any), lining the sound up with the picture. */
export function muxArgs(video: string, audio: string | null, out: string, syncMs = 0, o: MuxOpts = {}): string[] {
  const bf = brightFilter(o.gamma ?? 1);
  const v = bf ? ['-vf', bf, ...recEncoderArgs(o.encoder ?? 'libx264', o.mbps ?? 20, o.fps ?? 60, false, { hevc: o.hevc, final: true }), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'] : ['-c:v', 'copy'];
  if (!audio) return ['-hide_banner', '-y', '-loglevel', 'error', '-i', video, '-map', '0:v:0', ...v, '-movflags', '+faststart', out];
  const net = syncMs / 1000 - (o.lead ?? 0);           // + : sound later, - : sound earlier
  // Late sound gets real silence in front (a start-time note in the file is ignored by some players); early sound is cut.
  const trim = net < -0.001 ? ['-ss', f(-net)] : [];
  const pad = net > 0.001 ? ['-af', `adelay=${Math.round(net * 1000)}:all=1`] : [];
  return ['-hide_banner', '-y', '-loglevel', 'error', '-i', video, ...trim, '-i', audio, ...pad, '-map', '0:v:0', '-map', '1:a:0', ...v, '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out];
}

/** Joins the pieces (made by pausing) into the final file without re-encoding. */
export function concatArgs(listFile: string, out: string): string[] {
  return ['-hide_banner', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', out];
}

/** Text for ffmpeg's concat list. Paths may contain apostrophes, which that format escapes as '\''. */
export function concatList(files: string[]): string {
  return files.map(p => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n';
}

// ---------- shortcuts ----------

const MODS = ['Control', 'Alt', 'Shift', 'Super'];

/** Turns a key press into an Electron accelerator like "Control+Shift+R", or null if it is only a modifier. */
export function acceleratorFrom(e: { key: string; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): string | null {
  let key = '';
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.code)) key = e.code;
  else if (/^Numpad[0-9]$/.test(e.code)) key = 'num' + e.code.slice(6);
  else if (/^Numpad(Add|Subtract|Multiply|Divide|Decimal)$/.test(e.code)) key = 'num' + e.code.slice(6).toLowerCase();
  else {
    const map: Record<string, string> = { Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Pause: 'Pause', ScrollLock: 'Scrolllock', PrintScreen: 'PrintScreen', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Backquote: '`', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Backslash: '\\' };
    key = map[e.code] ?? '';
  }
  // Punctuation sits on different keys on different layouts (UK/Irish vs US), so use the character the key really types.
  if (/^(Minus|Equal|Comma|Period|Slash|Backquote|BracketLeft|BracketRight|Semicolon|Quote|Backslash|IntlBackslash|IntlRo)$/.test(e.code) && !e.shiftKey && e.key.length === 1) key = e.key;
  if (!key) return null;
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('Control');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  return [...mods, key].join('+');
}

/** Short, friendly text for a key combination. */
export const acceleratorText = (a: string): string => a.replace(/Control/g, 'Ctrl').replace(/Super/g, 'Win').replace(/\+/g, ' + ');

export const isFunctionKey = (a: string): boolean => /^F([1-9]|1[0-9]|2[0-4])$/.test(a);
/** Any key is fine, alone or with Ctrl, Alt, Shift or Win. Only a bare modifier is refused. */
export const validAccelerator = (a: string): boolean => {
  const key = a.split('+').pop() ?? '';
  return !!key && !MODS.includes(key);
};
/** A key pressed on its own that you also type with (letters, digits, space...). Function keys, Pause and so on are safe. */
export const isTypingKey = (a: string): boolean => !a.includes('+') && !isFunctionKey(a) && !/^(Pause|Scrolllock|PrintScreen|Insert|Home|End|PageUp|PageDown|num.+)$/i.test(a);

// ---------- DXGI output order ----------

/** Best guess for which DXGI output a screen is: the main screen first, then left to right. */
export function guessOutputIndex(displays: DisplayInfo[], id: number, shift = 0): number {
  const order = [...displays].sort((a, b) => (a.primary === b.primary ? (a.x - b.x) || (a.y - b.y) : a.primary ? -1 : 1));
  const i = Math.max(0, order.findIndex(d => d.id === id));
  return (i + shift) % Math.max(1, order.length);
}

// ---------- the engine's state, as the page and the small on-screen windows see it ----------

export type RecPhase = 'idle' | 'countdown' | 'recording' | 'paused' | 'finishing';
export interface RecState {
  phase: RecPhase;
  countdown: number;          // seconds left while counting down
  elapsedMs: number;          // recorded time, not counting pauses
  display: number;            // Electron display id the small windows sit on
  droppedFrames: number;
  message: string | null;     // last problem or note
  lastFile: string | null;    // the file that was just saved
  warning: string | null;     // e.g. "the computer is struggling"
  info: string;               // what is being recorded, e.g. "1080p · 60 fps"
}
export const IDLE_STATE: RecState = { phase: 'idle', countdown: 0, elapsedMs: 0, display: 0, droppedFrames: 0, message: null, lastFile: null, warning: null, info: '' };

export const timerText = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
};

// ---------- reading the keyboard directly (backup for Windows hotkey registration) ----------

const VK_NAMED: Record<string, number> = {
  Space: 0x20, Enter: 0x0D, Tab: 0x09, Backspace: 0x08, Delete: 0x2E, Insert: 0x2D, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22,
  Up: 0x26, Down: 0x28, Left: 0x25, Right: 0x27, Pause: 0x13, Scrolllock: 0x91, PrintScreen: 0x2C,
  numadd: 0x6B, numsub: 0x6D, nummult: 0x6A, numdiv: 0x6F, numdec: 0x6E,
  '-': 0xBD, '=': 0xBB, ',': 0xBC, '.': 0xBE, '/': 0xBF, '`': 0xC0, '[': 0xDB, '\\': 0xDC, ']': 0xDD, ';': 0xBA, "'": 0xDE, '#': 0xDE,
};

/** Windows key code and required modifiers (1 Ctrl, 2 Alt, 4 Shift, 8 Win) for an accelerator, or null if unknown. */
export function vkFor(accel: string): { vk: number; vks: number[]; mods: number } | null {
  const parts = accel.split('+');
  const key = parts.pop() ?? '';
  let mods = 0;
  for (const m of parts) {
    if (m === 'Control' || m === 'Ctrl') mods |= 1; else if (m === 'Alt') mods |= 2; else if (m === 'Shift') mods |= 4; else if (m === 'Super') mods |= 8; else return null;
  }
  let vk: number | undefined;
  if (/^[A-Za-z]$/.test(key)) vk = key.toUpperCase().charCodeAt(0);
  else if (/^[0-9]$/.test(key)) vk = key.charCodeAt(0);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) vk = 0x70 + Number(key.slice(1)) - 1;
  else if (/^num[0-9]$/.test(key)) vk = 0x60 + Number(key.slice(3));
  else vk = VK_NAMED[key];
  if (vk === undefined) return null;
  // '\\' is two different keys on US and UK layouts; '#' is the key above Enter on UK layouts.
  const vks = key === '\\' ? [0xDC, 0xE2] : [vk];
  return { vk, vks, mods };
}
