// Renders real clips with a yellow caption burned in and checks that Remove really hides it.
const { execFileSync, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { planExport, assembleArgs } = require('../dist-electron/shared/exportGraph.js');
const { emptyProject } = require('../dist-electron/shared/project.js');
const { newRegion } = require('../dist-electron/shared/cleanup.js');
const FF = process.env.FFMPEG || 'ffmpeg';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-'));
const ok = (c, m) => { assert.ok(c, m); console.log('ok  -', m); };
const src = path.join(dir, 'src.mp4');
// dark blue-grey picture with a yellow, black-outlined caption
let r = spawnSync(FF, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x203040:s=640x360:r=25:d=4', '-vf',
  "drawtext=text='HELLO CAPTION':fontcolor=0xFFE000:fontsize=44:x=(w-tw)/2:y=270:borderw=3:bordercolor=black,format=yuv420p", '-t', '4', src], { encoding: 'utf8' });
assert.equal(r.status, 0, r.stderr);
const media = new Map([['m', { id: 'm', path: src, kind: 'video', hasAudio: false, durationSec: 4, width: 640, height: 360 }]]);
const render = (clip, name, preset = 'yt1080') => {
  const project = { ...emptyProject('c'), preset, fit: 'crop', clips: [{ id: 'c', mediaId: 'm', trackId: 'v1', start: 0, in: 0, out: 4, speed: 1, ...clip }] };
  const outPath = path.join(dir, name);
  const plan = planExport({ project, media, opts: { presetId: preset, fps: 25, codec: 'h264', normalize: false }, encoder: 'libx264', outPath, assFile: null, fontsDir: null, wmImagePath: null, emojiFiles: {}, hwaccel: false });
  const x = spawnSync(FF, assembleArgs(plan), { cwd: dir, encoding: 'utf8' });
  assert.equal(x.status, 0, x.stderr);
  return outPath;
};
// share of near-yellow pixels in the caption area of the 1920x1080 frame at time t
const yellow = (f, t) => {
  const b = execFileSync(FF, ['-v', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', '-vf', 'crop=1200:240:360:720,scale=300:60', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 24 });
  let n = 0;
  for (let i = 0; i < b.length; i += 3) if (b[i] > 180 && b[i + 1] > 150 && b[i + 2] < 100) n++;
  return n;
};
const box = { x: 0.1, y: 0.7, w: 0.8, h: 0.25 };

const plain = render({}, 'plain.mp4');
ok(yellow(plain, 1) > 150, 'sanity: the untouched video shows the yellow caption');
for (const method of ['fill', 'blur', 'bar']) {
  const f = render({ cleanup: [{ ...newRegion('r'), ...box, method }] }, `${method}.mp4`);
  ok(yellow(f, 1) < 10, `${method}: caption is gone`);
}
const col = render({ cleanup: [{ ...newRegion('r'), ...box, color: '#FFE000', grow: 5 }] }, 'colour.mp4');
ok(yellow(col, 1) < 10, 'fill with the caption colour picked: letters are gone');
// colour mode keeps the background: a pixel far from the text must be unchanged
const bgc = f => execFileSync(FF, ['-v', 'error', '-ss', '1', '-i', f, '-frames:v', '1', '-vf', 'crop=8:8:40:900,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])[0];
ok(Math.abs(bgc(col) - bgc(plain)) < 3, 'the rest of the picture is untouched');

// time range: hide only from 2 s to 3 s
const part = render({ cleanup: [{ ...newRegion('r'), ...box, from: 2, to: 3 }] }, 'part.mp4');
ok(yellow(part, 1) > 150 && yellow(part, 2.5) < 10 && yellow(part, 3.5) > 150, 'a time range hides the caption only inside it');

// trim + speed: clip plays source 1..3 at 2x (1 s long), region covers source 2..3 => the second half of the clip
const sp = render({ in: 1, out: 3, speed: 2, cleanup: [{ ...newRegion('r'), ...box, from: 2, to: 3 }] }, 'speed.mp4');
ok(yellow(sp, 0.25) > 150 && yellow(sp, 0.75) < 10, 'source-time ranges survive trimming and speed changes');

// four boxes at once still render
const four = render({ cleanup: [0, 1, 2, 3].map(i => ({ ...newRegion('r' + i), ...box, x: 0.1 + i * 0.01, method: ['fill', 'blur', 'bar', 'fill'][i], color: i === 3 ? '#FFE000' : null })) }, 'four.mp4');
ok(yellow(four, 1) < 10, 'four boxes together render');

// box touching the frame edge
const edge = render({ cleanup: [{ ...newRegion('r'), x: 0, y: 0.7, w: 1, h: 0.3 }] }, 'edge.mp4');
ok(yellow(edge, 1) < 10, 'a box that touches the frame edge works');
console.log('cleanup e2e passed');
