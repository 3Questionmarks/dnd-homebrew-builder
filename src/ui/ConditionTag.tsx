import type { ReactNode } from 'react'
import { effectDef } from '../engine/effects'
import type { CharacterSettings, Registry } from '../engine/types'
import type { Card } from '../online/campaigns'
import { tagsOf, type CardTag } from '../online/cardTags'
import { conditionIcon, effectIcon } from './conditionIcons'
import { Icon } from './Icon'
import { conditionTip, effectTip } from './RichText'
import { roundsText } from './SheetTab'

type Look = CharacterSettings['conditionLook']

/** The colour of someone's hit points: see .pc-ok and the rest. */
export function hpClass(k: Card | null) {
  const pct = k && k.max > 0 ? k.hp / k.max : 1
  return !k ? '' : k.hp <= 0 ? 'pc-down' : pct <= 0.25 ? 'pc-low' : pct <= 0.5 ? 'pc-mid' : 'pc-ok'
}

/** A condition or effect's name, or its icon when that's the setting and it has one. `level`: Exhaustion's. */
export function ConditionLabel({ id, name, level, times, look, own }: { /** c:prone, e:raging */ id: string; name: ReactNode; level?: number; /** how often it's on */ times?: number; look: Look; /** the effect's own icon */ own?: string }) {
  const icon = look === 'icon' ? conditionIcon(id, own) : undefined
  return <>{icon ? <><Icon name={icon} className={`cond-icon${id.startsWith('e:caster:') ? ' of-caster' : ''}`} /><span className="sr-only">{name}</span></> : name}{level ? <b className="cond-level"> {level}</b> : null}{(times ?? 1) > 1 && <b className="cond-level"> ×{times}</b>}</>
}

/** "3 hr and 24 hr left": the time left of each time something is on. */
export function timesLeft(each: number[], units: number) {
  const all = each.filter((n) => n > 0).sort((a, b) => a - b).map((n) => roundsText(n, units))
  return all.length ? `${all.length > 1 ? `${all.slice(0, -1).join(', ')} and ` : ''}${all.at(-1)} left` : undefined
}

function tipOf(t: CardTag, reg: Registry, units: number) {
  const left = timesLeft(t.each ?? [t.rounds ?? 0], units)
  if (t.id?.startsWith('c:')) return conditionTip(reg, t.id.slice(2))
  const d = t.id && effectDef(reg, t.id.slice(2))
  return d ? effectTip(reg, t.times ? { ...d, name: `${d.name} ×${t.times}` } : d, t.on && `On ${t.on}`, left) : { title: t.name }
}

/** What someone else in the party has on them. With more than `max`, the last tag counts the rest, and named on hover. */
export function PartyTags({ card, reg, look, units, max = Infinity }: { card: Card; reg: Registry; look: Look; /** how many units a duration shows */ units: number; max?: number }) {
  const all = tagsOf(card, reg)
  if (!all.length) return null
  const shown = all.length > max ? all.slice(0, max - 1) : all, rest = all.slice(shown.length)
  return (
    <span className="pc-tags">
      {shown.map((t) => <span key={t.id ?? t.name} className={`def-chip ${t.condition ? 'cond-chip' : 'eff-chip'}`} {...tipOf(t, reg, units)}><ConditionLabel id={t.id ?? ''} name={t.name} level={t.level} times={t.times} look={look} own={t.id?.startsWith('e:') ? effectIcon(reg, t.id.slice(2)) : undefined} /></span>)}
      {rest.length > 0 && <span className="def-chip" title={`Also\n${rest.map((t) => `${t.name}${t.level ? ` ${t.level}` : ''}${t.times ? ` ×${t.times}` : ''}`).join('\n')}`}>+{rest.length}</span>}
    </span>
  )
}
