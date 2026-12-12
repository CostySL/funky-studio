import { visibleTexts } from '../shared/textVisible';
import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import type { EncoderId, ExportOptions, ExportProgress, ExportResult, Project, SystemScan } from '../shared/types';
import { buildAss } from '../shared/ass';
import { assembleArgs, planExport, type MediaLite } from '../shared/exportGraph';
import { PRESETS } from '../shared/presets';
import { recommend } from '../shared/recommend';
import { projectDuration } from '../shared/timeline';
import { resolveFfmpeg } from './ffmpeg';
import { listMedia } from './media';
import { EMOJIS } from '../shared/emojis';
import { cacheRoot, getSettings, userFile } from './settings';

/** The emoji sprite sheets ship inside the app; ffmpeg can't read inside an asar archive, so they are unpacked. */
export function emojiDir(): string {
  return path.join(__dirname, '..', '..', 'dist', 'emoji').replace('app.asar', 'app.asar.unpacked');
}

let current: ChildProcess | null = null;
let cancelled = false;

function scanRec() {
  try {
    const s: SystemScan = JSON.parse(fs.readFileSync(userFile('system-scan.json'), 'utf8'));
    return recommend(s.hardware, s.probes);
  } catch { return null; }
}

function pickEncoder(codec: ExportOptions['codec']): { enc: EncoderId; cpu: EncoderId } | { error: string } {
  const rec = scanRec();
  const override = getSettings().encoderOverride;
  if (codec === 'h264') return { enc: override !== 'auto' && override.startsWith('h264') ? override : rec?.h264 ?? 'libx264', cpu: 'libx264' };
  if (codec === 'hevc') return { enc: override !== 'auto' && override.startsWith('hevc') ? override : rec?.hevc ?? 'libx265', cpu: 'libx265' };
  if (!rec?.av1) return { error: 'This computer has no hardware AV1 encoder. Choose H.264 or HEVC.' };
  return { enc: rec.av1, cpu: 'libx265' };
}

/** The ass filter needs the fonts folder written in ffmpeg's own escaping: C\\:/Windows/Fonts */
function fontsDirArg(): string | null {
  if (process.platform !== 'win32') return null;
  const dir = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Fonts').replace(/\\/g, '/');
  return dir.replace(/:/g, '\\\\:');
}

export function cancelExport(): void {
  cancelled = true;
  current?.kill();
}

