export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${units[i]}`;
}

export const ENCODER_LABELS: Record<string, string> = {
  h264_nvenc: 'H.264 (NVIDIA NVENC)',
  hevc_nvenc: 'HEVC (NVIDIA NVENC)',
  av1_nvenc: 'AV1 (NVIDIA NVENC)',
  h264_amf: 'H.264 (AMD AMF)',
  hevc_amf: 'HEVC (AMD AMF)',
  av1_amf: 'AV1 (AMD AMF)',
  libx264: 'H.264 (CPU)',
  libx265: 'HEVC (CPU)',
};

export function formatDuration(sec: number): string {
  if (!sec || sec < 0) return '0:00';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${m}:${String(r).padStart(2, '0')}`;
}

export function fpsLabel(fps: number): string {
  return `${Math.round(fps * 100) / 100} fps`;
}

/** hh:mm:ss:ff, the format video editors use. */
export function formatTimecode(sec: number, fps = 30): string {
  const total = Math.max(0, sec);
  const whole = Math.floor(total);
  const f = Math.min(fps - 1, Math.floor((total - whole) * fps + 1e-6));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(h)}:${p(m)}:${p(s)}:${p(f)}`;
}
