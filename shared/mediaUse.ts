import type { Project } from './types';

/** How many places on the timeline or in the slideshow list use this media item. */
export function mediaUses(p: Project, mediaId: string): number {
  const s = p.slideshow;
  return p.clips.filter(c => c.mediaId === mediaId).length
    + (s ? s.items.filter(i => i.mediaId === mediaId).length + s.sounds.filter(id => id === mediaId).length : 0);
}

/** The project without anything that uses this media item. Clips that were joined to it are left in place. */
export function removeMediaFromProject(p: Project, mediaId: string): Project {
  const s = p.slideshow;
  return {
    ...p,
    clips: p.clips.filter(c => c.mediaId !== mediaId),
    slideshow: s ? { ...s, items: s.items.filter(i => i.mediaId !== mediaId), sounds: s.sounds.filter(id => id !== mediaId) } : s,
  };
}

/** Points everything that used one media id at another (used when a removed file is brought back). */
export function remapMedia(p: Project, from: string, to: string): Project {
  const s = p.slideshow;
  return {
    ...p,
    clips: p.clips.map(c => (c.mediaId === from ? { ...c, mediaId: to } : c)),
    slideshow: s ? { ...s, items: s.items.map(i => (i.mediaId === from ? { ...i, mediaId: to } : i)), sounds: s.sounds.map(id => (id === from ? to : id)) } : s,
  };
}