export async function startExport(
  project: Project, opts: ExportOptions, outPath: string, emit: (p: ExportProgress) => void,
): Promise<ExportResult> {
  const tools = resolveFfmpeg(getSettings());
  if (!tools) return { ok: false, error: 'FFmpeg is not installed. Install it on the System page.' };
  const T = projectDuration(project);
  if (T <= 0) return { ok: false, error: 'There is nothing on the video track to export.' };

  const choice = pickEncoder(opts.codec);
  if ('error' in choice) return { ok: false, error: choice.error };

  // media the project uses
  const lib = new Map<string, MediaLite>();
  const warnings: string[] = [];
  for (const m of listMedia()) {
    if (m.missing) {
      if (project.clips.some(c => c.mediaId === m.id)) warnings.push(`"${m.name}" is missing on disk, so it was skipped.`);
      continue;
    }
    lib.set(m.id, { id: m.id, path: m.path, kind: m.kind, hasAudio: m.hasAudio, durationSec: m.durationSec, width: m.width, height: m.height });
  }

  const preset = PRESETS[opts.presetId];
  const work = path.join(cacheRoot(), 'export');
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const ass = buildAss(visibleTexts(project), project.watermarkText, preset.w, preset.h, T);
  if (ass) fs.writeFileSync(path.join(work, 'overlay.ass'), ass, 'utf8');
  const wm = project.watermarkImage;
  const wmPath = wm && fs.existsSync(wm.path) ? wm.path : null;

  const emojiFiles: Record<string, string> = {};
  for (const e of EMOJIS) {
    const f = path.join(emojiDir(), e.file);
    if (project.emojis.some(x => x.emoji === e.id) && fs.existsSync(f)) emojiFiles[e.id] = f;
  }

  const part = `${outPath}.part`;
  const started = Date.now();
  cancelled = false;

  const attempt = (encoder: EncoderId, hwaccel: boolean, fonts: string | null): Promise<{ ok: boolean; error?: string; plan?: ReturnType<typeof planExport> }> => {
    let plan: ReturnType<typeof planExport>;
    try {
      plan = planExport({
        project, media: lib, opts, encoder, outPath: part,
        assFile: ass ? 'overlay.ass' : null, fontsDir: fonts, wmImagePath: wmPath, emojiFiles, hwaccel,
        gifFiles: Object.fromEntries((project.gifs ?? []).filter(g => fs.existsSync(g.path)).map(g => [g.id, g.path])),
      });
    } catch (e) { return Promise.resolve({ ok: false, error: e instanceof Error ? e.message : String(e) }); }

    // Very long graphs go through a file (Windows limits the command line to about 32,000 characters)
    const long = plan.graph.length > 20_000;
    const flags = long ? ['-/filter_complex', '-filter_complex_script'] : [''];
    if (long) fs.writeFileSync(path.join(work, 'graph.txt'), plan.graph, 'utf8');

    const run = (flagIdx: number): Promise<{ ok: boolean; error?: string; plan?: typeof plan }> => new Promise(resolve => {
      const args = assembleArgs(plan, long ? { path: 'graph.txt', flag: flags[flagIdx] } : undefined);
      const p = spawn(tools.ffmpeg, args, { cwd: work, windowsHide: true });
      current = p;
      let err = '', buf = '';
      p.stderr.on('data', (d: Buffer) => { err += d.toString(); if (err.length > 20_000) err = err.slice(-10_000); });
      p.stdout.on('data', (d: Buffer) => {
        buf += d.toString();
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() ?? '';
        let us = -1, speed: number | null = null;
        for (const line of lines) {
          const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
          if (m) us = Number(m[1]);
          const sp = /^speed=\s*([\d.]+)x/.exec(line);
          if (sp) speed = Number(sp[1]);
        }
        if (us >= 0) {
          const done = us / 1e6;
          const sec = speed && speed > 0 ? Math.max(0, (T - done) / speed) : null;
          emit({ phase: 'rendering', pct: Math.min(0.99, done / T), etaSec: sec, speed, encoder });
        }
      });
      p.on('error', e => resolve({ ok: false, error: e.message }));
      p.on('close', code => {
        current = null;
        if (code === 0 && fs.existsSync(part)) return resolve({ ok: true, plan });
        if (long && flagIdx + 1 < flags.length && /unrecognized option/i.test(err)) return resolve(run(flagIdx + 1));
        resolve({ ok: false, error: err.trim().split(/\r?\n/).slice(-3).join(' ') || `ffmpeg exited with code ${code}` });
      });
    });
    return run(0);
  };

  let used = choice.enc;
  let fonts = fontsDirArg();
  let res = await attempt(choice.enc, true, fonts);
  if (!res.ok && !cancelled && choice.enc !== choice.cpu) {
    // GPU encode or GPU decode refused: retry entirely on the CPU
    emit({ phase: 'rendering', pct: 0, etaSec: null, speed: null, message: 'The GPU encoder failed, retrying on the CPU. This is slower.' });
    used = choice.cpu;
    res = await attempt(choice.cpu, false, fonts);
  }
  if (!res.ok && !cancelled && ass && fonts && /ass|font|filter/i.test(res.error ?? '')) {
    // The subtitle filter may not accept the fonts folder: try again and let it find fonts on its own
    emit({ phase: 'rendering', pct: 0, etaSec: null, speed: null, message: 'Retrying captions with the default fonts.' });
    fonts = null;
    res = await attempt(used, used === choice.cpu ? false : true, null);
    if (!res.ok && !cancelled && used !== choice.cpu) { used = choice.cpu; res = await attempt(choice.cpu, false, null); }
  }

  try {
    if (cancelled) {
      fs.rmSync(part, { force: true });
      emit({ phase: 'cancelled', pct: 0, etaSec: null, speed: null });
      return { ok: false, error: 'Export cancelled.' };
    }
    if (!res.ok) {
      fs.rmSync(part, { force: true });
      emit({ phase: 'error', pct: 0, etaSec: null, speed: null, message: res.error });
      return { ok: false, error: res.error };
    }
    fs.rmSync(outPath, { force: true });
    fs.renameSync(part, outPath);
    const out: ExportResult = {
      ok: true, path: outPath, encoder: used, seconds: (Date.now() - started) / 1000, warnings: [...warnings, ...(res.plan?.warnings ?? [])],
    };
    emit({ phase: 'done', pct: 1, etaSec: 0, speed: null, encoder: used });
    return out;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
