/** App colour themes. Each one sets the same small set of colours; the stylesheet derives everything else from them. */
export interface Theme {
  id: string;
  name: string;
  group: 'Light' | 'Dark' | 'Bold';
  /** Where the look comes from, shown on the card. */
  note: string;
  light: boolean;
  ink: string;       // app background
  panel: string;     // sidebar and panels
  raised: string;    // buttons, cards, hover
  line: string;      // borders
  text: string;
  muted: string;
  accent: string;
  accentInk: string; // text on top of the accent colour
}

export const DEFAULT_THEME = 'midnight';

export const THEMES: Theme[] = [
  // ---- Light ----
  { id: 'white', name: 'White', group: 'Light', note: 'Clean and bright', light: true, ink: '#f4f5f7', panel: '#ffffff', raised: '#eef0f3', line: '#d3d8df', text: '#1b1f27', muted: '#586170', accent: '#0b7f74', accentInk: '#ffffff' },
  { id: 'paper', name: 'Paper', group: 'Light', note: 'Like Notion', light: true, ink: '#f7f3ea', panel: '#fffdf8', raised: '#efe9db', line: '#d8cfba', text: '#2b2620', muted: '#675f50', accent: '#b43c0a', accentInk: '#ffffff' },
  { id: 'sky', name: 'Sky', group: 'Light', note: 'Like Telegram and Google', light: true, ink: '#e8f1fb', panel: '#ffffff', raised: '#dfeaf7', line: '#bfd1e6', text: '#14263d', muted: '#46607f', accent: '#1767d6', accentInk: '#ffffff' },
  { id: 'solarlight', name: 'Solarized Light', group: 'Light', note: 'Editor classic', light: true, ink: '#fdf6e3', panel: '#eee8d5', raised: '#e4dcc4', line: '#cfc6a8', text: '#073642', muted: '#4a626a', accent: '#1d6a9c', accentInk: '#fdf6e3' },
  // ---- Dark ----
  { id: 'midnight', name: 'Midnight', group: 'Dark', note: 'The original look', light: false, ink: '#12151b', panel: '#1a1e26', raised: '#222732', line: '#2c3240', text: '#e8ebf1', muted: '#8f98a8', accent: '#46d1c1', accentInk: '#07211e' },
  { id: 'dark', name: 'Dark', group: 'Dark', note: 'Like VS Code', light: false, ink: '#1e1e1e', panel: '#252526', raised: '#2d2d30', line: '#3c3c3c', text: '#e6e6e6', muted: '#a0a0a0', accent: '#3794ff', accentInk: '#00121f' },
  { id: 'nord', name: 'Nord', group: 'Dark', note: 'Cool arctic blues', light: false, ink: '#2e3440', panel: '#3b4252', raised: '#434c5e', line: '#4c566a', text: '#eceff4', muted: '#bcc6d9', accent: '#88c0d0', accentInk: '#10252c' },
  { id: 'tokyo', name: 'Tokyo Night', group: 'Dark', note: 'Popular editor theme', light: false, ink: '#1a1b26', panel: '#16161e', raised: '#24283b', line: '#2f334d', text: '#c0caf5', muted: '#8f98c8', accent: '#7aa2f7', accentInk: '#0c1730' },
  { id: 'gruvbox', name: 'Gruvbox', group: 'Dark', note: 'Warm retro', light: false, ink: '#282828', panel: '#1d2021', raised: '#3c3836', line: '#504945', text: '#ebdbb2', muted: '#bdae93', accent: '#fabd2f', accentInk: '#2a1f00' },
  { id: 'monokai', name: 'Monokai', group: 'Dark', note: 'Sublime Text', light: false, ink: '#272822', panel: '#1e1f1c', raised: '#3e3d32', line: '#49483e', text: '#f8f8f2', muted: '#b3b39c', accent: '#a6e22e', accentInk: '#1b2a00' },
  { id: 'catppuccin', name: 'Catppuccin', group: 'Dark', note: 'Soft pastel dark', light: false, ink: '#1e1e2e', panel: '#181825', raised: '#313244', line: '#45475a', text: '#cdd6f4', muted: '#a0a6bf', accent: '#cba6f7', accentInk: '#1f1233' },
  { id: 'solardark', name: 'Solarized Dark', group: 'Dark', note: 'Editor classic', light: false, ink: '#002b36', panel: '#073642', raised: '#0b3f4c', line: '#1d5563', text: '#eee8d5', muted: '#a1aeae', accent: '#2aa198', accentInk: '#00212a' },
  { id: 'onedark', name: 'One Dark', group: 'Dark', note: 'Atom', light: false, ink: '#282c34', panel: '#21252b', raised: '#2c313a', line: '#3e4451', text: '#dcdfe4', muted: '#9aa2b1', accent: '#61afef', accentInk: '#0b1d2e' },
  { id: 'dracula', name: 'Dracula', group: 'Dark', note: 'Purple and pink', light: false, ink: '#282a36', panel: '#21222c', raised: '#343746', line: '#44475a', text: '#f8f8f2', muted: '#a3abd1', accent: '#bd93f9', accentInk: '#1e1030' },
  // ---- Bold ----
  { id: 'blue', name: 'Blue', group: 'Bold', note: 'Deep blue', light: false, ink: '#0a1a33', panel: '#0d2144', raised: '#14305e', line: '#1f4580', text: '#eaf2ff', muted: '#9fb8e0', accent: '#4d94ff', accentInk: '#04122b' },
  { id: 'red', name: 'Red', group: 'Bold', note: 'Deep red', light: false, ink: '#1c0b0e', panel: '#2a1014', raised: '#3a181e', line: '#55252d', text: '#fff0f1', muted: '#d9a3a8', accent: '#ff4d5e', accentInk: '#2a0509' },
  { id: 'netflix', name: 'Cinema', group: 'Bold', note: 'Like Netflix', light: false, ink: '#141414', panel: '#1f1f1f', raised: '#2b2b2b', line: '#3a3a3a', text: '#f5f5f1', muted: '#b3b3b3', accent: '#e50914', accentInk: '#ffffff' },
  { id: 'spotify', name: 'Groove', group: 'Bold', note: 'Like Spotify', light: false, ink: '#121212', panel: '#181818', raised: '#282828', line: '#333333', text: '#ffffff', muted: '#b3b3b3', accent: '#1db954', accentInk: '#04200d' },
  { id: 'discord', name: 'Blurple', group: 'Bold', note: 'Like Discord', light: false, ink: '#313338', panel: '#2b2d31', raised: '#383a40', line: '#45474e', text: '#f2f3f5', muted: '#b5bac1', accent: '#7b86f7', accentInk: '#0f1230' },
  { id: 'slack', name: 'Aubergine', group: 'Bold', note: 'Like Slack', light: false, ink: '#3f0e40', panel: '#350d36', raised: '#522653', line: '#6b3a6c', text: '#fdf6ff', muted: '#d1b3d3', accent: '#ecb22e', accentInk: '#2b1e00' },
];

export const THEME_GROUPS: Theme['group'][] = ['Light', 'Dark', 'Bold'];

export function findTheme(id: string | undefined): Theme {
  return THEMES.find(t => t.id === id) ?? THEMES.find(t => t.id === DEFAULT_THEME)!;
}

/** Colours that make status words readable on the theme's background. */
export function statusColors(t: Theme): { good: string; warn: string; bad: string } {
  return t.light ? { good: '#176b3f', warn: '#8a5000', bad: '#b71c1c' } : { good: '#5fd38d', warn: '#f0b34a', bad: '#ff9090' };
}

/** CSS variables for a theme, applied to the page root. */
export function themeVars(t: Theme): Record<string, string> {
  const s = statusColors(t);
  return {
    '--ink': t.ink, '--panel': t.panel, '--raised': t.raised, '--line': t.line, '--text': t.text, '--muted': t.muted,
    '--accent': t.accent, '--accent-ink': t.accentInk, '--good': s.good, '--warn': s.warn, '--bad': s.bad,
  };
}

/** Contrast ratio between two #rrggbb colours (WCAG). Used by the tests to keep every theme readable. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
