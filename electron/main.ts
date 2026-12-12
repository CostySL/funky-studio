import { cancelWhisper, installWhisper, transcribe, whisperStatus } from './whisper';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import type { CleanupRegion, MediaItem, ExportOptions, ImportResult, Project, Settings, SoundFile, SystemScan } from '../shared/types';
import { AUDIO_EXT, IMAGE_EXT, VIDEO_EXT } from '../shared/media';
import { cancelExport, startExport } from './export';
import { installTts, shutdownTts, speak, ttsStatus } from './tts';
import { initRecording, shutdownRecording } from './recording';
import { cacheInfo, clearCache } from './cache';
import { getFfmpegStatus, installFfmpeg, probeEncoders, resolveFfmpeg } from './ffmpeg';
import { detectHardware } from './hardware';
import {
  cleanupFrame, probeGif, importMedia, importOne, initMedia, listMedia, makeProxyNow, onCacheCleared, readWaveform, relinkMedia, removeMedia,
} from './media';
import { loadLast, openProject, saveProject } from './project';
import { registerHandler, registerImage, registerScheme } from './protocol';
import { getSettings, initSettings, updateSettings, userFile } from './settings';

registerScheme();

let win: BrowserWindow | null = null;

function createWindow(): void {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#12151b',
    title: "MrFreeman's Funky Studio",
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false,      // keeps sound recording running while the window is minimised
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
}

async function scanSystem(): Promise<SystemScan> {
  const hardware = await detectHardware();
  const found = resolveFfmpeg(getSettings());
  const probes = found ? await probeEncoders(found.ffmpeg) : null;
  const scan: SystemScan = { hardware, probes, scannedAt: new Date().toISOString() };
  fs.writeFileSync(userFile('system-scan.json'), JSON.stringify(scan, null, 2));
  return scan;
}

