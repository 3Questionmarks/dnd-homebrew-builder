// Hit Points that come back as time passes (Ring of Regeneration).
import { because } from './why'
import { compute, itemOf } from './compute'
import { rollFor } from './powers'
import type { Character, Effect, Registry } from './types'

/** `seconds` from `from` have gone by: what's regained in them. Nothing at 0 Hit Points. */
export function regainOver(c: Character, from: number, seconds: number, reg: Registry): Character {
  if (seconds <= 0 || c.hp.current === null || c.hp.current <= 0 || !c.inventory.some((e) => itemOf(reg, e)?.effects?.some((x) => x.regains))) return c
  const comp = compute(c, reg), max = comp.stat('hp')
  let hp = c.hp.current
  const sources = new Set<string>()
  for (const { effect, source } of comp.effects as { effect: Effect; source: string }[]) {
    const r = effect.regains
    if (!r) continue
    for (let n = Math.floor(from / r.every) + 1, last = Math.floor((from + seconds) / r.every); n <= last && hp < max; n++) { hp += rollFor(`${source}${n}`, r.dice); sources.add(source) }
  }
  return hp === c.hp.current ? c : because(c, { ...c, hp: { ...c.hp, current: hp >= max ? null : hp } }, [...sources].join(', '), { max })
}
