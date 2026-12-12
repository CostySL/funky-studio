import { textShown } from '../../shared/textVisible';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Clip, EmojiItem, GifItem, MediaItem, Project, TextItem } from '../../shared/types';
import {
  clipDur, clipEnd, expandGroups, moveClip, moveClips, projectDuration, snapPoints, snapTime, trackClips, trimEnd, trimStart,
} from '../../shared/timeline';
import { emojiDef } from '../../shared/emojis';
import { clock, useClock } from './clock';

export const MEDIA_MIME = 'application/x-vid-media';
const RULER_H = 28;
const GAP = 4;
const LANE_H = { video: 60, audio: 40, text: 32, emoji: 32, gif: 32 } as const;

interface Props {
  project: Project;
  media: Map<string, MediaItem>;
  selection: string[];
  onSelect: (ids: string[]) => void;
  selectedText: string | null;
  onSelectText: (id: string | null) => void;
  selectedEmoji: string | null;
  onSelectEmoji: (id: string | null) => void;
  onCommit: (p: Project) => void;
  pps: number;
  setPps: (n: number) => void;
  snap: boolean;
  playing: boolean;
  onScrub: (t: number) => void;
  onDropMedia: (mediaId: string, trackId: string, start: number) => void;
}

// ---------- waveform strip on each clip ----------
const peakCache = new Map<string, number[] | null>();

function usePeaks(m: MediaItem | undefined): number[] | null {
  const key = m ? `${m.id}:${m.waveform.version}` : '';
  const [, bump] = useState(0);
  useEffect(() => {
    if (!m || !m.hasAudio || m.waveform.status !== 'ready' || peakCache.has(key)) return;
    let alive = true;
    window.api.mediaWaveform(m.id).then(p => { peakCache.set(key, p); if (alive) bump(n => n + 1); });
    return () => { alive = false; };
  }, [key, m]);
  return peakCache.get(key) ?? null;
}

function ClipWave({ clip, peaks, widthPx }: { clip: Clip; peaks: number[]; widthPx: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const w = Math.max(1, Math.min(3000, Math.ceil(widthPx)));
    c.width = w; c.height = 16;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, 16);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    const perPx = ((clip.out - clip.in) * 50) / w;
    const first = clip.in * 50;
    for (let x = 0; x < w; x += 2) {
      let max = 0;
      const a = Math.floor(first + x * perPx), b = Math.min(peaks.length, Math.floor(first + (x + 2) * perPx) + 1);
      for (let k = a; k < b; k++) if (peaks[k] > max) max = peaks[k];
      const h = Math.max(1, (max / 255) * 16);
      ctx.fillRect(x, (16 - h) / 2, 1.5, h);
    }
  }, [clip.in, clip.out, peaks, widthPx]);
  return <canvas ref={ref} className="clip-wave" />;
}

const hue = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);

// ---------- one clip ----------
interface ClipViewProps {
  clip: Clip; m: MediaItem | undefined; top: number; h: number; pps: number; selected: boolean; isAudio: boolean;
  onDown: (e: React.PointerEvent, clip: Clip, mode: 'move' | 'trimL' | 'trimR') => void;
}

