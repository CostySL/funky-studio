// Tests the voice engine plumbing (process, messages, caching) with a stand-in worker, since the real model needs a download.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), Module = require('node:module');
const ok = (c, m) => { assert.ok(c, m); console.log('ok  -', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-'));
const runtime = path.join(tmp, 'rt');
fs.mkdirSync(path.join(runtime, 'node_modules', 'kokoro-js'), { recursive: true });
fs.writeFileSync(path.join(runtime, 'worker.mjs'), `
import fs from 'node:fs';
let calls = 0;
process.on('message', async m => {
  if (m.type === 'init') {
    for (let i = 1; i <= 4; i++) process.send({ type: 'progress', pct: i / 4 });
    fs.mkdirSync(m.cacheDir + '/onnx-community/x/onnx', { recursive: true });
    fs.writeFileSync(m.cacheDir + '/onnx-community/x/onnx/' + (m.dtype === 'fp32' ? 'model.onnx' : 'model_quantized.onnx'), Buffer.alloc(11_000_000));
    process.send({ type: 'ready' });
  } else if (m.type === 'speak') {
    calls++;
    if (m.text.includes('FAIL')) { process.send({ type: 'error', id: m.id, message: 'boom' }); return; }
    const n = 2400; const b = Buffer.alloc(44 + n * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
    fs.writeFileSync(m.out, b); fs.writeFileSync(m.out + '.meta', JSON.stringify({ voice: m.voice, speed: m.speed, calls }));
    process.send({ type: 'done', id: m.id });
  }
});
process.send({ type: 'started' });
`);
process.env.VID_KOKORO_RUNTIME = runtime;

const settings = { ttsVoice: 'am_puck', ttsSpeed: 1.2, ttsQuality: 'standard', projectsDir: path.join(tmp, 'projects') };
const imported = [];
const stubs = {
  electron: { app: { isPackaged: false } },
  './settings': { getSettings: () => settings, appRoot: () => tmp },
  './media': { importOne: async p => { imported.push(p); return { id: 'm' + imported.length, durationSec: 0.1 }; } },
};
const load = Module._load;
Module._load = function (req, ...rest) { return stubs[req] ?? load.call(this, req, ...rest); };
const tts = require('../dist-electron/electron/tts.js');

(async () => {
  ok(tts.ttsStatus().runtime && !tts.ttsStatus().model && !tts.ttsStatus().installed, 'before the download: engine present, model missing');
  let r = await tts.speak('hello');
  ok(!r.ok && /not downloaded/.test(r.error), 'speaking before the download explains what to do');
  const prog = [];
  const st = await tts.installTts(p => prog.push(p));
  ok(st.installed, 'install downloads the model and reports it installed');
  ok(prog.some(p => p.phase === 'download' && p.pct === 0.5) && prog.at(-1).phase === 'done', 'download progress is reported');
  r = await tts.speak('hello there');
  ok(r.ok && r.mediaId === 'm1', 'a line is spoken and imported');
  const wav = imported[0];
  const meta = JSON.parse(fs.readFileSync(wav + '.part.meta', 'utf8'));
  ok(meta.voice === 'am_puck' && meta.speed === 1.2, 'the chosen voice and speed reach the engine');
  r = await tts.speak('hello there');
  ok(r.ok && JSON.parse(fs.readFileSync(wav + '.part.meta', 'utf8')).calls === 1, 'the same line is reused, not generated again');
  settings.ttsVoice = 'af_bella';
  await tts.speak('hello there');
  ok(imported[2] !== wav, 'a different voice makes a different file');
  settings.ttsVoice = 'Microsoft David Desktop';
  await tts.speak('hello there');
  ok(JSON.parse(fs.readFileSync(imported[3] + '.part.meta', 'utf8')).voice === 'af_heart', 'an old Windows voice setting falls back to Heart');
  r = await tts.speak('please FAIL now');
  ok(!r.ok && /boom/.test(r.error), 'an engine error comes back as a message, not a crash');
  r = await tts.speak('still works after an error');
  ok(r.ok, 'the engine keeps working after an error');
  r = await tts.speak('   ');
  ok(!r.ok, 'empty text is refused');
  tts.shutdownTts();
  console.log('tts tests passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
