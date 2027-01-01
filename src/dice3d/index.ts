import { useState, useSyncExternalStore } from 'react'
import type { RollResult } from '../engine/dice'
import { DICE_KINDS, diceLook, LONGEST_STEPS, mostSteps, SPEED, tableDice, type DiceLook, type Special, type TableDie } from '../engine/diceLook'
import { packDice, readDice, type SharedDice } from '../engine/diceShare'
import { plainRoll, warmKnocks } from '../sound/dice'
import { skinOf } from './skin'
import type { Stage } from './stage'

// Rolling dice across the screen. The drawing (stage.ts) is big, so it's only fetched for those who have it on. Whatever
// goes wrong with it, the roll itself has already been made and shows without it.

let look: DiceLook = diceLook(), theme: Record<string, string> = {}, critFrom = 20
/** `crit`: the lowest a d20 can show for a critical hit. */
export function setDice(l: DiceLook, t: Record<string, string>, crit = 20) { look = l; theme = t; critFrom = crit }

type Rolled = Pick<RollResult, 'dice' | 'natural'>
const specialOf = (r: Rolled): Special | undefined => (r.natural === undefined ? undefined : r.natural >= critFrom ? 'crit' : r.natural === 1 ? 'fumble' : undefined)
/** A roll's dice to send along with it, looking as they do here. */
export const shareDice = (r: Rolled): SharedDice | undefined => (r.dice?.length ? packDice(r.dice, look, specialOf(r), (kind) => skinOf(look, kind, theme)) : undefined)

let stage: Promise<Stage> | null = null
const load = () => (stage ??= import('./stage').then(({ Stage }) => new Stage()))
/** Fetch what's needed before the first roll. */
export function warmDice() {
  if (!look.on) return
  void load().then((s) => s.warm(look, theme)).catch(() => {})
  warmKnocks(DICE_KINDS.map((k) => skinOf(look, k, theme).finish))
}

// while dice are rolling, their result isn't given away (html.dice-rolling in index.css)
let rolling = false
const subs = new Set<() => void>()
function setRolling(v: boolean) {
  if (v === rolling) return
  rolling = v
  document.documentElement.classList.toggle('dice-rolling', v)
  subs.forEach((f) => f())
}
/** Do it once the dice on screen have stopped, or now if none are rolling: what a roll leads to shouldn't give it away. */
export function afterDice(f: () => void) {
  if (!rolling) return f()
  const wait = () => { if (!rolling) { subs.delete(wait); f() } }
  subs.add(wait)
}
export const useDiceRolling = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => rolling)
/** What a roll shows, as it was before the dice on screen began to roll: the old numbers stay until they stop. `shown` is undefined while there were none (the first roll), `waiting` while the newest isn't shown. */
export function useSettled<T>(v: T): { shown: T | undefined; waiting: boolean } {
  const now = useDiceRolling(), [was, setWas] = useState<{ v: T } | undefined>(() => (now ? undefined : { v }))
  if (!now && was?.v !== v) setWas({ v })
  return now ? { shown: was?.v, waiting: was?.v !== v } : { shown: v, waiting: false }
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** How long to wait for the drawing to be ready, and for dice to stop, before showing the result anyway. */
const WAIT = 1500, longest = () => 3000 + ((look.natural ? LONGEST_STEPS : mostSteps(look.physics.time[1])) / 60 / SPEED[look.speed]) * 1000
let waiting: TableDie[] = [], turn = 0
/** Roll these dice on screen. Rolls made together, such as an attack and its damage, are thrown together. */
export function rollDice(r: Rolled) {
  if (!r.dice?.length || document.hidden) return
  if (!look.on) { plainRoll(); return }
  if (!waiting.length) setTimeout(() => void go())
  waiting.push(...tableDice(r.dice, specialOf(r)))
  setRolling(true)
}
async function go() {
  const dice = waiting.slice(0, 40), mine = ++turn, settled = () => { if (mine === turn) setRolling(false) }
  waiting = []
  setTimeout(settled, longest())
  try {
    const s = await Promise.race([load(), new Promise<null>((r) => setTimeout(() => r(null), WAIT))])
    if (!s || s.broken) { plainRoll(); return settled() }
    if (mine === turn) await s.throw(dice, { look, theme, still: calm(), settled })
  } catch { settled() }
}

// ---------- other players' dice ----------

/** Rolls to show one after another, on a table of their own so that they never take the place of this player's. */
let queue: { who: string; dice: TableDie[]; look: DiceLook }[] = [], showing = false, theirs: Promise<Stage> | null = null
const MOST_WAITING = 3
/** Show someone else's rolls, made together. False if they aren't going to be shown. */
export function rollOthers(who: string, rolls: { detail?: string; dice?: unknown; natural?: number }[]): boolean {
  if (!look.on || !look.others || document.hidden) return false
  const read = rolls.flatMap((r) => readDice(r) ?? []), dice = read.flatMap((r) => tableDice(r.dice, r.special)).slice(0, 40)
  if (!dice.length) return false
  const all = Object.assign({}, ...read.map((r) => r.look)) as DiceLook
  queue = [...queue, { who, dice, look: { ...all, own: Object.assign({}, ...read.map((r) => r.look.own)), faces: Object.assign({}, ...read.map((r) => r.look.faces)), crit: (read.find((r) => r.special === 'crit') ?? read[0]).look.crit, fumble: (read.find((r) => r.special === 'fumble') ?? read[0]).look.fumble } }].slice(-MOST_WAITING)
  document.documentElement.classList.add('dice-rolling-others')
  if (!showing) void next()
  return true
}
async function next() {
  const roll = queue.shift()
  showing = !!roll
  if (!roll) { document.documentElement.classList.remove('dice-rolling-others'); return }
  try {
    const s = await (theirs ??= import('./stage').then(({ Stage }) => new Stage()))
    await new Promise<void>((done) => {
      if (s.broken) { done(); return }
      setTimeout(done, longest())
      s.throw(roll.dice, { look: { ...roll.look, speed: look.speed, size: look.size, physics: look.physics, natural: look.natural }, theme, still: calm(), who: roll.who, settled: done }).catch(() => done())
    })
  } catch { queue = [] }
  document.documentElement.classList.toggle('dice-rolling-others', queue.length > 0)
  setTimeout(() => void next(), queue.length ? 1200 : 0)
}

// a click or key press while they roll skips to the result, and once they've stopped puts them away
if (typeof window !== 'undefined') {
  const skip = () => { void stage?.then((s) => (rolling ? s.finish() : s.clear())).catch(() => {}) }
  window.addEventListener('pointerdown', skip, { capture: true })
  window.addEventListener('keydown', (e) => { if (!e.repeat && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) skip() }, { capture: true })
}
