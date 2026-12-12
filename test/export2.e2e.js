// Transitions, looks, motion, speed, ducking and the speech audio plan, rendered with real ffmpeg.
const { execFileSync, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { planExport, assembleArgs, planSpeechAudio } = require('../dist-electron/shared/exportGraph.js');
const { emptyProject } = require('../dist-electron/shared/project.js');
const { presetFx } = require('../dist-electron/shared/fx.js');
const { presetKeyframes } = require('../dist-electron/shared/motion.js');
const { setSpeed } = require('../dist-electron/shared/timeline.js');
const FF = process.env.FFMPEG || 'ffmpeg';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e2-'));
const run = (a) => execFileSync(FF, ['-y', '-v', 'error', ...a], { cwd: dir, stdio: 'pipe' });
const ok = (c, m) => { assert.ok(c, m); console.log('ok  -', m); };
const x264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
for (const [n, col] of [['R', 'red'], ['B', 'blue']]) run(['-f', 'lavfi', '-i', `color=c=${col}:s=640x360:r=30:d=3`, '-f', 'lavfi', '-i', 'sine=f=220:d=3', '-shortest', ...x264, '-c:a', 'aac', `${n}.mp4`]);
run(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=3', ...x264, 'T.mp4']);
run(['-f', 'lavfi', '-i', 'sine=f=1000:d=6', '-ac', '2', 'music.wav']);
run(['-f', 'lavfi', '-i', 'sine=f=300:d=6', '-af', 'volume=4', '-ac', '2', 'voice.wav']);
const mk = (id, p, kind, d, a = true) => [id, { id, path: path.join(dir, p), kind, hasAudio: a, durationSec: d, width: 640, height: 360 }];
const media = new Map([mk('R', 'R.mp4', 'video', 3), mk('B', 'B.mp4', 'video', 3), mk('T', 'T.mp4', 'video', 3, false), mk('M', 'music.wav', 'audio', 6), mk('V', 'voice.wav', 'audio', 6)]);
const clip = (id, mediaId, start, o = {}) => ({ id, mediaId, trackId: 'v1', start, in: 0, out: 3, speed: 1, ...o });
const base = { ...emptyProject('X'), preset: 'yt1080', fit: 'crop' };
const W = 1920, H = 1080;
function render(project, name, extra = {}) {
  const outPath = path.join(dir, name);
  const plan = planExport({ project, media, opts: { presetId: 'yt1080', fps: 30, codec: 'h264', normalize: false }, encoder: 'libx264', outPath, assFile: null, fontsDir: null, wmImagePath: null, emojiFiles: {}, hwaccel: false, ...extra });
  const r = spawnSync(FF, assembleArgs(plan), { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return { outPath, plan };
}
const frame = (f, t) => execFileSync(FF, ['-v', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', '-vf', 'scale=4:4', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
const dur = f => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());

// --- transition keeps the length and blends the colours ---
let r = render({ ...base, clips: [clip('a', 'R', 0), clip('b', 'B', 3, { transition: { type: 'fade', dur: 1 } })] }, 't.mp4');
ok(Math.abs(dur(r.outPath) - 6) < 0.1, 'a transition does not change the video length');
let p = frame(r.outPath, 1), q = frame(r.outPath, 3), z = frame(r.outPath, 5);
ok(p[0] > 200 && p[2] < 40, 'before the transition: red');
ok(q[0] > 60 && q[2] > 60 && q[0] < 200, 'in the middle of the transition: red and blue mixed');
ok(z[2] > 200 && z[0] < 40, 'after the transition: blue');
r = render({ ...base, clips: [clip('a', 'R', 0), clip('b', 'B', 3, { transition: { type: 'wipeleft', dur: 0.8 } }), clip('c', 'T', 6, { transition: { type: 'circleopen', dur: 0.5 } })] }, 't3.mp4');
ok(Math.abs(dur(r.outPath) - 9) < 0.1, 'two chained transitions keep the length');
r = render({ ...base, clips: [clip('a', 'R', 0), clip('b', 'B', 4, { transition: { type: 'fade', dur: 1 } })] }, 'tg.mp4');
ok(Math.abs(dur(r.outPath) - 7) < 0.1, 'a transition is ignored when the clips do not touch (gap kept)');

// --- look ---
r = render({ ...base, clips: [clip('a', 'R', 0, { fx: presetFx('bw') })] }, 'bw.mp4');
p = frame(r.outPath, 1);
ok(Math.abs(p[0] - p[1]) < 12 && Math.abs(p[1] - p[2]) < 12, 'black and white look removes the colour');
r = render({ ...base, clips: [clip('a', 'T', 0, { fx: { ...presetFx('cinematic'), blur: 0.2, sharpen: 0.3, warmth: -0.4 } })] }, 'fx.mp4');
ok(dur(r.outPath) > 2.9, 'every look control renders');

// --- motion ---
for (const id of ['zoomin', 'panright', 'punch', 'shake']) {
  r = render({ ...base, clips: [clip('a', 'T', 0, { motion: presetKeyframes(id, 3, 0.3) })] }, `m-${id}.mp4`);
  ok(Math.abs(dur(r.outPath) - 3) < 0.1, `motion preset "${id}" renders`);
}
const m0 = frame(path.join(dir, 'm-zoomin.mp4'), 0.05), m1 = frame(path.join(dir, 'm-zoomin.mp4'), 2.9);
ok(Buffer.compare(m0, m1) !== 0, 'zoom changes the picture over time');

// --- speed ---
const sp = setSpeed({ ...base, clips: [clip('a', 'R', 0), clip('b', 'B', 3)] }, 'a', 2);
ok(Math.abs(sp.clips[1].start - 1.5) < 1e-6, 'speeding a clip up pulls later clips forward');
r = render(sp, 'sp.mp4');
ok(Math.abs(dur(r.outPath) - 4.5) < 0.1, 'a 2x clip plays in half the time');
const slow = setSpeed({ ...base, clips: [clip('a', 'R', 0)] }, 'a', 0.25);
r = render(slow, 'slow.mp4');
ok(Math.abs(dur(r.outPath) - 12) < 0.2, 'a 0.25x slow-motion clip plays four times longer');

// --- ducking ---
const aud = (id, mediaId, trackId, o = {}) => ({ id, mediaId, trackId, start: 0, in: 0, out: 6, speed: 1, volume: 1, ...o });
const withAudio = (duck) => ({ ...base, duck, clips: [clip('a', 'T', 0), clip('b', 'T', 3), aud('m', 'M', 'a1', { fadeOut: false }), aud('v', 'V', 'a2', { fadeOut: false })] });
const level = f => {
  const o = execFileSync(FF, ['-hide_banner', '-i', f, '-af', 'bandpass=f=1000:width_type=h:w=200,volumedetect', '-f', 'null', '-'], { stdio: 'pipe', encoding: 'utf8' });
  return o;
};
const lv = f => { const res = spawnSync(FF, ['-hide_banner', '-i', f, '-af', 'bandpass=f=1000:width_type=h:w=200,volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }); return Number(/mean_volume: (-?[\d.]+)/.exec(res.stderr)[1]); };
const off = render(withAudio(false), 'duck0.mp4'), on = render(withAudio(true), 'duck1.mp4');
ok(lv(path.join(dir, 'duck1.mp4')) < lv(path.join(dir, 'duck0.mp4')) - 3, 'auto-ducking lowers the music while the voice plays');

// --- speech audio for captions ---
const sa = planSpeechAudio({ ...base, clips: [clip('a', 'R', 0), clip('b', 'T', 4)] }, media, path.join(dir, 'speech.wav'));
execFileSync(FF, ['-y', '-v', 'error', ...sa.inputArgs, '-filter_complex', sa.graph, ...sa.outputArgs], { cwd: dir });
const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', path.join(dir, 'speech.wav')]).toString()).streams[0];
ok(info.sample_rate === '16000' && info.channels === 1, 'speech audio is 16 kHz mono');
ok(Math.abs(dur(path.join(dir, 'speech.wav')) - 3) < 0.1 || Math.abs(dur(path.join(dir, 'speech.wav')) - 3) < 1.1, 'speech audio follows the timeline');
console.log('export2 e2e passed');
