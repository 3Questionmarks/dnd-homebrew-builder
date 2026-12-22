export const THEME_KEYS: [string, string][] = [
  ['bg', 'Background'], ['panel', 'Panels'], ['panel2', 'Buttons and fields'], ['line', 'Borders'],
  ['text', 'Text'], ['muted', 'Faint text'], ['accent', 'Accent (selected, active)'], ['accent2', 'Highlight (headings, hover)'],
]
export const DEFAULT_THEME: Record<string, string> = {
  bg: '#15161a', panel: '#1f2127', panel2: '#272a32', line: '#353945', text: '#e6e6e6', muted: '#9aa0ab', accent: '#c8483b', accent2: '#e0a84a',
}
export const THEMES: [string, Record<string, string>][] = [
  ['Default', DEFAULT_THEME],
  ['Midnight', { bg: '#0f1424', panel: '#182038', panel2: '#212b48', line: '#2f3b5e', text: '#e4e8f4', muted: '#97a1bd', accent: '#4a7fd9', accent2: '#8fc1ff' }],
  ['Forest', { bg: '#121a15', panel: '#1b261f', panel2: '#233129', line: '#334538', text: '#e3ece4', muted: '#9bb0a0', accent: '#3f9d63', accent2: '#d8c06a' }],
  ['Arcane', { bg: '#17121f', panel: '#211a2d', panel2: '#2b2239', line: '#3d3150', text: '#ece6f4', muted: '#a99cbb', accent: '#9a5cd6', accent2: '#e0a84a' }],
  ['Parchment', { bg: '#e9dfc8', panel: '#f5eedb', panel2: '#e6dbc0', line: '#c7b48e', text: '#2b2117', muted: '#6e5d46', accent: '#9e2b20', accent2: '#8a5a12' }],
]

/** Put the sheet colours on the page. */
export function applyTheme(t: Record<string, string>) {
  const st = document.documentElement.style
  for (const [k] of THEME_KEYS) { if (t[k]) st.setProperty(`--${k}`, t[k]); else st.removeProperty(`--${k}`) }
  // --bad follows the accent by default
  if (t.accent) st.setProperty('--bad', t.accent); else st.removeProperty('--bad')
  document.documentElement.style.colorScheme = lum(t.bg ?? DEFAULT_THEME.bg) > 0.4 ? 'light' : 'dark'
}

const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
export function lum(hex: string) {
  const m = /^#?([\da-f]{6})$/i.exec(hex.trim()); if (!m) return 0
  const n = parseInt(m[1], 16)
  return 0.2126 * lin(((n >> 16) & 255) / 255) + 0.7152 * lin(((n >> 8) & 255) / 255) + 0.0722 * lin((n & 255) / 255)
}
/** WCAG contrast ratio, 1–21. */
export const contrast = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
