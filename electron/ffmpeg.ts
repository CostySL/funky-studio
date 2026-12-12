import * as fs from 'fs';
import * as https from 'https';
import * as path from 'path';
import type { EncoderProbe, FfmpegStatus, InstallProgress, Settings } from '../shared/types';
import { PROBE_ENCODERS } from '../shared/types';
import { appRoot } from './settings';
import { run } from './run';

// Full "GPL" Windows build: includes NVENC, AMF, libx264 and libx265.
const FFMPEG_URL =
  'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip';

const vendorDir = () => path.join(appRoot(), 'vendor', 'ffmpeg');
const managedExe = () => path.join(vendorDir(), 'bin', 'ffmpeg.exe');

export function resolveFfmpeg(settings: Settings): { ffmpeg: string; ffprobe: string; source: 'managed' | 'custom' } | null {
  const custom = settings.ffmpegPath.trim();
  if (custom && fs.existsSync(custom)) {
    return { ffmpeg: custom, ffprobe: path.join(path.dirname(custom), 'ffprobe.exe'), source: 'custom' };
  }
  const m = managedExe();
  if (fs.existsSync(m)) {
    return { ffmpeg: m, ffprobe: path.join(vendorDir(), 'bin', 'ffprobe.exe'), source: 'managed' };
  }
  return null;
}

export async function getFfmpegStatus(settings: Settings): Promise<FfmpegStatus> {
  const found = resolveFfmpeg(settings);
  if (!found) return { installed: false, path: null, version: null, source: null };
  const r = await run(found.ffmpeg, ['-version'], 10_000);
  if (!r.ok) {
    return { installed: false, path: found.ffmpeg, version: null, source: found.source, error: 'ffmpeg.exe exists but failed to run.' };
  }
  const version = r.stdout.split(/\r?\n/)[0]?.replace(/^ffmpeg version\s+/, '').split(' ')[0] ?? null;
  return { installed: true, path: found.ffmpeg, version, source: found.source };
}

export function download(url: string, dest: string, onData: (received: number, total: number) => void, redirects = 0): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'vid-editor' } }, res => {
      const code = res.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
        res.resume();
        if (redirects >= 6) return reject(new Error('Too many redirects while downloading ffmpeg.'));
        return resolve(download(new URL(res.headers.location, url).toString(), dest, onData, redirects + 1));
      }
      if (code !== 200) {
        res.resume();
        return reject(new Error(`Download failed (HTTP ${code}).`));
      }
      const total = Number(res.headers['content-length'] ?? 0);
      let received = 0;
      const out = fs.createWriteStream(dest);
      res.on('data', (chunk: Buffer) => { received += chunk.length; onData(received, total); });
      res.on('error', reject);
      out.on('error', reject);
      out.on('finish', () => out.close(() => resolve()));
      res.pipe(out);
    });
    req.on('error', reject);
  });
}

let installing = false;

export async function installFfmpeg(settings: Settings, emit: (p: InstallProgress) => void): Promise<FfmpegStatus> {
  if (installing) return getFfmpegStatus(settings);
  installing = true;
  const dir = vendorDir();
  const zip = path.join(appRoot(), 'vendor', 'ffmpeg-download.zip');
  const extractDir = path.join(appRoot(), 'vendor', '_extract');

  try {
    fs.mkdirSync(path.dirname(zip), { recursive: true });
    fs.rmSync(extractDir, { recursive: true, force: true });

    let last = 0;
    await download(FFMPEG_URL, zip, (received, total) => {
      const now = Date.now();
      if (now - last > 150) { last = now; emit({ phase: 'download', received, total }); }
    });

    emit({ phase: 'extract', received: 0, total: 0, message: 'Extracting. This takes a minute.' });
    fs.mkdirSync(extractDir, { recursive: true });
    // tar.exe ships with Windows 10/11 and extracts zip files much faster than Expand-Archive.
    const t = await run('tar.exe', ['-xf', zip, '-C', extractDir], 10 * 60_000);
    if (!t.ok) throw new Error(`Extraction failed: ${t.stderr.slice(0, 300)}`);

    const inner = fs.readdirSync(extractDir).map(n => path.join(extractDir, n))
      .find(p => fs.existsSync(path.join(p, 'bin', 'ffmpeg.exe')));
    if (!inner) throw new Error('The downloaded archive did not contain bin\\ffmpeg.exe.');

    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.renameSync(path.join(inner, 'bin'), path.join(dir, 'bin'));

    emit({ phase: 'verify', received: 0, total: 0, message: 'Checking ffmpeg runs.' });
    const status = await getFfmpegStatus(settings);
    if (!status.installed) throw new Error(status.error ?? 'ffmpeg did not start after install.');
    emit({ phase: 'done', received: 0, total: 0 });
    return status;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    emit({ phase: 'error', received: 0, total: 0, message });
    return { installed: false, path: null, version: null, source: null, error: message };
  } finally {
    fs.rmSync(zip, { force: true });
    fs.rmSync(extractDir, { recursive: true, force: true });
    installing = false;
  }
}

/** Does a tiny real encode with every encoder. The only reliable way to know the GPU + driver work. */
export async function probeEncoders(ffmpeg: string): Promise<EncoderProbe[]> {
  const results: EncoderProbe[] = [];
  for (const id of PROBE_ENCODERS) {
    const r = await run(ffmpeg, [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=black:s=1280x720:r=30:d=0.2',
      '-frames:v', '3', '-pix_fmt', 'yuv420p', '-c:v', id, '-f', 'null', '-',
    ], 20_000);
    results.push({ id, available: r.ok, error: r.ok ? undefined : r.stderr.trim().split(/\r?\n/).pop() });
  }
  return results;
}
