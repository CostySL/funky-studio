// Renders a video with GIFs laid on top and checks loop / play once / hold, size, opacity and quality modes.
const { execFileSync, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { planExport, assembleArgs } = require('../dist-electron/shared/exportGraph.js');
const { emptyProject } = require('../dist-electron/shared/project.js');
const FF = process.env.FFMPEG || 'ffmpeg';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gif-'));
const ok = (c, m) => { assert.ok(c, m); console.log('ok  -', m); };
const ff = a => { const r = spawnSync(FF, ['-y', '-v', 'error', ...a], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };

ff(['-f', 'lavfi', '-i', 'color=c=0x202020:s=640x360:r=25:d=6', '-pix_fmt', 'yuv420p', 'bg.mp4']);
// 2 s GIF: red for the first second, green for the second, with a transparent border
ff(['-f', 'lavfi', '-i', 'color=c=red:s=100x100:r=10:d=1', '-f', 'lavfi', '-i', 'color=c=lime:s=100x100:r=10:d=1', '-filter_complex', '[0][1]concat=n=2:v=1:a=0,pad=140:140:20:20:color=black@0,format=rgba,split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse=alpha_threshold=128', 'g.gif']);
const media = new Map([['m', { id: 'm', path: path.join(dir, 'bg.mp4'), kind: 'video', hasAudio: false, durationSec: 6, width: 640, height: 360 }]]);
const gif = extra => ({ id: 'g', path: path.join(dir, 'g.gif'), name: 'g.gif', w: 140, h: 140, dur: 2, start: 1, end: 5, x: 0.5, y: 0.5, size: 20, play: 'loop', speed: 1, opacity: 1, quality: 'original', ...extra });
const render = (g, name, files) => {
  const project = { ...emptyProject('g'), preset: 'yt1080', clips: [{ id: 'c', mediaId: 'm', trackId: 'v1', start: 0, in: 0, out: 6, speed: 1 }], gifs: g ? [g] : [] };
  const out = path.join(dir, name);
  const plan = planExport({ project, media, opts: { presetId: 'yt1080', fps: 25, codec: 'h264', normalize: false }, encoder: 'libx264', outPath: out, assFile: null, fontsDir: null, wmImagePath: null, emojiFiles: {}, gifFiles: files ?? (g ? { g: g.path } : {}), hwaccel: false });
  const r = spawnSync(FF, assembleArgs(plan), { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return out;
};
// colour at the centre of the 1920x1080 frame at time t
const mid = (f, t) => { const b = execFileSync(FF, ['-v', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', '-vf', 'crop=8:8:956:536,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 24 }); return [b[0], b[1], b[2]]; };
const red = c => c[0] > 180 && c[1] < 80, green = c => c[1] > 180 && c[0] < 80, bg = c => c[0] < 70 && c[1] < 70 && c[2] < 70;

let f = render(gif(), 'loop.mp4');
ok(bg(mid(f, 0.5)), 'nothing shows before the start time');
ok(red(mid(f, 1.5)), 'first second of the GIF is red');
ok(green(mid(f, 2.5)), 'second second is green');
ok(red(mid(f, 3.5)) && green(mid(f, 4.5)), 'loop: it repeats while it is on screen');
ok(bg(mid(f, 5.5)), 'it disappears after the end time');

f = render(gif({ play: 'once' }), 'once.mp4');
ok(green(mid(f, 2.5)) && bg(mid(f, 3.5)), 'play once: it vanishes after one pass');
f = render(gif({ play: 'hold' }), 'hold.mp4');
ok(green(mid(f, 3.5)) && green(mid(f, 4.8)), 'hold: it freezes on the last frame until the end time');
f = render(gif({ speed: 2 }), 'fast.mp4');
ok(red(mid(f, 1.25)) && green(mid(f, 1.75)) && red(mid(f, 2.25)), 'speed 2x plays a pass in one second');
f = render(gif({ opacity: 0.5 }), 'op.mp4');
const o = mid(f, 1.5);
ok(o[0] > 100 && o[0] < 190 && o[1] < 60 && o[0] < 200, 'opacity blends the GIF with the video');
for (const quality of ['clean', 'sharp']) {
  f = render(gif({ quality }), `${quality}.mp4`);
  ok(red(mid(f, 1.5)) && green(mid(f, 2.5)), `${quality} quality keeps the colours`);
  // the transparent border must stay see-through, so a pixel just outside the picture shows the video
  const edge = execFileSync(FF, ['-v', 'error', '-ss', '1.5', '-i', f, '-frames:v', '1', '-vf', 'crop=4:4:958:373,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])[0];
  ok(edge < 90, `${quality} quality keeps the transparent border transparent`);
}
f = render(gif({ size: 50, x: 0.25, y: 0.25 }), 'big.mp4');
const q = execFileSync(FF, ['-v', 'error', '-ss', '1.5', '-i', f, '-frames:v', '1', '-vf', 'crop=8:8:476:266,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])[0];
ok(q > 180, 'size and position are respected');
f = render(gif({ path: path.join(dir, 'nope.gif') }), 'miss.mp4', {});
ok(fs.existsSync(f), 'a GIF whose file is missing is skipped, the export still finishes');
console.log('gif e2e passed');
