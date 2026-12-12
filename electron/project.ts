import { dialog, BrowserWindow } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import type { LoadedProject, Project } from '../shared/types';
import { normalizeProject } from '../shared/project';
import { getSettings, updateSettings } from './settings';

function valid(p: unknown): p is Project {
  const x = p as Project;
  return !!x && x.version === 1 && Array.isArray(x.tracks) && Array.isArray(x.clips) && typeof x.name === 'string';
}

export function readProject(file: string): LoadedProject | null {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return valid(raw) ? { path: file, project: normalizeProject(raw) } : null;
  } catch { return null; }
}

function safeName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().slice(0, 80) || 'Untitled project';
}

function uniquePath(dir: string, base: string): string {
  let file = path.join(dir, `${base}.vidproj`);
  for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${base} (${n}).vidproj`);
  return file;
}

/** Writes the project. With no path yet, creates a new file named after the project. Returns the path used. */
export function saveProject(project: Project, file: string | null): string {
  const dir = getSettings().projectsDir;
  fs.mkdirSync(dir, { recursive: true });
  const target = file ?? uniquePath(dir, safeName(project.name));
  // write to a temp file first so a crash mid-save can never corrupt the project
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(project, null, 2));
  fs.renameSync(tmp, target);
  updateSettings({ lastProject: target });
  return target;
}

export function loadLast(): LoadedProject | null {
  const f = getSettings().lastProject;
  return f && fs.existsSync(f) ? readProject(f) : null;
}

export async function openProject(win: BrowserWindow): Promise<LoadedProject | null> {
  const r = await dialog.showOpenDialog(win, {
    title: 'Open project',
    defaultPath: getSettings().projectsDir,
    properties: ['openFile'],
    filters: [{ name: "MrFreeman's Funky Studio project", extensions: ['vidproj'] }],
  });
  if (r.canceled) return null;
  const loaded = readProject(r.filePaths[0]);
  if (loaded) updateSettings({ lastProject: loaded.path });
  return loaded;
}
