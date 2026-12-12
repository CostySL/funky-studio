import { spawn } from 'child_process';
import type { Project } from '../shared/types';
import { planSpeechAudio, type MediaLite } from '../shared/exportGraph';
import { resolveFfmpeg } from './ffmpeg';
import { listMedia } from './media';
import { getSettings } from './settings';

/** Writes the original sound of the video track, laid out on the timeline, as 16 kHz mono wav. */
export function assembleSpeech(project: Project, out: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const tools = resolveFfmpeg(getSettings());
  if (!tools) return Promise.resolve({ ok: false, error: 'FFmpeg is not installed.' });
  const lib = new Map<string, MediaLite>();
  for (const m of listMedia()) if (!m.missing) lib.set(m.id, { id: m.id, path: m.path, kind: m.kind, hasAudio: m.hasAudio, durationSec: m.durationSec, width: m.width, height: m.height });
  const plan = planSpeechAudio(project, lib, out);
  if (!plan) return Promise.resolve({ ok: false, error: 'None of the clips on the video track has sound to listen to.' });
  return new Promise(resolve => {
    const p = spawn(tools.ffmpeg, ['-y', '-hide_banner', '-v', 'error', ...plan.inputArgs, '-filter_complex', plan.graph, ...plan.outputArgs], { windowsHide: true });
    let err = '';
    p.stderr.on('data', d => { err += d; });
    p.on('error', e => resolve({ ok: false, error: e.message }));
    p.on('close', code => resolve(code === 0 ? { ok: true } : { ok: false, error: `Could not read the sound: ${err.trim().split(/\r?\n/).pop()}` }));
  });
}
