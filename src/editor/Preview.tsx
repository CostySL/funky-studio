import { useCallback, useEffect, useRef } from 'react';
import type { MediaItem, Project } from '../../shared/types';
import { nextVideoClipAfter, projectDuration, videoClipAt } from '../../shared/timeline';
import { PRESETS } from '../../shared/presets';
import { AudioEngine } from './audioEngine';
import { clock } from './clock';
import { cssFilter, hasFx } from '../../shared/fx';
import { cssTransform } from '../../shared/motion';
import Overlays from './Overlays';

interface Props {
  project: Project;
  media: Map<string, MediaItem>;
  playing: boolean;
  muted: boolean;
  onEnded: () => void;
  wmUrl: string | null;
  showSafe: boolean;
  onChange?: (p: Project, key?: string) => void;
  selectedEmoji?: string | null;
  onSelectEmoji?: (id: string | null) => void;
}

/** Plays the smooth proxy when there is one, otherwise the original file. */
function srcFor(m: MediaItem | undefined): string | null {
  if (!m || m.missing) return null;
  if (m.kind === 'video') {
    return m.proxy.status === 'ready' ? `vidmedia://cache/${m.id}/proxy.mp4?v=${m.proxy.version}` : `vidmedia://source/${m.id}`;
  }
  if (m.kind === 'image') return `vidmedia://source/${m.id}`;
  return null;
}

interface Slot { clipId: string | null; src: string | null }

