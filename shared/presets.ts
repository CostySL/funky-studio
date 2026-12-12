import type { PresetId } from './types';

export interface Preset {
  id: PresetId;
  name: string;
  group: 'Vertical' | 'Landscape' | 'Other';
  w: number;
  h: number;
  fps: 24 | 30 | 60;       // default frame rate
  maxrateM: number;        // bitrate ceiling in Mbit/s
  audioK: number;          // audio bitrate in kbit/s
  /** Areas covered by the platform's own interface (fractions of the frame). Approximate. */
  safe: { top: number; bottom: number; left: number; right: number };
  note: string;
}

export const PRESETS: Record<PresetId, Preset> = {
  tiktok:     { id: 'tiktok',     name: 'TikTok',            group: 'Vertical',  w: 1080, h: 1920, fps: 30, maxrateM: 15, audioK: 192, safe: { top: 0.08, bottom: 0.22, left: 0.05, right: 0.13 }, note: '1080×1920, 9:16' },
  shorts:     { id: 'shorts',     name: 'YouTube Shorts',    group: 'Vertical',  w: 1080, h: 1920, fps: 30, maxrateM: 15, audioK: 192, safe: { top: 0.10, bottom: 0.20, left: 0.05, right: 0.13 }, note: '1080×1920, 9:16' },
  reels:      { id: 'reels',      name: 'Instagram Reels',   group: 'Vertical',  w: 1080, h: 1920, fps: 30, maxrateM: 12, audioK: 192, safe: { top: 0.14, bottom: 0.22, left: 0.05, right: 0.12 }, note: '1080×1920, 9:16' },
  yt1080:     { id: 'yt1080',     name: 'YouTube 1080p',     group: 'Landscape', w: 1920, h: 1080, fps: 30, maxrateM: 16, audioK: 192, safe: { top: 0, bottom: 0, left: 0, right: 0 }, note: '1920×1080, 16:9' },
  yt1440:     { id: 'yt1440',     name: 'YouTube 1440p',     group: 'Landscape', w: 2560, h: 1440, fps: 30, maxrateM: 30, audioK: 256, safe: { top: 0, bottom: 0, left: 0, right: 0 }, note: '2560×1440, 16:9' },
  yt4k:       { id: 'yt4k',       name: 'YouTube 4K',        group: 'Landscape', w: 3840, h: 2160, fps: 30, maxrateM: 60, audioK: 320, safe: { top: 0, bottom: 0, left: 0, right: 0 }, note: '3840×2160, 16:9' },
  square:     { id: 'square',     name: 'Square',            group: 'Other',     w: 1080, h: 1080, fps: 30, maxrateM: 12, audioK: 192, safe: { top: 0.04, bottom: 0.08, left: 0.04, right: 0.04 }, note: '1080×1080, 1:1' },
  portrait45: { id: 'portrait45', name: 'Instagram feed 4:5', group: 'Other',    w: 1080, h: 1350, fps: 30, maxrateM: 12, audioK: 192, safe: { top: 0.04, bottom: 0.08, left: 0.04, right: 0.04 }, note: '1080×1350, 4:5' },
};

export const PRESET_LIST: Preset[] = Object.values(PRESETS);

export const presetRatio = (id: PresetId): number => PRESETS[id].w / PRESETS[id].h;

export const LEGACY_ASPECT_TO_PRESET: Record<string, PresetId> = {
  '16:9': 'yt1080', '9:16': 'tiktok', '1:1': 'square', '4:5': 'portrait45',
};

export const FONTS = ['Arial', 'Segoe UI', 'Impact', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Georgia', 'Comic Sans MS', 'Bahnschrift'];
