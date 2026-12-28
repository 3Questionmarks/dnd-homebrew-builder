// What changed a sheet, for its history. The history works out what changed by comparing the sheet with how it last saw
// it (ui/changeLog.tsx), so whatever changes Hit Points, conditions or effects leaves its name here for it to find.
// This is only for this browser: it isn't saved online.
import type { Character, Why } from './types'

const KEPT = 20
export const BY_HAND = 'Entered by hand'
const bare = (id: string) => id.replace(/^condition:/, '')
const on = (c: Character) => [...(c.conditions ?? []).map((x) => `c:${bare(x)}`), ...(c.activeEffects ?? []).map((x) => `e:${x}`)]

/** Hit Points gained (or lost, below 0). Not set means full, so without the maximum it can only be told which way it went. */
function gained(was: Character, now: Character, max?: number): { dir: number; n?: number } {
  const a = was.hp.current ?? max, b = now.hp.current ?? max
  if (a !== undefined && b !== undefined) return { dir: Math.sign(b - a), n: b - a }
  return { dir: was.hp.current === now.hp.current ? 0 : now.hp.current === null ? 1 : -1 }
}

const bareIds = (l?: string[]) => (l ?? []).map((x) => x.replace(/^condition:/, ''))
/** Coming round from 0 Hit Points leaves you Prone, as being Unconscious did: you have to get up. Unless whatever did it changed the conditions itself (one that gets you to your feet). */
function stillProne(was: Character, now: Character): Character {
  if (was.hp.current !== 0 || now.hp.current === 0) return now
  const a = bareIds(was.conditions), b = bareIds(now.conditions)
  if (b.includes('prone') || a.length !== b.length || a.some((x, i) => x !== b[i])) return now
  return { ...now, conditions: [...(now.conditions ?? []), 'prone'] }
}

/** `now`, noting what made it differ from `was`. What something inside it has already explained isn't said again. */
export function because(was: Character, now: Character, what: string, { by, more, max }: { /** who did it, when it wasn't the character */ by?: string; more?: string[]; /** the Hit Point maximum */ max?: number } = {}): Character {
  if (now === was) return now
  now = stillProne(was, now)
  const inside = (now.why ?? []).filter((w) => w.id > (was.why?.at(-1)?.id ?? 0)), said = new Set(inside.flatMap((w) => w.did))
  const did: string[] = [], hp = gained(was, now, max), temp = now.hp.temp - was.hp.temp
  const rest = hp.n === undefined ? undefined : hp.n - inside.reduce((n, w) => n + (w.hp ?? 0), 0)
  // several things at once: this one only did what the others didn't
  if (hp.dir > 0 && (rest === undefined || rest > 0)) did.push('heal')
  if ((hp.dir < 0 && (rest === undefined || rest < 0)) || (hp.dir <= 0 && temp < 0 && !said.has('damage'))) did.push('damage')
  if (temp && !said.has('temp')) did.push('temp')
  if ((now.deathSaves?.fail ?? 0) > (was.deathSaves?.fail ?? 0) || (now.deathSaves?.success ?? 0) > (was.deathSaves?.success ?? 0)) did.push('death')
  const a = on(was), b = on(now)
  did.push(...b.filter((x) => !a.includes(x)).map((x) => `+${x}`), ...a.filter((x) => !b.includes(x)).map((x) => `-${x}`))
  const left = did.filter((x) => x === 'heal' || x === 'damage' || !said.has(x))
  if (!left.length || !what) return now
  const why: Why = { id: (now.why?.at(-1)?.id ?? 0) + 1, what, did: left, ...(by ? { by } : {}), ...(more?.length ? { more } : {}), ...(rest && (left.includes('heal') || left.includes('damage')) ? { hp: rest } : {}) }
  return { ...now, why: [...(now.why ?? []), why].slice(-KEPT) }
}

const from = (w: Why) => `${w.what}${w.by ? `, from ${w.by.replace(/^The DM$/, 'the DM')}` : ''}`

/** Why something changed, in lines: `did` is what, as in `Why`. `by` is whoever did it, when it was one other person. */
export function reasons(whys: Why[], did: string): { why?: string[]; by?: string } {
  const list: { w: Why; n: number }[] = []
  for (const w of whys) {
    if (!w.did.includes(did)) continue
    const same = list.find((x) => from(x.w) === from(w) && !w.more && !x.w.more)
    if (same) same.n += w.hp ?? 0; else list.push({ w, n: w.hp ?? 0 })
  }
  if (!list.length) return {}
  const hp = (did === 'heal' || did === 'damage') && list.length > 1, by = new Set(list.map((x) => x.w.by))
  return { why: list.flatMap(({ w, n }) => [`${from(w)}${hp && n ? `: ${n > 0 ? '+' : '−'}${Math.abs(n)}` : ''}`, ...(w.more ?? [])]), ...(by.size === 1 && list[0].w.by ? { by: list[0].w.by } : {}) }
}
