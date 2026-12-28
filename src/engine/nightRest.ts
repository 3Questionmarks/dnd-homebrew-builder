import { because } from './why'
import type { Character, Registry } from './types'
import { compute } from './compute'
import { settingsOf } from './settings'

/** What a Long Rest gives back: true for a reset like "long rest" or "short rest" (Full Rest only resets stay). */
const longResets = (reset?: string) => { const r = (reset ?? '').toLowerCase(); return r.includes('long') || r.includes('short') }

/**
 * A night's rest while skipping days on the timeline: a Long Rest's recovery (Hit Points, Hit Point Dice, uses that
 * come back on a Long Rest), without using one of your limited Long Rests. `share` (0–1) is the food eaten when short:
 * each kind of recovery then gives back that share, rounded down.
 */
export function nightRecovery(c: Character, reg: Registry, share = 1): Character {
  if (share <= 0) return c
  const o = settingsOf(c, reg).options
  const comp = compute(c, reg)
  const fullOn = o.fullRests === true
  const pct = (k: string, d: number) => (typeof o[k] === 'number' ? (o[k] as number) : d)
  const maxHp = comp.stat('hp'), cur = c.hp.current ?? maxHp
  const hpGain = Math.floor(Math.ceil((maxHp * (fullOn ? pct('longRestHpPct', 50) : 100)) / 100) * share)
  const hp = Math.min(maxHp, cur + hpGain)
  const hdMax = c.level, spent = Math.min(hdMax, c.hitDiceUsed ?? 0)
  const hdAll = fullOn ? Math.max(1, Math.floor((hdMax * pct('longRestHdPct', 50)) / 100)) : o.hitDiceRecovery === 'half' ? Math.max(1, Math.floor(hdMax / 2)) : hdMax
  const hdBack = Math.min(spent, Math.floor(hdAll * share))
  const used = { ...c.resourcesUsed }
  for (const r of comp.resources) {
    if (!longResets(r.reset) || !used[r.name]) continue
    const left = used[r.name] - Math.floor(used[r.name] * share)
    if (left > 0) used[r.name] = left; else delete used[r.name]
  }
  return because(c, {
    ...c,
    hp: { ...c.hp, current: hp >= maxHp ? null : hp },
    hitDiceUsed: spent - hdBack || undefined,
    resourcesUsed: used,
    deathSaves: hp > 0 ? undefined : c.deathSaves,
    shortRestsTaken: share >= 1 ? undefined : c.shortRestsTaken,
  }, 'A night\'s rest', { max: maxHp })
}