export default function Preview({ project, media, playing, muted, onEnded, wmUrl, showSafe, onChange, selectedEmoji, onSelectEmoji }: Props) {
  const v0 = useRef<HTMLVideoElement>(null);
  const v1 = useRef<HTMLVideoElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const note = useRef<HTMLDivElement>(null);
  const vig = useRef<HTMLDivElement>(null);

  // Two video elements: one shows the current clip while the other pre-loads the next,
  // so cuts between clips don't stall.
  const slots = useRef<Slot[]>([{ clipId: null, src: null }, { clipId: null, src: null }]);
  const active = useRef(0);
  const audio = useRef<AudioEngine | null>(null);
  if (!audio.current) audio.current = new AudioEngine();

  const projectRef = useRef(project); projectRef.current = project;
  const mediaRef = useRef(media); mediaRef.current = media;
  const playingRef = useRef(playing); playingRef.current = playing;
  const mutedRef = useRef(muted); mutedRef.current = muted;
  const onEndedRef = useRef(onEnded); onEndedRef.current = onEnded;

  const sync = useCallback((t: number, isPlaying: boolean) => {
    const a = v0.current, b = v1.current, im = img.current, msg = note.current;
    if (!a || !b || !im || !msg) return;
    const vids = [a, b];
    const p = projectRef.current;
    audio.current?.update(t, isPlaying, p, mediaRef.current, mutedRef.current);
    const clip = videoClipAt(p, t);
    const m = clip ? mediaRef.current.get(clip.mediaId) : undefined;
    const src = srcFor(m);

    const stopVideos = () => vids.forEach(v => { v.pause(); v.style.visibility = 'hidden'; });

    if (!clip) { stopVideos(); im.style.display = 'none'; msg.textContent = ''; return; }
    if (!m || !src) {
      stopVideos(); im.style.display = 'none';
      msg.textContent = m ? 'Original file is missing. Relink it on the Media page.' : 'This media was removed from the library.';
      return;
    }
    msg.textContent = '';

    // the clip's look and motion, as close as CSS gets to the export
    const look = cssFilter(clip.fx), move = cssTransform(clip.motion, t - clip.start);
    for (const el of [a, b, im]) { el.style.filter = look; el.style.transform = move; }
    if (vig.current) vig.current.style.background = hasFx(clip.fx) && clip.fx.vignette > 0
      ? `radial-gradient(ellipse at center, transparent ${Math.round(70 - clip.fx.vignette * 35)}%, rgba(0,0,0,${(clip.fx.vignette * 0.85).toFixed(2)}) 100%)` : 'none';

    if (m.kind === 'image') {
      stopVideos();
      if (im.getAttribute('src') !== src) im.setAttribute('src', src);
      im.style.display = 'block';
      return;
    }
    im.style.display = 'none';

    const desired = clip.in + (t - clip.start) * clip.speed;
    const load = (slot: number, forClip: string, url: string, at: number) => {
      const v = vids[slot];
      slots.current[slot] = { clipId: forClip, src: url };
      v.src = url;
      v.preload = 'auto';
      v.addEventListener('loadedmetadata', () => { v.currentTime = at; }, { once: true });
    };

    // choose which element plays this clip
    const s = slots.current;
    let slot = s.findIndex(x => x.clipId === clip.id && x.src === src);
    if (slot === -1 && s[active.current].src === src) { slot = active.current; s[slot].clipId = clip.id; } // same footage: keep playing
    if (slot === -1) slot = s.findIndex(x => x.src === src);
    if (slot === -1) { slot = 1 - active.current; load(slot, clip.id, src, desired); }
    active.current = slot;

    const v = vids[slot];
    v.style.visibility = 'visible';
    const other = vids[1 - slot];
    other.style.visibility = 'hidden';
    other.pause();
    v.muted = mutedRef.current;
    v.volume = Math.min(1, clip.volume ?? 1);
    v.playbackRate = Math.min(16, Math.max(0.0625, clip.speed));

    if (v.readyState >= 1) {
      const drift = Math.abs(v.currentTime - desired);
      if (isPlaying) {
        if (drift > 0.3) v.currentTime = desired;
        if (v.paused) v.play().catch(() => undefined);
      } else {
        if (!v.paused) v.pause();
        if (drift > 0.02) v.currentTime = desired;
      }
    }

    // pre-load the next clip into the idle element
    const nxt = nextVideoClipAfter(p, t, 2);
    if (nxt) {
      const nm = mediaRef.current.get(nxt.mediaId);
      const ns = srcFor(nm);
      if (ns && nm?.kind === 'video' && s[slot].src !== ns && s[1 - slot].clipId !== nxt.id) {
        load(1 - slot, nxt.id, ns, nxt.in);
      }
    }
  }, []);

  // paused: follow edits, scrubbing and media updates
  useEffect(() => { if (!playing) sync(clock.get(), false); }, [project, media, muted, playing, sync]);
  useEffect(() => clock.subscribe(() => { if (!playingRef.current) sync(clock.get(), false); }), [sync]);

  // playing: drive the playhead from the wall clock and keep the video elements in step
  useEffect(() => {
    if (!playing) return;
    const baseT = clock.get();
    const baseWall = performance.now();
    let raf = 0;
    const loop = () => {
      const t = baseT + (performance.now() - baseWall) / 1000;
      const end = projectDuration(projectRef.current);
      if (t >= end) { clock.set(end); onEndedRef.current(); return; }
      clock.set(t);
      sync(t, true);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, sync]);

  useEffect(() => () => { v0.current?.pause(); v1.current?.pause(); audio.current?.dispose(); }, []);

  const pr = PRESETS[project.preset];
  const fitStyle: React.CSSProperties = {
    objectFit: project.fit === 'crop' ? 'cover' : 'contain',
    objectPosition: `${project.cropX * 100}% 50%`,
  };

  return (
    <div className="stage-wrap">
      <div className="stage" style={{ ['--ar' as string]: pr.w / pr.h }}>
        <video ref={v0} playsInline style={fitStyle} />
        <video ref={v1} playsInline style={fitStyle} />
        <img ref={img} alt="" style={fitStyle} />
        <div ref={vig} className="stage-vignette" />
        <Overlays media={media} project={project} wmUrl={wmUrl} showSafe={showSafe} onChange={onChange} selectedEmoji={selectedEmoji} onSelectEmoji={onSelectEmoji} />
        <div ref={note} className="stage-note" />
        {project.fit === 'blur' && <div className="stage-chip" title="The blurred background appears in the exported video">Blur on export</div>}
      </div>
    </div>
  );
}
