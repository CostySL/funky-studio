import * as os from 'os';
import type { GpuInfo, GpuVendor, HardwareInfo } from '../shared/types';
import { powershell, run } from './run';

function vendorOf(name: string): GpuVendor {
  if (/nvidia|geforce|rtx|quadro/i.test(name)) return 'nvidia';
  if (/amd|radeon|\bRX\b/i.test(name)) return 'amd';
  if (/intel/i.test(name)) return 'intel';
  return 'other';
}

async function nvidiaVram(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const r = await run('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], 6000);
  if (!r.ok) return map;
  for (const line of r.stdout.split(/\r?\n/)) {
    const [name, mib] = line.split(',').map(s => s.trim());
    if (name && mib && !Number.isNaN(Number(mib))) map.set(name.toLowerCase(), Math.round(Number(mib) / 1024));
  }
  return map;
}

async function detectGpus(): Promise<GpuInfo[]> {
  const r = await powershell(
    'Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion | ConvertTo-Json -Compress',
  );
  if (!r.ok || !r.stdout.trim()) return [];

  let rows: Array<{ Name?: string; DriverVersion?: string }> = [];
  try {
    const parsed = JSON.parse(r.stdout);
    rows = Array.isArray(parsed) ? parsed : [parsed];
  } catch { return []; }

  const nv = await nvidiaVram();
  return rows
    .filter(g => g.Name && !/basic display|virtual|remote|parsec|meta/i.test(g.Name))
    .map(g => {
      const name = g.Name!.trim();
      return {
        name,
        vendor: vendorOf(name),
        vramGB: nv.get(name.toLowerCase()) ?? null,
        driverVersion: g.DriverVersion ?? '',
      };
    });
}

export async function detectHardware(): Promise<HardwareInfo> {
  const cpus = os.cpus();
  return {
    cpuModel: cpus[0]?.model.trim() ?? 'Unknown CPU',
    cpuThreads: cpus.length,
    ramGB: Math.ceil(os.totalmem() / 1024 ** 3),
    gpus: await detectGpus(),
    os: `${os.type()} ${os.release()}`,
  };
}
