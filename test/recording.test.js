// Recording: the maths, names, shortcuts and ffmpeg command lines. The capture itself needs Windows, so a test
// picture stands in for the screen; everything after it (encode, sound, pause pieces, joining) is the real thing.
const assert = require('node:assert/strict');
const { spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const R = require('../dist-electron/shared/recording.js');
const FF = process.env.FFMPEG || 'ffmpeg';
const ok = (c, m) => { assert.ok(c, m); console.log('ok  -', m); };

// ---- settings
const d = R.sanitizeRecording({ fps: 999, height: 5, audio: 'nope', keys: { start: '' }, countdown: 99, region: { display: 1, x: 0, y: 0, w: 4, h: 4 } }, 'C:\\rec');
ok(d.fps === 60 && d.height === 1080 && d.audio === 'system' && d.countdown === 5 && d.keys.start === R.DEFAULT_KEYS.start && d.region === null, 'bad saved settings fall back to safe ones');
ok(R.sanitizeRecording(undefined, 'X').dir === 'X', 'missing settings get the default folder');

// ---- options a screen can really give
ok(R.allowedFps(240).join() === '30,60,144,240', 'a 240 Hz screen offers up to 240 fps, not 360');
ok(R.allowedFps(60).join() === '30,60', 'a 60 Hz screen offers 30 and 60');
ok(R.allowedHeights(1440).join() === '720,1080,1440', 'a 1440p screen does not offer 4K');
ok(R.allowedHeights(2160).includes(2160), 'a 4K screen offers 4K');

// ---- size estimates match what we promised
const e = (w, h, fps, l = 'high') => R.estimateSize(w, h, fps, l);
ok(e(1920, 1080, 60).mbPerMin >= 90 && e(1920, 1080, 60).mbPerMin <= 130, '1080p60 High is about 90 to 130 MB a minute');
ok(Math.abs(e(2560, 1440, 60).mbPerMin - 166) < 10, '1440p60 High is about 170 MB a minute');
ok(e(2560, 1440, 240).gbPer10Min > 6 && e(2560, 1440, 240).gbPer10Min < 7.2, '1440p240 is about 6.6 GB for 10 minutes');
ok(e(3840, 2160, 60).mbPerMin > 350 && e(3840, 2160, 60).mbPerMin < 400, '4K60 is about 370 MB a minute');
ok(e(1280, 720, 30).mbPerMin >= 30 && e(1280, 720, 30).mbPerMin <= 40, '720p30 is about 30 to 40 MB a minute');
ok(e(1920, 1080, 60, 'standard').mbPerMin < e(1920, 1080, 60).mbPerMin && e(1920, 1080, 60, 'veryhigh').mbPerMin > e(1920, 1080, 60).mbPerMin, 'Standard is smaller and Very high is bigger');
ok(/About 166 MB a minute/.test(R.sizeText(e(2560, 1440, 60))) || /About 16\d MB a minute/.test(R.sizeText(e(2560, 1440, 60))), 'the size sentence reads well');
ok(R.minutesLeft(100e9, e(1920, 1080, 60)) > 700, 'free space turns into minutes');

// ---- picture size, names
ok(JSON.stringify(R.outputSize(2560, 1440, 1080)) === '{"w":1920,"h":1080}', '1440p scales down to 1080p');
ok(JSON.stringify(R.outputSize(1280, 720, 2160)) === '{"w":1280,"h":720}', 'it never scales up');
ok(R.outputSize(801, 601, 1080).w % 2 === 0 && R.outputSize(801, 601, 1080).h % 2 === 0, 'sizes are always even');
ok(R.recordingName(3, new Date(2026, 11, 12, 14, 5), 1440, 240) === 'Recording3_12-12-2026_14h05_1440p_240fps.mp4', 'file name: number, day-month-year, time, resolution, fps');
ok(R.recordingName(1, new Date(2026, 0, 5, 9, 30), 2160, 60) === 'Recording1_05-01-2026_09h30_4k_60fps.mp4', '2160 is called 4k');
ok(R.nextRecordingNumber(['a.txt', 'Recording2_x.mp4', 'Recording11_y.mp4']) === 12 && R.nextRecordingNumber([]) === 1, 'numbers keep counting up');

// ---- recommendation for the user's screen: 1440p, 240 Hz, graphics-card encoder
const rec = R.recommendRec(1440, 240, 'h264_nvenc');
ok(rec.height === 1440 && rec.fps === 60 && rec.level === 'high', '1440p 240 Hz with a GPU encoder: 1440p at 60, High');
const cpu = R.recommendRec(1440, 240, 'libx264');
ok(cpu.height === 1080 && cpu.fps === 30 && cpu.level === 'standard', 'without a GPU encoder it stays light');
ok(R.recommendRec(2160, 144, 'h264_amf').height === 1440, 'a 4K screen is recommended 1440p to keep files small');
ok(R.recommendRec(1080, 60, 'h264_nvenc').height === 1080, 'a 1080p screen records 1080p');

// ---- shortcuts
const key = (code, o = {}) => R.acceleratorFrom({ key: '', code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...o });
ok(key('KeyR', { ctrlKey: true, shiftKey: true }) === 'Control+Shift+R', 'Ctrl+Shift+R');
ok(key('F9') === 'F9' && R.validAccelerator('F9'), 'a function key alone is allowed');
ok(key('ShiftLeft', { shiftKey: true }) === null, 'a modifier alone is not a shortcut');
ok(R.validAccelerator('R') && R.validAccelerator('Space') && R.validAccelerator('num5') && R.validAccelerator('Control+R'), 'single keys, with or without Ctrl/Alt/Shift, are allowed');
ok(!R.validAccelerator('Shift') && !R.validAccelerator('Control+Shift') && !R.validAccelerator(''), 'a modifier alone is still refused');
ok(key('KeyR') === 'R' && key('Space') === 'Space' && key('Numpad5') === 'num5' && key('Pause') === 'Pause', 'single key presses become shortcuts');
ok(R.isTypingKey('R') && R.isTypingKey('Space') && !R.isTypingKey('F9') && !R.isTypingKey('Pause') && !R.isTypingKey('Control+R'), 'typing keys are flagged, function keys and combinations are not');
ok(R.acceleratorText('Control+Shift+R') === 'Ctrl + Shift + R', 'friendly shortcut text');

// ---- direct keyboard reading
ok(R.vkFor('Control+Shift+R').vk === 0x52 && R.vkFor('Control+Shift+R').mods === 5 && R.vkFor('F9').vk === 0x78 && R.vkFor('[').vk === 0xDB && R.vkFor('\\').vk === 0xDC && R.vkFor(']').vk === 0xDD && R.vkFor('num5').vk === 0x65 && R.vkFor('Space').vk === 0x20 && R.vkFor('7').vk === 0x37, 'shortcuts map to Windows key codes');
ok(R.vkFor('\\').vks.join() === '220,226' && R.vkFor('#').vk === 0xDE, 'backslash covers both the US and UK key');
const pk = (code, k, o = {}) => R.acceleratorFrom({ key: k, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...o });
ok(pk('Backslash', '#') === '#' && pk('Backslash', '\\') === '\\' && pk('BracketLeft', '[') === '[', 'punctuation keys use the character they type, so UK and Irish layouts work');
ok(R.vkFor('Nonsense+R') === null, 'unknown modifiers are refused');

// ---- monitors
const dis = [{ id: 7, x: 2560, y: 0, w: 1920, h: 1080, hz: 60, scale: 1, primary: false, label: 'b' }, { id: 3, x: 0, y: 0, w: 2560, h: 1440, hz: 240, scale: 1, primary: true, label: 'a' }];
ok(R.guessOutputIndex(dis, 3) === 0 && R.guessOutputIndex(dis, 7) === 1 && R.guessOutputIndex(dis, 3, 1) === 1, 'monitor order guess, with a shift to correct it');

// ---- the ffmpeg command lines, with a test picture standing in for the screen
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rec-it's-"));        // an apostrophe in the path on purpose
const run = (args, opts = {}) => { const r = spawnSync(FF, args, { encoding: 'utf8', ...opts }); assert.equal(r.status, 0, r.stderr); return r; };
const probe = f => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f], { encoding: 'utf8' }));
const job = (out, fps = 30) => ({ backend: 'ddagrab', outputIdx: 0, display: { x: 0, y: 0, w: 1280, h: 720 }, rect: null, fps, cursor: true, outW: 640, outH: 360, mbps: 4, encoder: 'libx264', out });