function ClipView({ clip, m, top, h, pps, selected, isAudio, onDown }: ClipViewProps) {
  const peaks = usePeaks(m);
  const w = clipDur(clip) * pps;
  const thumb = m && m.thumb.status === 'ready' && m.kind !== 'audio' ? `vidmedia://cache/${m.id}/thumb.jpg?v=${m.thumb.version}` : null;
  const style = { left: clip.start * pps, width: Math.max(2, w), top, height: h } as React.CSSProperties & Record<string, string | number>;
  if (clip.groupId) style['--g'] = `hsl(${hue(clip.groupId)} 70% 62%)`;
  if (thumb) style.backgroundImage = `url("${thumb}")`;

  return (
    <div
      className={`clip ${isAudio ? 'audio' : ''} ${selected ? 'sel' : ''} ${clip.groupId ? 'grouped' : ''} ${!m || m.missing ? 'bad' : ''}`}
      style={style}
      title={m?.name}
      onPointerDown={e => onDown(e, clip, 'move')}
    >
      <div className="clip-shade" />
      {w > 44 && <span className="clip-label">{m?.name ?? 'Missing media'}{(clip.volume ?? 1) !== 1 && <em> · {Math.round((clip.volume ?? 1) * 100)}%</em>}{clip.loop && <em> · loop</em>}</span>}
      {peaks && w > 12 && <ClipWave clip={clip} peaks={peaks} widthPx={w} />}
      <div className="grip l" onPointerDown={e => onDown(e, clip, 'trimL')} />
      <div className="grip r" onPointerDown={e => onDown(e, clip, 'trimR')} />
    </div>
  );
}

// ---------- playhead (redraws on its own) ----------
function Playhead({ pps }: { pps: number }) {
  const t = useClock();
  return <div className="playhead" style={{ left: t * pps }}><span className="ph-cap" /></div>;
}

function rulerTicks(totalSec: number, pps: number) {
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
  const major = steps.find(s => s * pps >= 90) ?? 3600;
  const minor = major / (major >= 10 ? 5 : major >= 1 ? 4 : 5);
  const ticks: { t: number; major: boolean }[] = [];
  const n = Math.min(4000, Math.ceil(totalSec / minor));
  for (let i = 0; i <= n; i++) ticks.push({ t: i * minor, major: Math.abs((i * minor) % major) < 1e-6 || Math.abs((i * minor) % major - major) < 1e-6 });
  return ticks;
}

function label(t: number): string {
  const m = Math.floor(t / 60), s = t % 60;
  return `${m}:${(s < 10 ? '0' : '') + (Number.isInteger(s) ? s : s.toFixed(1))}`;
}

type Drag = {
  mode: 'move' | 'trimL' | 'trimR'; clip: Clip; ids: string[]; startX: number; base: Project;
  moved: boolean; plain: boolean; last: Project | null;
};

