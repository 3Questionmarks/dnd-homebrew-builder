// Temporary Hit Points a modifier gives at a time it names (`tempHp: { amount, on }`): each dawn, at the end of a
// Short or Long Rest, at the start of each of your turns, or once when the effect it's in starts.
import { compute } from './compute'
import { effectDef } from './effects'
import { settingsOf } from './settings'
import { gainTemp, tempModeOf } from './temphp'
import type { Character, Registry, TempOn } from './types'
import { because } from './why'

const named = (source: string) => source.replace(/^(Effect|Feat|Option|Condition): /, '')

/** What everything the character has gives now, for `on` */
export function tempAt(c: Character, reg: Registry, on: Exclude<TempOn, 'start'>): Character {
  const comp = compute(c, reg)
  const give = comp.effects.filter(({ effect }) => effect.tempHp?.on === on)
  if (!give.length) return c
  const mode = tempModeOf(settingsOf(c, reg).options)
  return give.reduce((ch, { effect, source, key }) => {
    const at = comp.at(key)
    if (!at.requiresOk(effect.when)) return ch
    const n = Math.floor(at.evalF(effect.tempHp!.amount))
    return n > 0 ? because(ch, { ...ch, hp: gainTemp(ch.hp, mode, n, named(source)) }, named(source)) : ch
  }, c)
}

/** Effects switched on between `was` and `now` give what they give as they start */
export function tempStarted(was: Character, now: Character, reg: Registry): Character {
  const before = new Set(was.activeEffects ?? []), fresh = (now.activeEffects ?? []).filter((id) => !before.has(id))
  if (!fresh.length) return now
  const starts = fresh.flatMap((id) => { const d = effectDef(reg, id); return (d?.effects ?? []).filter((e) => e.tempHp?.on === 'start').map((e) => ({ e, name: d!.cast?.name ?? d!.name })) })
  if (!starts.length) return now
  const comp = compute(now, reg), mode = tempModeOf(settingsOf(now, reg).options)
  return starts.reduce((ch, { e, name }) => {
    const n = Math.floor(comp.evalF(e.tempHp!.amount))
    return n > 0 ? because(ch, { ...ch, hp: gainTemp(ch.hp, mode, n, name) }, name) : ch
  }, now)
}
