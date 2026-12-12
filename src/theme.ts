import { DEFAULT_THEME, findTheme, themeVars } from '../shared/themes';

/** Paints the app with a theme. Safe to call as often as you like. */
export function applyTheme(id: string | undefined): void {
  const t = findTheme(id);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(themeVars(t))) root.style.setProperty(k, v);
  root.dataset.theme = t.id;
  root.style.colorScheme = t.light ? 'light' : 'dark';
  try { localStorage.setItem('theme', t.id); } catch { /* storage can be unavailable; the saved settings still apply */ }
}

/** Reads the last theme before the first paint, so the app never flashes the wrong colours. */
export function applySavedThemeEarly(): void {
  let id = DEFAULT_THEME;
  try { id = localStorage.getItem('theme') || DEFAULT_THEME; } catch { /* ignore */ }
  applyTheme(id);
}
