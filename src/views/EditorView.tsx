import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EmojiItem, GifItem, MediaItem, PresetId, Project, TextItem, Settings, SoundFile } from '../../shared/types';
import { PRESET_LIST, PRESETS } from '../../shared/presets';
import { mediaUses, remapMedia, removeMediaFromProject } from '../../shared/mediaUse';
import {
  AUDIO_DEFAULTS, MAX_MERGE, MAX_REPEAT, copyClips, pasteClips, repeatClips, uid, type ClipSnapshot, VOICE_DEFAULTS, addClip, clipEnd, closeGaps, deleteClips, emptyProject, joinClips, mergeClips,
  projectDuration, splitClip, trackClips, ungroup,
} from '../../shared/timeline';
import { clock, useClock } from '../editor/clock';
import Inspector, { type Tab } from '../editor/Inspector';
import MediaBin from '../editor/MediaBin';
import Preview from '../editor/Preview';
import Timeline from '../editor/Timeline';
import { useHistory } from '../editor/useHistory';
import { formatTimecode } from '../format';

interface Props {
  media: MediaItem[];
  active: boolean;
  ffmpegReady: boolean;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
}

function Timecode({ fps }: { fps: number }) {
  return <span className="timecode mono">{formatTimecode(useClock(), fps)}</span>;
}

