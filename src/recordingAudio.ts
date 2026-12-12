// Sound for screen recordings. The recorder (in the main process) asks this window to start and stop,
// and this window sends the sound back in small pieces. System sound is the whole Windows output (loopback).
import type { RecAudioCmd } from '../shared/types';

declare global { interface Window { __recAudio?: (cmd: RecAudioCmd) => Promise<{ ok: boolean; message?: string }> } }

interface Live { seg: number; ctx: AudioContext; rec: MediaRecorder; tracks: MediaStreamTrack[]; chain: Promise<void> }
let live: Live | null = null;

async function start(c: RecAudioCmd): Promise<{ ok: boolean; message?: string }> {
  if (live) await stop();
  const tracks: MediaStreamTrack[] = [];
  const ctx = new AudioContext({ sampleRate: 48000 });
  const dest = ctx.createMediaStreamDestination();
  let sources = 0;
  try {
    if (c.audio === 'system' || c.audio === 'both') {
      const sys = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      sys.getVideoTracks().forEach(t => t.stop());                 // only the sound is wanted
      const a = sys.getAudioTracks();
      if (!a.length) throw new Error('Windows gave no system sound');
      tracks.push(...a);
      const g = ctx.createGain(); g.gain.value = c.systemGain;
      ctx.createMediaStreamSource(new MediaStream(a)).connect(g).connect(dest);
      sources++;
    }
    if (c.audio === 'mic' || c.audio === 'both') {
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: c.micId ? { exact: c.micId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      tracks.push(...mic.getAudioTracks());
      const g = ctx.createGain(); g.gain.value = c.micGain;
      ctx.createMediaStreamSource(mic).connect(g).connect(dest);
      sources++;
    }
    if (!sources) throw new Error('no sound source');
    const rec = new MediaRecorder(dest.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 192000 });
    const l: Live = { seg: c.seg, ctx, rec, tracks, chain: Promise.resolve() };
    rec.ondataavailable = e => {
      if (!e.data.size) return;
      const blob = e.data;
      l.chain = l.chain.then(() => blob.arrayBuffer()).then(b => window.api.recChunk(l.seg, b));   // in order
    };
    rec.start(1000);
    live = l;
    return { ok: true };
  } catch (e) {
    tracks.forEach(t => t.stop());
    void ctx.close();
    return { ok: false, message: (e as Error).message };
  }
}

async function stop(): Promise<{ ok: boolean }> {
  const l = live;
  if (!l) return { ok: true };
  live = null;
  await new Promise<void>(res => { l.rec.onstop = () => res(); try { l.rec.stop(); } catch { res(); } });
  await l.chain;
  l.tracks.forEach(t => t.stop());
  void l.ctx.close();
  return { ok: true };
}

export function installRecordingAudio(): void {
  window.__recAudio = c => (c.cmd === 'start' ? start(c) : stop());
}
