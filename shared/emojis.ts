import type { EmojiItem } from './types';

export interface EmojiDef { id: string; char: string; name: string; file: string; frames: number; cols: number; credit: string }

export const EMOJI_CELL = 256;
export const EMOJI_FPS = 1000 / 42;
export const EMOJI_FPS_RATIONAL = '500/21';
export const EMOJI_MIN_SIZE = 4;
export const EMOJI_MAX_SIZE = 80;
export const EMOJI_DEFAULT_LEN = 3;

export const EMOJIS: EmojiDef[] = [
  { id: 'cry', char: '😭', name: 'Crying', file: 'cry.webp', frames: 73, cols: 9, credit: 'Fluent Emoji' },
  { id: 'scream', char: '😱', name: 'Surprised', file: 'scream.webp', frames: 56, cols: 8, credit: 'Fluent Emoji' },
  { id: 'joy', char: '😂', name: 'Laughing', file: 'joy.webp', frames: 48, cols: 7, credit: 'Fluent Emoji' },
  { id: 'think', char: '🤔', name: 'Thinking', file: 'think.webp', frames: 73, cols: 9, credit: 'Fluent Emoji' },
  { id: 'rofl', char: '🤣', name: 'Rolling on the floor', file: 'rofl.webp', frames: 72, cols: 9, credit: 'Fluent Emoji' },
];

export const emojiDef = (id: string): EmojiDef | undefined => EMOJIS.find(e => e.id === id);
export const emojiRows = (d: EmojiDef): number => Math.ceil(d.frames / d.cols);
export const emojiUrl = (d: EmojiDef): string => `./emoji/${d.file}`;

/** Animation frame shown `elapsed` seconds after the emoji appears. It loops for as long as the emoji is on screen. */
export function emojiFrame(d: EmojiDef, elapsed: number): number {
  return Math.max(0, Math.floor(elapsed * EMOJI_FPS + 1e-6)) % d.frames;
}
export function emojiCell(d: EmojiDef, frame: number): { col: number; row: number } {
  return { col: frame % d.cols, row: Math.floor(frame / d.cols) };
}

/** Where a new emoji goes: just below the middle, nudged so several don't stack exactly. */
export function emojiStartPosition(existing: EmojiItem[]): { x: number; y: number } {
  const k = existing.length % 5;
  return { x: 0.5 + (k - 2) * 0.06, y: 0.45 + (k % 2) * 0.06 };
}

export const clampEmoji = (e: EmojiItem): EmojiItem => ({
  ...e,
  x: Math.min(1, Math.max(0, e.x)), y: Math.min(1, Math.max(0, e.y)),
  size: Math.min(EMOJI_MAX_SIZE, Math.max(EMOJI_MIN_SIZE, e.size)),
});
