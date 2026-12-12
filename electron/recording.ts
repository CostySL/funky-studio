// Screen recording engine (main process).
// Picture: ffmpeg reads the screen (ddagrab) and encodes with the graphics card, writing small fragmented MP4 pieces.
// Sound: the editor window records it (system sound and/or microphone) and sends it here in pieces.
// Pause = finish a piece, resume = start a new one. Stop = join the pieces without re-encoding.
import { BrowserWindow, desktopCapturer, globalShortcut, ipcMain, screen, session, shell } from 'electron';
import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import {
  IDLE_STATE, RecKeys, RecRegion, RecState, RecordingSettings, allowedFps, allowedHeights, bitrateMbps, captureArgs, concatArgs, concatList,
  REC_NATIVE, brightGamma, guessOutputIndex, lastTimeSec, muxArgs, soundLead, vkFor, nextRecordingNumber, outputSize, recordingName, resolutionLabel, validAccelerator,
} from '../shared/recording';
import type { DisplayInfo } from '../shared/recording';
import type { EncoderId, RecInfo, RecTestResult, RecWindow, SystemScan } from '../shared/types';
import { resolveFfmpeg } from './ffmpeg';
import { run, powershell } from './run';
import { getSettings, userFile } from './settings';
import { importOne } from './media';

let state: RecState = { ...IDLE_STATE };
let getMain: () => BrowserWindow | null = () => null;
let overlays: BrowserWindow[] = [];
let regionWin: BrowserWindow | null = null;
let regionResolve: ((r: { x: number; y: number; w: number; h: number } | null) => void) | null = null;
let filtersKnown: string | null = null;

interface Session {
  s: RecordingSettings;
  ffmpeg: string;
  encoder: EncoderId;
  backend: 'ddagrab' | 'gdigrab';
  gpu: boolean;
  fmt8: boolean;
  hevc: boolean;
  safe: boolean;
  raw: boolean;
  srcW: number; srcH: number; reqW: number; reqH: number;   // the screen area, and the size first asked for
  display: DisplayInfo;
  rect: { x: number; y: number; w: number; h: number } | null;
  outW: number; outH: number; fps: number; mbps: number;
  tmp: string;
  out: string;
  pieces: string[];              // finished pieces (picture + sound)
  seg: number;
  proc: ChildProcess | null;
  procDone: Promise<number> | null;
  segStart: number;              // Date.now() when the current piece's first frame arrived
  doneMs: number;                // time of finished pieces
  audioOn: boolean;
  audioFile: string | null;
  audioStream: fs.WriteStream | null;
  timer: NodeJS.Timeout | null;
  tail: string;
  stopping: boolean;
}
let cur: Session | null = null;

// ---------- state ----------

function broadcast(): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('rec:state', state);
}
function setState(p: Partial<RecState>): void { state = { ...state, ...p }; broadcast(); }
export const recState = (): RecState => state;
const phase = (): RecState['phase'] => state.phase;   // read fresh: state changes while we wait

// ---------- screens ----------

/** Windows can report a screen one pixel too big (2561 instead of 2560); pixel sizes are made even. */
const evenPx = (n: number): number => Math.max(2, Math.floor(n / 2) * 2);

export function listDisplays(): DisplayInfo[] {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => {
    const phys = process.platform === 'win32' ? screen.dipToScreenRect(null, d.bounds) : { x: d.bounds.x * d.scaleFactor, y: d.bounds.y * d.scaleFactor, width: d.bounds.width * d.scaleFactor, height: d.bounds.height * d.scaleFactor };
    return {
      id: d.id, label: `Screen ${i + 1}${d.id === primary ? ' (main)' : ''}`,
      x: phys.x, y: phys.y, w: evenPx(phys.width), h: evenPx(phys.height),
      hz: d.displayFrequency || 60, scale: d.scaleFactor, primary: d.id === primary,
      hdr: /hdr|pq|2084|scrgb|linear|bt2020|rec2020/i.test(String((d as unknown as { colorSpace?: string }).colorSpace ?? '')),
    };
  });
}

function scanProbes(): SystemScan['probes'] {
  try { return (JSON.parse(fs.readFileSync(userFile('system-scan.json'), 'utf8')) as SystemScan).probes; } catch { return null; }
}

function pickEncoder(): EncoderId | null {
  if (!resolveFfmpeg(getSettings())) return null;
  const ov = getSettings().encoderOverride;
  const probes = scanProbes() ?? [];
  const has = (id: EncoderId) => probes.some(p => p.id === id && p.available);
  if (ov === 'h264_nvenc' || ov === 'h264_amf' || ov === 'libx264') return ov;
  if (has('h264_nvenc')) return 'h264_nvenc';
  if (has('h264_amf')) return 'h264_amf';
  return 'libx264';
}

