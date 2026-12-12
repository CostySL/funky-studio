import { ChildProcess, spawn } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type {
  AssetState, EncoderId, ImportResult, MediaItem, ProxyHeight, Recommendation, SystemScan,
} from '../shared/types';
import { kindFromExt, parseProbe, proxyFilter, proxyReasons } from '../shared/media';
import { activeProxyHeight, recommend } from '../shared/recommend';
import { buildCleanupChain } from '../shared/cleanup';
import type { CleanupRegion } from '../shared/types';
import { resolveFfmpeg } from './ffmpeg';
import { run } from './run';
import { cacheRoot, getSettings, userFile } from './settings';

// ---------- tiny job queue ----------
class Queue {
  private running = 0;
  private waiting: Array<() => Promise<void>> = [];
  constructor(public limit: number) {}
  push(job: () => Promise<void>): void {
    this.waiting.push(job);
    this.pump();
  }
  private pump(): void {
    while (this.running < this.limit && this.waiting.length) {
      const job = this.waiting.shift()!;
      this.running++;
      job().catch(() => undefined).finally(() => { this.running--; this.pump(); });
    }
  }
}

const quickQueue = new Queue(2);   // thumbnails + waveforms
const proxyQueue = new Queue(1);   // heavy encodes; limit set from the hardware tier

// ---------- state ----------
const items = new Map<string, MediaItem>();
const procs = new Map<string, Set<ChildProcess>>();
const cancelled = new Set<string>();
const lastEmit = new Map<string, number>();
let onChanged: (i: MediaItem) => void = () => undefined;
let onRemoved: (id: string) => void = () => undefined;
let saveTimer: NodeJS.Timeout | null = null;

const libFile = () => userFile('media-library.json');
const assetDir = (id: string) => path.join(cacheRoot(), 'media', id);
const blank = (): AssetState => ({ status: 'none', progress: 0, version: 0 });

function view(i: MediaItem): MediaItem {
  return { ...i, missing: !fs.existsSync(i.path) };
}

function persist(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try { fs.writeFileSync(libFile(), JSON.stringify([...items.values()], null, 2)); } catch { /* ignore */ }
  }, 400);
}

function push(i: MediaItem, throttle = false): void {
  persist();
  if (throttle) {
    const now = Date.now();
    if (now - (lastEmit.get(i.id) ?? 0) < 250) return;
    lastEmit.set(i.id, now);
  }
  onChanged(view(i));
}

function setAsset(i: MediaItem, key: 'thumb' | 'proxy' | 'waveform', patch: Partial<AssetState>, throttle = false): void {
  i[key] = { ...i[key], ...patch };
  push(i, throttle && patch.status === 'working');
}

function track(id: string, p: ChildProcess): void {
  if (!procs.has(id)) procs.set(id, new Set());
  procs.get(id)!.add(p);
  p.on('close', () => procs.get(id)?.delete(p));
}

function killJobs(id: string): void {
  cancelled.add(id);
  for (const p of procs.get(id) ?? []) p.kill();
}

// ---------- helpers ----------
function tools(): { ffmpeg: string; ffprobe: string } | null {
  return resolveFfmpeg(getSettings());
}

function currentRec(): Recommendation | null {
  try {
    const s: SystemScan = JSON.parse(fs.readFileSync(userFile('system-scan.json'), 'utf8'));
    return recommend(s.hardware, s.probes);
  } catch { return null; }
}

function proxyEncoder(): EncoderId {
  const o = getSettings().encoderOverride;
  if (o !== 'auto' && o.startsWith('h264')) return o;
  return currentRec()?.h264 ?? 'libx264';
}

function proxyTarget(): ProxyHeight {
  const rec = currentRec();
  return rec ? activeProxyHeight(getSettings(), rec) : 720;
}

function encoderArgs(enc: EncoderId): string[] {
  switch (enc) {
    case 'h264_nvenc': return ['-c:v', 'h264_nvenc', '-preset', 'p2', '-rc', 'vbr', '-cq', '28', '-b:v', '0', '-g', '15', '-bf', '0'];
    case 'h264_amf': return ['-c:v', 'h264_amf', '-usage', 'transcoding', '-quality', 'speed', '-rc', 'cqp', '-qp_i', '26', '-qp_p', '28', '-g', '15', '-bf', '0'];
    default: return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-g', '15', '-bf', '0'];
  }
}

function makeId(p: string, size: number, mtimeMs: number): string {
  return crypto.createHash('sha1').update(`${p.toLowerCase()}|${size}|${Math.round(mtimeMs)}`).digest('hex').slice(0, 12);
}

