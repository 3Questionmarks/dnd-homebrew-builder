// Putting two computers' changes to the same character together. `base` is the last copy both agreed on, so what
// each side changed since then is known; only a thing both changed differently is a conflict.

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Equal whatever order an object's keys are in (the database doesn't keep it), with undefined the same as missing. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]))
  if (!isObj(a) || !isObj(b)) return false
  const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined)
  return ka.length === kb.length && ka.every((k) => same(a[k], b[k]))
}

/** Things that only make sense whole: half of one side's and half of the other's would be neither. */
const WHOLE = new Set(['portrait', 'sheetBackground', 'sheetLayout', 'clock', 'restProgress', 'levelWealth', 'calendar', 'startDate', 'concentratingOn', 'partyTime', 'fight', 'restWork', 'hotbarSlots', 'readied'])
/** Plain lists where order doesn't matter: each side's additions and removals can both be kept. */
const SETS = new Set(['conditions', 'activeEffects', 'effectsOff', 'promptsOff', 'twoHanded', 'disabledBooks', 'sourcesOff', 'homebrewOff', 'acceptKinds'])

const idOf = (v: unknown): string | null => {
  if (!isObj(v)) return null
  const id = v.uid ?? v.id ?? v.key ?? v.name
  return typeof id === 'string' && id ? id : null
}
/** Entries by id, or null when they can't be told apart. */
function byId(list: unknown[]): Map<string, unknown> | null {
  const m = new Map<string, unknown>()
  for (const x of list) { const id = idOf(x); if (id === null || m.has(id)) return null; m.set(id, x) }
  return m
}

export type Side = 'here' | 'online'
export interface Merged<T> { value: T; /** what both sides changed differently, as paths such as "hp.current" */ conflicts: string[] }

/** Merge both sides' changes since `base`. Where they conflict, `prefer` decides. */
/** With `maxHp`, damage, healing and coins from both sides add up instead of conflicting (the DM or party and the player at once). */
export function merge<T>(base: T | undefined, here: T, online: T, prefer: Side = 'here', maxHp?: number): Merged<T> {
  const conflicts: string[] = []
  const go = (b: unknown, h: unknown, o: unknown, path: string[]): unknown => {
    if (same(h, o) || same(o, b)) return h
    if (same(h, b)) return o
    const key = path.at(-1) ?? ''
    if (!WHOLE.has(key)) {
      if (isObj(h) && isObj(o)) {
        const out: Obj = {}, bo = isObj(b) ? b : {}
        for (const k of new Set([...Object.keys(h), ...Object.keys(o)])) {
          const v = go(bo[k], h[k], o[k], [...path, k])
          if (v !== undefined) out[k] = v
        }
        return out
      }
      if (Array.isArray(h) && Array.isArray(o)) {
        const bl = Array.isArray(b) ? b : []
        if (SETS.has(key)) {
          const kept = h.filter((x) => o.includes(x) || !bl.includes(x))
          return [...kept, ...o.filter((x) => !h.includes(x) && !bl.includes(x))]
        }
        const bm = byId(bl), hm = byId(h), om = byId(o)
        if (bm && hm && om) {
          const out: unknown[] = []
          for (const id of new Set([...hm.keys(), ...om.keys()])) {
            const v = go(bm.get(id), hm.get(id), om.get(id), [...path, id])
            if (v !== undefined) out.push(v)
          }
          return out
        }
      }
    }
    if (maxHp !== undefined && path.join('.') === 'hp.current') {
      const n = (v: unknown) => (typeof v === 'number' ? v : maxHp) // not set = full
      return Math.max(0, Math.min(maxHp, n(o) + n(h) - n(b)))
    }
    // coins spent on one side and shared out or given on the other
    if (maxHp !== undefined && path.length === 2 && path[0] === 'currency') {
      const n = (v: unknown) => (typeof v === 'number' ? v : 0)
      return Math.max(0, n(o) + n(h) - n(b))
    }
    conflicts.push(path.join('.'))
    return prefer === 'here' ? h : o
  }
  return { value: go(base, here, online, []) as T, conflicts }
}

/** A conflict in words for the player. */
export function conflictName(path: string): string {
  const [a, b] = path.split('.')
  const NAMES: Record<string, string> = {
    name: 'Name', level: 'Level', hp: b === 'temp' || b === 'tempSources' ? 'Temporary Hit Points' : 'Hit Points', baseScores: 'Ability scores', choices: 'Build choices',
    inventory: 'An inventory item', currency: 'Coins', resourcesUsed: 'Limited uses', notes: 'Notes', journal: 'A journal page', quests: 'A quest', downtimes: 'Downtime notes', projects: 'A project', restWork: 'Work during a rest',
    details: 'Character details', settings: 'Settings or rules', portrait: 'Portrait', pictures: 'A picture', clock: 'Time', partyTime: 'Party time', fight: 'Turn-based mode', effectRounds: 'How long effects have left',
    classId: 'Class', subclassId: 'Subclass', speciesId: 'Species', backgroundId: 'Background', exhaustion: 'Exhaustion', hitDiceUsed: 'Hit Dice', deathSaves: 'Death saves',
  }
  return NAMES[a] ?? a.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).trim()
}

interface Entry { time: number; kind: string; text: string; result?: number }
const entryKey = (e: Entry) => `${e.time}|${e.kind}|${e.text}|${e.result ?? ''}`
/** Both histories as one, newest first; entries one side cleared stay cleared. */
export function mergeLogs<E extends Entry>(base: E[], here: E[], online: E[]): E[] {
  const b = new Set(base.map(entryKey)), h = new Set(here.map(entryKey)), o = new Set(online.map(entryKey))
  const seen = new Set<string>()
  return [...here, ...online].filter((e) => {
    const k = entryKey(e)
    if (seen.has(k) || (b.has(k) && !(h.has(k) && o.has(k)))) return false
    seen.add(k); return true
  }).sort((x, y) => y.time - x.time).slice(0, 150)
}
