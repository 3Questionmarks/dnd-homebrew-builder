import type { DiceEffect, DiceFinish } from '../engine/diceLook'
import type { Hit } from '../dice3d/tumble'
import { audible, fetchEarly, play, type DiceMaterial, type Note, type Playing, soundPrefs } from './index'

// The dice as they're heard: a knock for every time one hits the table or another die, by what it's made of.

export const MATERIAL: Record<DiceFinish, DiceMaterial> = { matte: 'resin', glossy: 'resin', pearl: 'resin', glitter: 'resin', wood: 'wood', metal: 'metal', hammered: 'metal', stone: 'stone', gem: 'glass', glass: 'glass' }

/** Each file has four different knocks, this far apart. */
const EVERY = 0.3, KNOCKS = 4
/** How hard a hit has to be to hear it, and one as loud as they get. */
const SOFTEST = 1.5, HARDEST = 20, MOST = 28, /** in this many seconds, so a long roll has more */ IN = 3
/** Someone else's dice are quieter than your own. */
const THEIRS = 0.35

const knock = (at: number, gain: number): Note => ({ at, gain, rate: 0.94 + Math.random() * 0.12, from: Math.floor(Math.random() * KNOCKS) * EVERY, long: EVERY - 0.02 })

/** When and how loud each knock is, from the hits of a throw. Only the loudest are kept when there are many. */
export function knocks(hits: Hit[], secondsPerStep: number, dice: number, theirs = false): { die: number; at: number; gain: number }[] {
  const scale = (theirs ? THEIRS : 1) / Math.max(1, dice) ** 0.3
  const most = (theirs ? MOST / 2 : MOST) * Math.max(1, ((hits.at(-1)?.step ?? 0) * secondsPerStep) / IN)
  return hits.filter((h) => h.force >= SOFTEST).toSorted((a, b) => b.force - a.force).slice(0, most)
    .map((h) => ({ die: h.die, at: h.step * secondsPerStep, gain: scale * Math.min(1, h.force / HARDEST) ** 0.8 })).toSorted((a, b) => a.at - b.at)
}

export interface ThrowSound extends Playing { /** they've been hurried to where they land */ land: () => void }
export function throwSound(finishes: DiceFinish[], hits: Hit[], secondsPerStep: number, theirs: boolean): ThrowSound {
  const heard = () => audible('dice') && (!theirs || audible('others')), going: Playing[] = []
  if (heard()) {
    const by = new Map<DiceMaterial, Note[]>()
    for (const k of knocks(hits, secondsPerStep, finishes.length, theirs)) { const m = MATERIAL[finishes[k.die]]; by.set(m, [...(by.get(m) ?? []), knock(k.at, k.gain)]) }
    for (const [m, notes] of by) going.push(play(`dice-${m}`, notes))
  }
  const stop = (fade?: number) => { going.forEach((p) => p.stop(fade)); going.length = 0 }
  return { stop, land: () => {
    stop()
    if (heard()) for (const m of new Set(finishes.map((f) => MATERIAL[f]))) play(`dice-${m}`, [knock(0, 0.7 * (theirs ? THEIRS : 1))])
  } }
}

/** The sounds of a d20's effects, all together. */
export function effectSound(effects: DiceEffect[], theirs: boolean): Playing {
  if (!audible('effects') || (theirs && !audible('others'))) return { stop: () => {} }
  const gain = (theirs ? THEIRS : 1) / Math.sqrt(Math.max(1, effects.length)), all = effects.map((e) => play(e, [{ gain }]))
  return { stop: (fade) => all.forEach((p) => p.stop(fade)) }
}

/** Have these dice's knocks ready for the first roll. */
export const warmKnocks = (finishes: DiceFinish[]) => { if (soundPrefs().dice) fetchEarly([...new Set(finishes.map((f) => `dice-${MATERIAL[f]}` as const))]) }

/** A roll whose dice aren't drawn. */
export const plainRoll = () => { if (audible('dice')) play('dice-roll', [{ rate: 0.95 + Math.random() * 0.1 }]) }
