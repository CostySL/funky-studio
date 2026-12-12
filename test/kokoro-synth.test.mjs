// Checks the sentence stream finishes (a plain string never does). Uses a stand-in model; needs the voice engine installed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const rt = process.env.KOKORO_RUNTIME_DIR || path.resolve('kokoro-runtime');
if (!fs.existsSync(path.join(rt, 'node_modules', 'kokoro-js'))) { console.log('skipped: voice engine not installed (npm run prepare:voices)'); process.exit(0); }
const req = p => import(pathToFileURL(path.join(rt, 'node_modules', ...p.split('/'), 'dist', p.startsWith('kokoro') ? 'kokoro.js' : 'transformers.node.mjs')).href);
const { KokoroTTS, TextSplitterStream } = await req('kokoro-js');
const { Tensor } = await req('@huggingface/transformers');
const { synth } = await import(pathToFileURL(path.resolve('scripts', 'kokoro-synth.mjs')).href);
const tokenizer = s => ({ input_ids: new Tensor('int64', BigInt64Array.from([0n, ...[...s].map(c => BigInt(c.charCodeAt(0) % 100)), 0n]), [1, s.length + 2]) });
const tts = new KokoroTTS(async () => ({ waveform: { data: new Float32Array(2400) } }), tokenizer);
const out = await Promise.race([synth(tts, TextSplitterStream, 'Hello there. This is a test. And one more!', { voice: 'af_heart', speed: 1 }), new Promise(r => setTimeout(() => r('TIMEOUT'), 10000))]);
assert.notEqual(out, 'TIMEOUT', 'speech finished');
assert.ok(out.samples.length > 2400 * 3, 'three sentences joined');
console.log('ok  - a spoken line finishes and joins its sentences');
const one = await Promise.race([synth(tts, TextSplitterStream, 'No full stop here', { voice: 'af_heart', speed: 1 }), new Promise(r => setTimeout(() => r('TIMEOUT'), 10000))]);
assert.notEqual(one, 'TIMEOUT', 'text without a full stop finished');
console.log('ok  - text without a full stop finishes too');
console.log('kokoro synth test passed');
process.exit(0);