export default function EditorView({ media, active, ffmpegReady, settings, onSettings }: Props) {
  const h = useHistory(emptyProject());
  const { project } = h;
  const [path, setPath] = useState<string | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [selectedText, setSelectedText] = useState<string | null>(null);
  const [selectedEmoji, setSelectedEmoji] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('audio');
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showSafe, setShowSafe] = useState(false);
  const [pps, setPps] = useState(80);
  const [snap, setSnap] = useState(true);
  const [toast, setToast] = useState<{ text: string; warn: boolean } | null>(null);
  const [saved, setSaved] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const [loaded, setLoaded] = useState(false);
  const [wmUrl, setWmUrl] = useState<string | null>(null);

  const mediaMap = useMemo(() => new Map(media.map(m => [m.id, m])), [media]);
  const binItems = useMemo(() => media.filter(m => !m.internal), [media]);
  const dur = projectDuration(project);

  const say = useCallback((text: string, warn = false) => {
    setToast({ text, warn });
    window.setTimeout(() => setToast(t => (t?.text === text ? null : t)), 6000);
  }, []);

  // ---------- removing media from the list ----------
  const [pendingRemove, setPendingRemove] = useState<{ item: MediaItem; uses: number } | null>(null);
  const [undoInfo, setUndoInfo] = useState<{ item: MediaItem; used: boolean; before: Project; after: Project } | null>(null);
  useEffect(() => {
    if (!undoInfo) return;
    const id = window.setTimeout(() => setUndoInfo(null), 10000);
    return () => window.clearTimeout(id);
  }, [undoInfo]);
  // Bringing a file back that was on the timeline only works while nothing else has changed since.
  const undoUsable = !!undoInfo && (!undoInfo.used || project === undoInfo.after);

  const doRemove = async (item: MediaItem, used: boolean) => {
    const before = project;
    const after = used ? removeMediaFromProject(project, item.id) : project;
    if (used) { h.commit(after); setSelection([]); }
    setPendingRemove(null);
    await window.api.mediaRemove(item.id);
    setUndoInfo({ item, used, before, after });
  };
  const requestRemove = (item: MediaItem) => {
    const uses = mediaUses(project, item.id);
    if (uses > 0) setPendingRemove({ item, uses }); else void doRemove(item, false);
  };
  const undoRemove = async () => {
    const info = undoInfo;
    setUndoInfo(null);
    if (!info) return;
    const back = await window.api.mediaImportOne(info.item.path);
    if (!back) { say(`Could not bring back ${info.item.name}. Is the file still there?`, true); return; }
    if (info.used) h.commit(remapMedia(info.before, info.item.id, back.id));
    say(`${info.item.name} is back in the list.`);
  };

  // ---------- load last project, autosave ----------
  useEffect(() => {
    window.api.projectLoadLast().then(r => {
      if (r) { h.replace(r.project); setPath(r.path); }
      setLoaded(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const first = useRef(true);
  useEffect(() => {
    if (!loaded) return;
    if (first.current) { first.current = false; return; }
    if (project.clips.length === 0 && project.texts.length === 0 && !path) return;
    setSaved('dirty');
    const id = window.setTimeout(async () => {
      setSaved('saving');
      try { setPath(await window.api.projectSave(project, path)); setSaved('saved'); } catch { setSaved('dirty'); }
    }, 800);
    return () => window.clearTimeout(id);
  }, [project, loaded, path]);

  // the watermark image needs a URL the preview can show
  const wmPath = project.watermarkImage?.path ?? null;
  useEffect(() => {
    if (!wmPath) { setWmUrl(null); return; }
    window.api.imageUrl(wmPath).then(setWmUrl);
  }, [wmPath]);

  useEffect(() => {
    setSelection(sel => { const ids = new Set(project.clips.map(c => c.id)); const kept = sel.filter(id => ids.has(id)); return kept.length === sel.length ? sel : kept; });
    setSelectedText(id => (id && !project.texts.some(t => t.id === id) ? null : id));
    setSelectedEmoji(id => (id && !project.emojis.some(e => e.id === id) && !(project.gifs ?? []).some(g => g.id === id) ? null : id));
  }, [project]);

  useEffect(() => { if (!active) setPlaying(false); }, [active]);

  // ---------- selection ----------
  const selectClips = useCallback((ids: string[]) => {
    setSelection(ids);
    if (ids.length) { setSelectedText(null); setSelectedEmoji(null); setTab(t => (t === 'export' || t === 'clip' || t === 'pictures' || t === 'remove' ? t : 'audio')); }
  }, []);
  const selectText = useCallback((id: string | null) => {
    setSelectedText(id);
    if (id) { setTab('text'); setSelectedEmoji(null); }
  }, []);
  const selectEmoji = useCallback((id: string | null) => {
    setSelectedEmoji(id);
    if (id) { setTab('animations'); setSelectedText(null); setSelection([]); }
  }, []);

  // ---------- transport ----------
  const togglePlay = useCallback(() => {
    if (playing) { setPlaying(false); return; }
    if (dur <= 0) return;
    if (clock.get() >= dur - 0.05) clock.set(0);
    setPlaying(true);
  }, [playing, dur]);

  const scrub = useCallback((t: number) => { setPlaying(false); clock.set(Math.min(t, Math.max(dur, 0) + 30)); }, [dur]);

  // ---------- editing actions ----------
  const addMedia = useCallback((m: MediaItem, trackId?: string, start?: number) => {
    if (m.kind === 'audio') {
      const track = trackId && trackId.startsWith('a') ? trackId : 'a1';
      const r = addClip(project, m, track, start ?? clock.get(), track === 'a2' ? VOICE_DEFAULTS : AUDIO_DEFAULTS);
      h.commit(r.project);
      setSelection([r.clipId]); setTab('audio');
      return;
    }
    const r = addClip(project, m, 'v1', trackId === 'v1' ? start : undefined);
    h.commit(r.project);
    setSelection([r.clipId]);
  }, [project, h]);

  const addSound = useCallback(async (f: SoundFile) => {
    const item = await window.api.mediaImportOne(f.path);
    if (!item) { say(`Could not read ${f.name}.`, true); return; }
    addMedia(item, 'a1', clock.get());
    say(`Added ${f.name}. Tick "Loop until the end of the video" if it is shorter than your video.`);
  }, [addMedia, say]);

  const split = useCallback(() => {
    const t = clock.get();
    const inside = project.clips.filter(c => t > c.start + 0.034 && t < clipEnd(c) - 0.034);
    const sel = inside.filter(c => selection.includes(c.id));
    const targets = sel.length ? sel : inside.filter(c => project.tracks.find(tr => tr.id === c.trackId)?.kind === 'video');
    if (!targets.length) { say('Move the playhead over a clip to split it.', true); return; }
    let p = project; const right: string[] = [];
    for (const c of targets) { const r = splitClip(p, c.id, t); if (r) { p = r.project; right.push(r.rightId); } }
    h.commit(p);
    setSelection(right);
  }, [project, selection, h, say]);

  const remove = useCallback((ripple: boolean) => {
    if (selection.length) { h.commit(deleteClips(project, selection, ripple)); setSelection([]); return; }
    if (selectedEmoji) { h.commit({ ...project, emojis: project.emojis.filter(e => e.id !== selectedEmoji), gifs: (project.gifs ?? []).filter(g => g.id !== selectedEmoji) }); setSelectedEmoji(null); return; }
    if (selectedText) { h.commit({ ...project, texts: project.texts.filter(t => t.id !== selectedText) }); setSelectedText(null); }
  }, [project, selection, selectedText, selectedEmoji, h]);

  const join = useCallback(() => {
    const chosen = project.clips.filter(c => selection.includes(c.id)).sort((a, b) => a.start - b.start);
    let p = project; let n = 0;
    if (chosen.length === 1) {
      const next = trackClips(p, chosen[0].trackId).find(o => Math.abs(o.start - clipEnd(chosen[0])) < 1e-3);
      const j = next && joinClips(p, chosen[0].id, next.id);
      if (j) { p = j; n++; }
    } else {
      for (let i = 0; i < chosen.length - 1; i++) { const j = joinClips(p, chosen[i].id, chosen[i + 1].id); if (j) { p = j; n++; } }
    }
    if (!n) { say('Join only fuses pieces of the same footage that were split apart. To put different clips back to back, use Merge.', true); return; }
    h.commit(p);
    say(`Joined ${n + 1} pieces into one clip.`);
  }, [project, selection, h, say]);

  const merge = useCallback(() => {
    const r = mergeClips(project, selection);
    if ('error' in r) { say(r.error, true); return; }
    h.commit(r.project);
    setSelection(r.ids);
    const total = r.ids.reduce((s, id) => { const c = r.project.clips.find(x => x.id === id)!; return s + (c.out - c.in) / c.speed; }, 0);
    say(r.ids.length === 1
      ? `Merged ${selection.length} pieces into one clip (${total.toFixed(1)}s).`
      : `Merged ${selection.length} clips into one block (${total.toFixed(1)}s). They now move together. Use Ungroup to separate them.`);
  }, [project, selection, h, say]);

  // ---------- copy, paste, duplicate, repeat ----------
  type Clip_ = { kind: 'clips'; snap: ClipSnapshot } | { kind: 'text'; item: TextItem } | { kind: 'emoji'; item: EmojiItem } | { kind: 'gif'; item: GifItem };
  const clipboard = useRef<Clip_ | null>(null);
  const [hasClip, setHasClip] = useState(false);
  const [repeatN, setRepeatN] = useState(3);

  const copy = useCallback(() => {
    if (selection.length) {
      const snap = copyClips(project, selection);
      if (snap) { clipboard.current = { kind: 'clips', snap }; setHasClip(true); say(`Copied ${snap.clips.length} clip${snap.clips.length > 1 ? 's' : ''}. Move the playhead and press Paste (Ctrl+V).`); }
    } else if (selectedEmoji && !(project.gifs ?? []).some(g => g.id === selectedEmoji)) {
      const item = project.emojis.find(e => e.id === selectedEmoji);
      if (item) { clipboard.current = { kind: 'emoji', item }; setHasClip(true); say('Copied the emoji.'); }
    } else if (selectedEmoji && (project.gifs ?? []).some(g => g.id === selectedEmoji)) {
      const item = (project.gifs ?? []).find(g => g.id === selectedEmoji)!;
      clipboard.current = { kind: 'gif', item }; setHasClip(true); say('Copied the GIF.');
    } else if (selectedText) {
      const item = project.texts.find(t => t.id === selectedText);
      if (item) { clipboard.current = { kind: 'text', item }; setHasClip(true); say('Copied the text.'); }
    } else say('Select a clip first.', true);
  }, [project, selection, selectedEmoji, selectedText, say]);

  const paste = useCallback(() => {
    const c = clipboard.current;
    if (!c) { say('Nothing copied yet.', true); return; }
    const t = clock.get();
    if (c.kind === 'clips') {
      const r = pasteClips(project, c.snap, t);
      h.commit(r.project); setSelection(r.ids);
    } else if (c.kind === 'gif') {
      const it: GifItem = { ...c.item, id: uid(), start: t, end: t + (c.item.end - c.item.start), x: Math.min(1, c.item.x + 0.05), y: Math.min(1, c.item.y + 0.05) };
      h.commit({ ...project, gifs: [...(project.gifs ?? []), it] }); setSelection([]); setSelectedText(null); setSelectedEmoji(it.id);
    } else if (c.kind === 'emoji') {
      const it: EmojiItem = { ...c.item, id: uid(), start: t, end: t + (c.item.end - c.item.start), x: Math.min(1, c.item.x + 0.05), y: Math.min(1, c.item.y + 0.05) };
      h.commit({ ...project, emojis: [...project.emojis, it] }); setSelection([]); setSelectedText(null); setSelectedEmoji(it.id);
    } else {
      const it: TextItem = { ...c.item, id: uid(), start: t, end: t + (c.item.end - c.item.start), voiceClipId: undefined };
      h.commit({ ...project, texts: [...project.texts, it] }); setSelection([]); setSelectedEmoji(null); setSelectedText(it.id);
    }
  }, [project, h, say]);

  const repeat = useCallback((n: number) => {
    if (!selection.length) { say('Select the clip you want to repeat.', true); return; }
    const r = repeatClips(project, selection, n);
    if (!r) return;
    h.commit(r.project); setSelection(r.ids);
    say(n === 1 ? 'Duplicated the clip.' : `Added ${Math.min(n, MAX_REPEAT)} copies right after it. Later clips moved along.`);
  }, [project, selection, h, say]);

  const doUngroup = useCallback(() => { h.commit(ungroup(project, selection)); }, [project, selection, h]);
  const gaps = useCallback(() => { h.commit(closeGaps(project, 'v1')); }, [project, h]);

  const newProject = () => {
    if (project.clips.length && !confirm('Start a new project? The current one is saved automatically.')) return;
    h.replace(emptyProject()); setPath(null); setSelection([]); setSelectedText(null); clock.set(0); setPlaying(false);
  };
  const openProject = async () => {
    const r = await window.api.projectOpen();
    if (r) { h.replace(r.project); setPath(r.path); setSelection([]); setSelectedText(null); clock.set(0); setPlaying(false); }
  };

  // ---------- keyboard ----------
  const stateRef = useRef({ togglePlay, split, remove, merge, copy, paste, repeat, project, dur, h });
  stateRef.current = { togglePlay, split, remove, merge, copy, paste, repeat, project, dur, h };
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const s = stateRef.current;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (k === ' ') { e.preventDefault(); s.togglePlay(); }
      else if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); s.h.undo(); }
      else if ((mod && k === 'y') || (mod && k === 'z' && e.shiftKey)) { e.preventDefault(); s.h.redo(); }
      else if (mod && k === 'c') { e.preventDefault(); s.copy(); }
      else if (mod && k === 'v') { e.preventDefault(); s.paste(); }
      else if (mod && k === 'd') { e.preventDefault(); s.repeat(1); }
      else if (mod && k === 'a') { e.preventDefault(); setSelection(s.project.clips.map(c => c.id)); }
      else if (!mod && k === 's') s.split();
      else if (!mod && k === 'm') s.merge();
      else if (k === 'delete' || k === 'backspace') { e.preventDefault(); s.remove(e.shiftKey); }
      else if (k === 'escape') { setSelection([]); setSelectedText(null); setSelectedEmoji(null); }
      else if (k === 'home') { setPlaying(false); clock.set(0); }
      else if (k === 'end') { setPlaying(false); clock.set(s.dur); }
      else if (k === 'arrowleft' || k === 'arrowright') {
        e.preventDefault(); setPlaying(false);
        const step = e.shiftKey ? 1 : 1 / s.project.fps;
        clock.set(clock.get() + (k === 'arrowleft' ? -step : step));
      } else if (k === '=' || k === '+') setPps(p => Math.min(600, p * 1.25));
      else if (k === '-') setPps(p => Math.max(4, p / 1.25));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  const fit = () => setPps(Math.min(600, Math.max(4, (window.innerWidth - 700) / Math.max(dur, 5))));

  // ---------- toolbar state ----------
  const sel = project.clips.filter(c => selection.includes(c.id));
  const sameTrack = new Set(sel.map(c => c.trackId)).size <= 1;
  const canMerge = sel.length >= 2 && sel.length <= MAX_MERGE && sameTrack;
  const mergeHint = sel.length > MAX_MERGE ? `Merge up to ${MAX_MERGE} clips (you have ${sel.length} selected)`
    : !sameTrack ? 'Select clips in the same track' : sel.length < 2 ? 'Select 2 or more clips' : 'Put the selected clips back to back and lock them together (M)';
  const hasGroup = sel.some(c => c.groupId);
  const canDelete = sel.length > 0 || !!selectedText || !!selectedEmoji;

  return (
    <div className="editor">
      <div className="ed-top">
        <MediaBin items={binItems} onAdd={m => addMedia(m)} ffmpegReady={ffmpegReady} onImport={() => window.api.mediaPickAndImport()} onRemove={requestRemove} />

        <section className="ed-center">
          <div className="ed-bar">
            <input
              className="name-input" value={project.name} aria-label="Project name"
              onChange={e => h.commit({ ...project, name: e.target.value }, 'name')}
            />
            <span className={`save-state ${saved}`}>{saved === 'saved' ? (path ? 'Saved' : '') : saved === 'saving' ? 'Saving…' : 'Unsaved changes'}</span>
            <span className="spacer" />
            <label className="inline">Platform
              <select value={project.preset} onChange={e => h.commit({ ...project, preset: e.target.value as PresetId })}>
                {(['Vertical', 'Landscape', 'Other'] as const).map(g => (
                  <optgroup key={g} label={g}>{PRESET_LIST.filter(p => p.group === g).map(p => <option key={p.id} value={p.id}>{p.name} · {p.w}×{p.h}</option>)}</optgroup>
                ))}
              </select>
            </label>
            {PRESETS[project.preset].safe.bottom > 0 && (
              <label className="inline"><input type="checkbox" checked={showSafe} onChange={e => setShowSafe(e.target.checked)} /> Safe zones</label>
            )}
            <button className="btn small-btn" onClick={newProject}>New</button>
            <button className="btn small-btn" onClick={openProject}>Open…</button>
            <button className="btn small-btn primary" onClick={() => setTab('export')}>Export</button>
          </div>

          <Preview project={project} media={mediaMap} playing={playing} muted={muted} onEnded={() => setPlaying(false)} wmUrl={wmUrl} showSafe={showSafe} onChange={h.commit} selectedEmoji={selectedEmoji} onSelectEmoji={selectEmoji} />

          <div className="transport">
            <button className="btn small-btn" onClick={() => { setPlaying(false); clock.set(0); }} title="Go to start (Home)">⏮</button>
            <button className="btn primary play" onClick={togglePlay} disabled={dur <= 0} title="Play / pause (Space)">{playing ? 'Pause' : 'Play'}</button>
            <Timecode fps={project.fps} />
            <span className="muted mono"> / {formatTimecode(dur, project.fps)}</span>
            <span className="spacer" />
            <button className="btn small-btn ghost" onClick={() => setMuted(m => !m)}>{muted ? 'Unmute' : 'Mute'}</button>
          </div>
        </section>

        <Inspector
          tab={tab} setTab={setTab} project={project} onChange={h.commit} media={mediaMap}
          selection={selection} selectedText={selectedText} setSelectedText={selectText} selectedEmoji={selectedEmoji} setSelectedEmoji={selectEmoji}
          settings={settings} onSettings={onSettings} onAddSound={addSound} wmUrl={wmUrl} say={say}
        />
      </div>

      <div className="ed-toolbar">
        <button className="btn small-btn" onClick={h.undo} disabled={!h.canUndo} title="Undo (Ctrl+Z)">Undo</button>
        <button className="btn small-btn" onClick={h.redo} disabled={!h.canRedo} title="Redo (Ctrl+Y)">Redo</button>
        <span className="sep" />
        <button className="btn small-btn" onClick={split} title="Cut at the playhead (S)">Split</button>
        <button className="btn small-btn" onClick={join} disabled={!sel.length} title="Fuse pieces of the same footage back together">Join</button>
        <button className="btn small-btn primary" onClick={merge} disabled={!canMerge} title={mergeHint}>Merge</button>
        <button className="btn small-btn" onClick={doUngroup} disabled={!hasGroup} title="Separate merged clips again">Ungroup</button>
        <span className="sep" />
        <button className="btn small-btn" onClick={copy} disabled={!sel.length && !selectedText && !selectedEmoji} title="Copy the selection (Ctrl+C)">Copy</button>
        <button className="btn small-btn" onClick={paste} disabled={!hasClip} title="Paste at the playhead. Later clips move along (Ctrl+V)">Paste</button>
        <button className="btn small-btn" onClick={() => repeat(1)} disabled={!sel.length} title="Put a copy right after the selected clip (Ctrl+D)">Duplicate</button>
        <span className="repeat-box">
          <button className="btn small-btn" onClick={() => repeat(repeatN)} disabled={!sel.length} title="Add this many copies right after the selected clip">Repeat ×</button>
          <input type="number" min={1} max={MAX_REPEAT} value={repeatN} aria-label="Number of copies"
            onChange={e => setRepeatN(Math.max(1, Math.min(MAX_REPEAT, Math.floor(Number(e.target.value) || 1))))} />
        </span>
        <span className="sep" />
        <button className="btn small-btn" onClick={() => remove(false)} disabled={!canDelete} title="Delete (Del)">Delete</button>
        <button className="btn small-btn" onClick={() => remove(true)} disabled={!sel.length} title="Delete and close the gap (Shift+Del)">Ripple delete</button>
        <button className="btn small-btn" onClick={gaps} title="Remove all empty gaps on the video track">Close gaps</button>
        <span className="sep" />
        <button className={`btn small-btn ${snap ? 'on' : ''}`} onClick={() => setSnap(s => !s)} title="Snap to clip edges and the playhead">Snap {snap ? 'on' : 'off'}</button>
        <span className="spacer" />
        <span className={`sel-count ${sel.length > MAX_MERGE ? 'warn' : ''}`}>
          {sel.length ? `${sel.length} selected${sel.length > MAX_MERGE ? ` (merge limit ${MAX_MERGE})` : ''}` : selectedText ? 'Text selected' : selectedEmoji ? ((project.gifs ?? []).some(g => g.id === selectedEmoji) ? 'GIF selected' : 'Emoji selected') : 'Nothing selected'}
        </span>
        <span className="sep" />
        <button className="btn small-btn ghost" onClick={fit}>Fit</button>
        <input type="range" min={4} max={400} value={pps} onChange={e => setPps(Number(e.target.value))} aria-label="Zoom" className="zoom" />
      </div>

      <div className="ed-timeline">
        <Timeline
          project={project} media={mediaMap} selection={selection} onSelect={selectClips}
          selectedText={selectedText} onSelectText={selectText} selectedEmoji={selectedEmoji} onSelectEmoji={selectEmoji}
          onCommit={h.commit} pps={pps} setPps={setPps} snap={snap} playing={playing} onScrub={scrub}
          onDropMedia={(id, track, start) => { const m = mediaMap.get(id); if (m) addMedia(m, track, start); }}
        />
        {undoInfo && undoUsable && (
          <div className="toast undo" role="status">
            <span>{undoInfo.item.name} removed</span>
            <button className="btn small-btn" onClick={undoRemove}>Undo</button>
          </div>
        )}
        {toast && !(undoInfo && undoUsable) && <div className={`toast ${toast.warn ? 'warn' : ''}`} role="status">{toast.text}</div>}
      </div>

      {pendingRemove && (
        <div className="modal-veil" onClick={() => setPendingRemove(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Remove media" onClick={e => e.stopPropagation()}>
            <h3>{pendingRemove.item.name} is used {pendingRemove.uses === 1 ? 'once' : `${pendingRemove.uses} times`}</h3>
            <p className="muted">Removing it also takes {pendingRemove.uses === 1 ? 'that clip' : 'those clips'} off the timeline and out of the Pictures list. The file on your computer stays where it is. You can undo this for a few seconds.</p>
            <div className="btn-row end">
              <button className="btn" onClick={() => setPendingRemove(null)}>Keep it</button>
              <button className="btn danger-solid" onClick={() => void doRemove(pendingRemove.item, true)}>Remove file and clips</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
