import { useSyncExternalStore } from 'react';

// The playhead time lives outside React state so it can update 60 times a second
// without re-rendering the whole editor. Only components that call useClock() redraw.
let time = 0;
const subs = new Set<() => void>();

export const clock = {
  get: (): number => time,
  set(v: number): void {
    const t = Math.max(0, v);
    if (t === time) return;
    time = t;
    subs.forEach(f => f());
  },
  subscribe(f: () => void): () => void {
    subs.add(f);
    return () => { subs.delete(f); };
  },
};

export const useClock = (): number => useSyncExternalStore(clock.subscribe, clock.get);
