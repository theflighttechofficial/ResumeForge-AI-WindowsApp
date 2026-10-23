import { execFile } from 'node:child_process';
import os from 'node:os';

/**
 * Local hardware detection used to choose an AI model that runs well on this
 * computer. Every probe is best-effort with a short timeout: missing tools
 * (no nvidia-smi, no PowerShell) simply mean "unknown", never a crash.
 */

export interface GpuInfo {
  name: string;
  vendor: 'nvidia' | 'amd' | 'intel' | 'apple' | 'other';
  /** dedicated video memory in MB, null when it cannot be determined */
  vramMb: number | null;
  /** free video memory in MB (NVIDIA only) */
  freeVramMb: number | null;
  /** integrated graphics share system RAM and are not used for acceleration decisions */
  integrated: boolean;
}

export interface HardwareInfo {
  platform: NodeJS.Platform;
  arch: string;
  cpu: { model: string; cores: number; threads: number };
  ram: { totalMb: number; freeMb: number };
  gpus: GpuInfo[];
  /** best GPU for acceleration (dedicated, most VRAM), if any */
  bestGpu: GpuInfo | null;
  detectedAt: string;
}

export type CommandRunner = (cmd: string, args: string[], timeoutMs: number) => Promise<string>;

export const defaultRunner: CommandRunner = (cmd, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
  });

const vendorOf = (name: string): GpuInfo['vendor'] =>
  /nvidia|geforce|rtx|gtx|quadro|tesla/i.test(name) ? 'nvidia' : /amd|radeon|ati\b/i.test(name) ? 'amd' : /intel|iris|uhd|arc\b/i.test(name) ? 'intel' : /apple/i.test(name) ? 'apple' : 'other';

/** Intel UHD/Iris/HD Graphics and AMD "Radeon(TM) Graphics"/Vega APUs share system memory. Intel Arc is dedicated. */
export function isIntegrated(name: string): boolean {
  if (/intel/i.test(name) && !/\barc\b/i.test(name)) return true;
  if (/radeon\(tm\)\s*graphics|radeon graphics|vega \d+ graphics|radeon \d+m/i.test(name) && !/\brx\b/i.test(name)) return true;
  if (/microsoft basic|remote display|virtual|vmware|virtualbox|parsec|hyper-v/i.test(name)) return true;
  return false;
}

async function nvidia(run: CommandRunner): Promise<GpuInfo[]> {
  try {
    const out = await run('nvidia-smi', ['--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits'], 4000);
    return out
      .split(/\r?\n/)
      .map((l) => l.split(',').map((x) => x.trim()))
      .filter((p) => p.length >= 3 && p[0])
      .map(([name, total, free]) => ({ name, vendor: 'nvidia' as const, vramMb: Number(total) || null, freeVramMb: Number(free) || null, integrated: false }));
  } catch {
    return [];
  }
}

async function windowsGpus(run: CommandRunner): Promise<GpuInfo[]> {
  // Win32_VideoController.AdapterRAM is a 32-bit value (caps at 4 GB), so prefer the
  // driver's 64-bit HardwareInformation.qwMemorySize from the registry when present.
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    "$reg = Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' | Select-Object DriverDesc, @{n='Mem';e={$_.'HardwareInformation.qwMemorySize'}}",
    '$vc = Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM',
    '@{reg=@($reg); vc=@($vc)} | ConvertTo-Json -Depth 3 -Compress',
  ].join('; ');
  try {
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], 8000);
    return parseWindowsGpuJson(out);
  } catch {
    return [];
  }
}

/** Exported for tests. */
export function parseWindowsGpuJson(out: string): GpuInfo[] {
  let data: { reg?: Array<{ DriverDesc?: string; Mem?: number | number[] }>; vc?: Array<{ Name?: string; AdapterRAM?: number }> };
  try {
    data = JSON.parse(out);
  } catch {
    return [];
  }
  const regMem = new Map<string, number>();
  for (const r of data.reg ?? []) {
    const mem = Array.isArray(r.Mem) ? r.Mem[0] : r.Mem;
    if (r.DriverDesc && typeof mem === 'number' && mem > 0) regMem.set(r.DriverDesc.trim().toLowerCase(), mem);
  }
  return (data.vc ?? [])
    .filter((v) => v.Name)
    .map((v) => {
      const name = v.Name!.trim();
      const bytes = regMem.get(name.toLowerCase()) ?? (typeof v.AdapterRAM === 'number' && v.AdapterRAM > 0 ? v.AdapterRAM : 0);
      const integrated = isIntegrated(name);
      return { name, vendor: vendorOf(name), vramMb: bytes ? Math.round(bytes / 1024 / 1024) : null, freeVramMb: null, integrated };
    });
}

let cachedGpus: { at: number; gpus: GpuInfo[] } | null = null;

export async function detectHardware(run: CommandRunner = defaultRunner, opts: { fresh?: boolean } = {}): Promise<HardwareInfo> {
  const cpus = os.cpus();
  const threads = cpus.length || 1;
  // os.cpus() reports logical processors; assume SMT (2 threads per core) on x64 desktops when > 4
  const cores = threads > 4 ? Math.max(1, Math.round(threads / 2)) : threads;
  if (opts.fresh || !cachedGpus || Date.now() - cachedGpus.at > 10 * 60_000) {
    const nv = await nvidia(run);
    let gpus: GpuInfo[] = nv;
    if (process.platform === 'win32') {
      const win = await windowsGpus(run);
      // nvidia-smi is authoritative for NVIDIA cards (exact VRAM + free VRAM)
      gpus = [...nv, ...win.filter((w) => !(w.vendor === 'nvidia' && nv.length))];
    } else if (process.platform === 'darwin') {
      gpus = [{ name: 'Apple GPU', vendor: 'apple', vramMb: null, freeVramMb: null, integrated: true }];
    }
    cachedGpus = { at: Date.now(), gpus };
  }
  const gpus = cachedGpus.gpus;
  const dedicated = gpus.filter((g) => !g.integrated).sort((a, b) => (b.vramMb ?? 0) - (a.vramMb ?? 0));
  return {
    platform: process.platform,
    arch: process.arch,
    cpu: { model: cpus[0]?.model?.trim() || 'Unknown CPU', cores, threads },
    ram: { totalMb: Math.round(os.totalmem() / 1024 / 1024), freeMb: Math.round(os.freemem() / 1024 / 1024) },
    gpus,
    bestGpu: dedicated[0] ?? null,
    detectedAt: new Date().toISOString(),
  };
}

export function resetHardwareCacheForTests() {
  cachedGpus = null;
}
