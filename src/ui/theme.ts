export const THEME_KEYS: [string, string][] = [
  ['bg', 'Background'], ['panel', 'Panels'], ['panel2', 'Buttons and fields'], ['line', 'Borders'],
  ['text', 'Text'], ['muted', 'Faint text'], ['accent', 'Accent (selected, active)'], ['accent2', 'Highlight (headings, hover)'],
]
export const DEFAULT_THEME: Record<string, string> = {
  bg: '#15161a', panel: '#1f2127', panel2: '#272a32', line: '#353945', text: '#e6e6e6', muted: '#9aa0ab', accent: '#c8483b', accent2: '#e0a84a',
}
/** Ready-made themes, under the headings they're listed by. */
export const THEMES: [group: string, themes: [name: string, colours: Record<string, string>][]][] = [
  ['Basic', [
    ['Default', DEFAULT_THEME],
    ['Midnight', { bg: '#0f1424', panel: '#182038', panel2: '#212b48', line: '#2f3b5e', text: '#e4e8f4', muted: '#97a1bd', accent: '#4a7fd9', accent2: '#8fc1ff' }],
    ['Forest', { bg: '#121a15', panel: '#1b261f', panel2: '#233129', line: '#334538', text: '#e3ece4', muted: '#9bb0a0', accent: '#3f9d63', accent2: '#d8c06a' }],
    ['Arcane', { bg: '#17121f', panel: '#211a2d', panel2: '#2b2239', line: '#3d3150', text: '#ece6f4', muted: '#a99cbb', accent: '#9a5cd6', accent2: '#e0a84a' }],
    ['Parchment', { bg: '#e9dfc8', panel: '#f5eedb', panel2: '#e6dbc0', line: '#c7b48e', text: '#2b2117', muted: '#6e5d46', accent: '#9e2b20', accent2: '#8a5a12' }],
  ]],
  ['Classes', [
    ['Barbarian', { bg: '#1c1411', panel: '#2a1e1b', panel2: '#372925', line: '#523e38', text: '#eee5e3', muted: '#b9a39d', accent: '#c4481f', accent2: '#f0a35a' }],
    ['Bard', { bg: '#1c1119', panel: '#2a1b25', panel2: '#372532', line: '#52384a', text: '#eee3ea', muted: '#b99db1', accent: '#c43d8c', accent2: '#f2c14e' }],
    ['Cleric', { bg: '#efe9dc', panel: '#f9f6f1', panel2: '#ebe6da', line: '#ccc3ae', text: '#292419', muted: '#69614f', accent: '#a06f14', accent2: '#7d5508' }],
    ['Druid', { bg: '#181c12', panel: '#24291c', panel2: '#2f3625', line: '#475139', text: '#e9ede3', muted: '#adb89e', accent: '#5a8a2b', accent2: '#c3dc7c' }],
    ['Fighter', { bg: '#14161a', panel: '#1f2226', panel2: '#292d33', line: '#3e444b', text: '#e5e8eb', muted: '#a4aab2', accent: '#a8343a', accent2: '#b9c6d6' }],
    ['Monk', { bg: '#111b1d', panel: '#1a282a', panel2: '#243538', line: '#374f53', text: '#e2ecee', muted: '#9cb6ba', accent: '#1c8585', accent2: '#f0b46a' }],
    ['Paladin', { bg: '#10141e', panel: '#191f2c', panel2: '#22293a', line: '#343e55', text: '#e1e5ef', muted: '#99a4bd', accent: '#ad7d22', accent2: '#f3dc96' }],
    ['Ranger', { bg: '#111c18', panel: '#1b2a24', panel2: '#25372f', line: '#385247', text: '#e3eee9', muted: '#9db9ad', accent: '#2e7d5b', accent2: '#d9a066' }],
    ['Rogue', { bg: '#100f12', panel: '#1b1a1e', panel2: '#26252a', line: '#3c3b42', text: '#e7e6ea', muted: '#a8a7af', accent: '#5c6378', accent2: '#9fe0b0' }],
    ['Sorcerer', { bg: '#1d1113', panel: '#2b1a1d', panel2: '#392327', line: '#54353b', text: '#eee2e4', muted: '#bb9aa0', accent: '#d13b5e', accent2: '#ff9e6b' }],
    ['Warlock', { bg: '#140d19', panel: '#1f1627', panel2: '#2b1f36', line: '#423052', text: '#e9e1ef', muted: '#ac98bd', accent: '#7a45c9', accent2: '#7fe37a' }],
    ['Wizard', { bg: '#0e1120', panel: '#161a2f', panel2: '#1e233e', line: '#2f365b', text: '#e1e3ef', muted: '#989fbd', accent: '#3f63d8', accent2: '#f0d77a' }],
  ]],
  ['Places and moods', [
    ['Tavern', { bg: '#1e1710', panel: '#2c2219', panel2: '#3a2e21', line: '#564533', text: '#efe8e1', muted: '#bdab98', accent: '#a3541f', accent2: '#f3c577' }],
    ['Clockwork', { bg: '#1a1714', panel: '#26221f', panel2: '#332e29', line: '#4b443e', text: '#ebe8e5', muted: '#b2aaa4', accent: '#a8642f', accent2: '#5fd0d6' }],
    ['Dragonfire', { bg: '#110e0e', panel: '#1d1918', panel2: '#2a2423', line: '#423a38', text: '#eae6e6', muted: '#b1a7a5', accent: '#d1450f', accent2: '#ffc247' }],
    ['Blood moon', { bg: '#140d0f', panel: '#21171a', panel2: '#2e2124', line: '#483439', text: '#ede3e6', muted: '#b79fa5', accent: '#a01c35', accent2: '#e8b4a8' }],
    ['Feywild', { bg: '#101e1b', panel: '#192c27', panel2: '#213a34', line: '#33564e', text: '#e1efeb', muted: '#98bdb4', accent: '#c2479f', accent2: '#8ff0c8' }],
    ['Shadowfell', { bg: '#111213', panel: '#1b1d1f', panel2: '#26292b', line: '#3c4043', text: '#e6e8ea', muted: '#a7abaf', accent: '#586370', accent2: '#a9b8c6' }],
    ['Underdark', { bg: '#170f18', panel: '#241825', panel2: '#312133', line: '#4b354e', text: '#ede3ee', muted: '#b79db9', accent: '#9443ae', accent2: '#57d3e0' }],
    ['Deep sea', { bg: '#0c1a22', panel: '#142631', panel2: '#1b3241', line: '#2a4b5f', text: '#e1eaef', muted: '#98afbd', accent: '#127a96', accent2: '#7fe5d2' }],
    ['Frozen north', { bg: '#dae7f1', panel: '#f0f6f9', panel2: '#d9e5ed', line: '#abc0cf', text: '#192329', muted: '#4f5e69', accent: '#1f6f9c', accent2: '#1d5f86' }],
    ['Cherry blossom', { bg: '#f2d9e1', panel: '#faf0f3', panel2: '#eed8df', line: '#d1a9b6', text: '#29191e', muted: '#694f58', accent: '#b83a6b', accent2: '#96305a' }],
    ['Daylight', { bg: '#eceef1', panel: '#fafbfc', panel2: '#e6e8ec', line: '#b9bec7', text: '#1c1e22', muted: '#585e69', accent: '#c0402f', accent2: '#875410' }],
    ['High contrast', { bg: '#000000', panel: '#0b0b0b', panel2: '#1c1c1c', line: '#7a7a7a', text: '#ffffff', muted: '#d0d0d0', accent: '#d63a2a', accent2: '#ffd24a' }],
  ]],
]

