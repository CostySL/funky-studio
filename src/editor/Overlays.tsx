import { textShown } from '../../shared/textVisible';
import type { Corner, MediaItem, Project, TextItem } from '../../shared/types';
import { MAX_REGIONS, regionActiveAt, regionBox } from '../../shared/cleanup';
import { videoClipAt } from '../../shared/timeline';
import { PRESETS } from '../../shared/presets';
import { tiktokAt } from '../../shared/captions';
import { emojiDef } from '../../shared/emojis';
import { EMOJI_MAX_SIZE, EMOJI_MIN_SIZE } from '../../shared/emojis';
import { useEffect, useRef, useState } from 'react';
import { GIF_MAX_SIZE, GIF_MIN_SIZE } from '../../shared/gif';
import { useClock } from './clock';
import { PlayingEmoji } from './EmojiSprite';

const cornerPos = (corner: Corner, margin: number): React.CSSProperties => ({
  [corner[0] === 't' ? 'top' : 'bottom']: `${margin}cqmin`,
  [corner[1] === 'l' ? 'left' : 'right']: `${margin}cqmin`,
});

function TextView({ item, t }: { item: TextItem; t: number }) {
  const st = item.style;
  const tiktok = st.look === 'tiktok';
  const words = tiktok ? tiktokAt(item, t) : null;
  if (tiktok && !words) return null;

  const style = {
    left: `${st.x * 100}%`, top: `${st.y * 100}%`,
    fontFamily: `"${st.font}", sans-serif`, fontSize: `${st.size}cqh`, color: st.color,
    fontWeight: st.bold || tiktok ? 800 : 400,
    background: st.box ? 'rgba(0,0,0,0.55)' : undefined,
    padding: st.box ? '0.22em 0.4em' : undefined,
    WebkitTextStroke: st.outline || tiktok ? `${st.size * 0.14}cqh #000` : undefined,
    paintOrder: 'stroke fill',
    textTransform: tiktok ? 'uppercase' : undefined,
  } as React.CSSProperties;

  return (
    <div className="ov-text" style={style}>
      {words
        ? words.map((w, i) => <span key={i} style={{ color: w.active ? st.highlight : st.color }}>{w.text} </span>)
        : item.text}
    </div>
  );
}

interface OverlayProps {
  project: Project; wmUrl: string | null; showSafe: boolean;
  onChange?: (p: Project, key?: string) => void;
  selectedEmoji?: string | null; onSelectEmoji?: (id: string | null) => void;
  media?: Map<string, MediaItem>;
}

const urlCache = new Map<string, string | null>();
/** A picture or GIF file as a URL the preview can show. */
function useFileUrl(path: string): string | null {
  const [url, setUrl] = useState<string | null>(urlCache.get(path) ?? null);
  useEffect(() => {
    if (urlCache.has(path)) { setUrl(urlCache.get(path) ?? null); return; }
    let live = true;
    window.api.imageUrl(path).then(u => { urlCache.set(path, u); if (live) setUrl(u); });
    return () => { live = false; };
  }, [path]);
  return url;
}

function GifView({ path, restartKey, opacity }: { path: string; restartKey: string; opacity: number }) {
  const url = useFileUrl(path);
  if (!url) return <div className="gif-missing">GIF not found</div>;
  // the key makes the picture start again from its first frame each time it appears
  return <img key={restartKey} className="gif-img" src={url} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'contain', opacity, pointerEvents: 'none' }} />;
}

