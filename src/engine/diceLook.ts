import type { RolledDie } from './dice'

// How a player's dice look when they roll across the screen. Only a look: results are decided before any die is shown.

export const DICE_KINDS = ['4', '6', '8', '10', '12', '20', '100'] as const
export type DiceKind = (typeof DICE_KINDS)[number]
export const FINISHES = ['matte', 'glossy', 'metal', 'hammered', 'wood', 'stone', 'gem', 'glass', 'pearl', 'glitter'] as const
export type DiceFinish = (typeof FINISHES)[number]
export const EFFECTS = ['sparks', 'confetti', 'shockwave', 'lightning', 'flames', 'smoke', 'glow', 'frost', 'stars', 'runes', 'beam', 'bubbles', 'cracks'] as const
export type DiceEffect = (typeof EFFECTS)[number]
/** A d20 that came up a critical hit, or a natural 1. */
export type Special = 'crit' | 'fumble'
/** `effects`: from the bottom layer to the top. `over`: those drawn over the dice, or left out for the usual ones. `colour`: one for all of them, from before each had its own */
export interface DiceEffects { effects: DiceEffect[]; over?: DiceEffect[]; colours?: Partial<Record<DiceEffect, string>>; colour?: string }
/** Those on the table, which start out under the dice. */
export const ON_TABLE: DiceEffect[] = ['cracks', 'shockwave', 'glow', 'frost', 'runes']
/** The effects that are on and the dice between them, from the bottom layer to the top. */
export function layersOf({ effects, over }: DiceEffects): (DiceEffect | 'die')[] {
  const above = (e: DiceEffect) => (over ? over.includes(e) : !ON_TABLE.includes(e))
  return [...effects.filter((e) => !above(e)), 'die', ...effects.filter(above)]
}
export function withLayers(d: DiceEffects, layers: (DiceEffect | 'die')[]): DiceEffects {
  const die = layers.indexOf('die'), real = (l: typeof layers) => l.filter((e) => e !== 'die')
  return { ...d, effects: real(layers), over: real(layers.slice(die + 1)) }
}
/** One turned on or off. A new one goes on top, or just under the dice if it's on the table, or under everything for cracks. */
export function toggleEffect(d: DiceEffects, e: DiceEffect): DiceEffects {
  const now = layersOf(d), die = now.indexOf('die')
  return withLayers(d, now.includes(e) ? now.filter((x) => x !== e) : e === 'cracks' ? [e, ...now] : ON_TABLE.includes(e) ? now.toSpliced(die, 0, e) : [...now, e])
}
const EFFECT_COLOUR: Record<Special, string> = { crit: '#ffc93d', fumble: '#8a6bb0' }
/** Effects that look odd in just any colour. */
const OWN_COLOUR: Partial<Record<DiceEffect, string>> = { frost: '#8fd4ff', runes: '#b18cff', beam: '#ffe9a8', bubbles: '#7fd650', cracks: '#cfd6e4' }
/** An effect's colour: the one picked, or else what suits it. */
export const effectColour = (d: DiceEffects, special: Special, effect: DiceEffect) => d.colours?.[effect] ?? d.colour ?? OWN_COLOUR[effect] ?? EFFECT_COLOUR[special]
export type DicePattern = 'plain' | 'marble' | 'swirl' | 'speckle'
export type DiceLetters = 'plain' | 'serif'
export type DiceEdges = 'sharp' | 'rounded' | 'soft'

