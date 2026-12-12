const assert = require('node:assert/strict');
const T = require('../dist-electron/shared/timeline.js');
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m ?? ''} expected ${b}, got ${a}`);

const vid = (id, dur) => ({ id, kind: 'video', durationSec: dur });
let p = T.emptyProject();

// add: clips append back to back; images get 5s
let r = T.addClip(p, vid('A', 10)); p = r.project; const a = r.clipId;
r = T.addClip(p, vid('B', 4)); p = r.project; const b = r.clipId;
r = T.addClip(p, { id: 'IMG', kind: 'image', durationSec: 0 }); p = r.project;
near(p.clips[1].start, 10, 'B starts after A'); near(T.projectDuration(p), 19, 'total');
near(T.clipDur(p.clips[2]), 5, 'image = 5s');

// split A at 3s -> 3 + 7, same media, contiguous
let s = T.splitClip(p, a, 3); p = s.project;
const [a1, a2] = [p.clips.find(c => c.id === a), p.clips.find(c => c.id === s.rightId)];
near(a1.out, 3); near(a2.in, 3); near(a2.start, 3); near(a2.out, 10);
near(T.projectDuration(p), 19, 'split keeps duration');
assert.equal(T.splitClip(p, a, 3.001), null, 'too close to an edge');
assert.equal(T.splitClip(p, a, 50), null, 'outside the clip');

// join restores the original; unrelated clips can't be joined
assert.equal(T.nextJoinable(p, a).id, a2.id);
let j = T.joinClips(p, a, a2.id);
assert.equal(j.clips.length, 3); near(j.clips.find(c => c.id === a).out, 10);
assert.equal(T.joinClips(p, a2.id, b), null, 'different media');

// after trimming a gap into the source, they are no longer joinable
let t = T.trimEnd(p, a, 2.5, 10);
assert.equal(T.nextJoinable(t, a), null);

// delete: plain leaves a gap, ripple closes it
const del = T.deleteClip(p, a2.id, false);
near(del.clips.find(c => c.id === b).start, 10);
const rip = T.deleteClip(p, a2.id, true);
near(rip.clips.find(c => c.id === b).start, 3, 'ripple moved B up');

// move: free spot honoured, overlap pushed to nearest free slot
let m = T.moveClip(del, b, 5); near(m.clips.find(c => c.id === b).start, 5, 'free gap honoured');
m = T.moveClip(del, b, 12); near(m.clips.find(c => c.id === b).start, 10, 'overlap with image pushed back');
m = T.moveClip(p, b, 5);                                   // lands inside a2 (3..10) -> must not overlap
const mb = m.clips.find(c => c.id === b);
assert.ok(mb.start >= 10 - 1e-6 || mb.start + 4 <= 3 + 1e-6, 'no overlap after move');
m = T.moveClip(p, b, -5); assert.ok(m.clips.find(c => c.id === b).start >= 0);

// trim start: cannot go before the source start, cannot cross previous clip, keeps picture in sync
t = T.trimStart(p, a2.id, 5);
const ta = t.clips.find(c => c.id === a2.id);
near(ta.start, 5); near(ta.in, 5); near(T.clipEnd(ta), 10, 'right edge fixed');
t = T.trimStart(p, a2.id, 0);                              // can't go before previous clip end (3)
near(t.clips.find(c => c.id === a2.id).start, 3);
t = T.trimStart(p, a, -2); near(t.clips.find(c => c.id === a).start, 0);

// trim end: cannot exceed source length or the next clip
t = T.trimEnd(p, b, 100, 4); near(T.clipEnd(t.clips.find(c => c.id === b)), 14, 'B limited by source (4s)');
const imgId = p.clips[3 - 1 + 1]?.id ?? p.clips.find(c => c.mediaId === 'IMG').id;
t = T.trimEnd(p, imgId, 40, Infinity); near(T.clipDur(t.clips.find(c => c.id === imgId)), 26, 'image can stretch');
t = T.trimEnd(p, a, 8, 10);                                 // a1 (0..3) next clip a2 starts at 3 -> can't grow
near(T.clipEnd(t.clips.find(c => c.id === a)), 3, 'blocked by neighbour');
t = T.trimEnd(p, b, 0, 4); near(T.clipDur(t.clips.find(c => c.id === b)), T.MIN_CLIP, 'min length');

// close gaps
const g = T.closeGaps(del, 'v1');
near(g.clips.find(c => c.id === b).start, 3); near(g.clips.find(c => c.mediaId === 'IMG').start, 7);

// speed: a 2x clip takes half the timeline time
const fast = { ...p, clips: [{ id: 'f', mediaId: 'F', trackId: 'v1', start: 0, in: 0, out: 10, speed: 2 }] };
near(T.clipDur(fast.clips[0]), 5); near(T.projectDuration(fast), 5);
const fs = T.splitClip(fast, 'f', 2); near(fs.project.clips[1].in, 4, 'source time scales with speed');

// snapping
const pts = T.snapPoints(p, a2.id, [7.2]);
near(T.snapTime(7.15, pts, 0.1), 7.2); near(T.snapTime(7.5, pts, 0.1), 7.5, 'outside threshold');
near(T.snapTime(0.05, pts, 0.1), 0);

// playback lookups
assert.equal(T.videoClipAt(p, 1).id, a); assert.equal(T.videoClipAt(p, 3.5).id, a2.id);
assert.equal(T.videoClipAt(del, 11).id, b);
assert.equal(T.videoClipAt(del, 3.5), null, 'gap');
assert.equal(T.nextVideoClipAfter(del, 2, 2), null, 'nothing within 2s of a gap');
assert.equal(T.nextVideoClipAfter(del, 2, 9).id, b, 'preload finds the next clip');
assert.equal(T.nextVideoClipAfter(p, 0.5, 1), null);
assert.equal(T.nextVideoClipAfter(p, 2.5, 1).id, a2.id);

console.log('timeline: all tests passed');

// ====================== multi-select / merge / groups ======================
{
  const mk = () => {
    let q = T.emptyProject(); const id = {};
    for (const [k, d] of [['A', 5], ['B', 4], ['C', 6]]) { const r = T.addClip(q, vid(k, d)); q = r.project; id[k] = r.clipId; }
    return { q, id };
  };

  // merge closes gaps, keeps timeline order, locks into a group
  let { q, id } = mk();
  q = T.moveClip(q, id.B, 7);              // A 0-5, gap, B 7-11, C 11-17
  let m = T.mergeClips(q, [id.C, id.A, id.B]);   // selection order must not matter
  assert.ok(!m.error); q = m.project;
  const starts = ['A', 'B', 'C'].map(k => q.clips.find(c => c.id === id[k]).start);
  near(starts[0], 0); near(starts[1], 5); near(starts[2], 9);
  assert.equal(new Set(q.clips.map(c => c.groupId)).size, 1); assert.ok(q.clips[0].groupId);
  assert.equal(m.ids.length, 3);

  // grouped clips are selected together and move as a block
  assert.deepEqual(T.expandGroups(q, [id.B]).sort(), [id.A, id.B, id.C].sort());
  let mv = T.moveClips(q, [id.A, id.B, id.C], 10);
  near(mv.clips.find(c => c.id === id.A).start, 10); near(mv.clips.find(c => c.id === id.C).start, 19);
  near(T.moveClips(q, [id.A, id.B, id.C], -50).clips.find(c => c.id === id.A).start, 0, 'cannot move before 0');

  // a block can't be dropped on top of another clip
  let r2 = T.addClip(q, vid('D', 3), 'v1', 30); let q2 = r2.project;
  assert.equal(T.moveClips(q2, [id.A, id.B, id.C], 18), null, 'blocked by D');
  assert.ok(T.moveClips(q2, [id.A, id.B, id.C], 5));

  // ungroup frees clips
  const u = T.ungroup(q, [id.A]); assert.ok(u.clips.every(c => !c.groupId));

  // shortening a clip inside a group ripples the rest of the group
  const tr = T.trimEnd(q, id.A, 3, 5);
  near(tr.clips.find(c => c.id === id.B).start, 3, 'B follows A'); near(tr.clips.find(c => c.id === id.C).start, 7);
  // lengthening inside a group is blocked by the next member
  near(T.clipEnd(T.trimEnd(q, id.A, 9, 5).clips.find(c => c.id === id.A)), 5);

  // deleting inside a group closes the gap and keeps the rest grouped
  let dl = T.deleteClips(q, [id.B], false);
  near(dl.clips.find(c => c.id === id.C).start, 5, 'C pulled up'); assert.equal(dl.clips.length, 2);
  assert.ok(dl.clips.every(c => c.groupId));
  dl = T.deleteClips(q, [id.B, id.C], false);                  // one left -> group dissolves
  assert.equal(dl.clips.length, 1); assert.ok(!dl.clips[0].groupId);

  // splitting a grouped clip keeps both halves in the group
  const sp = T.splitClip(q, id.A, 2);
  assert.equal(sp.project.clips.filter(c => c.groupId).length, 4);

  // delete several at once (ripple) from the middle of a track
  ({ q, id } = mk());
  const dm = T.deleteClips(q, [id.A, id.B], true); near(dm.clips[0].start, 0); assert.equal(dm.clips.length, 1);
}

// merge pushes unselected clips that are in the way
{
  let q = T.emptyProject(); const id = {};
  for (const [k, d] of [['A', 5], ['X', 3], ['B', 4]]) { const r = T.addClip(q, vid(k, d)); q = r.project; id[k] = r.clipId; }
  // A 0-5, X 5-8, B 8-12; merge A+B -> A 0-5, B 5-9, X pushed to 9-12
  const m = T.mergeClips(q, [id.A, id.B]); q = m.project;
  near(q.clips.find(c => c.id === id.B).start, 5); near(q.clips.find(c => c.id === id.X).start, 9, 'X pushed after block');
  const sorted = [...q.clips].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].start >= T.clipEnd(sorted[i - 1]) - 1e-6, 'no overlaps');
}

// merge auto-fuses continuous pieces of the same footage
{
  let q = T.emptyProject(); const r = T.addClip(q, vid('A', 10)); q = r.project;
  const s1 = T.splitClip(q, r.clipId, 4); q = s1.project;
  const s2 = T.splitClip(q, s1.rightId, 7); q = s2.project;     // 0-4 | 4-7 | 7-10 of the same file
  const m = T.mergeClips(q, q.clips.map(c => c.id));
  assert.equal(m.project.clips.length, 1, 'fused into a single clip'); near(m.project.clips[0].out, 10);
  assert.ok(!m.project.clips[0].groupId, 'single clip is not a group'); assert.equal(m.ids.length, 1);
}

// merge rules
{
  let q = T.emptyProject(); const ids = [];
  for (let i = 0; i < 12; i++) { const r = T.addClip(q, vid('M' + i, 2)); q = r.project; ids.push(r.clipId); }
  assert.ok(T.mergeClips(q, ids.slice(0, 10)).project, '10 is allowed');
  assert.ok(T.mergeClips(q, ids.slice(0, 11)).error.includes('10'), '11 is refused');
  assert.ok(T.mergeClips(q, [ids[0]]).error, 'needs 2');
  const mixed = { ...q, clips: q.clips.map((c, i) => (i === 1 ? { ...c, trackId: 'v2' } : c)) };
  assert.ok(T.mergeClips(mixed, [ids[0], ids[1]]).error.includes('same track'));
}
console.log('timeline: merge / group tests passed');
