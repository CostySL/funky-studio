// End-to-end render test. Needs ffmpeg + ffprobe on PATH (or FFMPEG / FFPROBE env vars).
// Builds media, renders a project with every feature, and checks the output file.
const { execFileSync, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { planExport, assembleArgs } = require('../dist-electron/shared/exportGraph.js');
const { buildAss } = require('../dist-electron/shared/ass.js');
const { emptyProject } = require('../dist-electron/shared/project.js');
const { defaultTextStyle } = require('../dist-electron/shared/project.js');
const { PRESETS } = require('../dist-electron/shared/presets.js');

const FF = process.env.FFMPEG || 'ffmpeg', FP = process.env.FFPROBE || 'ffprobe';
const dir = process.env.E2E_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-'));
fs.mkdirSync(dir, { recursive: true });
const run = (args, o = {}) => execFileSync(FF, ['-y', '-v', 'error', ...args], { cwd: dir, stdio: 'pipe', ...o });
const probe = f => JSON.parse(execFileSync(FP, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', f], { cwd: dir }).toString());
const ok = (c, m) => { assert.ok(c, m); console.log('ok  -', m); };

// ---------- source media ----------
const x264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
run(['-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=6', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest', ...x264, '-c:a', 'aac', 'A.mp4']);
run(['-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=60:d=5', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest', ...x264, '-c:a', 'aac', 'B.mp4']);
run(['-f', 'lavfi', '-i', 'testsrc2=s=2560x1440:r=120:d=2', ...x264, 'C.mp4']);       // no audio, 120 fps
run(['-f', 'lavfi', '-i', 'smptebars=s=800x600', '-frames:v', '1', 'IMG.png']);
run(['-f', 'lavfi', '-i', 'color=c=0xff3366:s=300x300,format=rgba,geq=r=r(X\\,Y):g=g(X\\,Y):b=b(X\\,Y):a=if(lt(hypot(X-150\\,Y-150)\\,140)\\,255\\,0)', '-frames:v', '1', 'logo.png']);
run(['-f', 'lavfi', '-i', 'sine=f=440:d=5', '-ac', '2', 'music.wav']);

const media = new Map([
  ['A', { id: 'A', path: path.join(dir, 'A.mp4'), kind: 'video', hasAudio: true, durationSec: 6, width: 1920, height: 1080 }],
  ['B', { id: 'B', path: path.join(dir, 'B.mp4'), kind: 'video', hasAudio: true, durationSec: 5, width: 1080, height: 1920 }],
  ['C', { id: 'C', path: path.join(dir, 'C.mp4'), kind: 'video', hasAudio: false, durationSec: 2, width: 2560, height: 1440 }],
  ['IMG', { id: 'IMG', path: path.join(dir, 'IMG.png'), kind: 'image', hasAudio: false, durationSec: 0, width: 800, height: 600 }],
  ['M', { id: 'M', path: path.join(dir, 'music.wav'), kind: 'audio', hasAudio: true, durationSec: 5, width: 0, height: 0 }],
]);

// ---------- project: A(0-4) B(4-9) IMG(9-12) gap C(13-15); music loops from 2s ----------
const clip = (id, mediaId, start, i, o, extra = {}) => ({ id, mediaId, trackId: 'v1', start, in: i, out: o, speed: 1, ...extra });
const style = (o = {}) => ({ ...defaultTextStyle(true), ...o });
function project(over = {}) {
  return {
    ...emptyProject('E2E'), preset: 'tiktok', fit: 'crop', cropX: 0.5,
    clips: [
      clip('c1', 'A', 0, 1, 5), clip('c2', 'B', 4, 0, 5), clip('c3', 'IMG', 9, 0, 3), clip('c4', 'C', 13, 0, 2),
      { id: 'm1', mediaId: 'M', trackId: 'a1', start: 2, in: 0, out: 5, speed: 1, volume: 0.8, loop: true, crossfade: true, fadeOut: true },
    ],
    texts: [
      { id: 't1', kind: 'caption', text: 'Hello world this is a plain caption', start: 1, end: 4, style: style() },
      { id: 't2', kind: 'caption', text: 'This is a TikTok style caption', start: 5, end: 8, style: style({ look: 'tiktok', size: 6, y: 0.62 }) },
      { id: 't3', kind: 'text', text: 'Big Title', start: 9, end: 11, style: style({ y: 0.2, size: 7, box: true }) },
    ],
    watermarkImage: { path: path.join(dir, 'logo.png'), corner: 'tr', scale: 3, opacity: 0.85, margin: 3, whole: true, start: 0, end: 0 },
    watermarkText: { text: '@mychannel', font: 'Arial', color: '#FFFFFF', corner: 'bl', scale: 3, opacity: 0.8, margin: 3, whole: false, start: 2, end: 10 },
    ...over,
  };
}

function render(p, opts, name) {
  const pr = PRESETS[opts.presetId];
  const ass = buildAss(p.texts, p.watermarkText, pr.w, pr.h, 15);
  if (ass) fs.writeFileSync(path.join(dir, 'overlay.ass'), ass);
  const plan = planExport({
    project: p, media, opts, encoder: 'libx264', outPath: name,
    assFile: ass ? 'overlay.ass' : null, fontsDir: '/usr/share/fonts', wmImagePath: p.watermarkImage ? p.watermarkImage.path : null, hwaccel: false,
  });
  const r = spawnSync(FF, assembleArgs(plan), { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) { console.error(plan.graph.slice(0, 3000)); console.error(r.stderr); }
  assert.equal(r.status, 0, `ffmpeg failed for ${name}`);
  return plan;
}

const opts = { presetId: 'tiktok', fps: 30, codec: 'h264', normalize: true };
const plan = render(project(), opts, 'out_tiktok.mp4');
ok(plan.warnings.length === 0, 'plan has no warnings');

const info = probe(path.join(dir, 'out_tiktok.mp4'));
const v = info.streams.find(s => s.codec_type === 'video'), a = info.streams.find(s => s.codec_type === 'audio');
ok(Math.abs(Number(info.format.duration) - 15) < 0.15, `duration is 15s (got ${info.format.duration})`);
ok(v.width === 1080 && v.height === 1920, 'video is 1080x1920 (TikTok preset)');
ok(v.avg_frame_rate === '30/1', '30 fps output, 120/60 fps sources conformed');
ok(v.codec_name === 'h264' && a.codec_name === 'aac' && a.channels === 2, 'H.264 + stereo AAC');

const vol = (ss, t) => {
  const r = spawnSync(FF, ['-v', 'info', '-ss', String(ss), '-t', String(t), '-i', 'out_tiktok.mp4', '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { cwd: dir, encoding: 'utf8' });
  const m = /mean_volume: (-?[\d.]+) dB/.exec(r.stderr); return m ? Number(m[1]) : -91;
};
const before = vol(0.2, 1.5), first = vol(3, 1.5), looped = vol(8.5, 1.5), looped2 = vol(11, 1.5), late = vol(14.7, 0.25);
console.log(`     audio mean volume: before music ${before} dB | 3s ${first} dB | looped 8.5s ${looped} dB | 11s ${looped2} dB | last 0.25s ${late} dB`);
ok(first - before > 25, 'music is silent before its start (2s) and audible after');
ok(looped - before > 25 && looped2 - before > 25, 'music keeps playing after its 5s length ends: the loop works');
ok(late < looped2 - 6, 'music fades out at the end of the video');

// frames to look at
const frame = (t, out) => run(['-ss', String(t), '-i', 'out_tiktok.mp4', '-frames:v', '1', out]);
frame(2.5, 'f_plain.png'); frame(6.5, 'f_tiktok.png'); frame(10, 'f_title.png'); frame(12.5, 'f_gap.png'); frame(14, 'f_c.png');
ok(['f_plain.png', 'f_tiktok.png', 'f_title.png', 'f_gap.png', 'f_c.png'].every(f => fs.existsSync(path.join(dir, f))), 'frames extracted for inspection');

// other fit modes + 16:9 preset render
render(project(), { ...opts, presetId: 'tiktok' }, 'x.mp4'); // sanity re-run
for (const fit of ['blur', 'letterbox']) { render(project({ fit }), opts, `out_${fit}.mp4`); frame; run(['-ss', '2.5', '-i', `out_${fit}.mp4`, '-frames:v', '1', `f_${fit}.png`]); }
ok(true, 'blur and letterbox fit modes render');
render(project({ preset: 'yt1080' }), { presetId: 'yt1080', fps: 30, codec: 'h264', normalize: false }, 'out_yt.mp4');
const yt = probe(path.join(dir, 'out_yt.mp4')).streams.find(s => s.codec_type === 'video');
ok(yt.width === 1920 && yt.height === 1080, 'YouTube 1080p preset gives 1920x1080 (and normalize off works)');
run(['-ss', '6.5', '-i', 'out_yt.mp4', '-frames:v', '1', 'f_yt.png']);

// no captions / watermarks / music at all
render(project({ texts: [], watermarkImage: null, watermarkText: null, clips: project().clips.filter(c => c.trackId === 'v1') }), opts, 'out_plain.mp4');
ok(true, 'a project with only video also renders');

console.log('\nexport e2e passed. Output in', dir);