const dd = R.captureArgs(job('o.mp4'));
ok(dd.join(' ').includes('ddagrab=output_idx=0:framerate=30:draw_mouse=1') && dd.includes('-an'), 'ddagrab command has monitor, fps and cursor');
const dr = R.captureArgs({ ...job('o.mp4'), rect: { x: 10, y: 20, w: 300, h: 200 }, outW: 300, outH: 200, cursor: false }).join(' ');
ok(dr.includes('video_size=300x200:offset_x=10:offset_y=20') && dr.includes('draw_mouse=0'), 'a region becomes video_size and offsets');
ok(R.captureArgs({ ...job('o.mp4'), backend: 'gdigrab', display: { x: 100, y: 0, w: 1280, h: 720 } }).join(' ').includes('-offset_x 100'), 'gdigrab fallback offsets by the monitor position');
ok(R.captureArgs({ ...job('o.mp4'), encoder: 'h264_nvenc' }).join(' ').includes('h264_nvenc') && R.captureArgs({ ...job('o.mp4'), encoder: 'h264_amf' }).join(' ').includes('h264_amf'), 'NVIDIA and AMD encoders are used when chosen');

const gpuJob = { ...job('o.mp4'), gpu: true, encoder: 'h264_nvenc', outW: 1152, outH: 720 };
const gp = R.captureArgs(gpuJob).join(' ');
ok(gp.includes('ddagrab=output_idx=0') && gp.includes('scale_d3d11=width=1152:height=720:format=nv12') && !gp.includes('hwdownload') && !gp.includes('-pix_fmt'), 'graphics-card path resizes on the card, never copies full frames to the processor');
ok(R.captureArgs({ ...gpuJob, backend: 'gdigrab' }).join(' ').includes('gdigrab') && R.captureArgs({ ...gpuJob, gpu: false }).join(' ').includes('hwdownload'), 'the old path and gdigrab are still available as fallbacks');

