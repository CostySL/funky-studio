// Renders a video with two animated emojis and checks they appear where and when expected.
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { planExport, assembleArgs } = require('../dist-electron/shared/exportGraph.js');
const { emptyProject } = require('../dist-electron/shared/project.js');
const { EMOJIS } = require('../dist-electron/shared/emojis.js');
const FF = process.env.FFMPEG || 'ffmpeg';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emo-'));
const run = (a, o = {}) => execFileSync(FF, ['-y', '-v', 'error', ...a], { cwd: dir, stdio: 'pipe', ...o });
const ok = (c, m) => { assert.ok(c, m); console.log('ok  -', m); };

run(['-f', 'lavfi', '-i', 'color=c=black:s=1280x720:r=30:d=4', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', 'A.mp4']);
const media = new Map([['A', { id: 'A', path: path.join(dir, 'A.mp4'), kind: 'video', hasAudio: true, durationSec: 4, width: 1280, height: 720 }]]);
const emojiFiles = Object.fromEntries(EMOJIS.map(e => [e.id, path.resolve(__dirname, '..', 'public', 'emoji', e.file)]));
const project = { ...emptyProject('E'), preset: 'yt1080', clips: [{ id: 'c', mediaId: 'A', trackId: 'v1', start: 0, in: 0, out: 4, speed: 1 }],
  emojis: [
    { id: 'e1', emoji: 'rofl', start: 1, end: 3, x: 0.2, y: 0.3, size: 15 },
    { id: 'e2', emoji: 'cry', start: 0, end: 4, x: 0.8, y: 0.75, size: 10 },
  ] };
const plan = planExport({ project, media, opts: { presetId: 'yt1080', fps: 30, codec: 'h264', normalize: false }, encoder: 'libx264', outPath: path.join(dir, 'out.mp4'), assFile: null, fontsDir: null, wmImagePath: null, emojiFiles, hwaccel: false });
const t0 = Date.now();
run(assembleArgs(plan));
console.log('render', (Date.now() - t0) / 1000, 's', plan.warnings);
ok(plan.warnings.length === 0, 'no warnings');

// grab frames as raw rgb and measure non-black pixels in the expected regions
const frame = t => execFileSync(FF, ['-v', 'error', '-ss', String(t), '-i', path.join(dir, 'out.mp4'), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
const W = 1920, H = 1080;
const lit = (buf, cx, cy, size) => {
  let n = 0; const x0 = Math.round(cx * W - size / 2), y0 = Math.round(cy * H - size / 2);
  for (let y = y0; y < y0 + size; y += 2) for (let x = x0; x < x0 + size; x += 2) { const i = (y * W + x) * 3; if (buf[i] + buf[i + 1] + buf[i + 2] > 60) n++; }
  return n;
};
const s1 = Math.round(W * 0.15), s2 = Math.round(W * 0.1);
const early = frame(0.5), mid = frame(2), late = frame(3.5);
ok(lit(early, 0.2, 0.3, s1) === 0, 'emoji 1 is not shown before its start');
ok(lit(mid, 0.2, 0.3, s1) > 500, 'emoji 1 is shown at its position while active');
ok(lit(late, 0.2, 0.3, s1) === 0, 'emoji 1 is gone after its end');
ok(lit(early, 0.8, 0.75, s2) > 300 && lit(late, 0.8, 0.75, s2) > 300, 'emoji 2 is shown for the whole video');
ok(lit(mid, 0.5, 0.5, 100) === 0, 'nothing is drawn elsewhere');
// the animation moves: two frames 0.5s apart differ
const a = frame(1.5), b = frame(2.0);
let diff = 0; for (let i = 0; i < a.length; i += 7) if (Math.abs(a[i] - b[i]) > 20) diff++;
ok(diff > 200, 'the emoji is animated');
