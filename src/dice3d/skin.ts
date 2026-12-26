import type { DiceEdges, DiceFinish, DiceKind, DiceLetters, DiceLook, DicePattern } from '../engine/diceLook'
import { contrast, DEFAULT_THEME } from '../ui/theme'

export interface Skin { body: string; ink: string; edge: string; finish: DiceFinish; pattern: DicePattern; second: string; letters: DiceLetters; edges: DiceEdges }

const mix = (a: string, b: string, k: number) => {
  const n = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16)
  return `#${[1, 3, 5].map((i) => Math.round(n(a, i) * (1 - k) + n(b, i) * k).toString(16).padStart(2, '0')).join('')}`
}
/** The colours of a kind of die: its own, then those of every die, then the theme's. */
export function skinOf(look: Pick<DiceLook, 'all' | 'own'>, kind: DiceKind, theme: Record<string, string>): Skin {
  const s = { ...look.all, ...look.own[kind] }, body = s.body ?? theme.accent ?? DEFAULT_THEME.accent
  const light = contrast(body, '#ffffff') < 2.2
  return { body, ink: s.ink ?? (contrast(body, '#ffffff') >= 2.9 ? '#ffffff' : '#15161a'), edge: s.edge ?? mix(body, light ? '#000000' : '#ffffff', 0.22), finish: s.finish ?? 'glossy', pattern: s.pattern ?? 'plain', second: s.second ?? mix(body, light ? '#000000' : '#ffffff', 0.4), letters: s.letters ?? 'plain', edges: s.edges ?? 'rounded' }
}
