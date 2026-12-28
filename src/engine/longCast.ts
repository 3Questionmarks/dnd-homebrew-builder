import { because } from './why'
import { slotLeft, takeAction, tookIt } from './actions'
import { setList, queueOf } from './attunement'
import { dropHeld } from './casts'
import { passTime } from './clock'
import type { Computed } from './compute'
import { effectOn } from './powers'
import { kindOf, roundsIn } from './spells'
import { endNotices } from './timed'
import type { Character, LongCast, Registry, SpellDef } from './types'

// A spell that takes longer than an Action to cast (2024 rules). In a fight it takes your action each turn while you hold
// Concentration, and if that breaks it fails, with nothing spent. Outside one the time just goes by: on your own clock at
// once, or in a campaign with party time as a time request (busy.ts). It's cast, and paid for, when the time is done.

export const ROUND = 6
/** How many rounds casting it takes, when it's more than one turn's action: a Ritual adds 10 minutes. */
export const castRounds = (d: Pick<SpellDef, 'time'>, ritual: boolean) => { const n = (kindOf(d) ? 0 : roundsIn(d.time) ?? 0) + (ritual ? 100 : 0); return n > 1 ? n : 0 }

export const longCastOf = (c: Character): LongCast | undefined => c.settings?.longCast
const put = (c: Character, l: LongCast | undefined): Character => ({ ...c, settings: { ...c.settings, longCast: l } })
const nameOf = (l: Pick<LongCast, 'name'>) => `Casting ${l.name}`
export const isReady = (l: LongCast) => l.done >= l.rounds

/** Ask the party for the time it still takes. */
const ask = (c: Character, l: LongCast): Character => setList(c, [...queueOf(c).filter((a) => a.uid !== l.id), { uid: l.id, name: nameOf(l), done: 0, need: (l.rounds - l.done) * ROUND, task: { kind: 'cast' } }])

/** Start casting it: with Concentration, and in a fight your Action. With party time, the time is asked for. */
export function startLong(c0: Character, comp: Computed, reg: Registry, l: Omit<LongCast, 'done' | 'id'>): Character {
  const fight = !!c0.turnBased, id = `long-${crypto.randomUUID()}`, cast: LongCast = { ...l, id, done: fight ? 1 : 0 }
  let c = put({ ...effectOn(dropHeld(c0), 'concentrating', -1), concentratingOn: { id, name: nameOf(l) } }, cast)
  if (fight) c = takeAction(c, comp, 'action', nameOf(l))
  else if (reg.campaign?.time) c = ask(c, cast)
  return because(c0, c, nameOf(l))
}

/** What stops another turn of it: in a fight, one Action a turn. */
export const keepStop = (c: Character, comp: Computed) => (!c.turnBased ? '' : tookIt(c, nameOf(longCastOf(c)!)) ? 'Already cast this turn' : slotLeft(c, comp, 'action') ? '' : 'No Actions left this turn')
export function keepCasting(c: Character, comp: Computed): Character {
  const l = longCastOf(c)
  return !l || keepStop(c, comp) ? c : put(takeAction(c, comp, 'action', nameOf(l)), { ...l, done: l.done + 1 })
}

/** Out of a fight, the rest of the time: at once on your own clock, or asked of the party. */
export function finishOut(c: Character, reg: Registry): Character {
  const l = longCastOf(c)
  if (!l || isReady(l) || c.turnBased) return c
  if (reg.campaign?.time) return ask(c, l)
  return put(passTime(c, (l.rounds - l.done) * ROUND, reg), { ...l, done: l.rounds })
}
/** The party's time for it has gone by. */

export const asked = (c: Character) => { const l = longCastOf(c); return !!l && queueOf(c).some((a) => a.uid === l.id) }

/** Stop casting it, with its Concentration. */
export function dropLong(c: Character): Character {
  const l = longCastOf(c)
  if (!l) return c
  const held = c.concentratingOn?.id === l.id, next = put(setList(c, queueOf(c).filter((a) => a.uid !== l.id)), undefined)
  return held ? { ...next, activeEffects: (next.activeEffects ?? []).filter((x) => x !== 'concentrating'), concentratingOn: undefined } : next
}
/** Concentration broke before it was done: it fails, and nothing is spent. */
export function tidyLong(c: Character): Character {
  const l = longCastOf(c)
  if (!l || isReady(l) || c.concentratingOn?.id === l.id) return c
  endNotices.say.add(`${l.name} fails: Concentration ended`)
  return put(setList(c, queueOf(c).filter((a) => a.uid !== l.id)), undefined)
}
