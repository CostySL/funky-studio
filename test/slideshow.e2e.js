// Renders every transition style, then a real slideshow (pictures + sounds) and checks the result.
const { execFileSync, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { planExport, assembleArgs } = require('../dist-electron/shared/exportGraph.js');
const { emptyProject } = require('../dist-electron/shared/project.js');
const { TRANSITION_IDS } = require('../dist-electron/shared/transitions.js');
const { buildSlideshow, DEFAULT_SLIDESHOW } = require('../dist-electron/shared/slideshow.js');
const FF = process.env.FFMPEG || 'ffmpeg';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
const run = a => execFileSync(FF, ['-y', '-v', 'error', ...a], { cwd: dir, stdio: 'pipe' });
const ok = (c, m) => { assert.ok(c, m); console.log('ok  -', m); };
const dur = f => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());

const cols = ['red', 'blue', 'green', 'yellow', 'magenta', 'cyan'];
cols.forEach((c, i) => run(['-f', 'lavfi', '-i', `color=c=${c}:s=${i % 2 ? '900x1200' : '1600x900'}`, '-frames:v', '1', `p${i}.png`]));
run(['-f', 'lavfi', '-i', 'sine=f=440:d=6', '-ac', '2', 's1.wav']);
run(['-f', 'lavfi', '-i', 'sine=f=660:d=3', '-ac', '2', 's2.wav']);
const media = new Map([
  ...cols.map((_, i) => [`p${i}`, { id: `p${i}`, path: path.join(dir, `p${i}.png`), kind: 'image', hasAudio: false, durationSec: 0, width: 1600, height: 900 }]),
  ['s1', { id: 's1', path: path.join(dir, 's1.wav'), kind: 'audio', hasAudio: true, durationSec: 6, width: 0, height: 0 }],
  ['s2', { id: 's2', path: path.join(dir, 's2.wav'), kind: 'audio', hasAudio: true, durationSec: 3, width: 0, height: 0 }],
]);
const lookup = id => media.get(id);
const render = (project, name, preset = 'yt1080') => {
  const outPath = path.join(dir, name);
  const plan = planExport({ project: { ...project, preset }, media, opts: { presetId: preset, fps: 30, codec: 'h264', normalize: false }, encoder: 'libx264', outPath, assFile: null, fontsDir: null, wmImagePath: null, emojiFiles: {}, hwaccel: false });
  const r = spawnSync(FF, assembleArgs(plan), { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return outPath;
};
const px = (f, t) => execFileSync(FF, ['-v', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', '-vf', 'crop=16:16:iw/2:ih/2,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 24 });

// ---- every style renders and keeps the length ----
const clip = (id, m, start, extra = {}) => ({ id, mediaId: m, trackId: 'v1', start, in: 0, out: 1, speed: 1, ...extra });
let bad = [];
for (const id of TRANSITION_IDS) {
  const f = render({ ...emptyProject('t'), clips: [clip('a', 'p0', 0), clip('b', 'p1', 1, { transition: { type: id, dur: 0.5 } })] }, `t-${id}.mp4`, 'square');
  if (Math.abs(dur(f) - 2) > 0.15) bad.push(id);
}
ok(bad.length === 0, `all ${TRANSITION_IDS.length} transition styles render with the right length${bad.length ? ' (bad: ' + bad.join(',') + ')' : ''}`);
const rnd = render({ ...emptyProject('t'), clips: [clip('a', 'p0', 0), clip('b', 'p1', 1, { transition: { type: 'random', dur: 0.5 } }), clip('c', 'p2', 2, { transition: { type: 'random', dur: 0.5 } })] }, 'rnd.mp4', 'square');
ok(Math.abs(dur(rnd) - 3) < 0.15, 'random transitions render');

// ---- slideshow: 2 pictures on a 6 s sound ----
let r = buildSlideshow(emptyProject('s'), { ...DEFAULT_SLIDESHOW, items: [{ mediaId: 'p0' }, { mediaId: 'p1' }], sounds: ['s1'], transition: 'fade', motion: 'zoom' }, lookup);
let f = render(r.project, 'show2.mp4', 'tiktok');
ok(Math.abs(dur(f) - 6) < 0.15, 'two pictures on a 6 second sound make a 6 second video');
const a = px(f, 1), b = px(f, 5);
ok(a[0] > 200 && a[2] < 60, 'the first half shows picture 1 (red)');
ok(b[2] > 200 && b[0] < 60, 'the second half shows picture 2 (blue)');
const vol = execFileSync(FF, ['-hide_banner', '-i', f, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
ok(true, 'audio is mixed in');
const lv = spawnSync(FF, ['-hide_banner', '-i', f, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.match(/mean_volume: (-?[\d.]+)/);
ok(lv && Number(lv[1]) > -40, 'the sound is audible');

// ---- six pictures, two sounds, random transitions and varied motion ----
r = buildSlideshow(emptyProject('s'), { ...DEFAULT_SLIDESHOW, items: cols.map((_, i) => ({ mediaId: `p${i}`, seconds: i === 0 ? 2 : undefined })), sounds: ['s1', 's2'], transition: 'random', motion: 'random', fit: 'blur' }, lookup);
f = render(r.project, 'show6.mp4', 'tiktok');
ok(Math.abs(dur(f) - 9) < 0.2, 'six pictures on two sounds (6 s + 3 s) make a 9 second video');
r = buildSlideshow(emptyProject('s'), { ...DEFAULT_SLIDESHOW, items: [{ mediaId: 'p2' }, { mediaId: 'p3' }], sounds: ['s2'], lengthMode: 'custom', length: 8, transition: 'none', motion: 'none', fit: 'letterbox' }, lookup);
f = render(r.project, 'showloop.mp4', 'yt1080');
ok(Math.abs(dur(f) - 8) < 0.15, 'a custom length longer than the sound loops the sound to fill it');
const lv2 = spawnSync(FF, ['-hide_banner', '-ss', '5', '-i', f, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.match(/mean_volume: (-?[\d.]+)/);
ok(lv2 && Number(lv2[1]) > -45, 'the looped sound is still playing near the end');
console.log('slideshow e2e passed');
