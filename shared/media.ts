import type { MediaKind } from './types';

export const VIDEO_EXT = ['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', 'mts', 'm2ts', 'wmv', 'mpg', 'mpeg'];
export const AUDIO_EXT = ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'opus', 'wma'];
export const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'bmp'];

export function kindFromExt(ext: string): MediaKind | null {
  const e = ext.replace(/^\./, '').toLowerCase();
  if (VIDEO_EXT.includes(e)) return 'video';
  if (AUDIO_EXT.includes(e)) return 'audio';
  if (IMAGE_EXT.includes(e)) return 'image';
  return null;
}

export function parseFps(s?: string): number {
  if (!s) return 0;
  const [a, b] = s.split('/').map(Number);
  if (!a || Number.isNaN(a)) return 0;
  return b ? a / b : a;
}

// Loose shape of ffprobe's JSON output (only fields we read).
interface RawStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  bits_per_raw_sample?: string;
  color_transfer?: string;
  channels?: number;
  sample_rate?: string;
  duration?: string;
  disposition?: { attached_pic?: number };
  tags?: { rotate?: string };
  side_data_list?: Array<{ rotation?: number }>;
}
export interface RawProbe {
  streams?: RawStream[];
  format?: { duration?: string };
}

export interface ProbeInfo {
  kind: MediaKind;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  vfr: boolean;
  videoCodec: string | null;
  pixFmt: string | null;
  bitDepth: number;
  hdr: boolean;
  rotation: number;
  hasAudio: boolean;
  audioCodec: string | null;
  audioChannels: number;
  sampleRate: number;
}

/** Converts ffprobe JSON into the facts the editor cares about. Returns null if the file doesn't match its extension. */
export function parseProbe(raw: RawProbe, kind: MediaKind): ProbeInfo | null {
  const streams = raw.streams ?? [];
  const v = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const art = streams.find(s => s.codec_type === 'video' && s.disposition?.attached_pic);
  const a = streams.find(s => s.codec_type === 'audio');

  if (kind === 'video' && !v) return null;
  if (kind === 'audio' && !a) return null;
  if (kind === 'image' && !v && !art) return null;

  const durationSec = Number(raw.format?.duration ?? v?.duration ?? a?.duration ?? 0) || 0;
  const vs = kind === 'image' ? (v ?? art) : v;

  let rotation = 0;
  if (vs) {
    const r = vs.side_data_list?.find(d => d.rotation !== undefined)?.rotation ?? Number(vs.tags?.rotate ?? 0);
    rotation = ((Math.round(Math.abs(r || 0)) % 360) + 360) % 360;
  }
  const swap = rotation === 90 || rotation === 270;
  const rawW = vs?.width ?? 0;
  const rawH = vs?.height ?? 0;

  const avg = parseFps(vs?.avg_frame_rate);
  const rate = parseFps(vs?.r_frame_rate);
  const fps = kind === 'video' ? avg || rate : 0;
  const vfr = kind === 'video' && avg > 0 && rate > 0 && Math.abs(avg - rate) / rate > 0.02;

  const pix = vs?.pix_fmt ?? null;
  const bitDepth = Number(vs?.bits_per_raw_sample) || (pix && /12(le|be)/.test(pix) ? 12 : pix && /10(le|be)/.test(pix) ? 10 : 8);

  return {
    kind,
    durationSec,
    width: swap ? rawH : rawW,
    height: swap ? rawW : rawH,
    fps,
    vfr,
    videoCodec: vs?.codec_name ?? null,
    pixFmt: pix,
    bitDepth,
    hdr: ['smpte2084', 'arib-std-b67'].includes(vs?.color_transfer ?? ''),
    rotation,
    hasAudio: !!a,
    audioCodec: a?.codec_name ?? null,
    audioChannels: a?.channels ?? 0,
    sampleRate: Number(a?.sample_rate ?? 0) || 0,
  };
}

const EDIT_FRIENDLY_CODECS = ['h264', 'vp8', 'vp9', 'av1'];

/** Why a clip should get an editing proxy. Empty list = plays fine as is. */
export function proxyReasons(i: Pick<ProbeInfo, 'kind' | 'width' | 'height' | 'fps' | 'vfr' | 'videoCodec' | 'bitDepth' | 'hdr'>): string[] {
  if (i.kind !== 'video') return [];
  const reasons: string[] = [];
  const short = Math.min(i.width, i.height);
  if (short >= 2000) reasons.push('4K');
  else if (short > 1100) reasons.push('1440p');
  if (i.fps > 60.5) reasons.push(`${Math.round(i.fps)} fps`);
  if (i.videoCodec && !EDIT_FRIENDLY_CODECS.includes(i.videoCodec)) reasons.push(i.videoCodec.toUpperCase());
  if (i.hdr) reasons.push('HDR');
  else if (i.bitDepth > 8) reasons.push(`${i.bitDepth}-bit`);
  if (i.vfr) reasons.push('variable frame rate');
  return reasons;
}

/** ffmpeg -vf chain for a proxy: shorter side = target, frame rate capped at 60, constant frame rate, 8-bit 4:2:0. */
export function proxyFilter(i: Pick<ProbeInfo, 'width' | 'height' | 'fps' | 'vfr'>, targetShortSide: number): string {
  const parts: string[] = [];
  const portrait = i.height > i.width;
  if (Math.min(i.width, i.height) > targetShortSide) {
    parts.push(portrait ? `scale=${targetShortSide}:-2` : `scale=-2:${targetShortSide}`);
  }
  if (i.fps > 60.5) parts.push('fps=60');
  else if (i.vfr && i.fps > 0) parts.push(`fps=${i.fps.toFixed(3)}`);
  parts.push('format=yuv420p');
  return parts.join(',');
}