async function hasFilter(ffmpeg: string, name: string): Promise<boolean> {
  if (filtersKnown === null) filtersKnown = (await run(ffmpeg, ['-hide_banner', '-filters'], 15_000)).stdout;
  return new RegExp(`\\b${name}\\b`).test(filtersKnown);
}
let fmtKnown: boolean | null = null;
/** Newer ffmpeg lets us ask for plain 8-bit colour, which keeps recordings the same brightness as the screen. */
async function hasOutputFmt(ffmpeg: string): Promise<boolean> {
  if (fmtKnown === null) fmtKnown = /output_fmt/.test((await run(ffmpeg, ['-hide_banner', '-h', 'filter=ddagrab'], 15_000)).stdout);
  return fmtKnown;
}
let encodersKnown: string | null = null;
async function hasEncoderName(ffmpeg: string, name: string): Promise<boolean> {
  if (encodersKnown === null) encodersKnown = (await run(ffmpeg, ['-hide_banner', '-encoders'], 15_000)).stdout;
  return new RegExp(`\\b${name}\\b`).test(encodersKnown);
}
const hasDdagrab = (ffmpeg: string): Promise<boolean> => hasFilter(ffmpeg, 'ddagrab');
/** Resizing on the graphics card is what makes 144 and 240 fps possible; older ffmpeg builds lack it. */
const hasGpuScale = (ffmpeg: string): Promise<boolean> => hasFilter(ffmpeg, 'scale_d3d11');

function freeBytes(dir: string): number {
  try { fs.mkdirSync(dir, { recursive: true }); const st = fs.statfsSync(dir); return Number(st.bavail) * Number(st.bsize); } catch { return 0; }
}

export async function recInfo(): Promise<RecInfo> {
  const s = getSettings().recording;
  const f = resolveFfmpeg(getSettings());
  const enc = pickEncoder();
  return {
    displays: listDisplays(), encoder: enc, hardwareEncoder: !!enc && enc !== 'libx264', ddagrab: f ? await hasDdagrab(f.ffmpeg) : false,
    ffmpeg: !!f, freeBytes: freeBytes(s.dir), dir: s.dir,
  };
}

// ---------- windows ----------

const WIN_SCRIPT = `
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int s);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  public static string List() {
    SetProcessDPIAware();
    var o = new List<string>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int len = GetWindowTextLength(h); if (len == 0) return true;
      int cl; DwmGetWindowAttribute(h, 14, out cl, 4); if (cl != 0) return true;
      RECT r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return true;
      int w = r.R - r.L, hh = r.B - r.T; if (w < 120 || hh < 80) return true;
      var sb = new StringBuilder(len + 1); GetWindowText(h, sb, sb.Capacity);
      var t = sb.ToString().Replace("\\\\", "\\\\\\\\").Replace("\\"", "\\\\\\"");
      o.Add("{\\"id\\":\\"" + h.ToInt64() + "\\",\\"title\\":\\"" + t + "\\",\\"x\\":" + r.L + ",\\"y\\":" + r.T + ",\\"w\\":" + w + ",\\"h\\":" + hh + "}");
      return true;
    }, IntPtr.Zero);
    return "[" + string.Join(",", o) + "]";
  }
}
"@
[W]::List()
`;

export async function listWindows(): Promise<RecWindow[]> {
  if (process.platform !== 'win32') return [];
  const f = path.join(require('os').tmpdir(), 'funky-windows.ps1');
  fs.writeFileSync(f, '﻿' + WIN_SCRIPT);
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f], 20_000);
  try {
    const all = JSON.parse(r.stdout.trim()) as RecWindow[];
    const mine = BrowserWindow.getAllWindows().map(w => w.getTitle());
    return all.filter(w => !mine.includes(w.title) && w.title !== 'Program Manager');
  } catch { return []; }
}
void powershell;

// ---------- region picker ----------

function loadPage(win: BrowserWindow, hash: string): void {
  const dev = process.env.VITE_DEV_SERVER_URL;
  if (dev) void win.loadURL(`${dev}#${hash}`);
  else void win.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'), { hash });
}

