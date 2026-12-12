const assert = require('node:assert/strict');
const { timedWords, chunks, tiktokAt } = require('../dist-electron/shared/captions.js');
const { buildAss, assTime, assColor } = require('../dist-electron/shared/ass.js');
const { normalizeProject, emptyProject, defaultTextStyle } = require('../dist-electron/shared/project.js');
const { PRESETS } = require('../dist-electron/shared/presets.js');
const T = require('../dist-electron/shared/timeline.js');
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m ?? ''} expected ${b}, got ${a}`);

// word timing covers the whole caption, in order, with no gaps
const item = { text: 'one two three four five six seven', start: 2, end: 9 };
const w = timedWords(item);
assert.equal(w.length, 7); near(w[0].start, 2); near(w[6].end, 9);
for (let i = 1; i < w.length; i++) near(w[i].start, w[i - 1].end, 'contiguous');
const cs = chunks(item); assert.equal(cs.length, 3); assert.equal(cs[0].words.length, 3); assert.equal(cs[2].words.length, 1);

// tiktok state: right chunk, right active word, nothing outside the span
assert.equal(tiktokAt(item, 1.9), null); assert.equal(tiktokAt(item, 9.0), null);
const st = tiktokAt(item, 2.01); assert.deepEqual(st.map(x => x.text), ['one', 'two', 'three']); assert.deepEqual(st.map(x => x.active), [true, false, false]);
assert.equal(tiktokAt(item, 8.9).map(x => x.text).join(' '), 'seven');

// ASS formatting
assert.equal(assTime(3661.5), '1:01:01.50'); assert.equal(assTime(0.999), '0:00:01.00');
assert.equal(assColor('#FF8800'), '&H000088FF'); // BGR with alpha 00

// ASS content
const style = defaultTextStyle(true);
const ass = buildAss([{ id: '1', kind: 'caption', text: 'Hi {there}\nfriend', start: 1, end: 3, style }], null, 1080, 1920, 10);
assert.ok(ass.includes('PlayResX: 1080') && ass.includes('PlayResY: 1920'));
assert.ok(ass.includes('Dialogue: 0,0:00:01.00,0:00:03.00,T0') && ass.includes('Hi (there)\\Nfriend'), 'braces escaped, newline converted');
assert.ok(ass.includes('\\pos(540,1344)'), 'positioned at 50% / 70%');
assert.equal(buildAss([], null, 1080, 1920, 10), null, 'nothing to draw -> no file');
// captions past the end of the video are cut or dropped
const late = buildAss([{ id: '1', kind: 'text', text: 'x', start: 12, end: 14, style }], null, 1080, 1920, 10);
assert.equal(late, null);
const tt = buildAss([{ id: '1', kind: 'caption', text: 'a b c d', start: 0, end: 4, style: { ...style, look: 'tiktok' } }], null, 1080, 1920, 4);
assert.equal(tt.split('\n').filter(l => l.startsWith('Dialogue')).length, 4, 'one event per word');
assert.ok(tt.includes('A') && tt.includes('\\1c&H00D6FF&') === false && tt.includes('\\1c&HD6FF&') || tt.includes('\\1c&H'), 'highlight colour tag present');
// text watermark: corner alignment + opacity
const wm = { text: '@me', font: 'Arial', color: '#FFFFFF', corner: 'br', scale: 3, opacity: 0.5, margin: 3, whole: true, start: 0, end: 0 };
const w1 = buildAss([], wm, 1920, 1080, 20);
assert.ok(w1.includes('Dialogue: 1,0:00:00.00,0:00:20.00,WM') && w1.includes('\\1a&H80&'), 'whole video, 50% opacity');
assert.ok(/Style: WM,Arial,[\d.]+,.*,3,\d+,\d+,\d+,1/.test(w1.replace(/\r/g, '')), 'bottom-right alignment = 3');

// old project files get upgraded
const old = { version: 1, name: 'Old', fps: 30, aspect: '9:16', tracks: [{ id: 'v1', kind: 'video', name: 'Video' }, { id: 'a1', kind: 'audio', name: 'Audio' }], clips: [] };
const n = normalizeProject(old);
assert.equal(n.preset, 'tiktok'); assert.equal(n.fit, 'crop'); assert.deepEqual(n.texts, []); assert.ok(n.tracks.some(t => t.id === 'a2'), 'Voice track added');
assert.equal(n.watermarkImage, null);

// audio never lengthens the video; looping audio fills to the end of the video
let p = emptyProject();
p = T.addClip(p, { id: 'V', kind: 'video', durationSec: 10 }, 'v1').project;
const a = T.addClip(p, { id: 'M', kind: 'audio', durationSec: 60 }, 'a1', 0, T.AUDIO_DEFAULTS); p = a.project;
near(T.projectDuration(p), 10, 'a 60s song does not extend a 10s video');
const song = p.clips.find(c => c.id === a.clipId);
near(T.audioEffectiveLength(song, 10), 10, 'long song is cut at the end of the video');
const short = { ...song, out: 5, loop: true };
near(T.audioEffectiveLength(short, 10), 10, 'a looped 5s sound runs for the whole video');
near(T.audioEffectiveLength({ ...short, loop: false }, 10), 5, 'not looped: plays once');
near(T.audioEffectiveLength({ ...short, start: 4 }, 10), 6, 'looped from 4s runs to the end');
const patched = T.patchClips(p, [a.clipId], { volume: 1.5, loop: true });
assert.equal(patched.clips.find(c => c.id === a.clipId).volume, 1.5);

// every preset is sane
for (const pr of Object.values(PRESETS)) { assert.ok(pr.w % 2 === 0 && pr.h % 2 === 0, pr.id + ' even size'); assert.ok(pr.maxrateM > 0); }
console.log('captions/ass/project/audio: all tests passed');
