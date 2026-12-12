import * as fs from 'fs';
import * as path from 'path';
import type { CacheInfo } from '../shared/types';
import { cacheRoot, getSettings } from './settings';

function folderSize(dir: string): number {
  let total = 0;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      total += e.isDirectory() ? folderSize(p) : fs.statSync(p).size;
    } catch { /* file vanished or locked */ }
  }
  return total;
}

export function cacheInfo(): CacheInfo {
  const dir = cacheRoot(getSettings());
  return { dir, bytes: folderSize(dir) };
}

export function clearCache(): CacheInfo {
  const dir = cacheRoot(getSettings());
  // Safety: only ever delete a folder named VidEditorCache.
  if (path.basename(dir) === 'VidEditorCache') {
    for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    }
  }
  fs.mkdirSync(dir, { recursive: true });
  return cacheInfo();
}