/** Put the theme colours on the page. */
export function applyTheme(t: Record<string, string>) {
  const st = document.documentElement.style
  for (const [k] of THEME_KEYS) { if (t[k]) st.setProperty(`--${k}`, t[k]); else st.removeProperty(`--${k}`) }
  const light = isLight(t)
  st.setProperty('--on-accent', contrast('#ffffff', t.accent ?? DEFAULT_THEME.accent) >= 2.9 ? '#ffffff' : '#15161a')
  st.setProperty('--shade', light ? '#ffffff' : '#000000') // popups go this way from the background
  st.setProperty('--tint', light ? '#000000' : '#ffffff') // and coloured text this way from its colour
  st.colorScheme = light ? 'light' : 'dark'
  document.documentElement.toggleAttribute('data-light', light)
}

const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
export function lum(hex: string) {
  const m = /^#?([\da-f]{6})$/i.exec(hex.trim()); if (!m) return 0
  const n = parseInt(m[1], 16)
  return 0.2126 * lin(((n >> 16) & 255) / 255) + 0.7152 * lin(((n >> 8) & 255) / 255) + 0.0722 * lin((n & 255) / 255)
}
/** WCAG contrast ratio, 1–21. */
export const contrast = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
export const isLight = (theme: Record<string, string>) => lum(theme.bg ?? DEFAULT_THEME.bg) > 0.4

/** The built-in colours are picked for dark themes: on a light one, a colour darkened until it can be read on the panels. */
export function onTheme(hex: string, theme: Record<string, string>) {
  const m = /^#([\da-f]{6})$/i.exec(hex)
  if (!m || !isLight(theme)) return hex
  const rgb = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)), panel = theme.panel ?? DEFAULT_THEME.panel
  for (let k = 1; k > 0; k -= 0.05) {
    const c = `#${rgb.map((v) => Math.round(v * k).toString(16).padStart(2, '0')).join('')}`
    if (contrast(c, panel) >= 4) return c
  }
  return hex
}

import { getImage } from '../engine/images'
import type { SheetBackground } from '../engine/types'

let bgKey = ''
/** Put the background picture behind the app, dimmed, and make the panels see-through if asked. */
export function applyBackground(b: SheetBackground | undefined, theme: Record<string, string>) {
  const st = document.documentElement.style
  const t = { ...DEFAULT_THEME, ...theme }
  const op = b?.img ? Math.max(30, Math.min(100, b.panelOpacity ?? 100)) : 100
  for (const k of ['panel', 'panel2'] as const) {
    if (op < 100) st.setProperty(`--${k}`, `color-mix(in srgb, ${t[k]} ${op}%, transparent)`)
    else if (theme[k]) st.setProperty(`--${k}`, theme[k]); else st.removeProperty(`--${k}`)
  }
  let el = document.getElementById('app-bg')
  if (!b?.img) { el?.remove(); bgKey = ''; return }
  if (!el) { el = document.createElement('div'); el.id = 'app-bg'; document.body.prepend(el) }
  const shade = lum(t.bg) > 0.4 ? '255,255,255' : '0,0,0'
  el.style.setProperty('--dim', `rgba(${shade},${(b.dim ?? 40) / 100})`)
  el.dataset.fit = b.fit; el.dataset.fixed = b.fixed ? '1' : ''
  const key = b.img
  if (key !== bgKey) { bgKey = key; const node = el; getImage(key).then((u) => { if (u && bgKey === key) node.style.backgroundImage = `url("${u}")` }) }
}