export default function Overlays({ project, wmUrl, showSafe, onChange, selectedEmoji = null, onSelectEmoji, media }: OverlayProps) {
  const t = useClock();
  const box = useRef<HTMLDivElement>(null);

  /** Drag an emoji to move it, or its corner handle to resize it. Each drag is one undo step. */
  const dragEmoji = (e: React.PointerEvent, id: string, mode: 'move' | 'size') => {
    const gif = (project.gifs ?? []).find(x => x.id === id);
    const it = gif ?? project.emojis.find(x => x.id === id);
    if (e.button !== 0 || !it || !box.current || !onChange) return;
    e.stopPropagation(); e.preventDefault();
    onSelectEmoji?.(id);
    const r = box.current.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, base = it, key = `emoji-${mode}-${id}-${Date.now()}`;
    const lo = gif ? GIF_MIN_SIZE : EMOJI_MIN_SIZE, hi = gif ? GIF_MAX_SIZE : EMOJI_MAX_SIZE;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
      const patch = mode === 'move'
        ? { x: Math.min(1, Math.max(0, base.x + dx)), y: Math.min(1, Math.max(0, base.y + dy)) }
        : { size: Math.min(hi, Math.max(lo, base.size + dx * 200)) };
      onChange(gif
        ? { ...project, gifs: (project.gifs ?? []).map(x => (x.id === id ? { ...x, ...patch } : x)) }
        : { ...project, emojis: project.emojis.map(x => (x.id === id ? { ...x, ...patch } : x)) }, key);
    };
    const up = () => window.removeEventListener('pointermove', move);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };

  // Remove tab: show roughly what each box will do, so you can see whether it covers the watermark.
  const cleanupClip = (() => { const c = videoClipAt(project, t); return c && c.cleanup?.length ? c : null; })();
  const cleanupMedia = cleanupClip ? media?.get(cleanupClip.mediaId) : undefined;
  const cleanupBoxes = cleanupClip && cleanupMedia && cleanupMedia.width > 0 ? (() => {
    const pr = PRESETS[project.preset];
    const srcT = cleanupClip.in + (t - cleanupClip.start) * cleanupClip.speed;
    return cleanupClip.cleanup!.slice(0, MAX_REGIONS).filter(r => regionActiveAt(r, srcT)).map(r => ({
      id: r.id, method: r.method, bar: /^#[0-9a-fA-F]{6}$/.test(r.bar ?? '') ? r.bar : '#000000',
      ...regionBox(r, cleanupMedia.width, cleanupMedia.height, pr.w, pr.h, project.fit, project.cropX),
    }));
  })() : [];

  const wi = project.watermarkImage, wt = project.watermarkText;
  const safe = PRESETS[project.preset].safe;

  return (
    <div className="overlays" ref={box}>
      {cleanupBoxes.map(b => (
        <div key={b.id} className={`cleanup-live ${b.method}`} style={{ left: `${b.left * 100}%`, top: `${b.top * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, background: b.method === 'bar' ? b.bar : undefined }} />
      ))}
      {cleanupBoxes.length > 0 && <div className="cleanup-note">Remove preview is approximate. The export looks cleaner.</div>}
      {project.texts.filter(x => textShown(project, x) && x.text.trim() && t >= x.start && t < x.end).map(x => <TextView key={x.id} item={x} t={t} />)}

      {wi && wmUrl && (wi.whole || (t >= wi.start && t < wi.end)) && (
        <img className="ov-wm" src={wmUrl} alt="" draggable={false}
          style={{ width: `${wi.scale * 5}cqw`, opacity: wi.opacity, ...cornerPos(wi.corner, wi.margin) }} />
      )}
      {wt && wt.text.trim() && (wt.whole || (t >= wt.start && t < wt.end)) && (
        <div className="ov-wmtext" style={{
          fontFamily: `"${wt.font}", sans-serif`, fontSize: `${wt.scale * 2.5}cqmin`, color: wt.color, opacity: wt.opacity,
          WebkitTextStroke: `${wt.scale * 0.3}cqmin #000`, paintOrder: 'stroke fill', ...cornerPos(wt.corner, wt.margin),
        }}>{wt.text}</div>
      )}

      {project.emojis.map(x => {
        const live = t >= x.start && t < x.end, sel = selectedEmoji === x.id;
        if (!live && !sel) return null;
        if (!emojiDef(x.emoji)) return null;
        return (
          <div key={x.id} className={`ov-emoji ${sel ? 'sel' : ''} ${live ? '' : 'ghost'}`} data-emoji={x.id}
            style={{ left: `${x.x * 100}%`, top: `${x.y * 100}%`, width: `${x.size}cqw`, height: `${x.size}cqw` }}
            onPointerDown={e => dragEmoji(e, x.id, 'move')}>
            <PlayingEmoji id={x.emoji} t={live ? t : x.start} start={x.start} size={x.size} />
            {sel && <div className="ov-handle" onPointerDown={e => dragEmoji(e, x.id, 'size')} />}
          </div>
        );
      })}

      {(project.gifs ?? []).map(g => {
        const live = t >= g.start && t < g.end, sel = selectedEmoji === g.id;
        if (!live && !sel) return null;
        const h = g.size * (g.h / Math.max(1, g.w));
        return (
          <div key={g.id} className={`ov-emoji ov-gif ${sel ? 'sel' : ''} ${live ? '' : 'ghost'}`} data-gif={g.id}
            style={{ left: `${g.x * 100}%`, top: `${g.y * 100}%`, width: `${g.size}cqw`, height: `${h}cqw` }}
            onPointerDown={e => dragEmoji(e, g.id, 'move')}>
            <GifView path={g.path} restartKey={`${g.id}-${live ? g.start : 'idle'}`} opacity={g.opacity} />
            {sel && <div className="ov-handle" onPointerDown={e => dragEmoji(e, g.id, 'size')} />}
          </div>
        );
      })}

      {showSafe && (
        <div className="safe">
          <div style={{ top: 0, left: 0, right: 0, height: `${safe.top * 100}%` }} />
          <div style={{ bottom: 0, left: 0, right: 0, height: `${safe.bottom * 100}%` }} />
          <div style={{ top: `${safe.top * 100}%`, bottom: `${safe.bottom * 100}%`, right: 0, width: `${safe.right * 100}%` }} />
          <div style={{ top: `${safe.top * 100}%`, bottom: `${safe.bottom * 100}%`, left: 0, width: `${safe.left * 100}%` }} />
          <span>Platform buttons and text cover the red areas (approximate)</span>
        </div>
      )}
    </div>
  );
}
