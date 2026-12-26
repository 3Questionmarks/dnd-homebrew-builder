import type { RolledDie } from './dice'
import { DICE_KINDS, diceLook, EFFECTS, FINISHES, tableDice, type DiceEffect, type DiceEffects, type DiceKind, type DiceLook, type DiceSkin, type DieFace, type Special } from './diceLook'

// A roll's dice as they're sent to other players, with as much of their look as it takes to show them. Pictures aren't
// sent, so faces with one show their number. What arrives was made by someone else's browser, so nothing in it is trusted.

export interface SharedDice { dice: [sides: number, value: number, dropped: 0 | 1, faces?: number[]][]; look: Partial<DiceLook>; special?: Special }
const MOST = 40

export function packDice(dice: RolledDie[], look: DiceLook, special: Special | undefined, colours: (kind: DiceKind) => DiceSkin): SharedDice {
  const some = dice.slice(0, MOST), kinds = [...new Set(tableDice(some).map((d) => d.kind))]
  const only = <T,>(f: (k: DiceKind) => T) => Object.fromEntries(kinds.map((k) => [k, f(k)]))
  return {
    dice: some.map((d) => (d.faces ? [d.sides, d.value, d.dropped ? 1 : 0, d.faces.slice(0, 20)] : [d.sides, d.value, d.dropped ? 1 : 0])),
    look: {
      own: only(colours), pips: look.pips,
      faces: only((k) => (look.faces[k] ?? []).filter((f) => f.icon && !f.img).map(({ from, to, icon, number }) => ({ from, to, icon, ...(number && { number }) }))),
      // only the colours of the effects that are on
      ...(special && { [special]: { ...look[special], colours: Object.fromEntries(Object.entries(look[special].colours ?? {}).filter(([e]) => look[special].effects.includes(e as DiceEffect))) } }),
    },
    ...(special && { special }),
  }
}

type Any = Record<string, unknown>
const obj = (v: unknown): Any => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Any) : {})
const list = (v: unknown, most: number): unknown[] => (Array.isArray(v) ? v.slice(0, most) : [])
const whole = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : undefined)
const colour = (v: unknown) => (typeof v === 'string' && /^#[\da-f]{6}$/i.test(v) ? v : undefined)
const oneOf = <T extends string>(v: unknown, from: readonly T[]) => from.find((x) => x === v)
const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

const skin = (v: unknown): DiceSkin => {
  const s = obj(v)
  return clean({ body: colour(s.body), ink: colour(s.ink), edge: colour(s.edge), second: colour(s.second), finish: oneOf(s.finish, FINISHES), pattern: oneOf(s.pattern, ['plain', 'marble', 'swirl', 'speckle']), letters: oneOf(s.letters, ['plain', 'serif']), edges: oneOf(s.edges, ['sharp', 'rounded', 'soft']) })
}
const effects = (v: unknown): DiceEffects => {
  const e = obj(v), sent = obj(e.colours), colours = clean(Object.fromEntries(EFFECTS.map((x) => [x, colour(sent[x])])))
  const real = (x: unknown) => [...new Set(list(x, 50))].flatMap((y) => EFFECTS.find((z) => z === y) ?? [])
  return { effects: real(e.effects), ...(Array.isArray(e.over) && { over: real(e.over) }), ...(Object.keys(colours).length && { colours }), ...clean({ colour: colour(e.colour) }) }
}

const some = <T,>(from: Any, f: (v: unknown) => T) => Object.fromEntries(DICE_KINDS.flatMap((k) => (from[k] ? [[k, f(from[k])]] : [])))
/** A look someone else made, with anything that isn't a known setting left out. `pictures`: faces can have one, by its id. */
export function readLook(v: unknown, pictures = false): DiceLook {
  const l = obj(v)
  const marks = (v: unknown): DieFace[] => list(v, 20).flatMap((x) => {
    const m = obj(x), from = whole(m.from, 0, 100), to = whole(m.to, 0, 100), img = pictures && typeof m.img === 'string' && m.img ? m.img.slice(0, 80) : undefined
    if (from === undefined || to === undefined || (!img && typeof m.icon !== 'string')) return []
    return [{ from, to, ...(img ? { img } : { icon: (m.icon as string).slice(0, 30) }), ...(m.number === true && { number: true }) }]
  })
  return diceLook({ all: skin(l.all), own: some(obj(l.own), skin), faces: { 20: [], ...some(obj(l.faces), marks) }, pips: l.pips === true, ...(l.crit !== undefined && { crit: effects(l.crit) }), ...(l.fumble !== undefined && { fumble: effects(l.fumble) }) })
}

/** What arrived with someone's roll, or what its text says was rolled when no dice came with it. Null when there's nothing to show. */
export function readDice(data: { detail?: string; dice?: unknown; natural?: number } | null | undefined): { dice: RolledDie[]; look: DiceLook; special?: Special } | null {
  const sent = obj(data?.dice)
  const dice = list(sent.dice, MOST).flatMap((x): RolledDie[] => {
    const [s, v, dropped, f] = list(x, 4), sides = whole(s, 1, 1000), value = whole(v, 0, 100000), faces = Array.isArray(f) ? list(f, 20).filter((n): n is number => whole(n, 0, 100000) !== undefined) : undefined
    if (!sides || value === undefined || (faces ? !faces.includes(value) : value < 1 || value > sides)) return []
    return [{ sides, value, ...(dropped === 1 && { dropped: true }), ...(faces && { faces }) }]
  })
  if (dice.length) {
    const special = oneOf(sent.special, ['crit', 'fumble'] as const), look = readLook(sent.look)
    return { dice, special, look }
  }
  // the line after the formula has the dice as rolled, e.g. 2d6[3, 5]
  const out: RolledDie[] = []
  for (const m of (data?.detail ?? '').split('\n').slice(1).join('\n').matchAll(/\d*d(\d+)(?:k[hl]\d+)?\[([\d, ]+)(?: → ([\d, ]+))?\]/gi)) {
    const nums = (t: string) => t.split(',').map((x) => parseInt(x, 10)).filter((n) => n > 0), sides = whole(+m[1], 1, 1000)
    if (!sides) continue
    // a pair with one kept, in the older way of writing it
    const kept = m[3] ? nums(m[3]) : null
    for (const value of nums(m[2])) if (value <= sides && out.length < MOST) { const i = kept?.indexOf(value) ?? 0; out.push({ sides, value, ...(i < 0 && { dropped: true }) }); if (kept && i >= 0) kept.splice(i, 1) }
  }
  return out.length ? { dice: out, look: diceLook() } : null
}
