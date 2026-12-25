import { effectDef } from '../engine/effects'
import type { Registry } from '../engine/types'
import type { Card } from './campaigns'

/** One condition or effect on a party member. */
export interface CardTag { /** c:prone or e:raging; none when this browser doesn't know it */ id?: string; name: string; condition: boolean
  /** Exhaustion's */ level?: number; /** rounds left */ rounds?: number; /** the spell being concentrated on */ on?: string }

/** The conditions, then the effects. A card from an older copy of the app only has their names, so those are looked up. */
export function tagsOf(k: Card, reg: Registry): CardTag[] {
  const conds = Object.values(reg.glossary).filter((g) => g.category === 'condition')
  return [...k.conditions, ...k.effects].map((text, i): CardTag => {
    const condition = i < k.conditions.length, sent = k.tags?.[i]
    if (!condition) return { ...sent, id: sent?.id ?? idOf(reg.rules.effects?.find((e) => effectDef(reg, e.id)?.name === text)?.id), name: text, condition }
    const m = text.match(/^(.+) (\d+)$/), level = m && !conds.some((g) => g.name === text) ? +m[2] : undefined, name = level ? m![1] : text
    return { ...sent, id: sent?.id ?? conds.find((g) => g.name === name)?.id.replace(/^condition:/, 'c:'), name, condition, level }
  })
}
const idOf = (effect?: string) => effect && `e:${effect}`
