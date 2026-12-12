import { useCallback, useRef, useState } from 'react';
import type { Project } from '../../shared/types';

interface State { past: Project[]; present: Project; future: Project[] }
const LIMIT = 100;

/** Project state with undo / redo. Every commit() is one undo step. */
export function useHistory(initial: Project) {
  const [s, setS] = useState<State>({ past: [], present: initial, future: [] });

  const last = useRef<{ key: string; at: number } | null>(null);

  /** Pass a key for sliders and typing: changes with the same key within a second become a single undo step. */
  const commit = useCallback((p: Project, key?: string) => {
    const now = Date.now();
    const merge = !!key && last.current?.key === key && now - last.current.at < 1000;
    last.current = key ? { key, at: now } : null;
    setS(cur => {
      if (p === cur.present) return cur;
      if (merge) return { ...cur, present: p, future: [] };
      return { past: [...cur.past.slice(-(LIMIT - 1)), cur.present], present: p, future: [] };
    });
  }, []);
  const replace = useCallback((p: Project) => setS({ past: [], present: p, future: [] }), []);
  const undo = useCallback(() => setS(cur => (cur.past.length
    ? { past: cur.past.slice(0, -1), present: cur.past[cur.past.length - 1], future: [cur.present, ...cur.future] } : cur)), []);
  const redo = useCallback(() => setS(cur => (cur.future.length
    ? { past: [...cur.past, cur.present], present: cur.future[0], future: cur.future.slice(1) } : cur)), []);

  return { project: s.present, commit, replace, undo, redo, canUndo: s.past.length > 0, canRedo: s.future.length > 0 };
}
