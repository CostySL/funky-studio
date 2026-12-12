const assert = require('node:assert/strict');
const { motionAt, cssTransform, presetKeyframes, motionExprs } = require('../dist-electron/shared/motion.js');
const { captionsFromWhisper, wordsFromWhisper } = require('../dist-electron/shared/whisper.js');
const { EMOJIS, emojiFrame, emojiCell, emojiRows } = require('../dist-electron/shared/emojis.js');
const { ffmpegFx, hasFx, FX_NONE, presetFx } = require('../dist-electron/shared/fx.js');
const { tiktokAt } = require('../dist-electron/shared/captions.js');
const { setSpeed, maxTransition } = require('../dist-electron/shared/timeline.js');
const { emptyProject } = require('../dist-electron/shared/project.js');
const ok = (c, m) => { assert.ok(c, m); console.log('ok  -', m); };

// motion
const k = presetKeyframes('zoomin', 4, 0.5);
ok(motionAt(k, 0).s === 1 && Math.abs(motionAt(k, 4).s - 1.5) < 1e-9, 'zoom in goes from 1x to 1.5x');
ok(motionAt(k, 2).s > 1.2 && motionAt(k, 2).s < 1.3, 'zoom eases through the middle');
const pan = presetKeyframes('panright', 2, 0.2);
ok(Math.abs(motionAt(pan, 0).x) <= (motionAt(pan, 0).s - 1) / 2 + 1e-9, 'pan never shows the edge of the picture');
ok(cssTransform(undefined, 1) === 'none' && /scale\(/.test(cssTransform(k, 1)), 'css transform for the preview');
ok(/if\(lt\(t,/.test(motionExprs(k).s), 'ffmpeg expressions are built from keyframes');

// whisper
const json = { transcription: [
  { text: ' Hello', offsets: { from: 0, to: 400 } }, { text: ' world.', offsets: { from: 400, to: 900 } },
  { text: ' This', offsets: { from: 2500, to: 2800 } }, { text: ' don', offsets: { from: 2800, to: 3000 } }, { text: "'t", offsets: { from: 3000, to: 3100 } }, { text: ' work', offsets: { from: 3100, to: 3400 } },
] };
const w = wordsFromWhisper(json);
ok(w.length === 5 && w[3].text === "don't" && Math.abs(w[3].end - 3.1) < 1e-9, 'word pieces without a space are joined');
const caps = captionsFromWhisper(json);
ok(caps.length === 2 && caps[0].text === 'Hello world.' && caps[1].text === "This don't work", 'captions split at sentence ends and pauses');
ok(Math.abs(caps[1].start - 2.5) < 1e-9, 'caption starts when the speech starts');
const item = { text: 'Hello world', start: 10, end: 11, words: [{ text: 'Hello', start: 0, end: 0.2 }, { text: 'world', start: 0.2, end: 1 }] };
ok(tiktokAt(item, 10.1)[0].active && tiktokAt(item, 10.5)[1].active, 'TikTok highlight follows exact word timing, relative to the caption start');

// emojis
ok(EMOJIS.length === 5 && EMOJIS.every(d => d.cols * emojiRows(d) >= d.frames), 'five emojis, sprite grids hold every frame');
const d = EMOJIS[0];
ok(emojiFrame(d, 0) === 0 && emojiFrame(d, 0.042) === 1 && emojiFrame(d, 0.042 * d.frames) === 0, 'emoji animation loops');
ok(emojiCell(d, d.cols).row === 1 && emojiCell(d, d.cols).col === 0, 'frame to sprite cell');

// looks
ok(!hasFx(FX_NONE) && ffmpegFx(FX_NONE) === '' && /eq=/.test(ffmpegFx(presetFx('vivid'))), 'looks build ffmpeg filters');

// speed
const p = { ...emptyProject('x'), clips: [
  { id: 'a', mediaId: 'm', trackId: 'v1', start: 0, in: 0, out: 4, speed: 1 }, { id: 'b', mediaId: 'm', trackId: 'v1', start: 4, in: 0, out: 4, speed: 1, transition: { type: 'fade', dur: 1 } },
] };
const s2 = setSpeed(p, 'a', 2);
ok(s2.clips[1].start === 2, 'speeding a clip up pulls the next one forward');
ok(setSpeed(s2, 'a', 0.5).clips[1].start === 8, 'slowing a clip down pushes the next one back');
ok(maxTransition(p, 'b') > 1 && maxTransition(p, 'a') === 0, 'transition length limit');

// copy / paste / repeat
const { copyClips, pasteClips, repeatClips, duplicateClips, clipEnd, clipDur } = require('../dist-electron/shared/timeline.js');
const three = { ...emptyProject('x'), clips: [
  { id: 'p1', mediaId: 'm', trackId: 'v1', start: 0, in: 0, out: 2, speed: 1 },
  { id: 'p2', mediaId: 'm', trackId: 'v1', start: 2, in: 2, out: 5, speed: 1, fx: { brightness: 0.1, contrast: 1, saturation: 1, warmth: 0, sharpen: 0, blur: 0, vignette: 0 } },
  { id: 'p3', mediaId: 'm', trackId: 'v1', start: 5, in: 5, out: 8, speed: 1 },
] };
const v = pr => pr.clips.filter(c => c.trackId === 'v1').sort((a, b) => a.start - b.start);
const r5 = repeatClips(three, ['p2'], 5);
ok(v(r5.project).length === 8 && r5.ids.length === 5, 'repeat x5 adds five copies of the middle part');
ok(Math.abs(v(r5.project)[7].start - 20) < 1e-9 && v(r5.project)[7].mediaId === 'm' && v(r5.project)[7].in === 5, 'part 3 moved after the copies, nothing overwritten');
ok(v(r5.project).slice(2, 7).every(c => c.in === 2 && c.out === 5 && c.fx.brightness === 0.1), 'copies keep trim and look');
ok(new Set(r5.project.clips.map(c => c.id)).size === 8, 'every copy has its own id');
const snap = copyClips(three, ['p2']);
let q = pasteClips(three, snap, 0);                              // before part 1
ok(v(q.project)[0].in === 2 && v(q.project)[1].id === 'p1' && Math.abs(v(q.project)[1].start - 3) < 1e-9, 'paste before part 1 pushes everything along');
q = pasteClips(q.project, snap, 1.0);                            // inside a clip: goes to its end
ok(v(q.project).every((c, i, a) => i === 0 || Math.abs(c.start - (a[i - 1].start + clipDur(a[i - 1]))) < 1e-6), 'pasting again keeps clips back to back');
q = pasteClips(three, snap, 8);
ok(Math.abs(v(q.project)[3].start - 8) < 1e-9, 'paste after the last part');
const dup = duplicateClips(three, ['p1']);
ok(v(dup.project)[1].in === 0 && v(dup.project)[1].out === 2 && Math.abs(v(dup.project)[2].start - 4) < 1e-9, 'duplicate puts one copy right after');
const grp = { ...three, clips: three.clips.map(c => (c.id === 'p1' || c.id === 'p2' ? { ...c, groupId: 'g' } : c)) };
const gr = repeatClips(grp, ['p1'], 2);
const gids = new Set(gr.project.clips.filter(c => c.groupId).map(c => c.groupId));
ok(gids.size === 3 && gr.ids.length === 4, 'a merged block copies as a block with its own group each time');
ok(repeatClips(three, ['p2'], 500).ids.length === 50, 'repeat is limited to 50 at a time');
console.log('features tests passed');

// slideshow
{
  const { buildSlideshow, pictureTimes, slideshowLength, slideshowWarnings, DEFAULT_SLIDESHOW, clearSlideshow, shuffled, moveItem } = require('../dist-electron/shared/slideshow.js');
  const { TRANSITIONS, TRANSITION_IDS, resolveTransition } = require('../dist-electron/shared/transitions.js');
  const lib = { s1: { kind: 'audio', durationSec: 120 }, s2: { kind: 'audio', durationSec: 60 }, p: { kind: 'image', durationSec: 0 } };
  const lookup = id => lib[id];
  const items = n => Array.from({ length: n }, () => ({ mediaId: 'p' }));
  const base = { ...DEFAULT_SLIDESHOW, sounds: ['s1'] };
  ok(slideshowLength({ ...base, items: items(2) }, lookup) === 120, 'video length is the sound length');
  ok(slideshowLength({ ...base, sounds: ['s1', 's2'], items: items(2) }, lookup) === 180, 'several sounds add up');
  ok(pictureTimes(items(2), 120).every(t => t === 60) && pictureTimes(items(10), 120).every(t => t === 12), '2 pictures on 2 minutes get 60 s, 10 get 12 s');
  const mixed = pictureTimes([{ mediaId: 'p', seconds: 30 }, { mediaId: 'p' }, { mediaId: 'p' }], 120);
  ok(mixed[0] === 30 && mixed[1] === 45 && mixed[2] === 45, 'a picture with its own time keeps it, the rest share the remainder');
  const r = buildSlideshow(emptyProject('s'), { ...base, items: items(10), transition: 'fade' }, lookup);
  const vids = r.project.clips.filter(c => c.trackId === 'v1'), auds = r.project.clips.filter(c => c.trackId === 'a1');
  ok(vids.length === 10 && Math.abs(vids[9].start - 108) < 1e-9 && Math.abs(r.seconds - 120) < 1e-9, '10 pictures fill the 2 minutes exactly');
  ok(!vids[0].transition && vids[1].transition.type === 'fade' && vids.every(c => c.slide && c.motion?.length), 'transitions between pictures, motion on every picture');
  ok(auds.length === 1 && auds[0].fadeOut && !auds[0].loop, 'the sound plays once and fades at the end');
  const two = buildSlideshow(emptyProject('s'), { ...base, sounds: ['s1', 's2'], items: items(3) }, lookup).project.clips.filter(c => c.trackId === 'a1');
  ok(two.length === 2 && two[1].start === 120 && two[1].fadeOut && !two[0].fadeOut, 'sounds play one after another, only the last fades out');
  const longer = buildSlideshow(emptyProject('s'), { ...base, lengthMode: 'custom', length: 300, items: items(3) }, lookup).project.clips.find(c => c.trackId === 'a1');
  ok(longer.loop, 'a custom length longer than the sound makes the last sound repeat');
  const shorter = buildSlideshow(emptyProject('s'), { ...base, lengthMode: 'custom', length: 30, items: items(3) }, lookup);
  ok(Math.abs(shorter.seconds - 30) < 1e-9, 'a custom length shorter than the sound cuts the video there');
  const withCap = buildSlideshow(emptyProject('s'), { ...base, items: [{ mediaId: 'p', caption: 'One' }, { mediaId: 'p' }] }, lookup).project;
  ok(withCap.texts.length === 1 && withCap.texts[0].start === 0 && withCap.texts[0].end === 60 && withCap.texts[0].slide, 'a picture caption lasts as long as its picture');
  const manual = { ...withCap, texts: [...withCap.texts, { id: 'mine', kind: 'text', text: 'keep me', start: 0, end: 2, style: withCap.texts[0].style }] };
  const rebuilt = buildSlideshow(manual, { ...base, items: items(4) }, lookup).project;
  ok(rebuilt.clips.filter(c => c.trackId === 'v1').length === 4 && rebuilt.texts.length === 1 && rebuilt.texts[0].id === 'mine', 'rebuilding replaces its own clips and captions and keeps yours');
  ok(clearSlideshow(rebuilt).clips.length === 0, 'removing the slideshow clears the timeline');
  ok(slideshowWarnings({ ...base, items: items(80) }, lookup).length === 1 && slideshowWarnings({ ...base, items: items(5) }, lookup).length === 0, 'too many pictures for the length gives a warning');
  ok(shuffled([1, 2, 3, 4, 5, 6], 7).join() === shuffled([1, 2, 3, 4, 5, 6], 7).join() && moveItem([1, 2, 3], 0, 2).join() === '2,3,1', 'shuffle repeats for the same seed; reordering works');
  ok(TRANSITIONS.length >= 40 && new Set(TRANSITION_IDS).size === TRANSITIONS.length, 'at least 40 distinct transition styles');
  ok(resolveTransition('random', 'abc', 1) === resolveTransition('random', 'abc', 1) && TRANSITION_IDS.includes(resolveTransition('random', 'abc', 1)) && resolveTransition('nonsense', 'x') === 'fade', 'random is repeatable, unknown styles fall back to fade');
}
console.log('slideshow tests passed');

// ---- themes ----
{
  const assert = require('node:assert/strict');
  const { THEMES, THEME_GROUPS, findTheme, themeVars, contrast, DEFAULT_THEME } = require('../dist-electron/shared/themes.js');
  assert.equal(THEMES.length, 20, 'twenty themes');
  assert.equal(new Set(THEMES.map(t => t.id)).size, 20, 'unique ids');
  assert.ok(THEMES.some(t => t.id === DEFAULT_THEME), 'default exists');
  for (const id of ['white', 'blue', 'red', 'dark']) assert.ok(THEMES.some(t => t.id === id), `${id} theme present`);
  assert.ok(THEMES.every(t => THEME_GROUPS.includes(t.group)), 'groups known');
  assert.equal(findTheme('nope').id, DEFAULT_THEME, 'unknown id falls back');
  const bad = [];
  for (const t of THEMES) {
    const v = themeVars(t);
    const chk = (n, a, b, min) => { const c = contrast(a, b); if (c < min) bad.push(`${t.id}: ${n} ${c.toFixed(2)} < ${min}`); };
    chk('text on app', t.text, t.ink, 7);
    chk('text on panel', t.text, t.panel, 7);
    chk('text on raised', t.text, t.raised, 7);
    chk('muted on panel', t.muted, t.panel, 4.5);
    chk('muted on app', t.muted, t.ink, 4.5);
    chk('muted on raised', t.muted, t.raised, 4.5);
    chk('accent text on panel', t.accent, t.panel, 3);
    chk('label on accent button', t.accentInk, t.accent, 4.5);
    chk('good on panel', v['--good'], t.panel, 4.5);
    chk('warn on panel', v['--warn'], t.panel, 4.5);
    chk('bad on panel', v['--bad'], t.panel, 4.5);
    chk('border visible', t.line, t.ink, 1.1);
  }
  assert.deepEqual(bad, [], 'contrast problems:\n' + bad.join('\n'));
  console.log('theme tests passed');
}

// ---- removing media ----
{
  const assert = require('node:assert/strict');
  const { mediaUses, removeMediaFromProject, remapMedia } = require('../dist-electron/shared/mediaUse.js');
  const { emptyProject } = require('../dist-electron/shared/project.js');
  const { DEFAULT_SLIDESHOW } = require('../dist-electron/shared/slideshow.js');
  const clip = (id, mediaId) => ({ id, mediaId, trackId: 'v1', start: 0, in: 0, out: 1, speed: 1 });
  const p = { ...emptyProject('x'), clips: [clip('a', 'M1'), clip('b', 'M1'), clip('c', 'M2')], slideshow: { ...DEFAULT_SLIDESHOW, items: [{ mediaId: 'M1' }, { mediaId: 'M3' }], sounds: ['M1'] } };
  assert.equal(mediaUses(p, 'M1'), 4);
  assert.equal(mediaUses(p, 'M2'), 1);
  assert.equal(mediaUses(p, 'nope'), 0);
  const q = removeMediaFromProject(p, 'M1');
  assert.deepEqual(q.clips.map(c => c.id), ['c']);
  assert.deepEqual(q.slideshow.items, [{ mediaId: 'M3' }]);
  assert.deepEqual(q.slideshow.sounds, []);
  assert.equal(mediaUses(q, 'M1'), 0);
  const r = remapMedia(p, 'M1', 'N9');
  assert.equal(mediaUses(r, 'M1'), 0);
  assert.equal(mediaUses(r, 'N9'), 4);
  assert.equal(mediaUses(emptyProject('y'), 'M1'), 0, 'works on a project with no slideshow');
  console.log('media removal tests passed');
}

// ---- hidden captions ----
{
  const assert = require('node:assert/strict');
  const { textShown, visibleTexts } = require('../dist-electron/shared/textVisible.js');
  const { buildAss } = require('../dist-electron/shared/ass.js');
  const { emptyProject, defaultTextStyle } = require('../dist-electron/shared/project.js');
  const mk = (id, kind, text, extra = {}) => ({ id, kind, text, start: 0, end: 2, style: defaultTextStyle(), ...extra });
  const p = { ...emptyProject('h'), texts: [mk('a', 'caption', 'ALPHA'), mk('b', 'caption', 'BRAVO', { hidden: true }), mk('c', 'text', 'CHARLIE')] };
  assert.deepEqual(visibleTexts(p).map(t => t.id), ['a', 'c'], 'one hidden caption is skipped');
  const all = { ...p, hideCaptions: true };
  assert.deepEqual(visibleTexts(all).map(t => t.id), ['c'], 'hide-all removes captions but keeps plain text');
  assert.equal(textShown(all, mk('x', 'text', 'y', { hidden: true })), false, 'a hidden plain text stays hidden');
  const ass = buildAss(visibleTexts(p), null, 1080, 1920, 10);
  assert.ok(ass.includes('ALPHA') && ass.includes('CHARLIE') && !ass.includes('BRAVO'), 'hidden caption is not in the exported subtitles');
  const none = buildAss(visibleTexts({ ...p, texts: [mk('a', 'caption', 'ALPHA')], hideCaptions: true }), null, 1080, 1920, 10);
  assert.equal(none, null, 'no visible text means no subtitle file at all');
  assert.equal(p.texts.filter(t => t.kind === 'caption').length, 2, 'voice still sees every caption');
  console.log('hidden caption tests passed');
}

// ---- Remove tab ----
{
  const assert = require('node:assert/strict');
  const { buildCleanupChain, regionWindow, regionOnCanvas, regionTimeline, replacementCaption, newRegion, MAX_REGIONS } = require('../dist-electron/shared/cleanup.js');
  const o = { clipIn: 10, clipOut: 20, speed: 2 };
  assert.equal(regionWindow({ ...newRegion('a') }, o), 'always', 'no range means the whole clip');
  assert.deepEqual(regionWindow({ ...newRegion('a'), from: 12, to: 16 }, o), [1, 3], 'source seconds become clip seconds after trim and speed');
  assert.equal(regionWindow({ ...newRegion('a'), from: 25, to: 30 }, o), null, 'a range outside the clip never shows');
  assert.equal(regionWindow({ ...newRegion('a'), from: 12, to: 16 }, { ...o, ignoreTime: true }), 'always', 'the frame check ignores time');
  assert.deepEqual(buildCleanupChain([], 640, 360, 'a', 'b', 'k'), [], 'no boxes, no filters');
  const g = buildCleanupChain(Array.from({ length: 9 }, (_, i) => newRegion('r' + i)), 640, 360, 'a', 'b', 'k').join(';');
  assert.equal((g.match(/delogo/g) || []).length, MAX_REGIONS, 'never more than the box limit');
  assert.ok(g.startsWith('[a]') && g.endsWith('[b]'), 'chain runs from the input label to the output label');
  const full = regionOnCanvas({ ...newRegion('a'), x: 0, y: 0, w: 1, h: 1 }, 1920, 1080, 1080, 1920, 'blur', 0.5);
  assert.ok(Math.abs(full.cx - 0.5) < 1e-6 && Math.abs(full.cy - 0.5) < 1e-6 && Math.abs(full.w - 1) < 1e-6, 'a letterboxed frame maps to the middle of a tall canvas');
  const clip = { id: 'c', mediaId: 'm', trackId: 'v1', start: 5, in: 10, out: 20, speed: 2 };
  assert.deepEqual(regionTimeline({ ...newRegion('a'), from: 12, to: 16 }, clip), [6, 8], 'timeline seconds of a box');
  const cap = replacementCaption('t', 'Hi there', { ...newRegion('a'), y: 0.8, h: 0.1 }, clip, 1920, 1080, 1080, 1920, 'crop', 0.5, true);
  assert.equal(cap.kind, 'caption'); assert.equal(cap.style.box, true); assert.equal(cap.start, 5); assert.equal(cap.end, 10);
  assert.ok(cap.style.size >= 3 && cap.style.size <= 12 && cap.style.x >= 0.05 && cap.style.x <= 0.95, 'replacement caption has a sensible size and place');
  const { splitClip } = require('../dist-electron/shared/timeline.js');
  const { emptyProject } = require('../dist-electron/shared/project.js');
  const p = { ...emptyProject('s'), clips: [{ ...clip, start: 0, cleanup: [{ ...newRegion('a'), from: 12, to: 16 }] }] };
  const sp = splitClip(p, 'c', 3);
  assert.ok(sp && sp.project.clips.every(c => c.cleanup && c.cleanup[0].from === 12 && c.cleanup[0].to === 16), 'both halves of a split keep the boxes');
  console.log('remove tab unit tests passed');
}

// ---- GIFs ----
{
  const assert = require('node:assert/strict');
  const { gifPlan, newGif, gifPassLen, clampGif } = require('../dist-electron/shared/gif.js');
  const g = newGif('g', { path: 'C:\\a.gif', name: 'a.gif', w: 200, h: 100, dur: 2 }, 3, [], 20);
  assert.equal(g.play, 'loop'); assert.equal(g.start, 3); assert.ok(g.end > g.start);
  const a = gifPlan({ ...g, quality: 'original' }, 1080, 1920, 20);
  assert.ok(a.inputArgs.includes('-stream_loop') && a.chain.includes('scale=432:-2:flags=bicubic'), 'loop opens the file on repeat; original quality uses plain scaling');
  const b = gifPlan({ ...g, play: 'once', quality: 'sharp', opacity: 0.5 }, 1080, 1920, 20, '7');
  assert.ok(!b.inputArgs.includes('-stream_loop') && b.chain.includes('lanczos') && b.chain.includes('unsharp') && b.chain.includes('alphamerge') && b.chain.includes('colorchannelmixer'), 'play once, sharp, see-through all show up in the filters');
  assert.ok(b.overlay.includes('eof_action=pass'), 'play once makes the GIF disappear at its end');
  assert.ok(gifPlan({ ...g, play: 'hold' }, 1080, 1920, 20).overlay.includes('eof_action=repeat'), 'hold keeps the last frame');
  assert.equal(gifPassLen({ dur: 2, speed: 2 }), 1);
  assert.equal(clampGif({ ...g, size: 500, speed: 9, opacity: 0 }).size, 100);
  const { normalizeProject, emptyProject } = require('../dist-electron/shared/project.js');
  const old = { ...emptyProject('x') }; delete old.gifs;
  assert.deepEqual(normalizeProject(old).gifs, [], 'projects saved before GIFs load with an empty GIF list');
  console.log('gif unit tests passed');
}

// ---- Remove tab: live preview geometry
{
  const C = require('../dist-electron/shared/cleanup.js');
  const r = { ...C.newRegion('x', 0.5, 0.25, 0.25, 0.5) };
  const b = C.regionBox(r, 1920, 1080, 1080, 1920, 'crop', 0.5);   // landscape clip cropped into a vertical canvas
  assert.ok(b.top > 0.2 && b.top < 0.3 && Math.abs(b.h - 0.5) < 1e-9, 'a box keeps its height when the clip fills the canvas height');
  const lb = C.regionBox({ ...r, x: 0, y: 0, w: 1, h: 1 }, 1920, 1080, 1080, 1920, 'letterbox', 0.5);
  assert.ok(Math.abs(lb.w - 1) < 1e-9 && Math.abs(lb.h - (1080 * (1080 / 1920)) / 1920) < 1e-9 && lb.top > 0.3, 'a full-frame box matches the letterboxed picture');
  assert.ok(C.regionActiveAt({ ...r, from: 2, to: 4 }, 3) && !C.regionActiveAt({ ...r, from: 2, to: 4 }, 5) && C.regionActiveAt(r, 99), 'a box is live only inside its time range');
  console.log('ok  - remove preview geometry');
}
