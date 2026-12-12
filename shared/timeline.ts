import type { Clip, MediaKind, Project } from './types';

// All editing operations are pure: they take a project and return a new one.
// That makes undo/redo trivial and lets us unit-test the logic without any UI.

export const EPS = 1e-6;
export const MIN_CLIP = 1 / 30;
export const IMAGE_SECONDS = 5;

export const uid = (): string => Math.random().toString(36).slice(2, 10);

export const clipDur = (c: Clip): number => (c.out - c.in) / c.speed;
export const clipEnd = (c: Clip): number => c.start + clipDur(c);

export { emptyProject } from './project';

export function trackClips(p: Project, trackId: string, excludeId?: string): Clip[] {
  return p.clips.filter(c => c.trackId === trackId && c.id !== excludeId).sort((a, b) => a.start - b.start);
}

/** Length of the finished video: where the last video clip ends. Music and voice never make it longer. */
export function projectDuration(p: Project): number {
  const videoIds = new Set(p.tracks.filter(t => t.kind === 'video').map(t => t.id));
  const videoEnd = p.clips.filter(c => videoIds.has(c.trackId)).reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  if (videoEnd > 0) return videoEnd;
  return p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

function replaceClip(p: Project, id: string, patch: Partial<Clip>): Project {
  return { ...p, clips: p.clips.map(c => (c.id === id ? { ...c, ...patch } : c)) };
}

const collides = (others: Clip[], start: number, dur: number): boolean =>
  others.some(o => start < clipEnd(o) - EPS && start + dur > o.start + EPS);

/** Nearest start time to `desired` where a clip of length `dur` fits without overlapping `others`. */
function nearestFree(others: Clip[], desired: number, dur: number): number | null {
  const want = Math.max(0, desired);
  if (!collides(others, want, dur)) return want;
  const candidates = [0, ...others.flatMap(o => [clipEnd(o), o.start - dur])]
    .filter(s => s >= -EPS && !collides(others, Math.max(0, s), dur))
    .map(s => Math.max(0, s));
  if (!candidates.length) return null;
  return candidates.reduce((best, s) => (Math.abs(s - want) < Math.abs(best - want) ? s : best));
}

export function addClip(
  p: Project,
  media: { id: string; kind: MediaKind; durationSec: number },
  trackId = 'v1',
  start?: number,
  extra: Partial<Clip> = {},
): { project: Project; clipId: string } {
  const dur = media.kind === 'image' ? IMAGE_SECONDS : media.durationSec;
  const others = trackClips(p, trackId);
  const wanted = start ?? others.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  const s = nearestFree(others, wanted, dur) ?? others.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  const clip: Clip = { id: uid(), mediaId: media.id, trackId, start: s, in: 0, out: dur, speed: 1, ...extra };
  return { project: { ...p, clips: [...p.clips, clip] }, clipId: clip.id };
}

/** Cuts a clip in two at timeline time t. Returns null if t is too close to an edge. */
export function splitClip(p: Project, clipId: string, t: number): { project: Project; rightId: string } | null {
  const c = p.clips.find(x => x.id === clipId);
  if (!c) return null;
  if (t <= c.start + MIN_CLIP || t >= clipEnd(c) - MIN_CLIP) return null;
  const srcT = c.in + (t - c.start) * c.speed;
  const left: Clip = { ...c, out: srcT };
  const right: Clip = { ...c, id: uid(), start: t, in: srcT };
  return { project: { ...p, clips: p.clips.flatMap(x => (x.id === clipId ? [left, right] : [x])) }, rightId: right.id };
}

export function deleteClip(p: Project, id: string, ripple: boolean): Project {
  const c = p.clips.find(x => x.id === id);
  if (!c) return p;
  const gap = clipDur(c);
  const end = clipEnd(c);
  return {
    ...p,
    clips: p.clips
      .filter(x => x.id !== id)
      .map(x => (ripple && x.trackId === c.trackId && x.start >= end - EPS ? { ...x, start: Math.max(0, x.start - gap) } : x)),
  };
}

/** Moves a clip. If the target overlaps a neighbour it lands in the nearest free slot instead. */
export function moveClip(p: Project, id: string, desiredStart: number): Project {
  const c = p.clips.find(x => x.id === id);
  if (!c) return p;
  const s = nearestFree(trackClips(p, c.trackId, id), desiredStart, clipDur(c));
  return s === null ? p : replaceClip(p, id, { start: s });
}

/** Drag the left edge. minSource is how far back into the source we may reach (0 for video, -Infinity for images). */
export function trimStart(p: Project, id: string, desiredStart: number, minSource = 0): Project {
  const c = p.clips.find(x => x.id === id);
  if (!c) return p;
  const prevEnd = trackClips(p, c.trackId, id).filter(o => clipEnd(o) <= c.start + EPS).reduce((m, o) => Math.max(m, clipEnd(o)), 0);
  const lower = Math.max(prevEnd, c.start - (c.in - minSource) / c.speed, 0);
  const upper = clipEnd(c) - MIN_CLIP;
  const s = Math.min(Math.max(desiredStart, lower), upper);
  return repackIfGrouped(replaceClip(p, id, { start: s, in: c.in + (s - c.start) * c.speed }), id);
}

/** Drag the right edge. maxSource is the length of the source (Infinity for images). */
export function trimEnd(p: Project, id: string, desiredEnd: number, maxSource: number): Project {
  const c = p.clips.find(x => x.id === id);
  if (!c) return p;
  const nextStart = trackClips(p, c.trackId, id).filter(o => o.start >= clipEnd(c) - EPS).reduce((m, o) => Math.min(m, o.start), Infinity);
  const upper = Math.min(nextStart, c.start + (maxSource - c.in) / c.speed);
  const lower = c.start + MIN_CLIP;
  const e = Math.min(Math.max(desiredEnd, lower), Math.max(upper, lower));
  return repackIfGrouped(replaceClip(p, id, { out: c.in + (e - c.start) * c.speed }), id);
}

/** Two clips can be joined if they are back to back on the timeline AND continuous in the source. */
export function canJoin(a: Clip, b: Clip): boolean {
  return (
    a.mediaId === b.mediaId && a.trackId === b.trackId && Math.abs(a.speed - b.speed) < EPS &&
    Math.abs(clipEnd(a) - b.start) < 1e-3 && Math.abs(a.out - b.in) < 1e-3
  );
}

export function nextJoinable(p: Project, id: string): Clip | null {
  const c = p.clips.find(x => x.id === id);
  if (!c) return null;
  const next = trackClips(p, c.trackId).find(o => o.id !== id && Math.abs(o.start - clipEnd(c)) < 1e-3);
  return next && canJoin(c, next) ? next : null;
}

export function joinClips(p: Project, aId: string, bId: string): Project | null {
  const a = p.clips.find(x => x.id === aId);
  const b = p.clips.find(x => x.id === bId);
  if (!a || !b || !canJoin(a, b)) return null;
  return { ...p, clips: p.clips.filter(x => x.id !== bId).map(x => (x.id === aId ? { ...a, out: b.out } : x)) };
}

/** Removes every gap on a track, pushing clips left. */
export function closeGaps(p: Project, trackId: string): Project {
  let cursor = 0;
  const moved = new Map<string, number>();
  for (const c of trackClips(p, trackId)) {
    moved.set(c.id, cursor);
    cursor += clipDur(c);
  }
  return { ...p, clips: p.clips.map(c => (moved.has(c.id) ? { ...c, start: moved.get(c.id)! } : c)) };
}

export function snapPoints(p: Project, excludeId: string | null, extra: number[] = []): number[] {
  const pts = [0, ...extra];
  for (const c of p.clips) {
    if (c.id === excludeId) continue;
    pts.push(c.start, clipEnd(c));
  }
  return pts;
}

export function snapTime(t: number, points: number[], threshold: number): number {
  let best = t;
  let bestD = threshold;
  for (const pt of points) {
    const d = Math.abs(pt - t);
    if (d <= bestD) { best = pt; bestD = d; }
  }
  return best;
}

/** Which clip is visible at time t on the video tracks (later tracks sit on top). */
export function videoClipAt(p: Project, t: number): Clip | null {
  const videoTracks = p.tracks.filter(tr => tr.kind === 'video').map(tr => tr.id);
  let found: Clip | null = null;
  for (const c of p.clips) {
    if (!videoTracks.includes(c.trackId)) continue;
    if (t >= c.start - EPS && t < clipEnd(c) - EPS) {
      if (!found || videoTracks.indexOf(c.trackId) >= videoTracks.indexOf(found.trackId)) found = c;
    }
  }
  return found;
}

/** The next clip that begins after t, within `within` seconds. Used to preload during playback. */
export function nextVideoClipAfter(p: Project, t: number, within: number): Clip | null {
  const videoTracks = p.tracks.filter(tr => tr.kind === 'video').map(tr => tr.id);
  let best: Clip | null = null;
  for (const c of p.clips) {
    if (!videoTracks.includes(c.trackId) || c.start <= t + EPS || c.start - t > within) continue;
    if (!best || c.start < best.start) best = c;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Multi-select, merge and groups
// ---------------------------------------------------------------------------

export const MAX_MERGE = 10;

export function groupMembers(p: Project, groupId: string): Clip[] {
  return p.clips.filter(c => c.groupId === groupId).sort((a, b) => a.start - b.start);
}

/** A selection always includes every member of any merged group it touches. */
export function expandGroups(p: Project, ids: string[]): string[] {
  const out = new Set(ids);
  for (const id of ids) {
    const g = p.clips.find(c => c.id === id)?.groupId;
    if (g) for (const m of groupMembers(p, g)) out.add(m.id);
  }
  return [...out];
}

/** Re-packs a group's clips back to back, starting where the group starts. Dissolves groups of one. */
export function repackGroup(p: Project, groupId: string): Project {
  const members = groupMembers(p, groupId);
  if (members.length < 2) {
    return { ...p, clips: p.clips.map(c => (c.groupId === groupId ? { ...c, groupId: undefined } : c)) };
  }
  let cursor = members[0].start;
  const pos = new Map<string, number>();
  for (const m of members) { pos.set(m.id, cursor); cursor += clipDur(m); }
  return { ...p, clips: p.clips.map(c => (pos.has(c.id) ? { ...c, start: pos.get(c.id)! } : c)) };
}

function repackIfGrouped(p: Project, clipId: string): Project {
  const g = p.clips.find(c => c.id === clipId)?.groupId;
  return g ? repackGroup(p, g) : p;
}

/** Moves several clips by the same amount. Returns null if any of them would land on top of another clip. */
export function moveClips(p: Project, ids: string[], delta: number): Project | null {
  const sel = new Set(ids);
  const moving = p.clips.filter(c => sel.has(c.id));
  if (!moving.length) return p;
  const d = Math.max(delta, -Math.min(...moving.map(c => c.start)));
  for (const c of moving) {
    const others = p.clips.filter(o => o.trackId === c.trackId && !sel.has(o.id));
    if (collides(others, c.start + d, clipDur(c))) return null;
  }
  return { ...p, clips: p.clips.map(c => (sel.has(c.id) ? { ...c, start: c.start + d } : c)) };
}

export function deleteClips(p: Project, ids: string[], ripple: boolean): Project {
  const doomed = p.clips.filter(c => ids.includes(c.id)).sort((a, b) => b.start - a.start);
  const groups = new Set(doomed.map(c => c.groupId).filter((g): g is string => !!g));
  let next = p;
  for (const c of doomed) next = deleteClip(next, c.id, ripple);
  for (const g of groups) next = repackGroup(next, g);
  return next;
}

export function ungroup(p: Project, ids: string[]): Project {
  const sel = new Set(expandGroups(p, ids));
  return { ...p, clips: p.clips.map(c => (sel.has(c.id) ? { ...c, groupId: undefined } : c)) };
}

export type MergeResult = { project: Project; ids: string[] } | { error: string };

/**
 * Merge 2 to MAX_MERGE clips from one track into a single continuous block:
 *  - the clips are laid back to back in timeline order, starting where the first one starts
 *  - pieces cut from the same source that are now continuous are joined into one clip
 *  - anything else on the track that is now in the way is pushed to the right
 *  - what remains is locked together as a group so it moves as one
 */
export function mergeClips(p: Project, ids: string[]): MergeResult {
  const chosen = p.clips.filter(c => ids.includes(c.id)).sort((a, b) => a.start - b.start);
  if (chosen.length < 2) return { error: 'Select at least 2 clips to merge.' };
  if (chosen.length > MAX_MERGE) return { error: `You can merge up to ${MAX_MERGE} clips at a time.` };
  if (new Set(chosen.map(c => c.trackId)).size > 1) return { error: 'Merge works on clips in the same track.' };

  const trackId = chosen[0].trackId;
  const gid = uid();
  const blockStart = chosen[0].start;

  let cursor = blockStart;
  const packed = new Map<string, Clip>();
  for (const c of chosen) {
    packed.set(c.id, { ...c, start: cursor, groupId: gid });
    cursor += clipDur(c);
  }
  const blockEnd = cursor;

  // push aside unselected clips that the merged block now overlaps
  const pushed = new Map<string, number>();
  let edge = blockEnd;
  for (const o of trackClips(p, trackId).filter(x => !packed.has(x.id) && x.start >= blockStart - EPS)) {
    const s = o.start < edge - EPS ? edge : o.start;
    if (s !== o.start) pushed.set(o.id, s);
    edge = s + clipDur(o);
  }

  let next: Project = {
    ...p,
    clips: p.clips.map(c => packed.get(c.id) ?? (pushed.has(c.id) ? { ...c, start: pushed.get(c.id)! } : c)),
  };

  // fuse neighbours that are the same footage, back to back
  let order = chosen.map(c => c.id);
  for (let i = 0; i < order.length - 1; ) {
    const joined = joinClips(next, order[i], order[i + 1]);
    if (joined) { next = joined; order = [...order.slice(0, i + 1), ...order.slice(i + 2)]; } else i++;
  }
  if (order.length === 1) next = repackGroup(next, gid); // a single clip needs no group
  return { project: next, ids: order };
}

/** Applies the same change to several clips (volume, loop...). */
export function patchClips(p: Project, ids: string[], patch: Partial<Clip>): Project {
  const sel = new Set(ids);
  return { ...p, clips: p.clips.map(c => (sel.has(c.id) ? { ...c, ...patch } : c)) };
}

export const AUDIO_DEFAULTS: Partial<Clip> = { volume: 1, loop: false, crossfade: true, fadeOut: true };
export const VOICE_DEFAULTS: Partial<Clip> = { volume: 1, loop: false, crossfade: false, fadeOut: false };

/** How long an audio clip actually plays: looping clips run to the end of the video. */
export function audioEffectiveLength(c: Clip, videoEnd: number): number {
  const L = clipDur(c);
  const room = Math.max(0, videoEnd - c.start);
  return c.loop ? room : Math.min(L, room);
}

export const MIN_SPEED = 0.1;
export const MAX_SPEED = 8;

/** Changes a clip's speed. Clips after it on the same track move so nothing overlaps and gaps stay as they were. */
export function setSpeed(p: Project, id: string, speed: number): Project {
  const c = p.clips.find(x => x.id === id);
  if (!c) return p;
  const sp = Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed));
  const delta = (c.out - c.in) / sp - clipDur(c);
  const end = clipEnd(c);
  return {
    ...p,
    clips: p.clips.map(x => {
      if (x.id === id) return { ...x, speed: sp };
      if (x.trackId === c.trackId && x.start >= end - EPS) return { ...x, start: Math.max(0, x.start + delta) };
      return x;
    }),
  };
}

/** The clip that starts exactly where this one ends on the same track (within a frame). */
export function nextAdjacent(p: Project, id: string): Clip | null {
  const c = p.clips.find(x => x.id === id);
  if (!c) return null;
  return trackClips(p, c.trackId).find(o => o.id !== id && Math.abs(o.start - clipEnd(c)) < 0.01) ?? null;
}

export function prevAdjacent(p: Project, id: string): Clip | null {
  const c = p.clips.find(x => x.id === id);
  if (!c) return null;
  return trackClips(p, c.trackId).find(o => o.id !== id && Math.abs(clipEnd(o) - c.start) < 0.01) ?? null;
}

/** Longest transition that fits between a clip and the one before it. */
export function maxTransition(p: Project, id: string): number {
  const c = p.clips.find(x => x.id === id), prev = prevAdjacent(p, id);
  if (!c || !prev) return 0;
  return Math.max(0, Math.min(2, clipDur(c) * 0.9, clipDur(prev) * 0.9));
}

// ---------- copy, paste, duplicate, repeat ----------
export const MAX_REPEAT = 50;

/** Clips copied from the timeline, with their positions relative to the first one. */
export interface ClipSnapshot { clips: (Clip & { offset: number })[] }

export function copyClips(p: Project, ids: string[]): ClipSnapshot | null {
  const sel = new Set(expandGroups(p, ids));
  const chosen = p.clips.filter(c => sel.has(c.id));
  if (!chosen.length) return null;
  const first = Math.min(...chosen.map(c => c.start));
  return { clips: chosen.sort((a, b) => a.start - b.start).map(c => ({ ...c, offset: c.start - first })) };
}

/**
 * Puts copies of the snapshot on the timeline at time `at`, on the tracks they came from.
 * On the video track, a paste inside a clip goes to the end of that clip, and clips after the paste point
 * move along to make room (ripple), so nothing is overwritten. Audio is never shifted; a copy that would
 * land on other audio goes to the nearest free spot.
 */
export function pasteClips(p: Project, snap: ClipSnapshot, at: number): { project: Project; ids: string[]; end: number } {
  const videoTracks = new Set(p.tracks.filter(t => t.kind === 'video').map(t => t.id));
  const onVideo = snap.clips.filter(c => videoTracks.has(c.trackId));
  let t0 = Math.max(0, at);
  if (onVideo.length) {
    const inside = p.clips.find(o => videoTracks.has(o.trackId) && t0 > o.start + EPS && t0 < clipEnd(o) - EPS);
    if (inside) t0 = clipEnd(inside);
  }
  const span = onVideo.length ? Math.max(...onVideo.map(c => c.offset + clipDur(c))) : 0;

  let clips = p.clips;
  if (span > 0) {
    const tracks = new Set(onVideo.map(c => c.trackId));
    clips = clips.map(o => (tracks.has(o.trackId) && o.start >= t0 - EPS ? { ...o, start: o.start + span } : o));
  }
  const groupMap = new Map<string, string>();
  const made: Clip[] = [];
  for (const c of snap.clips) {
    const { offset, ...rest } = c;
    let start = t0 + offset;
    if (!videoTracks.has(c.trackId)) {
      const others = [...clips, ...made].filter(o => o.trackId === c.trackId);
      start = nearestFree(others.sort((a, b) => a.start - b.start), start, clipDur(c)) ?? start;
    }
    let groupId: string | undefined;
    if (rest.groupId) { if (!groupMap.has(rest.groupId)) groupMap.set(rest.groupId, uid()); groupId = groupMap.get(rest.groupId); }
    made.push({ ...rest, id: uid(), start, groupId });
  }
  const end = Math.max(t0, ...made.map(clipEnd));
  return { project: { ...p, clips: [...clips, ...made] }, ids: made.map(c => c.id), end };
}

/** `count` copies of the selection, laid back to back right after it. */
export function repeatClips(p: Project, ids: string[], count: number): { project: Project; ids: string[] } | null {
  const snap = copyClips(p, ids);
  if (!snap) return null;
  const n = Math.max(1, Math.min(MAX_REPEAT, Math.floor(count)));
  const videoTracks = new Set(p.tracks.filter(t => t.kind === 'video').map(t => t.id));
  const base = snap.clips.filter(c => videoTracks.has(c.trackId));
  let at = Math.max(...(base.length ? base : snap.clips).map(c => clipEnd(c)));
  let proj = p; const all: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = pasteClips(proj, snap, at);
    proj = r.project; all.push(...r.ids); at = r.end;
  }
  return { project: proj, ids: all };
}

/** One copy straight after the selection. */
export const duplicateClips = (p: Project, ids: string[]) => repeatClips(p, ids, 1);
