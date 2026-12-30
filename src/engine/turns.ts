import { because } from './why'
import { advanceClock, clockAt, nowOf } from './clock'
import { dayOf } from './calendar'
import { heal } from './casts'
import { compute } from './compute'
import { effectDef } from './effects'
import { isDead } from './restore'
import { settingsOf } from './settings'
import { gainTemp, tempModeOf } from './temphp'
import { tempAt } from './tempGiven'
import { noteEnded, tickEffectRounds, tickTimed } from './timed'
import type { Character, Registry } from './types'

// What a turn does to a sheet. In a fight with the others (online/fights.ts) the database says whose turn it is, and
// the sheet follows: when its turn has started, everything used comes back and the rounds since its last one count
// down. Party time moves 6 seconds as the round does, and leaves those rounds for the turn to count (`ahead` below 0).

/** Effects that last until the start of your next turn end. */
function endTurnly(c: Character, reg: Registry): Character {
  const ends = (c.activeEffects ?? []).filter((e) => effectDef(reg, e)?.untilTurn)
  if (!ends.length) return c
  noteEnded(ends, 'ended at the start of your turn')
  return { ...c, activeEffects: c.activeEffects!.filter((e) => !ends.includes(e)) }
}
/** What your effects do for you as your turn starts. */
function upkeep(c0: Character, reg: Registry): Character {
  const does = (c0.activeEffects ?? []).flatMap((id) => { const d = effectDef(reg, id); return (d?.effects ?? []).flatMap((e) => (e.eachTurn ? [{ name: d!.cast?.name ?? d!.name, ...e.eachTurn }] : [])) })
  if (!does.length || isDead(c0, reg)) return c0
  const comp = compute(c0, reg), mode = tempModeOf(settingsOf(c0, reg).options)
  return does.reduce((c, d) => {
    const hp = d.heal === undefined || (d.atZero && c.hp.current !== 0) ? 0 : comp.evalF(String(d.heal)), temp = d.temp === undefined ? 0 : comp.evalF(String(d.temp)), up = hp > 0 ? heal(c, hp, comp.stat('hp'), reg) : c
    return because(c, temp > 0 ? { ...up, hp: gainTemp(up.hp, mode, temp, d.name) } : up, d.name, { max: comp.stat('hp') })
  }, c0)
}
/** So many rounds count down on everything that lasts for a while. */
const countRounds = (c: Character, n: number): Character => (n > 0 ? tickEffectRounds(tickTimed(c, { rounds: n }).char, n) : c)

/** Start a new turn: everything is available again, effects that last a turn end, and durations count down. */
export function newTurn(c: Character, reg: Registry): Character {
  const ticked = endTurnly(countRounds(c, 1), reg)
  // party time is everyone's, so one player's turn doesn't move it. What the turn counted down isn't counted again when it does move.
  const next = !reg.campaign?.time ? advanceClock(ticked, 6, settingsOf(c, reg).options, reg)
    : c.partyTime ? { ...ticked, partyTime: { ...c.partyTime, ahead: (c.partyTime.ahead ?? 0) + 6 } } : ticked
  return tempAt(upkeep({ ...next, turnUsed: {} }, reg), reg, 'turn')
}

/** Where a character stands in the fight it's in, from the database. */
export interface FightTurn { id: string; round: number; /** its turn this round has started */ started: boolean }

const withAhead = (c: Character, ahead: number): Character => {
  const { ahead: _was, ...p } = c.partyTime!
  void _was
  return { ...c, partyTime: ahead ? { ...p, ahead } : p }
}
/** Rounds that went by on party's clock and still have to be counted here. */
const owed = (c: Character) => Math.max(0, Math.round(-(c.partyTime?.ahead ?? 0) / 6))
/** Count them now, for someone who isn't in a fight any more. */
export function settleRounds(c: Character, reg: Registry): Character {
  const n = owed(c)
  return n ? withAhead(endTurnly(countRounds(c, n), reg), 0) : c
}

