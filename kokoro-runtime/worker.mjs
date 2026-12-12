// Runs the Kokoro voice model in its own process, so a problem here can never take the editor down.
// Talks to the app over the IPC channel. Messages in: init, speak. Messages out: progress, ready, done, error.
import fs from 'node:fs';
import { KokoroTTS, TextSplitterStream } from 'kokoro-js';
import { synth } from './synth.mjs';
import { env } from '@huggingface/transformers';

const send = m => { try { process.send(m); } catch { /* app is gone */ } };
let tts = null;

function wav(samples, rate) {            // 16-bit mono PCM
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}

process.on('message', async m => {
  try {
    if (m.type === 'init') {
      env.cacheDir = m.cacheDir;
      const files = new Map();
      tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
        dtype: m.dtype, device: 'cpu',
        progress_callback: p => {
          if (p.status === 'progress' && p.total) {
            files.set(p.file, { loaded: p.loaded, total: p.total });
            let l = 0, t = 0; for (const f of files.values()) { l += f.loaded; t += f.total; }
            send({ type: 'progress', pct: t ? l / t : 0 });
          }
        },
      });
      send({ type: 'ready' });
    } else if (m.type === 'speak') {
      if (!tts) throw new Error('The voice model is not loaded.');
      const { samples: all, rate } = await synth(tts, TextSplitterStream, m.text, { voice: m.voice, speed: m.speed });
      fs.writeFileSync(m.out, wav(all, rate));
      send({ type: 'done', id: m.id });
    }
  } catch (e) {
    send({ type: 'error', id: m.id, message: String((e && e.message) || e) });
  }
});
send({ type: 'started' });