function smallWindow(bounds: { x: number; y: number; width: number; height: number }, hash: string): BrowserWindow {
  const w = new BrowserWindow({
    ...bounds, frame: false, transparent: true, resizable: false, movable: false, focusable: false, skipTaskbar: true,
    alwaysOnTop: true, hasShadow: false, show: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setIgnoreMouseEvents(true);
  w.setContentProtection(true);            // keeps it out of screenshots and recordings (Windows 10 2004 and newer)
  loadPage(w, hash);
  w.once('ready-to-show', () => w.showInactive());
  overlays.push(w);
  return w;
}
function closeOverlays(): void {
  for (const w of overlays) if (!w.isDestroyed()) w.destroy();
  overlays = [];
}

export function pickRegion(displayId: number): Promise<RecRegionResult> {
  const d = screen.getAllDisplays().find(x => x.id === displayId) ?? screen.getPrimaryDisplay();
  return new Promise(resolve => {
    regionResolve = r => {
      regionResolve = null;
      if (regionWin && !regionWin.isDestroyed()) regionWin.destroy();
      regionWin = null;
      if (!r) return resolve(null);
      // Convert what was drawn (screen units) into real pixels of that monitor.
      const k = d.scaleFactor;
      const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
      resolve({ display: d.id, x: Math.round(r.x * k), y: Math.round(r.y * k), w: even(r.w * k), h: even(r.h * k) });
    };
    regionWin = new BrowserWindow({
      ...d.bounds, frame: false, transparent: true, resizable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, backgroundColor: '#00000000',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    regionWin.setAlwaysOnTop(true, 'screen-saver');
    regionWin.on('closed', () => { if (regionResolve) regionResolve(null); });
    loadPage(regionWin, 'rec-region');
  });
}
type RecRegionResult = RecRegion | null;

// ---------- ffmpeg pieces ----------

/** On the graphics-card path the brightening happens afterwards by encoding again, so the first pass is made richer to lose less. */
function captureMbps(se: Session): number {
  return se.gpu && brightGamma(se.s.brightness) > 1 ? Math.min(200, Math.round(se.mbps * 1.5 * 10) / 10) : se.mbps;
}

function startPiece(se: Session): void {
  se.seg += 1;
  const video = path.join(se.tmp, `seg${se.seg}.mp4`);
  const args = captureArgs({
    backend: se.backend, outputIdx: guessOutputIndex(listDisplays(), se.display.id, se.s.outputShift), display: se.display, rect: se.rect,
    fps: se.fps, cursor: se.s.cursor, outW: se.outW, outH: se.outH, mbps: captureMbps(se), encoder: se.encoder, out: video, gpu: se.gpu, fmt8: se.fmt8, hevc: se.hevc, safe: se.safe, raw: se.raw, bright: brightGamma(se.s.brightness),
  });
  const p = spawn(se.ffmpeg, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  se.proc = p; se.tail = ''; se.segStart = 0; se.audioOn = false;
  let gotFrame = false, buf = '';
  p.stdout.on('data', (d: Buffer) => {
    buf += d.toString();
    const lines = buf.split('\n'); buf = lines.pop() ?? '';
    for (const l of lines) {
      const m = /^(frame|dup_frames|drop_frames)=(\d+)/.exec(l.trim());
      if (!m) continue;
      if (m[1] === 'frame' && Number(m[2]) > 0 && !gotFrame) { gotFrame = true; se.segStart = Date.now(); void startAudio(se); }
      if (m[1] === 'dup_frames' || m[1] === 'drop_frames') droppedNow[m[1]] = Number(m[2]);
    }
  });
  p.stderr.on('data', (d: Buffer) => { se.tail = (se.tail + d.toString()).slice(-1500); });
  droppedNow = { dup_frames: 0, drop_frames: 0 };
  se.procDone = new Promise<number>(res => {
    p.on('error', e => { se.tail += String(e); res(-1); });
    p.on('close', code => res(code ?? -1));
  });
  void se.procDone.then(code => { if (!se.stopping && cur === se && state.phase === 'recording') void failEarly(se, code); });
}
let droppedNow = { dup_frames: 0, drop_frames: 0 };
let droppedBefore = 0;

function setOutSize(se: Session, w: number, h: number): void {
  se.outW = w; se.outH = h;
  se.mbps = bitrateMbps(w, h, se.fps, se.s.level, se.hevc);
  se.out = se.out.replace(/_(\d+p|4k)_(\d+fps)\.mp4$/i, `_${resolutionLabel(h)}_$2.mp4`);
  setState({ info: `${w}×${h} · ${se.fps} fps` });
}

function logError(text: string): void {
  try { fs.appendFileSync(userFile('recording-error.log'), `${new Date().toISOString()}\n${text.trim()}\n\n`); } catch { /* log is optional */ }
}

async function failEarly(se: Session, code: number): Promise<void> {
  if (se.segStart === 0) logError(`ffmpeg stopped before the first picture (code ${code}); ${se.encoder}${se.hevc ? ' H.265' : ''}, ${se.backend}${se.gpu ? ' + graphics-card resize' : ''}, ${se.outW}x${se.outH} ${se.fps} fps, ${se.mbps} Mbit/s\n${se.tail}`);
  // ffmpeg ended by itself while we were recording: the fast reader failed, or the disk is full.
  if (se.fmt8 && se.segStart === 0 && /output_fmt|Option not found|Unrecognized option/i.test(se.tail)) {
    se.fmt8 = false; startPiece(se); return;
  }
  if (!se.safe && se.segStart === 0 && se.encoder !== 'libx264' && !/texture|scale_d3d11|Failed to configure/i.test(se.tail)) {
    se.safe = true;                                         // the encoder may not like one of our extra settings: try the plainest ones
    setState({ warning: 'The encoder did not start with the tuned settings, so plain settings are used.' });
    startPiece(se);
    return;
  }
  if (se.hevc && se.segStart === 0) {
    se.hevc = false; se.mbps = bitrateMbps(se.outW, se.outH, se.fps, se.s.level, false);
    setState({ warning: 'H.265 did not start on this graphics card, so H.264 is used.' });
    startPiece(se);
    return;
  }
  if (se.gpu && se.segStart === 0) {
    if (se.outW !== se.srcW || se.outH !== se.srcH) {        // 1) resizing on the graphics card failed: record the screen at its own size instead (nothing to resize)
      setOutSize(se, se.srcW, se.srcH);
      setState({ warning: 'Resizing on the graphics card did not start, so this recording uses the screen\'s own size.' });
    } else if (!se.raw) {                                    // 2) hand the frames straight to the encoder
      se.raw = true;
      setState({ warning: 'The graphics-card conversion did not start, so a simpler route is used.' });
    } else {                                                 // 3) last resort: the processor does it, at the size first asked for
      se.gpu = false; se.raw = false;
      setOutSize(se, se.reqW, se.reqH);
      setState({ warning: 'The graphics-card route did not start, so the processor does it (slower at very high frame rates).' });
    }
    startPiece(se);
    return;
  }
  if (se.backend === 'ddagrab' && se.segStart === 0) {
    se.backend = 'gdigrab'; se.fps = Math.min(se.fps, 60);
    setState({ warning: 'The fast screen reader did not start, so a slower one is used (up to 60 fps).' });
    startPiece(se);
    return;
  }
  const why = se.tail.trim().split('\n').pop() || `ffmpeg stopped (code ${code})`;
  await finish(se, `Recording stopped by itself: ${why}`);
}

async function measureSec(ffmpeg: string, file: string): Promise<number> {
  const r = await run(ffmpeg, ['-hide_banner', '-i', file, '-map', '0', '-c', 'copy', '-f', 'null', '-'], 60_000);
  return lastTimeSec(r.stderr);
}

async function endPiece(se: Session): Promise<void> {
  const p = se.proc;
  // Stop the picture and the sound at the same moment: they then end together, which lets us line them up afterwards.
  const soundP = stopAudio(se);
  if (p) {
    try { p.stdin?.write('q'); p.stdin?.end(); } catch { /* already gone */ }
    const t = setTimeout(() => { try { p.kill(); } catch { /* ignore */ } }, 8000);
    await se.procDone;
    clearTimeout(t);
  }
  const sound = await soundP;
  droppedBefore += droppedNow.dup_frames + droppedNow.drop_frames;
  droppedNow = { dup_frames: 0, drop_frames: 0 };
  const seg = se.seg;
  const video = path.join(se.tmp, `seg${seg}.mp4`);
  if (se.segStart) se.doneMs += Date.now() - se.segStart;
  se.segStart = 0;
  if (!fs.existsSync(video) || fs.statSync(video).size < 1000) return;
  const m = path.join(se.tmp, `seg${seg}-m.mp4`);
  let lead = 0;
  if (sound) {
    const [v, a] = await Promise.all([measureSec(se.ffmpeg, video), measureSec(se.ffmpeg, sound)]);
    lead = soundLead(v, a);
    try { fs.appendFileSync(userFile('recording-sync.log'), `${new Date().toISOString()} piece ${seg}: picture ${v.toFixed(3)} s, sound ${a.toFixed(3)} s, sound head start ${lead.toFixed(3)} s\n`); } catch { /* log is optional */ }
  }
  // On the graphics-card path the picture cannot be brightened while recording, so it is done here (hardware encoder, quick).
  const gamma = se.gpu ? brightGamma(se.s.brightness) : 1;
  if (gamma > 1) setState({ message: 'Finishing: brightening the picture…' });
  let r = await run(se.ffmpeg, muxArgs(video, sound, m, se.s.syncMs, { lead, gamma, encoder: se.encoder, mbps: se.mbps, fps: se.fps, hevc: se.hevc }), 1_800_000);
  if (!r.ok && gamma > 1) {                                  // hardware encoder refused: keep the recording, just without the boost
    se.tail += r.stderr;
    r = await run(se.ffmpeg, muxArgs(video, sound, m, se.s.syncMs, { lead }), 300_000);
  }
  if (r.ok && fs.existsSync(m)) se.pieces.push(m);
  else se.tail += r.stderr;
}

// ---------- sound (recorded by the editor window, sent here in pieces) ----------

async function startAudio(se: Session): Promise<void> {
  const s = se.s;
  if (s.audio === 'none') return;
  const win = getMain();
  if (!win || win.isDestroyed()) { setState({ message: 'Sound could not start (the editor window is closed). Recording the picture only.' }); return; }
  se.audioFile = path.join(se.tmp, `seg${se.seg}.webm`);
  se.audioStream = fs.createWriteStream(se.audioFile);
  const cmd = { cmd: 'start', seg: se.seg, audio: s.audio, micId: s.micId, systemGain: s.systemGain, micGain: s.micGain };
  try {
    // "true" lets the page ask for system sound even though no one clicked (it was a keyboard shortcut).
    const res = await win.webContents.executeJavaScript(`window.__recAudio && window.__recAudio(${JSON.stringify(cmd)})`, true) as { ok: boolean; message?: string } | undefined;
    if (!res?.ok) throw new Error(res?.message || 'sound capture is not ready');
    se.audioOn = true;
  } catch (e) {
    se.audioStream.destroy(); se.audioStream = null; se.audioFile = null;
    setState({ message: `Sound could not start: ${(e as Error).message}. Recording the picture only.` });
  }
}

async function stopAudio(se: Session): Promise<string | null> {
  if (!se.audioOn || !se.audioStream || !se.audioFile) return null;
  const win = getMain();
  try {
    if (win && !win.isDestroyed()) await Promise.race([
      win.webContents.executeJavaScript(`window.__recAudio && window.__recAudio({cmd:'stop',seg:${se.seg}})`, true),
      new Promise(r => setTimeout(r, 6000)),
    ]);
  } catch { /* the pieces already received are still used */ }
  await new Promise<void>(res => se.audioStream!.end(() => res()));
  const f = se.audioFile;
  se.audioOn = false; se.audioStream = null; se.audioFile = null;
  return fs.existsSync(f) && fs.statSync(f).size > 200 ? f : null;
}

function onChunk(seg: number, data: ArrayBuffer): void {
  if (cur && cur.seg === seg && cur.audioStream) cur.audioStream.write(Buffer.from(data));
}

// ---------- start / pause / stop ----------

function pad(n: number): string { return String(n).padStart(2, '0'); }
void pad;

export async function startRecording(): Promise<RecState> {
  if (state.phase !== 'idle') return state;
  const settings = getSettings();
  const s = settings.recording;
  const f = resolveFfmpeg(settings);
  if (!f) { setState({ message: 'ffmpeg is not installed yet. Open the System page to install it.' }); return state; }
  const encoder = pickEncoder() ?? 'libx264';
  const displays = listDisplays();
  let display = displays.find(d => d.id === s.display) ?? displays.find(d => d.primary) ?? displays[0];
  let rect: Session['rect'] = null;
  const warnings: string[] = [];

  if (s.mode === 'region') {
    if (!s.region) { setState({ message: 'Draw a region first.' }); return state; }
    display = displays.find(d => d.id === s.region!.display) ?? display;
    rect = { x: Math.min(s.region.x, display.w - 16), y: Math.min(s.region.y, display.h - 16), w: s.region.w, h: s.region.h };
  } else if (s.mode === 'window') {
    const w = (await listWindows()).find(x => x.title === s.windowTitle);
    if (!w) { setState({ message: 'The chosen window was not found. Open it and pick it again.' }); return state; }
    const cx = w.x + w.w / 2, cy = w.y + w.h / 2;
    display = displays.find(d => cx >= d.x && cx < d.x + d.w && cy >= d.y && cy < d.y + d.h) ?? display;
    rect = { x: Math.max(0, w.x - display.x), y: Math.max(0, w.y - display.y), w: 0, h: 0 };
    rect.w = Math.min(w.w, display.w - rect.x); rect.h = Math.min(w.h, display.h - rect.y);
  }
  if (rect) { rect.w = Math.max(16, Math.floor(rect.w / 2) * 2); rect.h = Math.max(16, Math.floor(rect.h / 2) * 2); rect.x = Math.floor(rect.x / 2) * 2; rect.y = Math.floor(rect.y / 2) * 2; }

  // Never ask for more than the screen or the encoder can give.
  const srcW = rect?.w ?? display.w, srcH = rect?.h ?? display.h;
  let height = s.height, fps = s.fps;
  if (height !== REC_NATIVE && !allowedHeights(display.h).includes(height)) height = allowedHeights(display.h).slice(-1)[0];
  if (!allowedFps(display.hz).includes(fps)) { fps = allowedFps(display.hz).slice(-1)[0]; warnings.push(`Your screen refreshes ${Math.round(display.hz)} times a second, so the recording uses ${fps} fps.`); }
  if (encoder === 'libx264' && (height === REC_NATIVE || height > 1080 || fps > 60)) { height = height === REC_NATIVE ? 1080 : Math.min(height, 1080); fps = Math.min(fps, 60); warnings.push('No graphics-card encoder was found, so the recording is limited to 1080p and 60 fps to keep your computer responsive.'); }
  const size = outputSize(srcW, srcH, height);
  let hevc = s.codec === 'h265' && encoder !== 'libx264';
  if (hevc && !(await hasEncoderName(f.ffmpeg, encoder === 'h264_nvenc' ? 'hevc_nvenc' : 'hevc_amf'))) { hevc = false; warnings.push('This ffmpeg has no H.265 encoder for your graphics card, so H.264 is used.'); }
  const mbps = bitrateMbps(size.w, size.h, fps, s.level, hevc);

  const need = (mbps / 8) * 60 * 1e6;                       // one minute
  if (freeBytes(s.dir) < need * 2) { setState({ message: 'Less than two minutes of free space is left in the recordings folder. Free some space or pick another folder.' }); return state; }

  const tmp = path.join(s.dir, `.recording-temp-${Date.now()}`);
  try { fs.mkdirSync(tmp, { recursive: true }); } catch (e) { setState({ message: `Cannot write to the recordings folder: ${(e as Error).message}` }); return state; }
  const existing = fs.readdirSync(s.dir);
  const n = nextRecordingNumber(existing);
  const out = path.join(s.dir, recordingName(n, new Date(), size.h, fps));
  const backend: 'ddagrab' | 'gdigrab' = (await hasDdagrab(f.ffmpeg)) ? 'ddagrab' : 'gdigrab';
  if (backend === 'gdigrab') { fps = Math.min(fps, 30); warnings.push('This ffmpeg has no fast screen reader (ddagrab), so the recording is limited to 30 fps. Reinstall ffmpeg on the System page.'); }

  const gpu = fps > 60 && backend === 'ddagrab' && encoder !== 'libx264' && (await hasGpuScale(f.ffmpeg));   // up to 60 fps the colour-exact path is fast enough
  const fmt8 = backend === 'ddagrab' && (await hasOutputFmt(f.ffmpeg));
  cur = { s, ffmpeg: f.ffmpeg, encoder, backend, gpu, fmt8, hevc, safe: false, raw: false, srcW, srcH, reqW: size.w, reqH: size.h, display, rect, outW: size.w, outH: size.h, fps, mbps, tmp, out, pieces: [], seg: 0, proc: null, procDone: null, segStart: 0, doneMs: 0, audioOn: false, audioFile: null, audioStream: null, timer: null, tail: '', stopping: false };
  droppedBefore = 0;
  setState({ ...IDLE_STATE, phase: 'countdown', display: display.id, countdown: s.countdown, warning: warnings.join(' ') || null, info: `${size.w}×${size.h} · ${fps} fps` });

  const electronDisplay = screen.getAllDisplays().find(d => d.id === display.id) ?? screen.getPrimaryDisplay();
  if (s.countdown > 0) {
    const b = electronDisplay.bounds;
    smallWindow({ x: b.x + Math.round(b.width / 2) - 150, y: b.y + Math.round(b.height / 2) - 150, width: 300, height: 300 }, 'rec-countdown');
    if (s.minimize) getMain()?.minimize();
    for (let i = s.countdown; i > 0; i--) {
      if (phase() !== 'countdown') return state;           // stopped during the countdown
      setState({ countdown: i });
      await new Promise(r => setTimeout(r, 1000));
    }
  } else if (s.minimize) getMain()?.minimize();
  if (phase() !== 'countdown' || !cur) { closeOverlays(); return state; }
  closeOverlays();
  const b = electronDisplay.bounds;
  smallWindow({ x: b.x + b.width - 340, y: b.y + 14, width: 326, height: 44 }, 'rec-dot');
  setState({ phase: 'recording', countdown: 0, elapsedMs: 0 });
  startPiece(cur);
  cur.timer = setInterval(tick, 250);
  return state;
}

function tick(): void {
  const se = cur; if (!se) return;
  const elapsed = se.doneMs + (se.segStart && state.phase === 'recording' ? Date.now() - se.segStart : 0);
  const dropped = droppedBefore + droppedNow.dup_frames + droppedNow.drop_frames;
  const warn = dropped > se.fps * 2 ? 'Your computer is struggling to keep up. Try a lower resolution or frame rate.' : state.warning;
  setState({ elapsedMs: elapsed, droppedFrames: dropped, warning: warn });
  if (state.phase === 'recording' && elapsed > 5000 && freeBytes(se.s.dir) < (se.mbps / 8) * 30 * 1e6) void finish(se, 'The disk is almost full, so the recording was stopped and saved.');
}

export async function pauseRecording(): Promise<RecState> {
  const se = cur;
  if (!se) return state;
  if (state.phase === 'recording') {
    setState({ phase: 'paused' });
    se.stopping = true;
    await endPiece(se);
    se.stopping = false;
  } else if (state.phase === 'paused') {
    startPiece(se);
    setState({ phase: 'recording' });
  }
  return state;
}

export async function stopRecording(): Promise<RecState> {
  if (state.phase === 'countdown') { cur = null; closeOverlays(); setState({ ...IDLE_STATE, message: 'Recording cancelled.' }); getMain()?.restore(); return state; }
  if (cur && (state.phase === 'recording' || state.phase === 'paused')) await finish(cur, null);
  return state;
}

async function finish(se: Session, note: string | null): Promise<void> {
  if (se.stopping && state.phase === 'finishing') return;
  const wasRecording = state.phase === 'recording';
  se.stopping = true;
  if (se.timer) { clearInterval(se.timer); se.timer = null; }
  setState({ phase: 'finishing' });
  closeOverlays();
  if (wasRecording) await endPiece(se);
  let message: string | null = note, last: string | null = null;
  try {
    if (se.pieces.length === 0) message = note ?? `Nothing was recorded. ${se.tail.trim().split('\n').pop() ?? ''}`.trim();
    else if (se.pieces.length === 1) { fs.renameSync(se.pieces[0], se.out); last = se.out; }
    else {
      const list = path.join(se.tmp, 'list.txt');
      fs.writeFileSync(list, concatList(se.pieces));
      const r = await run(se.ffmpeg, concatArgs(list, se.out), 300_000);
      if (r.ok && fs.existsSync(se.out)) last = se.out; else message = `Could not join the pieces: ${r.stderr.trim().split('\n').pop()}`;
    }
  } catch (e) { message = `Could not save: ${(e as Error).message}`; }
  if (last) { try { fs.rmSync(se.tmp, { recursive: true, force: true }); } catch { /* leave temp files */ } }
  else message = (message ?? '') + ` Pieces were kept in ${se.tmp}`;
  cur = null;
  setState({ ...IDLE_STATE, display: state.display, lastFile: last, message: last ? (note ?? 'Saved.') : message, droppedFrames: droppedBefore });
  const w = getMain(); if (w && !w.isDestroyed()) { if (w.isMinimized()) w.restore(); w.show(); }
  if (last && se.s.addToMedia) { try { await importOne(last); } catch { /* the file is still saved */ } }
}

// ---------- 5 second test ----------

export async function testRecording(): Promise<RecTestResult> {
  if (state.phase !== 'idle') return { ok: false, frames: 0, dropped: 0, fps: 0, message: 'Stop the recording first.' };
  const settings = getSettings(); const s = settings.recording;
  const f = resolveFfmpeg(settings);
  if (!f) return { ok: false, frames: 0, dropped: 0, fps: 0, message: 'ffmpeg is not installed yet.' };
  const displays = listDisplays();
  const display = displays.find(d => d.id === s.display) ?? displays.find(d => d.primary) ?? displays[0];
  const enc = pickEncoder() ?? 'libx264';
  const fps = allowedFps(display.hz).includes(s.fps) ? s.fps : allowedFps(display.hz).slice(-1)[0];
  const size = outputSize(display.w, display.h, s.height);
  const tmp = path.join(require('os').tmpdir(), `funky-test-${Date.now()}.mp4`);
  const backend = (await hasDdagrab(f.ffmpeg)) ? 'ddagrab' : 'gdigrab';
  const gpuOk = fps > 60 && backend === 'ddagrab' && enc !== 'libx264' && (await hasGpuScale(f.ffmpeg));
  const fmt8 = backend === 'ddagrab' && (await hasOutputFmt(f.ffmpeg));
  const attempt = async (gpu: boolean): Promise<{ code: number; frames: number; dropped: number; err: string }> => {
    const args = captureArgs({ backend, gpu, fmt8, outputIdx: guessOutputIndex(displays, display.id, s.outputShift), display, rect: null, fps, cursor: s.cursor, outW: size.w, outH: size.h, mbps: bitrateMbps(size.w, size.h, fps, s.level), encoder: enc, out: tmp });
    const p = spawn(f.ffmpeg, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d.toString(); }); p.stderr.on('data', d => { err += d.toString(); });
    const done = new Promise<number>(r => { p.on('close', c => r(c ?? -1)); p.on('error', () => r(-1)); });
    await new Promise(r => setTimeout(r, 5500));
    try { p.stdin?.write('q'); p.stdin?.end(); } catch { /* gone */ }
    const kill = setTimeout(() => { try { p.kill(); } catch { /* ignore */ } }, 6000);
    const code = await done; clearTimeout(kill);
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    const last = (k: string) => { const m = [...out.matchAll(new RegExp(`^${k}=(\\d+)`, 'gm'))]; return m.length ? Number(m[m.length - 1][1]) : 0; };
    return { code, frames: last('frame'), dropped: last('dup_frames') + last('drop_frames'), err };
  };
  let r = await attempt(gpuOk);
  if (gpuOk && r.code !== 0 && r.frames === 0) r = await attempt(false);      // graphics-card resize not supported here
  const { code, frames, dropped, err } = r;
  if (code !== 0 && frames === 0) return { ok: false, frames, dropped, fps, message: `The test could not start: ${err.trim().split('\n').pop() || 'unknown error'}` };
  const got = Math.round(frames / 5), pct = frames ? Math.round((dropped / frames) * 100) : 100;
  const ok = pct <= 3;
  const advice = fps > 60 ? `Try 60 fps${size.h > 720 ? ' or a lower resolution' : ''}.` : size.h > 720 ? 'Try a lower resolution.' : 'Close other programs, or this computer cannot record right now.';
  return { ok, frames, dropped, fps, message: ok
    ? `Smooth: about ${got} frames a second recorded (${fps} wanted), with ${dropped} repeated frames.`
    : `Only about ${got} of ${fps} frames a second were recorded (${pct}% repeated). ${advice}` };
}

// ---------- shortcuts ----------

let registered: string[] = [];
let hook: ChildProcess | null = null;
let lastAct = '', lastAt = 0;

/** Both ways of seeing a key can fire for one press, so the same action twice within 0.4 s is ignored. */
function fire(a: 'start' | 'pause' | 'stop'): void {
  const now = Date.now();
  if (a === lastAct && now - lastAt < 400) return;
  lastAct = a; lastAt = now;
  if (a === 'start') void startRecording(); else if (a === 'pause') void pauseRecording(); else void stopRecording();
}

const HOOK_SCRIPT = `
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices; using System.Threading;
public static class K {
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int v);
  static bool Dn(int v) { return (GetAsyncKeyState(v) & 0x8000) != 0; }
  public static void Run(string spec) {
    var items = spec.Split(';'); int n = items.Length;
    var vk = new int[n][]; var mod = new int[n]; var name = new string[n]; var was = new bool[n];
    for (int i = 0; i < n; i++) { var p = items[i].Split(','); name[i] = p[0]; var vs = p[1].Split('|'); vk[i] = new int[vs.Length]; for (int j = 0; j < vs.Length; j++) vk[i][j] = int.Parse(vs[j]); mod[i] = int.Parse(p[2]); }
    while (true) {
      int m = (Dn(0x11) ? 1 : 0) | (Dn(0x12) ? 2 : 0) | (Dn(0x10) ? 4 : 0) | ((Dn(0x5B) || Dn(0x5C)) ? 8 : 0);
      for (int i = 0; i < n; i++) { bool any = false; for (int j = 0; j < vk[i].Length; j++) if (Dn(vk[i][j])) any = true; bool now = any && m == mod[i]; if (now && !was[i]) Console.WriteLine(name[i]); was[i] = now; }
      Console.Out.Flush(); Thread.Sleep(15);
    }
  }
}
"@
[K]::Run($args[0])
`;

/** Backup for the hotkeys: a tiny helper reads the keyboard state directly, so it works even where Windows refuses a hotkey. */
function startHook(keys: RecKeys): void {
  stopHook();
  if (process.platform !== 'win32') return;
  const spec = (['start', 'pause', 'stop'] as const).map(n => { const v = vkFor(keys[n]); return v ? `${n},${v.vks.join('|')},${v.mods}` : null; }).filter(Boolean).join(';');
  if (!spec) return;
  try {
    const f = path.join(require('os').tmpdir(), 'funky-keys.ps1');
    fs.writeFileSync(f, '\uFEFF' + HOOK_SCRIPT);
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f, spec], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let buf = '';
    p.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/); buf = lines.pop() ?? '';
      for (const l of lines) { const a = l.trim(); if (a === 'start' || a === 'pause' || a === 'stop') fire(a); }
    });
    p.on('error', () => undefined);
    hook = p;
  } catch { /* the normal hotkeys still work */ }
}
function stopHook(): void { if (hook) { try { hook.kill(); } catch { /* gone */ } hook = null; } }