function registerIpc(): void {
  ipcMain.handle('settings:get', () => getSettings());
  ipcMain.handle('settings:update', (_e, patch: Partial<Settings>) => updateSettings(patch));

  ipcMain.handle('dialog:folder', async (_e, title: string, defaultPath?: string) => {
    const r = await dialog.showOpenDialog(win!, { title, defaultPath, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('dialog:file', async (_e, title: string, name: string, extensions: string[]) => {
    const r = await dialog.showOpenDialog(win!, { title, properties: ['openFile'], filters: [{ name, extensions }] });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle('system:cached', (): SystemScan | null => {
    try { return JSON.parse(fs.readFileSync(userFile('system-scan.json'), 'utf8')); } catch { return null; }
  });
  ipcMain.handle('system:scan', () => scanSystem());

  ipcMain.handle('ffmpeg:status', () => getFfmpegStatus(getSettings()));
  ipcMain.handle('ffmpeg:install', () =>
    installFfmpeg(getSettings(), p => win?.webContents.send('ffmpeg:progress', p)));

  ipcMain.handle('cache:info', () => cacheInfo());
  ipcMain.handle('cache:clear', () => {
    onCacheCleared();
    return clearCache();
  });
  ipcMain.handle('shell:open', async (_e, p: string) => { await shell.openPath(p); });
  ipcMain.handle('shell:showInFolder', (_e, p: string) => { shell.showItemInFolder(p); });

  ipcMain.handle('project:loadLast', () => loadLast());
  ipcMain.handle('project:open', () => openProject(win!));
  ipcMain.handle('project:save', (_e, project: Project, file: string | null) => saveProject(project, file));

  ipcMain.handle('sounds:list', (): SoundFile[] => {
    const out: SoundFile[] = [];
    const walk = (dir: string, depth: number) => {
      let entries: fs.Dirent[] = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory() && depth < 2) walk(p, depth + 1);
        else if (e.isFile() && AUDIO_EXT.includes(path.extname(e.name).slice(1).toLowerCase())) {
          out.push({ path: p, name: e.name, sizeBytes: fs.statSync(p).size });
        }
      }
    };
    walk(getSettings().soundsDir, 0);
    return out.sort((a, b) => a.name.localeCompare(b.name));
  });
  ipcMain.handle('media:importOne', (_e, p: string) => importOne(p));
  ipcMain.handle('image:pick', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Choose a watermark image', properties: ['openFile'], filters: [{ name: 'Images', extensions: IMAGE_EXT }] });
    if (r.canceled) return null;
    const url = registerImage(r.filePaths[0]);
    return url ? { path: r.filePaths[0], url } : null;
  });
  ipcMain.handle('image:url', (_e, p: string) => registerImage(p));
  ipcMain.handle('tts:status', () => ttsStatus());
  ipcMain.handle('tts:install', () => installTts(p => win?.webContents.send('tts:progress', p)));
  ipcMain.handle('tts:speak', (_e, text: string) => speak(text));
  ipcMain.handle('whisper:status', () => whisperStatus());
  ipcMain.handle('whisper:install', () => installWhisper(p => win?.webContents.send('whisper:progress', p)));
  ipcMain.handle('whisper:transcribe', (_e, project: Project) => transcribe(project, p => win?.webContents.send('whisper:progress', p)));
  ipcMain.handle('whisper:cancel', () => cancelWhisper());
  ipcMain.handle('export:choosePath', async (_e, defaultName: string) => {
    const r = await dialog.showSaveDialog(win!, {
      title: 'Export video', defaultPath: path.join(getSettings().exportDir, defaultName), filters: [{ name: 'MP4 video', extensions: ['mp4'] }],
    });
    if (r.canceled || !r.filePath) return null;
    updateSettings({ exportDir: path.dirname(r.filePath) });
    return r.filePath;
  });
  ipcMain.handle('export:start', (_e, project: Project, opts: ExportOptions, out: string) =>
    startExport(project, opts, out, p => win?.webContents.send('export:progress', p)));
  ipcMain.handle('export:cancel', () => cancelExport());

  ipcMain.handle('media:list', () => listMedia());
  ipcMain.handle('media:import', (_e, paths: string[]) => importMedia(paths));
  ipcMain.handle('media:pickImport', async (): Promise<ImportResult> => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Import media',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'All media', extensions: [...VIDEO_EXT, ...AUDIO_EXT, ...IMAGE_EXT] },
        { name: 'Video', extensions: VIDEO_EXT },
        { name: 'Audio', extensions: AUDIO_EXT },
        { name: 'Images', extensions: IMAGE_EXT },
      ],
    });
    return r.canceled ? { added: 0, skipped: [] } : importMedia(r.filePaths);
  });
  ipcMain.handle('media:pickKind', async (_e, kind: 'image' | 'audio'): Promise<MediaItem[]> => {
    const exts = kind === 'image' ? IMAGE_EXT : AUDIO_EXT;
    const r = await dialog.showOpenDialog(win!, {
      title: kind === 'image' ? 'Choose pictures' : 'Choose sounds',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: kind === 'image' ? 'Pictures' : 'Sounds', extensions: exts }],
    });
    if (r.canceled) return [];
    const out: MediaItem[] = [];
    for (const f of r.filePaths) { const it = await importOne(f); if (it && it.kind === kind) out.push(it); }
    return out;
  });
  ipcMain.handle('media:remove', (_e, id: string) => removeMedia(id));
  ipcMain.handle('media:relink', (_e, id: string, p: string) => relinkMedia(id, p));
  ipcMain.handle('media:makeProxy', (_e, id: string) => makeProxyNow(id));
  ipcMain.handle('gif:pick', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Choose GIFs', properties: ['openFile', 'multiSelections'], filters: [{ name: 'GIF', extensions: ['gif'] }] });
    if (r.canceled) return [];
    const out = [];
    for (const f of r.filePaths) { const g = await probeGif(f); if (g) out.push(g); }
    return out;
  });
  ipcMain.handle('cleanup:frame', (_e, id: string, sec: number, regions: CleanupRegion[]) => cleanupFrame(id, sec, regions));
  ipcMain.handle('media:waveform', (_e, id: string) => readWaveform(id));
}

// The app used to be called "Vid Editor". Keep using that settings folder so a rename never resets anything.
if (app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'Vid Editor'));

app.whenReady().then(() => {
  initSettings();
  registerHandler();
  initMedia(
    item => win?.webContents.send('media:changed', item),
    id => win?.webContents.send('media:removed', id),
  );
  registerIpc();
  createWindow();
  initRecording(() => win);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', () => { shutdownTts(); shutdownRecording(); });
app.on('window-all-closed', () => app.quit());