// colours: a mid-grey picture through the same conversion and tags must come back at the same brightness
{
  const t = path.join(dir, 'ramp.mp4');
  const f = R.captureArgs(job(t), { input: ['-f', 'lavfi', '-i', 'color=c=0xC0C0C0:s=640x360:r=30:d=1,format=bgra'], filter: 'scale=640:360:flags=bilinear:out_color_matrix=bt709:out_range=tv,format=yuv420p' }).filter(x => x !== '-progress' && x !== 'pipe:1');
  run(f);
  const mean = (args) => Number(execFileSync(FF, ['-v', 'error', ...args, '-vf', 'format=gray,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], { encoding: 'utf8' }).split('YAVG=')[1].split('\n')[0]);
  const srcMean = Number(execFileSync(FF, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0xC0C0C0:s=640x360:r=30:d=1,format=rgb24', '-frames:v', '1', '-vf', 'format=gray,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], { encoding: 'utf8' }).split('YAVG=')[1].split('\n')[0]);
  const outMean = Number(execFileSync(FF, ['-v', 'error', '-i', t, '-frames:v', '1', '-vf', 'scale=in_range=tv:in_color_matrix=bt709:out_range=pc,format=gray,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], { encoding: 'utf8' }).split('YAVG=')[1].split('\n')[0]);
  const vs = probe(t).streams.find(s => s.codec_type === 'video');
  ok(vs.color_space === 'bt709' && vs.color_range === 'tv', 'recordings are tagged bt709 limited range');
  ok(Math.abs(srcMean - outMean) < 3, `brightness survives the conversion (${srcMean.toFixed(1)} in, ${outMean.toFixed(1)} out)`);
}

ok(R.captureArgs({ ...job('o.mp4'), fmt8: true }).join(' ').includes('draw_mouse=1:output_fmt=8bit') && !R.captureArgs(job('o.mp4')).join(' ').includes('output_fmt'), 'plain 8-bit colour is requested when ffmpeg supports it');

const piece = (name, secs, tone) => {
  const v = path.join(dir, name + '.mp4'), a = path.join(dir, name + '.webm'), m = path.join(dir, name + '-m.mp4');
  const test = { input: ['-f', 'lavfi', '-i', `testsrc2=s=1280x720:r=30:d=${secs}`], filter: 'scale=640:360,format=yuv420p' };   // stand-in for ddagrab
  run(R.captureArgs(job(v), test).filter(x => x !== '-progress' && x !== 'pipe:1'));
  run(['-y', '-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=${tone}:duration=${secs}`, '-c:a', 'libopus', a]);
  run(R.muxArgs(v, a, m, 0));
  return m;
};
const p1 = piece('s1', 2, 440), p2 = piece('s2', 3, 880);
const info = probe(p1);
ok(info.streams.some(s => s.codec_type === 'video' && s.codec_name === 'h264') && info.streams.some(s => s.codec_type === 'audio' && s.codec_name === 'aac'), 'a piece is H.264 picture plus AAC sound in one MP4');
const list = path.join(dir, 'list.txt');
fs.writeFileSync(list, R.concatList([p1, p2]));
const final = path.join(dir, 'Recording1_12-12-2026_12h00_360p_30fps.mp4');
run(R.concatArgs(list, final));
const fi = probe(final);
ok(Math.abs(Number(fi.format.duration) - 5) < 0.4, 'two pieces (a pause between) join into one 5 second file');
ok(fi.streams.filter(s => s.codec_type === 'video').length === 1 && fi.streams.filter(s => s.codec_type === 'audio').length === 1, 'the joined file has one picture and one sound track');
// picture-only recording (no sound): remux keeps just the picture
const vOnly = path.join(dir, 'v.mp4'), vOut = path.join(dir, 'vout.mp4');
run(R.captureArgs(job(vOnly), { input: ['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=1'], filter: 'scale=640:360,format=yuv420p' }).filter(x => x !== '-progress' && x !== 'pipe:1'));
run(R.muxArgs(vOnly, null, vOut));
ok(!probe(vOut).streams.some(s => s.codec_type === 'audio'), 'no-sound recording has no sound track');
// the sound nudge really moves the sound
run(R.muxArgs(path.join(dir, 's1.mp4'), path.join(dir, 's1.webm'), path.join(dir, 'nudge.mp4'), 300));
const aStart = Number(probe(path.join(dir, 'nudge.mp4')).streams.find(s => s.codec_type === 'audio').start_time);
ok(aStart < 0.05, 'a positive sound offset delays the sound with real silence, not a start-time note');
ok(R.concatList(["C:\\a b\\it's.mp4"]).includes("it'\\''s.mp4") && R.concatList(['C:\\x.mp4']).includes('C:/x.mp4'), 'apostrophes and backslashes are escaped in the join list');

// ---- brightness boost and sound alignment
ok(R.sanitizeRecording({}, 'X').brightness === 'low' && R.sanitizeRecording({ brightness: 'x' }, 'X').brightness === 'low' && R.sanitizeRecording({ brightness: 'high' }, 'X').brightness === 'high', 'brightness setting: default Low, bad values fall back');
ok(R.brightFilter(1) === '' && R.brightFilter(1.6).startsWith('lutyuv=') && R.brightGamma('off') === 1 && R.brightGamma('medium') === 1.6, 'brightness filter is empty when off');
{
  const grey = (g, args) => {
    const o = path.join(dir, `grey-${g}.png`);
    run(['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x191919:s=64x64:d=1,format=yuv420p', '-vf', R.brightFilter(g) || 'null', '-frames:v', '1', o]);
    return Number(execFileSync(FF, ['-v', 'error', '-i', o, '-vf', 'format=gray', '-f', 'rawvideo', '-pix_fmt', 'gray', '-frames:v', '1', '-']).readUInt8(0));
  };
  const b0 = grey(1), b1 = grey(1.25), b2 = grey(2.2);
  ok(b1 > b0 + 8 && b2 > b1 + 15, `brightness steps get brighter (${b0} -> ${b1} -> ${b2})`);
  const black = (g) => { const o = path.join(dir, `bk-${g}.png`); run(['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=16x16:d=1,format=yuv420p', '-vf', R.brightFilter(g), '-frames:v', '1', o]); return execFileSync(FF, ['-v', 'error', '-i', o, '-vf', 'format=gray', '-f', 'rawvideo', '-pix_fmt', 'gray', '-frames:v', '1', '-']).readUInt8(0); };
  ok(black(2.2) <= 2, 'black stays black with the boost');
}
ok(R.lastTimeSec('x time=00:00:01.00 y\rframe=3 time=00:01:02.50 bitrate=') === 62.5 && R.lastTimeSec('none') === 0, 'reads the length ffmpeg reports');
ok(R.soundLead(10, 10.8) === 0.8 && R.soundLead(10, 9.5) === -0.5 && R.soundLead(10, 40) === 0 && R.soundLead(0, 5) === 0, 'sound head start is the difference in length (silly values ignored)');
ok(R.muxArgs('v', 'a', 'o', 0, { lead: 0.8 }).join(' ').includes('-ss 0.8 -i a') && R.muxArgs('v', 'a', 'o', 0, { lead: -0.5 }).join(' ').includes('adelay=500:all=1') && !R.muxArgs('v', 'a', 'o', 0, { lead: -0.5 }).includes('-itsoffset'), 'sound that started early is trimmed, late gets silence in front');
{
  // a sound that started 0.8 s before the picture: after aligning, both end together and the sound starts in step
  const v = path.join(dir, 'al.mp4'), a = path.join(dir, 'al.webm'), m = path.join(dir, 'al-m.mp4');
  run(R.captureArgs(job(v), { input: ['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=3'], filter: 'format=yuv420p' }).filter(x => x !== '-progress' && x !== 'pipe:1'));
  run(['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3.8', '-c:a', 'libopus', a]);
  const dur = f => { const r = spawnSync(FF, ['-hide_banner', '-i', f, '-map', '0', '-c', 'copy', '-f', 'null', '-'], { encoding: 'utf8' }); return R.lastTimeSec(r.stderr); };
  const lead = R.soundLead(dur(v), dur(a));
  ok(Math.abs(lead - 0.8) < 0.1, `measured head start ${lead.toFixed(2)} s`);
  run(R.muxArgs(v, a, m, 0, { lead }));
  const i = probe(m), vs = i.streams.find(s => s.codec_type === 'video'), as = i.streams.find(s => s.codec_type === 'audio');
  ok(Math.abs(Number(vs.duration) - Number(as.duration)) < 0.15, 'picture and sound end together after aligning');
  // picture brightened afterwards (the graphics-card path), with the same encoder settings
  const bm = path.join(dir, 'al-b.mp4');
  run(R.muxArgs(v, a, bm, 0, { lead, gamma: 1.6, encoder: 'libx264', mbps: 4, fps: 30 }));
  ok(probe(bm).streams.some(s => s.codec_name === 'h264') && Math.abs(Number(probe(bm).format.duration) - 3) < 0.3, 'brightening afterwards still gives a normal H.264 file');
}
ok(R.recEncoderArgs('h264_nvenc', 50, 240).includes('p2') && R.recEncoderArgs('h264_nvenc', 50, 60).includes('p4'), 'very high frame rates use a lighter encoder mode');
ok(R.sanitizeRecording({}, 'X').codec === 'h264' && R.sanitizeRecording({ codec: 'h265' }, 'X').codec === 'h265' && R.sanitizeRecording({ codec: 'x' }, 'X').codec === 'h264', 'video format setting: H.264 by default');
ok(Math.abs(R.bitrateMbps(2304, 1440, 240, 'high', true) / R.bitrateMbps(2304, 1440, 240, 'high') - 0.7) < 0.02, 'H.265 uses about 70% of the H.264 bitrate');
{
  const h = R.recEncoderArgs('h264_nvenc', 50, 144, false, { hevc: true }).join(' ');
  ok(h.includes('hevc_nvenc') && h.includes('-tag:v hvc1') && R.recEncoderArgs('h264_amf', 50, 60, true, { hevc: true }).join(' ').includes('hevc_amf'), 'H.265 uses the HEVC encoder and an MP4-friendly tag');
  ok(R.recEncoderArgs('libx264', 50, 60, false, { hevc: true }).includes('libx264'), 'H.265 is ignored without a graphics-card encoder');
  ok(R.recEncoderArgs('h264_nvenc', 50, 240, false, { final: true }).includes('p5') && R.recEncoderArgs('h264_nvenc', 50, 240, false, { final: true }).includes('-spatial_aq') && !R.recEncoderArgs('h264_nvenc', 50, 240).includes('-spatial_aq'), 'the second (brightening) pass uses the sharper mode; live recording never uses spatial AQ');
  { const sf = R.recEncoderArgs('h264_nvenc', 50, 240, false, { safe: true }).join(' '); ok(sf.includes('p4') && !sf.includes('-bf') && !sf.includes('-spatial_aq'), 'plain encoder settings drop every extra'); }
}

// ---- native size and the graphics-card routes
ok(R.sanitizeRecording({ height: 0 }, 'X').height === 0 && R.sanitizeRecording({ height: 7 }, 'X').height === 1080, 'Native (0) is a valid size setting');
ok(R.outputSize(2560, 1600, 0).w === 2560 && R.outputSize(2560, 1600, 0).h === 1600 && R.outputSize(2560, 1600, 1440).w === 2304, 'Native keeps the screen size; other sizes still scale');
{
  const J = (o = {}) => ({ backend: 'ddagrab', outputIdx: 0, display: { x: 0, y: 0, w: 2560, h: 1600 }, rect: null, fps: 144, cursor: true, outW: 2304, outH: 1440, mbps: 60, encoder: 'h264_nvenc', out: 'o.mp4', gpu: true, ...o });
  ok(R.captureInput(J()).filter === 'scale_d3d11=width=2304:height=1440:format=nv12', 'graphics-card route resizes when asked for a smaller size');
  ok(R.captureInput(J({ outW: 2560, outH: 1600 })).filter === 'scale_d3d11=format=nv12', 'Native only converts, never resizes');
  const raw = R.captureArgs(J({ outW: 2560, outH: 1600, raw: true }));
  ok(!raw.includes('-vf') && raw.includes('h264_nvenc') && !raw.includes('-pix_fmt'), 'the simplest route has no filter at all');
}
console.log('recording tests passed');
