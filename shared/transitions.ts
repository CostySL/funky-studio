import type { TransitionType } from './types';

export interface TransitionDef { id: string; name: string; group: string }

/** Every style is one of ffmpeg's built-in xfade transitions. */
export const TRANSITIONS: TransitionDef[] = [
  { id: 'fade', name: 'Fade', group: 'Fades' }, { id: 'dissolve', name: 'Dissolve', group: 'Fades' },
  { id: 'fadeblack', name: 'Dip to black', group: 'Fades' }, { id: 'fadewhite', name: 'Dip to white', group: 'Fades' },
  { id: 'fadegrays', name: 'Dip to grey', group: 'Fades' }, { id: 'fadefast', name: 'Fast fade', group: 'Fades' },
  { id: 'fadeslow', name: 'Slow fade', group: 'Fades' },

  { id: 'wipeleft', name: 'Wipe left', group: 'Wipes' }, { id: 'wiperight', name: 'Wipe right', group: 'Wipes' },
  { id: 'wipeup', name: 'Wipe up', group: 'Wipes' }, { id: 'wipedown', name: 'Wipe down', group: 'Wipes' },

  { id: 'slideleft', name: 'Slide left', group: 'Slides' }, { id: 'slideright', name: 'Slide right', group: 'Slides' },
  { id: 'slideup', name: 'Slide up', group: 'Slides' }, { id: 'slidedown', name: 'Slide down', group: 'Slides' },
  { id: 'smoothleft', name: 'Smooth left', group: 'Slides' }, { id: 'smoothright', name: 'Smooth right', group: 'Slides' },
  { id: 'revealleft', name: 'Reveal left', group: 'Slides' }, { id: 'revealright', name: 'Reveal right', group: 'Slides' },

  { id: 'circleopen', name: 'Circle open', group: 'Shapes' }, { id: 'circleclose', name: 'Circle close', group: 'Shapes' },
  { id: 'circlecrop', name: 'Circle crop', group: 'Shapes' }, { id: 'rectcrop', name: 'Box crop', group: 'Shapes' },
  { id: 'radial', name: 'Clock sweep', group: 'Shapes' }, { id: 'diagtl', name: 'Diagonal', group: 'Shapes' },

  { id: 'vertopen', name: 'Doors open', group: 'Doors and slices' }, { id: 'vertclose', name: 'Doors close', group: 'Doors and slices' },
  { id: 'horzopen', name: 'Blinds open', group: 'Doors and slices' }, { id: 'horzclose', name: 'Blinds close', group: 'Doors and slices' },
  { id: 'hlslice', name: 'Slices left', group: 'Doors and slices' }, { id: 'hrslice', name: 'Slices right', group: 'Doors and slices' },
  { id: 'vuslice', name: 'Slices up', group: 'Doors and slices' }, { id: 'vdslice', name: 'Slices down', group: 'Doors and slices' },
  { id: 'hlwind', name: 'Wind left', group: 'Doors and slices' }, { id: 'vuwind', name: 'Wind up', group: 'Doors and slices' },

  { id: 'pixelize', name: 'Pixelate', group: 'Effects' }, { id: 'hblur', name: 'Blur', group: 'Effects' },
  { id: 'zoomin', name: 'Zoom in', group: 'Effects' }, { id: 'squeezeh', name: 'Squeeze sideways', group: 'Effects' },
  { id: 'squeezev', name: 'Squeeze down', group: 'Effects' }, { id: 'distance', name: 'Distance', group: 'Effects' },
];
export const TRANSITION_GROUPS = [...new Set(TRANSITIONS.map(t => t.group))];
export const TRANSITION_IDS = TRANSITIONS.map(t => t.id);
export const RANDOM_TRANSITION = 'random';
export const DEFAULT_TRANSITION = { type: 'fade' as TransitionType, dur: 0.6 };
export const transitionName = (id: string): string => (id === RANDOM_TRANSITION ? 'Random' : TRANSITIONS.find(t => t.id === id)?.name ?? id);

const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** The real style for a clip. "Random" picks a different one for each clip, the same every time (preview and export agree). */
export function resolveTransition(type: string, clipId: string, index = 0): string {
  if (type === RANDOM_TRANSITION) return TRANSITION_IDS[(hash(clipId) + index * 7) % TRANSITION_IDS.length];
  return TRANSITION_IDS.includes(type) ? type : 'fade';
}
