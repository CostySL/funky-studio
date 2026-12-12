import { ChildProcess, spawn } from 'child_process';
import { app } from 'electron';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { TtsProgress, TtsResult, TtsStatus } from '../shared/types';
import { DEFAULT_VOICE, clampSpeed, isVoice } from '../shared/voices';
import { importOne } from './media';
import { appRoot, getSettings, userFile } from './settings';

// Text to speech with Kokoro, a neural voice model that runs on this computer. The program ships with the app;
// the model (about 90 MB, or 330 MB for high quality) downloads the first time it is needed. It runs in a
// separate process so a problem there can never take the editor down.

const runtimeDir = () => process.env.VID_KOKORO_RUNTIME || (app.isPackaged ? path.join(process.resourcesPath, 'kokoro-runtime') : path.join(__dirname, '..', '..', 'kokoro-runtime'));
const modelsDir = () => path.join(appRoot(), 'vendor', 'kokoro', 'models');
const dtypeOf = () => (getSettings().ttsQuality === 'high' ? 'fp32' : 'q8');
const modelFile = () => (getSettings().ttsQuality === 'high' ? 'model.onnx' : 'model_quantized.onnx');

function findModel(dir: string): boolean {
  if (!fs.existsSync(dir)) return false;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop()!;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.name === modelFile() && fs.statSync(p).size > 10_000_000) return true;
    }
  }
  return false;
}

export function ttsStatus(): TtsStatus {
  const runtime = fs.existsSync(path.join(runtimeDir(), 'worker.mjs')) && fs.existsSync(path.join(runtimeDir(), 'node_modules', 'kokoro-js'));
  const model = findModel(modelsDir());
  return { runtime, model, installed: runtime && model, quality: getSettings().ttsQuality };
}

// ---------- worker process ----------
interface Pending { resolve: () => void; reject: (e: Error) => void }
let worker: ChildProcess | null = null;
let workerDtype = '';
let ready: Promise<void> | null = null;
let onProgress: ((pct: number) => void) | null = null;
let idleTimer: NodeJS.Timeout | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function stopWorker(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  const w = worker;
  worker = null; ready = null;
  w?.kill();
  for (const p of pending.values()) p.reject(new Error('The voice engine was stopped.'));
  pending.clear();
}

function touch(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(stopWorker, 3 * 60_000);   // free the memory when not in use
}

function startWorker(): Promise<void> {
  const dtype = dtypeOf();
  if (worker && ready && workerDtype === dtype) { touch(); return ready; }
  stopWorker();
  workerDtype = dtype;
  fs.mkdirSync(modelsDir(), { recursive: true });
  const child = spawn(process.execPath, [path.join(runtimeDir(), 'worker.mjs')], {
    cwd: runtimeDir(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  worker = child;
  let err = '';
  child.stderr?.on('data', d => { err = (err + d).slice(-800); });
  child.stdout?.on('data', () => undefined);
  ready = new Promise<void>((resolve, reject) => {
    child.on('message', (m: { type: string; id?: number; pct?: number; message?: string }) => {
      if (m.type === 'started') child.send({ type: 'init', cacheDir: modelsDir(), dtype });
      else if (m.type === 'progress') onProgress?.(m.pct ?? 0);
      else if (m.type === 'ready') resolve();
      else if (m.type === 'done' && m.id !== undefined) { pending.get(m.id)?.resolve(); pending.delete(m.id); }
      else if (m.type === 'error') {
        const e = new Error(m.message ?? 'The voice engine failed.');
        if (m.id !== undefined) { pending.get(m.id)?.reject(e); pending.delete(m.id); } else reject(e);
      }
    });
    child.on('error', e => reject(e));
    child.on('exit', code => {
      if (worker === child) { worker = null; ready = null; }
      // The last stderr line is just "Node.js v20..."; the real reason is a few lines above it.
      const lines = err.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^Node\.js v/.test(l) && !/^at /.test(l));
      const why = lines.filter(l => /error|cannot|can't|not found|missing|dll|denied|failed/i.test(l)).slice(0, 2).join(' | ') || lines.slice(-2).join(' | ');
      try { fs.writeFileSync(userFile('voice-error.log'), err); } catch { /* the message below still shows it */ }
      reject(new Error(`The voice engine stopped (code ${code}). ${why} (full details: ${userFile('voice-error.log')})`));
      for (const p of pending.values()) p.reject(new Error('The voice engine stopped.'));
      pending.clear();
    });
  });
  ready.catch(() => undefined);
  touch();
  return ready;
}

/** First-time setup: starts the engine, which downloads the model if it is not there yet. */
export async function installTts(emit: (p: TtsProgress) => void): Promise<TtsStatus> {
  if (!ttsStatus().runtime) {
    emit({ phase: 'error', pct: 0, message: 'The voice engine is missing from this build. Run build-app.bat again (it needs internet once).' });
    return ttsStatus();
  }
  try {
    const had = ttsStatus().model;
    onProgress = pct => emit({ phase: 'download', pct, message: 'Downloading the voice model…' });
    emit({ phase: had ? 'loading' : 'download', pct: 0, message: had ? 'Loading the voice…' : 'Downloading the voice model…' });
    await startWorker();
    emit({ phase: 'done', pct: 1 });
  } catch (e) {
    stopWorker();
    emit({ phase: 'error', pct: 0, message: e instanceof Error ? e.message : String(e) });
  } finally { onProgress = null; }
  return ttsStatus();
}

export async function speak(text: string): Promise<TtsResult> {
  const clean = text.trim();
  if (!clean) return { ok: false, error: 'There is no text to speak.' };
  const s = getSettings();
  const voice = isVoice(s.ttsVoice) ? s.ttsVoice : DEFAULT_VOICE;
  const speed = Math.round(clampSpeed(s.ttsSpeed) * 100) / 100;

  const hash = crypto.createHash('sha1').update(`kokoro1|${clean}|${voice}|${speed}|${dtypeOf()}`).digest('hex').slice(0, 16);
  const dir = path.join(s.projectsDir, 'assets', 'voice');       // kept with the projects, not in the cache
  const out = path.join(dir, `${hash}.wav`);
  fs.mkdirSync(dir, { recursive: true });

  if (!fs.existsSync(out)) {
    const st = ttsStatus();
    if (!st.installed) return { ok: false, error: st.runtime ? 'The voice model is not downloaded yet. Open the Voice tab and press "Download the voices".' : 'The voice engine is missing from this build. Run build-app.bat again.' };
    try {
      await startWorker();
      const id = nextId++;
      const part = out + '.part';
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); stopWorker(); reject(new Error('The voice took too long and was stopped. Try again.')); }, 3 * 60_000);
        pending.set(id, { resolve: () => { clearTimeout(timer); resolve(); }, reject: e => { clearTimeout(timer); reject(e); } });
        worker!.send({ type: 'speak', id, text: clean, voice, speed, out: part });
      });
      fs.renameSync(part, out);
      touch();
    } catch (e) {
      fs.rmSync(out + '.part', { force: true });
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  const item = await importOne(out);
  if (!item) return { ok: false, error: 'The generated audio could not be read.' };
  return { ok: true, mediaId: item.id, durationSec: item.durationSec };
}

export function shutdownTts(): void { stopWorker(); }
