import type {
  EncoderId, EncoderProbe, HardwareInfo, ProxyHeight, Recommendation, Settings,
} from './types';

/**
 * Turns the hardware scan + encoder test results into sensible defaults.
 * Pure function: no I/O, so it is unit-tested in test/recommend.test.js.
 */
export function recommend(hw: HardwareInfo, probes: EncoderProbe[] | null): Recommendation {
  const notes: string[] = [];
  const ok = new Set((probes ?? []).filter(p => p.available).map(p => p.id));

  if (!probes) {
    notes.push('FFmpeg is not installed yet, so encoders could not be tested.');
  }

  const hasNvidia = hw.gpus.some(g => g.vendor === 'nvidia');
  const hasAmd = hw.gpus.some(g => g.vendor === 'amd');
  const vendorOrder: Array<'nvenc' | 'amf'> = hasAmd && !hasNvidia ? ['amf', 'nvenc'] : ['nvenc', 'amf'];

  const pick = (codec: 'h264' | 'hevc' | 'av1', cpuFallback: EncoderId | null): EncoderId | null => {
    for (const v of vendorOrder) {
      const id = `${codec}_${v}` as EncoderId;
      if (ok.has(id)) return id;
    }
    return cpuFallback;
  };

  const h264 = pick('h264', 'libx264')!;
  const hevc = pick('hevc', 'libx265')!;
  const av1 = pick('av1', null);
  const hardwareEncoding = h264.endsWith('_nvenc') || h264.endsWith('_amf');

  if (probes && !hardwareEncoding) {
    notes.push('No hardware encoder works. Exports will use the CPU, which is slow at 1440p and 4K. Update your GPU driver and rescan.');
  }
  if (hardwareEncoding && av1) {
    notes.push('Hardware AV1 encoding is available.');
  }
  if (hardwareEncoding && !av1) {
    notes.push('AV1 hardware encoding is not available, so exports will use H.264 or HEVC.');
  }
  if (hw.ramGB < 15) {
    notes.push('Under 16 GB of RAM: 4K editing may feel sluggish. Smaller proxies are used.');
  }

  let tier: Recommendation['tier'];
  if (hw.ramGB >= 30 && hw.cpuThreads >= 12 && hardwareEncoding) tier = 'high';
  else if (hw.ramGB >= 15 && hw.cpuThreads >= 6) tier = 'mid';
  else tier = 'low';

  const proxyHeight: ProxyHeight = tier === 'low' ? 540 : 720;
  const previewScale = tier === 'high' ? 'full' : tier === 'mid' ? 'half' : 'quarter';
  const proxyJobs = tier === 'high' ? 3 : tier === 'mid' ? 2 : 1;

  return { tier, h264, hevc, av1, hardwareEncoding, proxyHeight, previewScale, proxyJobs, notes };
}

export function activeEncoder(settings: Pick<Settings, 'encoderOverride'>, rec: Recommendation): EncoderId {
  return settings.encoderOverride === 'auto' ? rec.h264 : settings.encoderOverride;
}

export function activeProxyHeight(settings: Pick<Settings, 'proxyOverride'>, rec: Recommendation): ProxyHeight {
  return settings.proxyOverride === 'auto' ? rec.proxyHeight : settings.proxyOverride;
}
