import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as https from 'https';
import * as path from 'path';
import type { Project, WhisperProgress, WhisperResult, WhisperStatus } from '../shared/types';
import { assembleSpeech } from './speechAudio';
import { captionsFromWhisper } from '../shared/whisper';
import { download } from './ffmpeg';
import { run } from './run';
import { appRoot, getSettings } from './settings';

// Automatic captions with whisper.cpp. The program and the English model are downloaded the first time they are
// needed (about 150 MB for the default model). Everything runs on this computer.

const root = () => path.join(appRoot(), 'vendor', 'whisper');
const engineDir = () => path.join(root(), 'bin');
const modelPath = (name: string) => path.join(root(), 'models', `ggml-${name}.bin`);
const MODEL_URL = (name: string) => `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${name}.bin`;

function findExe(dir: string): string | null {
  if (!fs.existsSync(dir)) return null;
  const stack = [dir];
  let fallback: string | null = null;
  while (stack.length) {
    const d = stack.pop()!;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.name.toLowerCase() === 'whisper-cli.exe') return p;
      else if (e.name.toLowerCase() === 'main.exe') fallback = p;
    }
  }
  return fallback;
}

export function whisperStatus(): WhisperStatus {
  const name = getSettings().whisperModel;
  const engine = !!findExe(engineDir());
  const model = fs.existsSync(modelPath(name)) && fs.statSync(modelPath(name)).size > 10_000_000;
  return { installed: engine && model, engine, model, modelName: name, dir: root() };
}

function getJson(url: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'vid-editor', Accept: 'application/vnd.github+json' } }, res => {
      let body = '';
      res.on('data', c => { body += c; });
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
      res.on('error', reject);
    }).on('error', reject);
  });
}

/** Newest whisper.cpp release that ships the plain Windows x64 build. */
async function engineUrl(): Promise<string> {
  const rel = await getJson('https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=30') as { assets?: { name: string; browser_download_url: string }[] }[];
  if (Array.isArray(rel)) {
    for (const r of rel) {
      const a = r.assets?.find(x => x.name === 'whisper-bin-x64.zip');
      if (a) return a.browser_download_url;
    }
  }
  throw new Error('Could not find a Windows build of whisper.cpp to download. You can unzip one into ' + engineDir() + ' yourself (it needs whisper-cli.exe).');
}

let busy = false;
let child: ChildProcess | null = null;
let cancelled = false;

export async function installWhisper(emit: (p: WhisperProgress) => void): Promise<WhisperStatus> {
  if (busy) return whisperStatus();
  busy = true;
  try {
    const st = whisperStatus();
    if (!st.engine) {
      emit({ phase: 'download', pct: 0, message: 'Downloading the speech engine…' });
      const zip = path.join(root(), 'engine.zip');
      fs.mkdirSync(root(), { recursive: true });
      await download(await engineUrl(), zip, (r, t) => emit({ phase: 'download', pct: t ? (r / t) * 0.15 : 0, message: 'Downloading the speech engine…' }));
      emit({ phase: 'extract', pct: 0.15, message: 'Unpacking…' });
      fs.rmSync(engineDir(), { recursive: true, force: true });
      fs.mkdirSync(engineDir(), { recursive: true });
      const t = await run('tar.exe', ['-xf', zip, '-C', engineDir()], 5 * 60_000);
      fs.rmSync(zip, { force: true });
      if (!t.ok || !findExe(engineDir())) throw new Error('The speech engine download did not contain whisper-cli.exe.');
    }
    if (!st.model) {
      const name = getSettings().whisperModel;
      fs.mkdirSync(path.dirname(modelPath(name)), { recursive: true });
      const part = modelPath(name) + '.part';
      await download(MODEL_URL(name), part, (r, t) => emit({ phase: 'download', pct: 0.15 + (t ? r / t : 0) * 0.85, message: `Downloading the ${name} speech model…` }));
      fs.renameSync(part, modelPath(name));
    }
    emit({ phase: 'done', pct: 1 });
  } catch (e) {
    emit({ phase: 'error', pct: 0, message: e instanceof Error ? e.message : String(e) });
  } finally { busy = false; }
  return whisperStatus();
}

export function cancelWhisper(): void { cancelled = true; child?.kill(); }

export async function transcribe(project: Project, emit: (p: WhisperProgress) => void): Promise<WhisperResult> {
  const st = whisperStatus();
  if (!st.installed) return { ok: false, error: 'The speech engine is not installed yet.' };
  const exe = findExe(engineDir())!;
  const work = path.join(path.dirname(root()), 'whisper-work');
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  cancelled = false;
  try {
    emit({ phase: 'transcribe', pct: 0, message: 'Preparing the sound…' });
    const wav = path.join(work, 'speech.wav');
    const a = await assembleSpeech(project, wav);
    if (!a.ok) return { ok: false, error: a.error };

    const threads = Math.max(2, Math.floor((require('os').cpus().length || 4) / 2));
    const args = ['-m', modelPath(st.modelName), '-f', wav, '-oj', '-of', path.join(work, 'out'), '-l', 'en', '-ml', '1', '-sow', '-t', String(threads), '-pp', '-np'];
    emit({ phase: 'transcribe', pct: 0.02, message: 'Listening…' });
    const err = await new Promise<string | null>(resolve => {
      const p = spawn(exe, args, { windowsHide: true, cwd: path.dirname(exe) });
      child = p;
      let tail = '';
      const onData = (d: Buffer) => {
        const s = d.toString(); tail = (tail + s).slice(-600);
        const m = [...s.matchAll(/progress\s*=\s*(\d+)%/g)].pop();
        if (m) emit({ phase: 'transcribe', pct: 0.02 + (Number(m[1]) / 100) * 0.96, message: 'Listening…' });
      };
      p.stdout.on('data', onData); p.stderr.on('data', onData);
      p.on('error', e => resolve(e.message));
      p.on('close', code => resolve(code === 0 ? null : cancelled ? 'cancelled' : `The speech engine stopped (code ${code}). ${tail.trim().split(/\r?\n/).pop() ?? ''}`));
    });
    child = null;
    if (err) return { ok: false, error: err === 'cancelled' ? 'Cancelled.' : err };
    const json = JSON.parse(fs.readFileSync(path.join(work, 'out.json'), 'utf8'));
    const captions = captionsFromWhisper(json);
    emit({ phase: 'done', pct: 1 });
    return { ok: true, captions };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