// ---------- jobs ----------
async function makeThumb(i: MediaItem): Promise<void> {
  const t = tools();
  if (!t) return;
  fs.mkdirSync(assetDir(i.id), { recursive: true });
  const out = path.join(assetDir(i.id), 'thumb.jpg');
  setAsset(i, 'thumb', { status: 'working', progress: 0 });
  const seek = i.kind === 'video' ? ['-ss', Math.min(i.durationSec * 0.1, 5).toFixed(2)] : [];
  const r = await run(t.ffmpeg, ['-y', '-v', 'error', ...seek, '-i', i.path, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', out], 60_000);
  if (cancelled.has(i.id)) return;
  if (r.ok && fs.existsSync(out)) setAsset(i, 'thumb', { status: 'ready', progress: 1, version: Date.now() });
  else setAsset(i, 'thumb', { status: 'error', error: r.stderr.trim().split(/\r?\n/).pop() });
}

const PEAKS_PER_SEC = 50;
const SAMPLE_RATE = 8000;

function makeWaveform(i: MediaItem): Promise<void> {
  const t = tools();
  if (!t) return Promise.resolve();
  fs.mkdirSync(assetDir(i.id), { recursive: true });
  setAsset(i, 'waveform', { status: 'working', progress: 0 });

  return new Promise(resolve => {
    const per = SAMPLE_RATE / PEAKS_PER_SEC;
    const peaks: number[] = [];
    let cur = 0, n = 0;
    let leftover: Buffer | null = null;
    let err = '';

    const p = spawn(t.ffmpeg, ['-v', 'error', '-i', i.path, '-vn', '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 's16le', '-'], { windowsHide: true });
    track(i.id, p);
    p.stderr.on('data', (d: Buffer) => { err += d.toString(); });
    p.stdout.on('data', (chunk: Buffer) => {
      const b = leftover ? Buffer.concat([leftover, chunk]) : chunk;
      const usable = b.length - (b.length % 2);
      leftover = usable < b.length ? b.subarray(usable) : null;
      for (let k = 0; k < usable; k += 2) {
        const s = Math.abs(b.readInt16LE(k));
        if (s > cur) cur = s;
        if (++n === per) { peaks.push(cur); cur = 0; n = 0; }
      }
    });
    const fail = (msg: string) => { if (!cancelled.has(i.id)) setAsset(i, 'waveform', { status: 'error', error: msg }); resolve(); };
    p.on('error', e => fail(e.message));
    p.on('close', code => {
      if (cancelled.has(i.id)) return resolve();
      if (code !== 0 || peaks.length === 0) return fail(err.trim().split(/\r?\n/).pop() || 'No audio decoded');
      if (n > 0) peaks.push(cur);
      // sqrt curve so quiet audio is still visible; stored as 0..255
      const data = peaks.map(v => Math.min(255, Math.round(255 * Math.sqrt(v / 32768))));
      fs.writeFileSync(path.join(assetDir(i.id), 'waveform.json'), JSON.stringify({ peaksPerSec: PEAKS_PER_SEC, peaks: data }));
      setAsset(i, 'waveform', { status: 'ready', progress: 1, version: Date.now() });
      resolve();
    });
  });
}

function encodeProxy(i: MediaItem, enc: EncoderId): Promise<{ ok: boolean; error?: string }> {
  const t = tools()!;
  const dir = assetDir(i.id);
  const tmp = path.join(dir, 'proxy.tmp.mp4');
  const out = path.join(dir, 'proxy.mp4');
  fs.rmSync(tmp, { force: true });

  const args = [
    '-y', '-hide_banner', '-v', 'error', '-progress', 'pipe:1', '-nostats',
    '-i', i.path, '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', proxyFilter(i, proxyTarget()),
    ...encoderArgs(enc),
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', tmp,
  ];

  return new Promise(resolve => {
    const p = spawn(t.ffmpeg, args, { windowsHide: true });
    track(i.id, p);
    let err = '';
    let buf = '';
    p.stderr.on('data', (d: Buffer) => { err += d.toString(); });
    p.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const line of lines) {
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
        if (m && i.durationSec > 0) {
          const prog = Math.min(0.99, Number(m[1]) / 1e6 / i.durationSec);
          setAsset(i, 'proxy', { status: 'working', progress: prog }, true);
        }
      }
    });
    p.on('error', e => resolve({ ok: false, error: e.message }));
    p.on('close', code => {
      if (code === 0 && fs.existsSync(tmp)) {
        fs.rmSync(out, { force: true });
        fs.renameSync(tmp, out);
        return resolve({ ok: true });
      }
      fs.rmSync(tmp, { force: true });
      resolve({ ok: false, error: err.trim().split(/\r?\n/).pop() || `ffmpeg exited with code ${code}` });
    });
  });
}

async function makeProxy(i: MediaItem): Promise<void> {
  if (!tools()) return;
  fs.mkdirSync(assetDir(i.id), { recursive: true });
  setAsset(i, 'proxy', { status: 'working', progress: 0, error: undefined });

  const enc = proxyEncoder();
  let r = await encodeProxy(i, enc);
  if (cancelled.has(i.id)) return;
  if (!r.ok && enc !== 'libx264') {
    // Hardware encoder refused (driver, session limit...): retry on the CPU
    setAsset(i, 'proxy', { status: 'working', progress: 0 });
    r = await encodeProxy(i, 'libx264');
    if (cancelled.has(i.id)) return;
  }
  if (r.ok) setAsset(i, 'proxy', { status: 'ready', progress: 1, version: Date.now() });
  else setAsset(i, 'proxy', { status: 'error', error: r.error });
}

// ---------- scheduling ----------
function queueProxy(i: MediaItem): void {
  proxyQueue.limit = currentRec()?.proxyJobs ?? 1;
  cancelled.delete(i.id);
  setAsset(i, 'proxy', { status: 'queued', progress: 0, error: undefined });
  proxyQueue.push(() => makeProxy(i));
}

function queueAssets(i: MediaItem, withProxy: boolean): void {
  cancelled.delete(i.id);
  if ((i.kind === 'video' || i.kind === 'image') && i.thumb.status !== 'ready') {
    setAsset(i, 'thumb', { status: 'queued' });
    quickQueue.push(() => makeThumb(i));
  }
  if (i.hasAudio && i.waveform.status !== 'ready') {
    setAsset(i, 'waveform', { status: 'queued' });
    quickQueue.push(() => makeWaveform(i));
  }
  if (withProxy && i.needsProxy && i.proxy.status !== 'ready') queueProxy(i);
}

// ---------- public API ----------
export function initMedia(emitChanged: (i: MediaItem) => void, emitRemoved: (id: string) => void): void {
  onChanged = emitChanged;
  onRemoved = emitRemoved;
  let saved: MediaItem[] = [];
  try { saved = JSON.parse(fs.readFileSync(libFile(), 'utf8')); } catch { /* none yet */ }

  for (const i of saved) {
    for (const key of ['thumb', 'proxy', 'waveform'] as const) {
      const file = { thumb: 'thumb.jpg', proxy: 'proxy.mp4', waveform: 'waveform.json' }[key];
      const exists = fs.existsSync(path.join(assetDir(i.id), file));
      if (i[key]?.status === 'ready' && exists) continue;
      i[key] = blank();
    }
    items.set(i.id, i);
  }
  // pick up unfinished work from last session
  for (const i of items.values()) {
    if (fs.existsSync(i.path) && tools()) queueAssets(i, getSettings().autoProxy);
  }
}

export function listMedia(): MediaItem[] {
  return [...items.values()].map(view).sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

async function probe(file: string, kind: NonNullable<ReturnType<typeof kindFromExt>>) {
  const t = tools()!;
  const r = await run(t.ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], 30_000);
  if (!r.ok) return null;
  try { return parseProbe(JSON.parse(r.stdout), kind); } catch { return null; }
}

export async function importMedia(paths: string[]): Promise<ImportResult> {
  const result: ImportResult = { added: 0, skipped: [] };
  if (!tools()) {
    return { added: 0, skipped: [{ name: 'All files', reason: 'Install FFmpeg first (System page).' }] };
  }
  for (const p of paths) {
    const name = path.basename(p);
    const kind = kindFromExt(path.extname(p));
    if (!kind) { result.skipped.push({ name, reason: 'Unsupported file type' }); continue; }
    let st: fs.Stats;
    try { st = fs.statSync(p); } catch { result.skipped.push({ name, reason: 'File not found' }); continue; }
    const id = makeId(p, st.size, st.mtimeMs);
    if (items.has(id)) { result.skipped.push({ name, reason: 'Already in library' }); continue; }

    const info = await probe(p, kind);
    if (!info) { result.skipped.push({ name, reason: 'Could not read this file (corrupt or wrong type)' }); continue; }

    const item: MediaItem = {
      ...info, id, path: p, name, sizeBytes: st.size, addedAt: new Date().toISOString(), missing: false,
      needsProxy: false, proxyReasons: [], thumb: blank(), proxy: blank(), waveform: blank(),
      internal: p.includes(`${path.sep}assets${path.sep}voice${path.sep}`) || undefined,
    };
    item.proxyReasons = proxyReasons(info);
    item.needsProxy = item.proxyReasons.length > 0;
    items.set(id, item);
    push(item);
    queueAssets(item, getSettings().autoProxy);
    result.added++;
  }
  return result;
}

export async function importOne(file: string): Promise<MediaItem | null> {
  await importMedia([file]);
  const it = [...items.values()].find(i => i.path.toLowerCase() === file.toLowerCase());
  return it ? view(it) : null;
}

export function removeMedia(id: string): void {
  killJobs(id);
  items.delete(id);
  // give killed processes a moment to release their files, then delete the cache
  setTimeout(() => fs.rmSync(assetDir(id), { recursive: true, force: true }), 500);
  persist();
  onRemoved(id);
}

export async function relinkMedia(id: string, newPath: string): Promise<ImportResult> {
  const old = items.get(id);
  if (!old) return { added: 0, skipped: [{ name: id, reason: 'Not in library' }] };
  const kind = kindFromExt(path.extname(newPath));
  if (kind !== old.kind) return { added: 0, skipped: [{ name: path.basename(newPath), reason: `Expected a ${old.kind} file` }] };
  const info = await probe(newPath, kind);
  if (!info) return { added: 0, skipped: [{ name: path.basename(newPath), reason: 'Could not read this file' }] };

  killJobs(id);
  fs.rmSync(assetDir(id), { recursive: true, force: true });
  const reasons = proxyReasons(info);
  const item: MediaItem = {
    ...old, ...info, path: newPath, name: path.basename(newPath), sizeBytes: fs.statSync(newPath).size,
    needsProxy: reasons.length > 0, proxyReasons: reasons, thumb: blank(), proxy: blank(), waveform: blank(),
  };
  items.set(id, item);
  push(item);
  queueAssets(item, getSettings().autoProxy);
  return { added: 1, skipped: [] };
}

export function makeProxyNow(id: string): void {
  const i = items.get(id);
  if (!i || i.kind !== 'video') return;
  fs.rmSync(path.join(assetDir(id), 'proxy.mp4'), { force: true });
  queueProxy(i);
}

export function readWaveform(id: string): number[] | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(assetDir(id), 'waveform.json'), 'utf8')).peaks;
  } catch { return null; }
}

