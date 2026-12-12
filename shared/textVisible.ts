import type { Project, TextItem } from './types';

/**
 * Whether a caption or text is drawn on the video (preview and export).
 * Hidden ones stay on the timeline, and captions are still read out by the voice.
 */
export function textShown(p: Pick<Project, 'hideCaptions'>, t: Pick<TextItem, 'kind' | 'hidden'>): boolean {
  if (t.hidden) return false;
  return !(t.kind === 'caption' && p.hideCaptions);
}

export function visibleTexts(p: Pick<Project, 'texts' | 'hideCaptions'>): TextItem[] {
  return p.texts.filter(t => textShown(p, t));
}
