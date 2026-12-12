import { execFile } from 'child_process';

export interface RunResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

/** Runs a program without opening a console window and never throws. */
export function run(cmd: string, args: string[], timeoutMs = 30_000): Promise<RunResult> {
  return new Promise(resolve => {
    execFile(
      cmd, args,
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout), stderr: String(stderr) }),
    );
  });
}

export function powershell(script: string, timeoutMs = 15_000): Promise<RunResult> {
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], timeoutMs);
}