/** Colours left out follow the theme (or, on one kind of die, the look of all of them). */
export interface DiceSkin {
  body?: string; ink?: string; edge?: string; finish?: DiceFinish
  /** `second`: the pattern's own colour */
  pattern?: DicePattern; second?: string
  letters?: DiceLetters; edges?: DiceEdges
}
/** Ready-made styles. The first is the dice as they start, in the theme's colours. */
export const DICE_STYLES: [name: string, skin: DiceSkin][] = [
  ['Theme', {}],
  ['Royal', { body: '#1d3a6e', ink: '#f3dc96', edge: '#d8b25a', letters: 'serif' }],
  ['Bone', { body: '#e9dec4', ink: '#3a2414', edge: '#d3c3a0', finish: 'matte', pattern: 'speckle', second: '#c9b78f', letters: 'serif', edges: 'soft' }],
  ['Marble', { body: '#efedea', ink: '#23232a', edge: '#ffffff', pattern: 'marble', second: '#8d8a92', letters: 'serif' }],
  ['Obsidian', { body: '#16161b', ink: '#e4e2ec', edge: '#34343f', pattern: 'marble', second: '#55506b', edges: 'sharp' }],
  ['Granite', { body: '#6d6f73', ink: '#ffffff', edge: '#8a8c90', finish: 'stone', pattern: 'speckle', second: '#3e4044', edges: 'sharp' }],
  ['Sandstone', { body: '#c79a63', ink: '#2e1a0a', edge: '#ddb884', finish: 'stone', letters: 'serif', edges: 'soft' }],
  ['Oak', { body: '#a9743c', ink: '#1f1006', edge: '#8a5a2b', finish: 'wood', letters: 'serif' }],
  ['Ebony', { body: '#3a2a24', ink: '#f0d9a8', edge: '#5a4238', finish: 'wood', letters: 'serif' }],
  ['Brass', { body: '#b98d3a', ink: '#2a1b06', edge: '#e2bd6c', finish: 'metal', letters: 'serif' }],
  ['Copper', { body: '#b5653a', ink: '#1e0c04', edge: '#e09a6c', finish: 'hammered', letters: 'serif', edges: 'soft' }],
  ['Steel', { body: '#a3abb5', ink: '#14161a', edge: '#d5dbe2', finish: 'metal', edges: 'sharp' }],
  ['Ruby', { body: '#b3122e', ink: '#ffe9c9', edge: '#e44860', finish: 'gem', edges: 'sharp' }],
  ['Emerald', { body: '#0b7a4b', ink: '#f4f1c6', edge: '#36b37e', finish: 'gem', edges: 'sharp' }],
  ['Amethyst', { body: '#6a35b0', ink: '#ffffff', edge: '#a274e0', finish: 'gem', pattern: 'swirl', second: '#a05fd8', edges: 'sharp' }],
  ['Ice', { body: '#2f86b8', ink: '#ffffff', edge: '#d8f3ff', finish: 'glass', edges: 'sharp' }],
  ['Pearl', { body: '#cfc3cc', ink: '#3b2f4a', edge: '#ffffff', finish: 'pearl', letters: 'serif', edges: 'soft' }],
  ['Starlight', { body: '#1c1a4a', ink: '#ffffff', edge: '#6f6bd0', finish: 'glitter' }],
  ['Dragonfire', { body: '#6e1208', ink: '#fff3cf', edge: '#f2a03a', pattern: 'swirl', second: '#cf4d10' }],
  ['Frost', { body: '#cfeaf7', ink: '#12324a', edge: '#ffffff', pattern: 'swirl', second: '#7db9dd' }],
  ['Feywild', { body: '#14594f', ink: '#fbe6ff', edge: '#e08ad0', pattern: 'swirl', second: '#8a3f86', letters: 'serif', edges: 'soft' }],
]
/** An icon or picture in place of a number, on every face from one to another. */
export interface DieFace {
  from: number; to: number
  icon?: string
  img?: string; orig?: string; crop?: string
  /** show the number as well */
  number?: boolean
}
/** How dice move, each from 0 to 100, where 50 is as they were made to. Never what they roll. */
export interface DicePhysics { force: number; bounce: number; spin: number; weight: number; time: number }
export const USUAL_PHYSICS: DicePhysics = { force: 50, bounce: 50, spin: 50, weight: 50, time: 50 }
/** The lowest and highest each can be. Every die thrown is somewhere in between. */
export type PhysicsRange = Record<keyof DicePhysics, [low: number, high: number]>
export const DEFAULT_PHYSICS: PhysicsRange = { force: [50, 50], bounce: [50, 50], spin: [50, 50], weight: [50, 50], time: [50, 50] }
const PHYSICS_KEYS = Object.keys(USUAL_PHYSICS) as (keyof DicePhysics)[]
/** Saved ones, which were a single number each at first. */
function physicsRange(saved: Partial<Record<keyof DicePhysics, number | number[]>> | undefined): PhysicsRange {
  return Object.fromEntries(PHYSICS_KEYS.map((k) => {
    const v = [saved?.[k] ?? 50].flat(), ok = v.length > 0 && v.every((n) => Number.isFinite(n)), real = ok ? v.map((n) => Math.max(0, Math.min(100, n))) : [50]
    return [k, [Math.min(...real), Math.max(...real)]]
  })) as PhysicsRange
}
/** One die's, for one throw. */
export const pickPhysics = (r: PhysicsRange, random = Math.random): DicePhysics => Object.fromEntries(PHYSICS_KEYS.map((k) => [k, r[k][0] + (r[k][1] - r[k][0]) * random()])) as unknown as DicePhysics
/** A setting from 0 to 100 as a number between two others, with 50 giving the middle one. */
export const between = (v: number, lo: number, mid: number, hi: number) => { const k = Math.max(0, Math.min(100, v)) / 50; return k < 1 ? lo + (mid - lo) * k : mid + (hi - mid) * (k - 1) }
/** The most steps a throw can take, 60 of them to a second at a speed of 1. */
export const LONGEST_STEPS = 1350
export const mostSteps = (time: number) => Math.round(between(time, 45, 170, LONGEST_STEPS))
export const SPEED = { quick: 2.1, normal: 1.35, slow: 0.85 }
export interface DiceLook {
  on: boolean
  speed: 'quick' | 'normal' | 'slow'
  size: 'small' | 'medium' | 'large'
  physics: PhysicsRange
  /** dice stop when they run out of speed, whatever the rolling time says */
  natural: boolean
  all: DiceSkin
  own: Partial<Record<DiceKind, DiceSkin>>
  faces: Partial<Record<DiceKind, DieFace[]>>
  /** a d6 with pips instead of numbers */
  pips: boolean
  /** what goes off around the d20 */
  crit: DiceEffects
  fumble: DiceEffects
  /** show other players' dice when they roll in a campaign */
  others: boolean
}

