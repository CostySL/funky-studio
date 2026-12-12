import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Api, ExportProgress, InstallProgress, MediaItem, WhisperProgress, TtsProgress } from '../shared/types';
import type { RecState } from '../shared/recording';

// Sandboxed preload: may only require 'electron', so shared imports above are type-only.
const api: Api = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: patch => ipcRenderer.invoke('settings:update', patch),
  pickFolder: (title, defaultPath) => ipcRenderer.invoke('dialog:folder', title, defaultPath),
  pickFile: (title, filterName, extensions) => ipcRenderer.invoke('dialog:file', title, filterName, extensions),
  cachedScan: () => ipcRenderer.invoke('system:cached'),
  scanSystem: () => ipcRenderer.invoke('system:scan'),
  ffmpegStatus: () => ipcRenderer.invoke('ffmpeg:status'),
  installFfmpeg: () => ipcRenderer.invoke('ffmpeg:install'),
  onFfmpegProgress: cb => {
    const handler = (_e: unknown, p: InstallProgress) => cb(p);
    ipcRenderer.on('ffmpeg:progress', handler);
    return () => { ipcRenderer.removeListener('ffmpeg:progress', handler); };
  },
  cacheInfo: () => ipcRenderer.invoke('cache:info'),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  openPath: p => ipcRenderer.invoke('shell:open', p),
  showInFolder: p => ipcRenderer.invoke('shell:showInFolder', p),
  pathForFile: file => webUtils.getPathForFile(file),

  projectLoadLast: () => ipcRenderer.invoke('project:loadLast'),
  projectOpen: () => ipcRenderer.invoke('project:open'),
  projectSave: (project, file) => ipcRenderer.invoke('project:save', project, file),

  soundsList: () => ipcRenderer.invoke('sounds:list'),
  mediaImportOne: p => ipcRenderer.invoke('media:importOne', p),
  pickWatermarkImage: () => ipcRenderer.invoke('image:pick'),
  imageUrl: p => ipcRenderer.invoke('image:url', p),
  ttsStatus: () => ipcRenderer.invoke('tts:status'),
  ttsInstall: () => ipcRenderer.invoke('tts:install'),
  onTtsProgress: cb => {
    const h = (_e: unknown, p: TtsProgress) => cb(p);
    ipcRenderer.on('tts:progress', h);
    return () => { ipcRenderer.removeListener('tts:progress', h); };
  },
  ttsSpeak: text => ipcRenderer.invoke('tts:speak', text),
  whisperStatus: () => ipcRenderer.invoke('whisper:status'),
  whisperInstall: () => ipcRenderer.invoke('whisper:install'),
  whisperTranscribe: project => ipcRenderer.invoke('whisper:transcribe', project),
  whisperCancel: () => ipcRenderer.invoke('whisper:cancel'),
  onWhisperProgress: cb => {
    const h = (_e: unknown, p: WhisperProgress) => cb(p);
    ipcRenderer.on('whisper:progress', h);
    return () => { ipcRenderer.removeListener('whisper:progress', h); };
  },
  exportChoosePath: name => ipcRenderer.invoke('export:choosePath', name),
  exportStart: (project, opts, out) => ipcRenderer.invoke('export:start', project, opts, out),
  exportCancel: () => ipcRenderer.invoke('export:cancel'),
  onExportProgress: cb => {
    const h = (_e: unknown, p: ExportProgress) => cb(p);
    ipcRenderer.on('export:progress', h);
    return () => { ipcRenderer.removeListener('export:progress', h); };
  },

  mediaList: () => ipcRenderer.invoke('media:list'),
  mediaPickAndImport: () => ipcRenderer.invoke('media:pickImport'),
  mediaPickKind: kind => ipcRenderer.invoke('media:pickKind', kind),
  mediaImport: paths => ipcRenderer.invoke('media:import', paths),
  mediaRemove: id => ipcRenderer.invoke('media:remove', id),
  mediaRelink: (id, p) => ipcRenderer.invoke('media:relink', id, p),
  mediaMakeProxy: id => ipcRenderer.invoke('media:makeProxy', id),
  cleanupFrame: (id, sec, regions) => ipcRenderer.invoke('cleanup:frame', id, sec, regions),
  gifPick: () => ipcRenderer.invoke('gif:pick'),
  recInfo: () => ipcRenderer.invoke('rec:info'),
  recWindows: () => ipcRenderer.invoke('rec:windows'),
  recPickRegion: d => ipcRenderer.invoke('rec:pickRegion', d),
  recRegionDone: r => ipcRenderer.invoke('rec:regionDone', r),
  recStart: () => ipcRenderer.invoke('rec:start'),
  recPause: () => ipcRenderer.invoke('rec:pause'),
  recStop: () => ipcRenderer.invoke('rec:stop'),
  recState: () => ipcRenderer.invoke('rec:state'),
  recTest: () => ipcRenderer.invoke('rec:test'),
  recKeys: k => ipcRenderer.invoke('rec:keys', k),
  recOpenFolder: () => ipcRenderer.invoke('rec:openFolder'),
  recChunk: (seg, data) => ipcRenderer.invoke('rec:chunk', seg, data),
  onRecState: cb => {
    const h = (_e: unknown, s: RecState) => cb(s);
    ipcRenderer.on('rec:state', h);
    return () => { ipcRenderer.removeListener('rec:state', h); };
  },
  mediaWaveform: id => ipcRenderer.invoke('media:waveform', id),
  onMediaChanged: cb => {
    const h = (_e: unknown, i: MediaItem) => cb(i);
    ipcRenderer.on('media:changed', h);
    return () => { ipcRenderer.removeListener('media:changed', h); };
  },
  onMediaRemoved: cb => {
    const h = (_e: unknown, id: string) => cb(id);
    ipcRenderer.on('media:removed', h);
    return () => { ipcRenderer.removeListener('media:removed', h); };
  },
};

contextBridge.exposeInMainWorld('api', api);