export function applyKeys(keys: RecKeys): { ok: boolean; failed: string[] } {
  for (const a of registered) { try { globalShortcut.unregister(a); } catch { /* ignore */ } }
  registered = [];
  const failed: string[] = [];
  const set: [string, () => void][] = [
    [keys.start, () => fire('start')],
    [keys.pause, () => fire('pause')],
    [keys.stop, () => fire('stop')],
  ];
  const seen = new Set<string>();
  for (const [a, fn] of set) {
    if (!validAccelerator(a) || seen.has(a)) { failed.push(a); continue; }
    seen.add(a);
    let ok = false;
    try { ok = globalShortcut.register(a, fn); } catch { ok = false; }
    if (ok) registered.push(a); else failed.push(a);
  }
  startHook(keys);
  return { ok: failed.length === 0, failed };
}

// ---------- hook-up ----------

export function initRecording(mainWindow: () => BrowserWindow | null): void {
  getMain = mainWindow;
  // System sound: when the page asks for "screen + sound", hand it the whole-system loopback.
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    desktopCapturer.getSources({ types: ['screen'] }).then(src => callback({ video: src[0], audio: 'loopback' })).catch(() => callback({}));
  });
  ipcMain.handle('rec:info', () => recInfo());
  ipcMain.handle('rec:windows', () => listWindows());
  ipcMain.handle('rec:pickRegion', (_e, id: number) => pickRegion(id));
  ipcMain.handle('rec:regionDone', (_e, r) => { regionResolve?.(r); });
  ipcMain.handle('rec:start', () => startRecording());
  ipcMain.handle('rec:pause', () => pauseRecording());
  ipcMain.handle('rec:stop', () => stopRecording());
  ipcMain.handle('rec:state', () => state);
  ipcMain.handle('rec:test', () => testRecording());
  ipcMain.handle('rec:keys', (_e, k: RecKeys) => applyKeys(k));
  ipcMain.handle('rec:openFolder', () => { void shell.openPath(getSettings().recording.dir); });
  ipcMain.handle('rec:chunk', (_e, seg: number, data: ArrayBuffer) => onChunk(seg, data));
  applyKeys(getSettings().recording.keys);
}

export function shutdownRecording(): void {
  globalShortcut.unregisterAll();
  stopHook();
  if (cur?.proc) { try { cur.proc.kill(); } catch { /* ignore */ } }
}
