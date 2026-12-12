import type { Project, TextStyle } from './types';
import { LEGACY_ASPECT_TO_PRESET } from './presets';

export const defaultTextStyle = (portrait: boolean): TextStyle => ({
  look: 'plain', font: 'Arial', size: portrait ? 4.2 : 5, color: '#FFFFFF', highlight: '#FFD60A',
  bold: true, outline: true, box: false, x: 0.5, y: portrait ? 0.7 : 0.86,
});

export function emptyProject(name = 'Untitled project'): Project {
  return {
    version: 1, name, fps: 30, preset: 'yt1080', fit: 'crop', cropX: 0.5,
    tracks: [
      { id: 'v1', kind: 'video', name: 'Video' },
      { id: 'a1', kind: 'audio', name: 'Audio' },
      { id: 'a2', kind: 'audio', name: 'Voice' },
    ],
    clips: [], texts: [], watermarkImage: null, watermarkText: null, emojis: [],
  };
}

/** Fills in anything an older project file doesn't have, so the rest of the app can rely on every field. */
export function normalizeProject(raw: Project): Project {
  const base = emptyProject(raw.name);
  const tracks = [...raw.tracks];
  for (const t of base.tracks) if (!tracks.some(x => x.id === t.id)) tracks.push(t);
  const preset = raw.preset ?? (raw.aspect ? LEGACY_ASPECT_TO_PRESET[raw.aspect] : undefined) ?? 'yt1080';
  return {
    ...base, ...raw, preset, tracks,
    fit: raw.fit ?? 'crop', cropX: raw.cropX ?? 0.5,
    texts: raw.texts ?? [], watermarkImage: raw.watermarkImage ?? null, watermarkText: raw.watermarkText ?? null, emojis: raw.emojis ?? [], gifs: raw.gifs ?? [],
    aspect: undefined,
  };
}