function startTurn(c: Character, f: FightTurn, reg: Registry): Character {
  const fight = c.fight!, follows = !!reg.campaign?.time && !!c.partyTime, n = follows ? owed(c) : Math.max(0, f.round - fight.counted)
  let next = endTurnly(countRounds(c, n), reg)
  if (n) next = follows ? withAhead(next, 0) : advanceClock(next, n * 6, settingsOf(c, reg).options, reg)
  const still = next.activeEffects ?? []
  return {
    ...tempAt(upkeep(next, reg), reg, 'turn'), turnUsed: {},
    fight: { id: f.id, round: f.round, counted: Math.max(f.round, fight.counted), before: {
      round: fight.round, counted: fight.counted, rounds: n, used: c.turnUsed ?? {},
      ended: (c.activeEffects ?? []).filter((e) => !still.includes(e)).map((id) => ({ id, ...(c.effectRounds?.[id] !== undefined ? { left: c.effectRounds[id] } : {}) })),
      ...(next.statAdjust !== c.statAdjust ? { statAdjust: c.statAdjust } : {}), ...(next.abilityAdjust !== c.abilityAdjust ? { abilityAdjust: c.abilityAdjust } : {}),
    } },
  }
}

/** The turn hadn't started after all: what its start did is put back. What was used or changed since stays. */
function unstartTurn(c: Character, f: FightTurn, reg: Registry): Character {
  const { before: b, ...fight } = c.fight!, round = f.started ? f.round : f.round - 1
  if (!b) return { ...c, fight: { ...fight, round } }
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y), was = tickTimed({ ...c, statAdjust: b.statAdjust, abilityAdjust: b.abilityAdjust }, { rounds: b.rounds }).char
  const back = b.ended.filter((e) => !(c.activeEffects ?? []).includes(e.id)), rounds = { ...c.effectRounds }
  for (const id of c.activeEffects ?? []) if (rounds[id] >= 0) rounds[id] += b.rounds
  for (const e of back) if (e.left !== undefined) rounds[e.id] = e.left
  let next: Character = {
    ...c, activeEffects: [...(c.activeEffects ?? []), ...back.map((e) => e.id)], effectRounds: rounds,
    turnUsed: { ...b.used, ...Object.fromEntries(Object.entries(c.turnUsed ?? {}).filter(([, n]) => n)) }, fight: { id: f.id, round, counted: b.counted },
    ...(b.statAdjust && same(was.statAdjust, c.statAdjust) ? { statAdjust: b.statAdjust } : {}), ...(b.abilityAdjust && same(was.abilityAdjust, c.abilityAdjust) ? { abilityAdjust: b.abilityAdjust } : {}),
  }
  if (b.rounds) {
    if (reg.campaign?.time && c.partyTime) next = withAhead(next, (c.partyTime.ahead ?? 0) - b.rounds * 6)
    else next = { ...next, clock: clockAt(nowOf(c) - b.rounds * 6, dayOf(c)) }
  }
  return next
}

/** Bring a sheet to where its fight is, or out of it when it's over (null). It comes to the same however often it runs. */
export function followFight(c: Character, f: FightTurn | null, reg: Registry): Character {
  if (!f) {
    if (!c.fight) return settleRounds(c, reg)
    const { fight: _f, turnBased: _t, ...rest } = c
    void _f; void _t
    return settleRounds({ ...rest, turnUsed: {} }, reg)
  }
  if (c.fight?.id !== f.id) return { ...settleRounds(c, reg), turnBased: true, turnUsed: {}, fight: { id: f.id, round: f.started ? f.round : f.round - 1, counted: f.round } }
  let next = c.turnBased ? c : { ...c, turnBased: true }
  if (next.fight!.round > (f.started ? f.round : f.round - 1)) next = unstartTurn(next, f, reg)
  return f.started && next.fight!.round < f.round ? startTurn(next, f, reg) : next
}

/** Whether something on the sheet was used between these two: once it has, the turn before can't be undone. */
export function usedBetween(a: Character, b: Character): boolean {
  const more = (x: Record<string, number> | undefined, y: Record<string, number> | undefined) => x !== y && Object.entries(y ?? {}).some(([k, n]) => n > (x?.[k] ?? 0))
  return more(a.turnUsed, b.turnUsed) || more(a.resourcesUsed, b.resourcesUsed) || (b.hitDiceUsed ?? 0) > (a.hitDiceUsed ?? 0)
    || (a.inventory !== b.inventory && a.inventory.some((e) => { const n = b.inventory.find((x) => x.uid === e.uid); return !n || n.qty < e.qty || (n.chargesUsed ?? 0) > (e.chargesUsed ?? 0) || Object.entries(n.spent ?? {}).some(([k, s]) => s.n > (e.spent?.[k]?.n ?? 0)) }))
}