export const DEFAULT_FACES: DiceLook['faces'] = { 20: [{ from: 20, to: 20, icon: 'dieDragon' }, { from: 1, to: 1, icon: 'dieSkull' }] }
export const DEFAULT_DICE: DiceLook = { on: true, speed: 'normal', size: 'medium', physics: DEFAULT_PHYSICS, natural: false, all: {}, own: {}, faces: DEFAULT_FACES, pips: false, crit: { effects: ['sparks', 'shockwave'] }, fumble: { effects: [] }, others: true }
/** `faces` is kept per kind of die, so changing the d6 doesn't lose the d20's usual icons. */
export const diceLook = (d?: Partial<DiceLook>): DiceLook => ({ ...DEFAULT_DICE, ...d, physics: physicsRange(d?.physics), faces: { ...DEFAULT_FACES, ...d?.faces } })

/** What can come up on a kind of die. A d100 is a die of tens rolled with a d10; the faces are the tens. */
export const facesOf = (kind: DiceKind): number[] => (kind === '100' ? Array.from({ length: 10 }, (_, i) => i * 10) : Array.from({ length: +kind }, (_, i) => i + 1))
export const faceName = (kind: DiceKind, n: number) => (kind === '100' ? String(n).padStart(2, '0') : String(n))
/** What's on a face instead of its number, if anything. The last one added wins. */
export const markOn = (marks: DieFace[] | undefined, n: number) => marks?.findLast((f) => n >= f.from && n <= f.to && (f.icon || f.img))

/** The pictures on a player's dice. */
export const dicePictures = (d: Partial<DiceLook> | undefined, originals = false): string[] =>
  Object.values(d?.faces ?? {}).flatMap((l) => l ?? []).flatMap((f) => [f.img, originals ? f.orig : undefined]).filter((x): x is string => !!x)

/** A die to put on the table: its shape, what's written on it, and which of its numbers (from 1) comes up. */
export interface TableDie {
  sides: 4 | 6 | 8 | 10 | 12 | 20
  /** whose colours it has */
  kind: DiceKind
  labels: string[]
  up: number
  /** the value of each face, for its icons and pictures; without it the die has none */
  values?: number[]
  dropped?: boolean
  special?: Special
}
const SHAPES = [4, 6, 8, 10, 12, 20] as const
const MOST = 40

/** The dice to show for a roll. Dice that don't exist, such as a d3, borrow a real shape with their numbers repeated on it. */
export function tableDice(dice: RolledDie[], special?: Special): TableDie[] {
  const out: TableDie[] = []
  for (const { sides, value, faces, dropped } of dice) {
    if (out.length >= MOST) break
    if (sides === 100 && !faces) {
      const tens = Math.floor(value / 10) % 10, ones = value % 10, values = facesOf('100')
      out.push({ sides: 10, kind: '100', labels: values.map((n) => faceName('100', n)), up: tens + 1, values, dropped })
      out.push({ sides: 10, kind: '100', labels: values.map((n) => String(n / 10)), up: ones + 1, dropped })
      continue
    }
    const real = SHAPES.find((s) => s === sides)
    if (real && !faces) {
      const values = facesOf(String(real) as DiceKind)
      out.push({ sides: real, kind: String(real) as DiceKind, labels: values.map(String), up: value, values, dropped })
      // only the d20 that counts, and only one
      if (special && real === 20 && !dropped && !out.some((d) => d.special)) out.at(-1)!.special = special
      continue
    }
    const list = faces ?? Array.from({ length: Math.min(sides, 1000) }, (_, i) => i + 1)
    if (!list.length) continue
    const shape = SHAPES.find((s) => s >= 6 && s % list.length === 0) ?? SHAPES.find((s) => s >= list.length) ?? 20
    const labels = Array.from({ length: shape }, (_, i) => String(list[i % list.length])), at = labels.indexOf(String(value))
    if (at < 0) labels[0] = String(value)
    out.push({ sides: shape, kind: String(shape) as DiceKind, labels, up: Math.max(0, at) + 1, dropped })
  }
  return out
}