export default function Timeline(props: Props) {
  const { project, media, selection, onSelect, selectedText, onSelectText, selectedEmoji, onSelectEmoji, onCommit, pps, setPps, snap, playing, onScrub, onDropMedia } = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Project | null>(null);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const zoomAnchor = useRef<{ t: number; off: number } | null>(null);

  const shown = draft ?? project;
  const dur = projectDuration(shown);
  const [viewW, setViewW] = useState(1000);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    setViewW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const totalSec = Math.max(dur + 20, viewW / pps);
  const width = totalSec * pps;

  const lanes = useMemo(() => {
    let y = 0;
    const out: { id: string; kind: 'video' | 'audio' | 'text' | 'emoji' | 'gif'; name: string; top: number; h: number }[] = [];
    for (const tr of shown.tracks) { out.push({ id: tr.id, kind: tr.kind, name: tr.name, top: y, h: LANE_H[tr.kind] }); y += LANE_H[tr.kind] + GAP; }
    out.push({ id: 'text', kind: 'text', name: 'Text', top: y, h: LANE_H.text }); y += LANE_H.text + GAP;
    out.push({ id: 'emoji', kind: 'emoji', name: 'Emoji', top: y, h: LANE_H.emoji }); y += LANE_H.emoji + GAP;
    out.push({ id: 'gif', kind: 'gif', name: 'GIF', top: y, h: LANE_H.gif });
    return out;
  }, [shown.tracks]);
  const lanesH = lanes.length ? lanes[lanes.length - 1].top + lanes[lanes.length - 1].h + GAP : 0;
  const ticks = useMemo(() => rulerTicks(totalSec, pps), [totalSec, pps]);

  const timeFromX = (clientX: number) => Math.max(0, (clientX - contentRef.current!.getBoundingClientRect().left) / pps);

  // follow the playhead while playing
  const ppsRef = useRef(pps); ppsRef.current = pps;
  const playingRef = useRef(playing); playingRef.current = playing;
  useEffect(() => clock.subscribe(() => {
    const el = scrollRef.current;
    if (!el || !playingRef.current) return;
    const x = clock.get() * ppsRef.current;
    if (x > el.scrollLeft + el.clientWidth - 60 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 80);
  }), []);

  // ctrl + wheel zooms around the mouse; plain wheel scrolls sideways
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const off = e.clientX - el.getBoundingClientRect().left;
        zoomAnchor.current = { t: (el.scrollLeft + off) / ppsRef.current, off };
        setPps(Math.min(600, Math.max(4, ppsRef.current * (e.deltaY < 0 ? 1.15 : 1 / 1.15))));
      } else if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setPps]);
  useLayoutEffect(() => {
    const a = zoomAnchor.current;
    if (a && scrollRef.current) { scrollRef.current.scrollLeft = Math.max(0, a.t * pps - a.off); zoomAnchor.current = null; }
  }, [pps]);

  // ---------- scrubbing on the ruler ----------
  const onRulerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const move = (ev: PointerEvent) => onScrub(timeFromX(ev.clientX));
    move(e.nativeEvent);
    const up = () => { window.removeEventListener('pointermove', move); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };

  // ---------- clip pointer handling: select, move, trim ----------
  const sortedSelect = (ids: string[]) => expandGroups(project, ids);

  const onClipDown = (e: React.PointerEvent, clip: Clip, mode: 'move' | 'trimL' | 'trimR') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    if (mode === 'move' && (e.ctrlKey || e.metaKey)) {            // toggle in / out of the selection
      const group = sortedSelect([clip.id]);
      const on = selection.includes(clip.id);
      onSelect(on ? selection.filter(id => !group.includes(id)) : [...new Set([...selection, ...group])]);
      return;
    }
    if (mode === 'move' && e.shiftKey) {                           // range along the track
      const list = trackClips(project, clip.trackId);
      const anchorId = [...selection].reverse().find(id => list.some(c => c.id === id)) ?? clip.id;
      const a = list.findIndex(c => c.id === anchorId), b = list.findIndex(c => c.id === clip.id);
      onSelect(sortedSelect(list.slice(Math.min(a, b), Math.max(a, b) + 1).map(c => c.id)));
      return;
    }

    onSelectText(null);
    let ids = selection;
    if (!selection.includes(clip.id) || mode !== 'move') { ids = mode === 'move' ? sortedSelect([clip.id]) : [clip.id]; onSelect(ids); }

    drag.current = { mode, clip, ids, startX: e.clientX, base: project, moved: false, plain: !e.shiftKey, last: null };
    const move = (ev: PointerEvent) => onDragMove(ev);
    const up = () => {
      window.removeEventListener('pointermove', move);
      const d = drag.current;
      drag.current = null;
      if (d && d.moved && d.last) onCommit(d.last);
      else if (d && !d.moved && d.mode === 'move' && d.ids.length > 1) onSelect(sortedSelect([d.clip.id])); // plain click collapses a multi-selection
      setDraft(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };

  const onDragMove = (ev: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = ev.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < 3) return;
    d.moved = true;
    const dt = dx / ppsRef.current;
    const th = 8 / ppsRef.current;
    const base = d.base;
    const c = d.clip;
    const m = media.get(c.mediaId);
    const isImg = m?.kind === 'image';
    const pts = snap ? snapPoints(base, c.id, [clock.get()]) : [];
    const without = (ids: string[]) => (snap ? snapPoints({ ...base, clips: base.clips.filter(x => !ids.includes(x.id)) }, null, [clock.get()]) : []);

    let next: Project | null = null;
    if (d.mode === 'move') {
      const sel = base.clips.filter(x => d.ids.includes(x.id));
      const blockStart = Math.min(...sel.map(x => x.start));
      const blockEnd = Math.max(...sel.map(x => clipEnd(x)));
      let delta = dt;
      if (snap) {
        const p2 = without(d.ids);
        const a = snapTime(blockStart + dt, p2, th) - blockStart;
        const b = snapTime(blockEnd + dt, p2, th) - blockEnd;
        const hitA = Math.abs(a - dt) > 1e-9, hitB = Math.abs(b - dt) > 1e-9;
        if (hitA || hitB) delta = hitA && (!hitB || Math.abs(a - dt) <= Math.abs(b - dt)) ? a : b;
      }
      next = d.ids.length === 1 ? moveClip(base, c.id, c.start + delta) : moveClips(base, d.ids, delta);
    } else if (d.mode === 'trimL') {
      const want = snap ? snapTime(c.start + dt, pts, th) : c.start + dt;
      next = trimStart(base, c.id, want, isImg ? -Infinity : 0);
    } else {
      const want = snap ? snapTime(clipEnd(c) + dt, pts, th) : clipEnd(c) + dt;
      next = trimEnd(base, c.id, want, isImg ? Infinity : m?.durationSec ?? clipEnd(c));
    }
    if (next) { d.last = next; setDraft(next); }
  };

  // ---------- text blocks: select, move, trim ----------
  const tdrag = useRef<{ id: string; mode: 'move' | 'l' | 'r'; startX: number; base: Project; start: number; end: number; moved: boolean; last: Project | null } | null>(null);
  const snapBlock = (start: number, len: number, pts: number[], th: number) => {
    const a = snapTime(start, pts, th), b = snapTime(start + len, pts, th) - len;
    const hitA = Math.abs(a - start) > 1e-9, hitB = Math.abs(b - start) > 1e-9;
    return hitA && (!hitB || Math.abs(a - start) <= Math.abs(b - start)) ? a : hitB ? b : start;
  };
  const onTextDown = (e: React.PointerEvent, tx: TextItem | EmojiItem | GifItem, mode: 'move' | 'l' | 'r') => {
    const isGif = 'path' in tx;
    const isEmoji = 'emoji' in tx || isGif;   // GIFs share the emoji selection
    const listOf = (p: Project): { id: string; start: number; end: number }[] => (isGif ? p.gifs ?? [] : isEmoji ? p.emojis : p.texts);
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    if (isEmoji) onSelectEmoji(tx.id); else onSelectText(tx.id);
    onSelect([]);
    tdrag.current = { id: tx.id, mode, startX: e.clientX, base: project, start: tx.start, end: tx.end, moved: false, last: null };
    const move = (ev: PointerEvent) => {
      const d = tdrag.current;
      if (!d) return;
      const dx = ev.clientX - d.startX;
      if (!d.moved && Math.abs(dx) < 3) return;
      d.moved = true;
      const dt = dx / ppsRef.current, th = 8 / ppsRef.current, len = d.end - d.start;
      const pts = snap ? [0, clock.get(), ...listOf(d.base).filter(x => x.id !== d.id).flatMap(x => [x.start, x.end]), ...d.base.clips.flatMap(c => [c.start, clipEnd(c)])] : [];
      let s0 = d.start, e0 = d.end;
      if (d.mode === 'move') { s0 = Math.max(0, snapBlock(Math.max(0, d.start + dt), len, pts, th)); e0 = s0 + len; }
      else if (d.mode === 'l') s0 = Math.min(snapTime(Math.max(0, d.start + dt), pts, th), d.end - 0.2);
      else e0 = Math.max(snapTime(d.end + dt, pts, th), d.start + 0.2);
      const upd = <T extends { id: string }>(a: T[]): T[] => a.map(x => (x.id === d.id ? { ...x, start: s0, end: e0 } : x));
      const next = isGif ? { ...d.base, gifs: upd(d.base.gifs ?? []) } : isEmoji ? { ...d.base, emojis: upd(d.base.emojis) } : { ...d.base, texts: upd(d.base.texts) };
      d.last = next;
      setDraft(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      const d = tdrag.current;
      tdrag.current = null;
      if (d?.moved && d.last) onCommit(d.last);
      setDraft(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };

  // ---------- empty space: click = move playhead + deselect, drag = selection box ----------
  const onLanesDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const rect = contentRef.current!.getBoundingClientRect();
    const x0 = e.clientX - rect.left, y0 = e.clientY - rect.top - RULER_H;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const x1 = ev.clientX - rect.left, y1 = ev.clientY - rect.top - RULER_H;
      if (!moved && Math.hypot(x1 - x0, y1 - y0) < 4) return;
      moved = true;
      setBox({ x0, y0, x1, y1 });
      const [xa, xb] = [Math.min(x0, x1), Math.max(x0, x1)], [ya, yb] = [Math.min(y0, y1), Math.max(y0, y1)];
      const hit = project.clips.filter(c => {
        const lane = lanes.find(l => l.id === c.trackId);
        if (!lane) return false;
        return c.start * ppsRef.current < xb && clipEnd(c) * ppsRef.current > xa && lane.top < yb && lane.top + lane.h > ya;
      });
      onSelect(expandGroups(project, hit.map(c => c.id)));
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      setBox(null);
      if (!moved) { onSelect([]); onSelectText(null); onSelectEmoji(null); onScrub(timeFromX(ev.clientX)); }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };

  // ---------- dropping media from the bin ----------
  const onDrop = (e: React.DragEvent) => {
    const id = e.dataTransfer.getData(MEDIA_MIME);
    if (!id) return;
    e.preventDefault();
    const y = e.clientY - contentRef.current!.getBoundingClientRect().top - RULER_H;
    const hit = lanes.find(l => y >= l.top && y < l.top + l.h + GAP);
    const lane = hit && hit.kind !== 'text' && hit.kind !== 'emoji' && hit.kind !== 'gif' ? hit : lanes[0];
    onDropMedia(id, lane.id, timeFromX(e.clientX));
  };

  return (
    <div className="tl">
      <div className="tl-heads" style={{ paddingTop: RULER_H }}>
        {lanes.map(l => (
          <div key={l.id} className={`tl-head ${l.kind}`} style={{ height: l.h, marginBottom: GAP }}>{l.name}</div>
        ))}
      </div>

      <div className="tl-scroll" ref={scrollRef}>
        <div className="tl-content" ref={contentRef} style={{ width, height: RULER_H + lanesH + 24 }}>
          <div className="ruler" style={{ height: RULER_H }} onPointerDown={onRulerDown}>
            {ticks.map(k => (
              <div key={k.t} className={`tick ${k.major ? 'major' : ''}`} style={{ left: k.t * pps }}>
                {k.major && <span>{label(k.t)}</span>}
              </div>
            ))}
          </div>

          <div
            className="lanes" style={{ top: RULER_H, height: lanesH }}
            onPointerDown={onLanesDown}
            onDragOver={e => { if (e.dataTransfer.types.includes(MEDIA_MIME)) e.preventDefault(); }}
            onDrop={onDrop}
          >
            {lanes.map(l => (
              <div key={l.id} className={`lane ${l.kind}`} style={{ top: l.top, height: l.h }}>
                {l.kind !== 'video' && (l.kind === 'text' ? shown.texts.length === 0 : l.kind === 'emoji' ? shown.emojis.length === 0 : l.kind === 'gif' ? (shown.gifs ?? []).length === 0 : shown.clips.every(c => c.trackId !== l.id)) && (
                  <span className="lane-hint muted small">
                    {l.id === 'a1' ? 'Add music or sounds from the Audio tab' : l.id === 'a2' ? 'Voice-overs appear here' : l.kind === 'text' ? 'Captions and text appear here' : l.kind === 'emoji' ? 'Emojis appear here' : l.kind === 'gif' ? 'GIFs appear here' : ''}
                  </span>
                )}
              </div>
            ))}
            {shown.clips.map(c => {
              const lane = lanes.find(l => l.id === c.trackId);
              return lane && (
                <ClipView key={c.id} clip={c} m={media.get(c.mediaId)} top={lane.top} h={lane.h} pps={pps}
                  selected={selection.includes(c.id)} isAudio={lane.kind === 'audio'} onDown={onClipDown} />
              );
            })}
            {shown.clips.filter(c => c.loop && clipEnd(c) < dur - 0.01).map(c => {
              const lane = lanes.find(l => l.id === c.trackId);
              return lane && (
                <div key={`loop-${c.id}`} className="loop-ext" style={{ left: clipEnd(c) * pps, width: (dur - clipEnd(c)) * pps, top: lane.top, height: lane.h }}>
                  <span>↻ repeats until the end</span>
                </div>
              );
            })}
            {(() => {
              const lane = lanes.find(l => l.kind === 'text');
              return lane && shown.texts.map(tx => (
                <div key={tx.id} className={`tblock ${tx.kind} ${selectedText === tx.id ? 'sel' : ''} ${textShown(shown, tx) ? '' : 'off'}`} title={textShown(shown, tx) ? tx.text : `${tx.text} (hidden on the video)`}
                  style={{ left: tx.start * pps, width: Math.max(6, (tx.end - tx.start) * pps), top: lane.top, height: lane.h }}
                  onPointerDown={e => onTextDown(e, tx, 'move')}>
                  <span>{tx.text || '(empty)'}</span>
                  <div className="grip l" onPointerDown={e => onTextDown(e, tx, 'l')} />
                  <div className="grip r" onPointerDown={e => onTextDown(e, tx, 'r')} />
                </div>
              ));
            })()}
            {(() => {
              const lane = lanes.find(l => l.kind === 'emoji');
              return lane && shown.emojis.map(em => (
                <div key={em.id} className={`tblock emoji ${selectedEmoji === em.id ? 'sel' : ''}`} title={emojiDef(em.emoji)?.name}
                  style={{ left: em.start * pps, width: Math.max(6, (em.end - em.start) * pps), top: lane.top, height: lane.h }}
                  onPointerDown={e => onTextDown(e, em, 'move')}>
                  <span>{emojiDef(em.emoji)?.char} {emojiDef(em.emoji)?.name}</span>
                  <div className="grip l" onPointerDown={e => onTextDown(e, em, 'l')} />
                  <div className="grip r" onPointerDown={e => onTextDown(e, em, 'r')} />
                </div>
              ));
            })()}
            {(() => {
              const lane = lanes.find(l => l.kind === 'gif');
              return lane && (shown.gifs ?? []).map(g => (
                <div key={g.id} className={`tblock gif ${selectedEmoji === g.id ? 'sel' : ''}`} title={g.name}
                  style={{ left: g.start * pps, width: Math.max(6, (g.end - g.start) * pps), top: lane.top, height: lane.h }}
                  onPointerDown={e => onTextDown(e, g, 'move')}>
                  <span>GIF {g.name}</span>
                  <div className="grip l" onPointerDown={e => onTextDown(e, g, 'l')} />
                  <div className="grip r" onPointerDown={e => onTextDown(e, g, 'r')} />
                </div>
              ));
            })()}
            {box && (
              <div className="marquee" style={{
                left: Math.min(box.x0, box.x1), top: Math.min(box.y0, box.y1),
                width: Math.abs(box.x1 - box.x0), height: Math.abs(box.y1 - box.y0),
              }} />
            )}
          </div>
          <Playhead pps={pps} />
        </div>
      </div>
    </div>
  );
}
