import { settingsOf } from './settings'
import type { Character, Registry } from './types'

/** What a vendor pays and charges, as % of an item's value, and the numbers behind it. */
export interface Barter {
  /** the rule is on, so bartering can be used */
  allowed: boolean
  /** bartering is on for this sale: Persuasion and the vendor's attitude move prices */
  on: boolean
  sellPct: number
  buyPct: number
  basePct: number
  maxPct: number
  minPct: number
  /** Persuasion bonus before and after its cap */
  persuasionRaw: number
  persuasion: number
  cap: number
  perPersuasion: number
  attitude: number
  perAttitude: number
  /** the price divisor at a neutral vendor, and after Persuasion and attitude (no price limits applied) */
  neutral: number
  divisor: number
}

const tenth = (x: number) => Math.round(x * 10) / 10

/**
 * One divisor moves both prices. Selling pays value ÷ divisor. Buying costs the listed price from a neutral vendor,
 * and goes down or up in the same proportion as the divisor. `off`: this vendor doesn't barter, whatever the rule says.
 */
export function barterOf(char: Character, reg: Registry, passivePersuasion: number, off = false): Barter {
  const o = settingsOf(char, reg).options as Record<string, unknown>
  const n = (k: string, d: number) => (typeof o[k] === 'number' ? (o[k] as number) : d)
  const allowed = o.sellAdjust !== false, on = allowed && !off
  const basePct = Math.max(1, n('sellPct', 50)), maxPct = Math.max(basePct, n('sellMaxPct', 100))
  const minPct = Math.min(100, Math.max(0, n('buyMinPct', 75)))
  const cap = typeof o.sellPersuasionCap === 'number' ? Math.abs(o.sellPersuasionCap) : Infinity
  const persuasionRaw = passivePersuasion - 10
  const persuasion = Math.max(-cap, Math.min(cap, persuasionRaw))
  const attitude = Math.max(-100, Math.min(100, char.vendorAttitude ?? 0))
  const perPersuasion = n('sellPerPersuasion', 0.1), perAttitude = n('sellPerAttitude', 0.005)
  const neutral = 100 / basePct
  const divisor = on ? neutral - persuasion * perPersuasion - attitude * perAttitude : neutral
  return {
    allowed, on, basePct, maxPct, minPct, persuasionRaw, persuasion, cap, perPersuasion, attitude, perAttitude, neutral, divisor,
    sellPct: tenth(100 / (on ? Math.max(100 / maxPct, divisor) : neutral)),
    buyPct: on ? tenth(Math.max(minPct, (100 * divisor) / neutral)) : 100,
  }
}

/** A price in copper at a vendor's %, with part coins going the vendor's way. Whole tenths of a % keep the maths exact. */
export const paidFor = (cp: number, pct: number) => Math.floor((cp * Math.round(pct * 10)) / 1000)
export const chargedFor = (cp: number, pct: number) => Math.ceil((cp * Math.round(pct * 10)) / 1000)
