import type { Clip, FitMode, Project, Slideshow, SlideshowItem, TextItem } from './types';
import { defaultTextStyle } from './project';
import { PRESETS } from './presets';
import { presetKeyframes } from './motion';
import { AUDIO_DEFAULTS, uid } from './timeline';

export const MIN_PICTURE_SECONDS = 0.5;
export const SHORT_PICTURE_WARNING = 2;
export const MAX_PICTURES = 200;

export const DEFAULT_SLIDESHOW: Slideshow = {
  items: [], sounds: [], lengthMode: 'sound', length: 30, motion: 'zoom', transition: 'fade', transitionDur: 0.6,
  fit: 'blur', soundVolume: 1,
};

export interface MediaBrief { kind: 'video' | 'audio' | 'image'; durationSec: number }
export type MediaLookup = (id: string) => MediaBrief | undefined;

export function soundsLength(s: Slideshow, lookup: MediaLookup): number {
  return s.sounds.reduce((t, id) => t + (lookup(id)?.kind === 'audio' ? lookup(id)!.durationSec : 0), 0);
}

/** How long the finished video is: the sounds end to end, or the length you typed. */
export function slideshowLength(s: Slideshow, lookup: MediaLookup): number {
  const snd = soundsLength(s, lookup);
  if (s.lengthMode === 'custom' || snd <= 0) {
    if (s.lengthMode === 'custom') return Math.max(1, s.length);
    return Math.max(1, s.items.length * 4);   // no sound yet: 4 seconds a picture until you add one
  }
  return snd;
}

/**
 * Time on screen for each picture. A picture with its own time keeps it; the others share what is left equally.
 * If every picture has its own time, those times are used as they are.
 */
export function pictureTimes(items: SlideshowItem[], total: number): number[] {
  if (!items.length) return [];
  const fixed = items.reduce((t, i) => t + (i.seconds && i.seconds > 0 ? i.seconds : 0), 0);
  const auto = items.filter(i => !(i.seconds && i.seconds > 0)).length;
  if (!auto) return items.map(i => i.seconds!);
  const each = Math.max(MIN_PICTURE_SECONDS, (total - fixed) / auto);
  return items.map(i => (i.seconds && i.seconds > 0 ? i.seconds : each));
}

export function slideshowWarnings(s: Slideshow, lookup: MediaLookup): string[] {
  const w: string[] = [];
  if (!s.items.length) return w;
  const total = slideshowLength(s, lookup), t = pictureTimes(s.items, total), min = Math.min(...t);
  if (min < SHORT_PICTURE_WARNING) w.push(`Each picture shows for only ${min.toFixed(1)} seconds. Use fewer pictures or a longer sound for a calmer pace.`);
  const fixed = s.items.reduce((a, i) => a + (i.seconds && i.seconds > 0 ? i.seconds : 0), 0);
  if (s.lengthMode === 'sound' && fixed > total && s.items.some(i => !(i.seconds && i.seconds > 0))) w.push('The pictures with their own time are longer than the sound, so the others get the minimum.');
  return w;
}

const MOTIONS = ['zoomin', 'zoomout', 'panleft', 'panright'];

export function motionFor(mode: Slideshow['motion'], index: number): string | null {
  if (mode === 'none') return null;
  if (mode === 'zoom') return index % 2 ? 'zoomout' : 'zoomin';
  return MOTIONS[(index * 5 + 2) % MOTIONS.length];       // varied but the same every time
}

/** Replaces the pictures, sounds and captions made earlier by this tab and lays out a new slideshow. */
export function buildSlideshow(p: Project, s: Slideshow, lookup: MediaLookup): { project: Project; seconds: number } {
  const keep = p.clips.filter(c => !c.slide);
  const texts = p.texts.filter(t => !t.slide);
  const pic = PRESETS[p.preset];
  const portrait = pic.h > pic.w;

  const total = slideshowLength(s, lookup);
  const times = pictureTimes(s.items, total);
  const made: Clip[] = [];
  const caps: TextItem[] = [];
  let t = 0;
  s.items.forEach((it, i) => {
    const d = times[i];
    const kf = motionFor(s.motion, i);
    const prevD = i > 0 ? times[i - 1] : 0;
    const td = s.transition !== 'none' && i > 0 ? Math.min(s.transitionDur, 0.4 * Math.min(prevD, d)) : 0;
    made.push({
      id: uid(), mediaId: it.mediaId, trackId: 'v1', start: t, in: 0, out: d, speed: 1, slide: true,
      ...(kf ? { motion: presetKeyframes(kf, d, 0.18) } : {}),
      ...(td >= 0.1 ? { transition: { type: s.transition, dur: Math.round(td * 100) / 100 } } : {}),
    });
    if (it.caption?.trim()) {
      caps.push({ id: uid(), kind: 'caption', text: it.caption.trim(), start: t, end: t + d, style: defaultTextStyle(portrait), slide: true });
    }
    t += d;
  });
  const videoEnd = t;

  // sounds one after another from the start; the last one fades out, and loops if the video is longer
  let at = 0;
  const soundIds = s.sounds.filter(id => lookup(id)?.kind === 'audio');
  soundIds.forEach((id, i) => {
    const dur = lookup(id)!.durationSec;
    const last = i === soundIds.length - 1;
    made.push({
      id: uid(), mediaId: id, trackId: 'a1', start: at, in: 0, out: dur, speed: 1, slide: true, ...AUDIO_DEFAULTS,
      volume: s.soundVolume, loop: last && videoEnd > at + dur + 0.05, crossfade: true, fadeOut: last,
    });
    at += dur;
  });

  return { project: { ...p, fit: s.fit as FitMode, clips: [...keep, ...made], texts: [...texts, ...caps], slideshow: s }, seconds: videoEnd };
}

/** Takes the pictures and sounds out of the timeline (the slideshow list stays). */
export function clearSlideshow(p: Project): Project {
  return { ...p, clips: p.clips.filter(c => !c.slide), texts: p.texts.filter(t => !t.slide) };
}

export function moveItem<T>(arr: T[], from: number, to: number): T[] {
  if (to < 0 || to >= arr.length || from === to) return arr;
  const a = [...arr]; const [x] = a.splice(from, 1); a.splice(to, 0, x); return a;
}

/** A repeatable shuffle (the same seed gives the same order). */
export function shuffled<T>(arr: T[], seed: number): T[] {
  const a = [...arr]; let s = seed >>> 0 || 1;
  const rnd = () => { s = Math.imul(s ^ (s >>> 15), 2246822507); s = Math.imul(s ^ (s >>> 13), 3266489909); s ^= s >>> 16; return (s >>> 0) / 4294967296; };
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
