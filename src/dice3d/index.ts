import { useSyncExternalStore } from 'react'
import type { RolledDie } from '../engine/dice'
import { diceLook, tableDice, type DiceLook, type TableDie } from '../engine/diceLook'
import type { Stage } from './stage'

// Rolling dice across the screen. The drawing (stage.ts) is big, so it's only fetched for those who have it on. Whatever
// goes wrong with it, the roll itself has already been made and shows without it.

let look: DiceLook = diceLook(), theme: Record<string, string> = {}
export function setDice(l: DiceLook, t: Record<string, string>) { look = l; theme = t }

let stage: Promise<Stage> | null = null
const load = () => (stage ??= import('./stage').then(({ Stage }) => new Stage()))
/** Fetch what's needed before the first roll. */
export function warmDice() { if (look.on) void load().then((s) => s.warm(look, theme)).catch(() => {}) }

// while dice are rolling, their result isn't given away (html.dice-rolling in index.css)
let rolling = false
const subs = new Set<() => void>()
function setRolling(v: boolean) {
  if (v === rolling) return
  rolling = v
  document.documentElement.classList.toggle('dice-rolling', v)
  subs.forEach((f) => f())
}
export const useDiceRolling = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => rolling)

/** How long to wait for the drawing to be ready, and for dice to stop, before showing the result anyway. */
const WAIT = 1500, LONGEST = 6000
let waiting: TableDie[] = [], turn = 0
/** Roll these dice on screen. Rolls made together, such as an attack and its damage, are thrown together. */
export function rollDice(dice: RolledDie[] | undefined) {
  if (!look.on || !dice?.length || document.hidden) return
  if (!waiting.length) setTimeout(() => void go())
  waiting.push(...tableDice(dice))
  setRolling(true)
}
async function go() {
  const dice = waiting.slice(0, 40), mine = ++turn, settled = () => { if (mine === turn) setRolling(false) }
  waiting = []
  setTimeout(settled, LONGEST)
  try {
    const s = await Promise.race([load(), new Promise<null>((r) => setTimeout(() => r(null), WAIT))])
    if (!s || s.broken) return settled()
    if (mine === turn) await s.throw(dice, look, theme, matchMedia('(prefers-reduced-motion: reduce)').matches, settled)
  } catch { settled() }
}

// a click or key press while they roll skips to the result, and once they've stopped puts them away
if (typeof window !== 'undefined') {
  const skip = () => { void stage?.then((s) => (rolling ? s.finish() : s.clear())).catch(() => {}) }
  window.addEventListener('pointerdown', skip, { capture: true })
  window.addEventListener('keydown', (e) => { if (!e.repeat && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) skip() }, { capture: true })
}
