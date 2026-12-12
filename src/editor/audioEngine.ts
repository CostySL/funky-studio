import type { MediaItem, Project } from '../../shared/types';
import { audioEffectiveLength, projectDuration } from '../../shared/timeline';

/**
 * Plays the music and voice-over clips in the editor preview.
 * The browser can't play audio louder than 100%, so boosts above that are only applied on export.
 */
export class AudioEngine {
  private els = new Map<string, { el: HTMLAudioElement; mediaId: string }>();

  update(t: number, playing: boolean, p: Project, media: Map<string, MediaItem>, muted: boolean): void {
    const T = projectDuration(p);
    const audioTracks = new Set(p.tracks.filter(x => x.kind === 'audio').map(x => x.id));
    const live = new Set<string>();

    for (const c of p.clips) {
      if (!audioTracks.has(c.trackId)) continue;
      const m = media.get(c.mediaId);
      if (!m || m.missing || m.kind !== 'audio') continue;
      live.add(c.id);

      let rec = this.els.get(c.id);
      if (!rec || rec.mediaId !== c.mediaId) {
        rec?.el.pause();
        const el = new Audio();
        el.preload = 'auto';
        el.src = `vidmedia://source/${m.id}`;
        rec = { el, mediaId: c.mediaId };
        this.els.set(c.id, rec);
      }
      const el = rec.el;
      const E = audioEffectiveLength(c, T);
      const L = c.out - c.in;
      const active = E > 0 && t >= c.start && t < c.start + E;
      if (!active || !playing) { if (!el.paused) el.pause(); continue; }

      const off = t - c.start;
      const srcT = c.in + (c.loop ? off % L : off);
      let vol = muted ? 0 : Math.min(1, c.volume ?? 1);
      if (c.fadeOut ?? true) {
        const fo = Math.min(2, E / 2);
        const left = E - off;
        if (left < fo) vol *= Math.max(0, left / fo);
      }
      el.volume = vol;
      if (el.readyState >= 1) {
        if (Math.abs(el.currentTime - srcT) > 0.35) el.currentTime = srcT;
        if (el.paused) el.play().catch(() => undefined);
      }
    }

    for (const [id, rec] of this.els) {
      if (live.has(id)) continue;
      rec.el.pause();
      rec.el.removeAttribute('src');
      this.els.delete(id);
    }
  }

  dispose(): void {
    for (const rec of this.els.values()) { rec.el.pause(); rec.el.removeAttribute('src'); }
    this.els.clear();
  }
}
