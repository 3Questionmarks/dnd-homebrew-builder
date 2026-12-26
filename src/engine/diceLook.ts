import type { RolledDie } from './dice'

// How a player's dice look when they roll across the screen. Only a look: results are decided before any die is shown.

export const DICE_KINDS = ['4', '6', '8', '10', '12', '20', '100'] as const
export type DiceKind = (typeof DICE_KINDS)[number]
export type DiceFinish = 'matte' | 'glossy' | 'metal'

/** Colours left out follow the theme (or, on one kind of die, the look of all of them). */
export interface DiceSkin { body?: string; ink?: string; edge?: string; finish?: DiceFinish }
/** An icon or picture in place of a number, on every face from one to another. */
export interface DieFace {
  from: number; to: number
  icon?: string
  img?: string; orig?: string; crop?: string
  /** show the number as well */
  number?: boolean
}
export interface DiceLook {
  on: boolean
  speed: 'quick' | 'normal' | 'slow'
  size: 'small' | 'medium' | 'large'
  all: DiceSkin
  own: Partial<Record<DiceKind, DiceSkin>>
  faces: Partial<Record<DiceKind, DieFace[]>>
  /** a d6 with pips instead of numbers */
  pips: boolean
}

export const DEFAULT_FACES: DiceLook['faces'] = { 20: [{ from: 20, to: 20, icon: 'dieDragon' }, { from: 1, to: 1, icon: 'dieSkull' }] }
export const DEFAULT_DICE: DiceLook = { on: true, speed: 'normal', size: 'medium', all: {}, own: {}, faces: DEFAULT_FACES, pips: false }
/** `faces` is kept per kind of die, so changing the d6 doesn't lose the d20's usual icons. */
export const diceLook = (d?: Partial<DiceLook>): DiceLook => ({ ...DEFAULT_DICE, ...d, faces: { ...DEFAULT_FACES, ...d?.faces } })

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
}
const SHAPES = [4, 6, 8, 10, 12, 20] as const
const MOST = 40

/** The dice to show for a roll. Dice that don't exist, such as a d3, borrow a real shape with their numbers repeated on it. */
export function tableDice(dice: RolledDie[]): TableDie[] {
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