export function sourcePath(id: string): string | null {
  return items.get(id)?.path ?? null;
}

export function mediaCacheFile(id: string, name: string): string {
  return path.join(assetDir(id), name);
}

/** Called after "Clear cache": forget generated files, keep the library. Thumbnails/waveforms are cheap, so they rebuild. */
export function onCacheCleared(): void {
  for (const id of items.keys()) killJobs(id);
  setTimeout(() => {
    for (const i of items.values()) {
      i.thumb = blank(); i.proxy = blank(); i.waveform = blank();
      cancelled.delete(i.id);
      push(i);
      if (fs.existsSync(i.path) && tools()) queueAssets(i, false);
    }
  }, 600);
}

/** One frame of a video as a PNG data URL, with the Remove boxes applied (or not). Uses the same filters as export. */
export async function cleanupFrame(id: string, sec: number, regions: CleanupRegion[]): Promise<string | null> {
  const i = items.get(id);
  const t = tools();
  if (!i || !t || i.kind !== 'video') return null;
  const dir = assetDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `frame-${Date.now()}.png`);
  const chain = buildCleanupChain(regions, i.width, i.height, 'src', 'out', 'f', { ignoreTime: true });
  const graph = chain.length ? `[0:v]null[src];${chain.join(';')}` : '[0:v]null[out]';
  const at = Math.max(0, Math.min(sec, Math.max(0, i.durationSec - 0.05)));
  const r = await run(t.ffmpeg, ['-y', '-v', 'error', '-ss', String(at), '-i', i.path, '-filter_complex', graph, '-map', '[out]', '-frames:v', '1', out], 60_000);
  try {
    if (!r.ok || !fs.existsSync(out)) return null;
    return 'data:image/png;base64,' + fs.readFileSync(out).toString('base64');
  } finally { fs.rmSync(out, { force: true }); }
}

/** Size and length of a GIF file, read with ffprobe. */
export async function probeGif(file: string): Promise<{ path: string; name: string; w: number; h: number; dur: number } | null> {
  const t = tools();
  if (!t) return null;
  const r = await run(t.ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-print_format', 'json', '-show_streams', '-show_format', file], 30_000);
  if (!r.ok) return null;
  try {
    const j = JSON.parse(r.stdout);
    const v = j.streams?.[0];
    if (!v?.width || !v?.height) return null;
    const frames = Number(v.nb_read_frames) || 0;
    const rate = (() => { const [a, b] = String(v.avg_frame_rate || v.r_frame_rate || '10/1').split('/').map(Number); return b ? a / b : a; })();
    const dur = Number(j.format?.duration) || (frames && rate ? frames / rate : 2);
    return { path: file, name: path.basename(file), w: v.width, h: v.height, dur: Math.max(0.2, Math.min(600, dur)) };
  } catch { return null; }
}
