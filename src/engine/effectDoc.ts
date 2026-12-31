// A rules document that holds one effect and nothing else: an effect of someone's own, as the effect editor makes.
import type { EffectDef } from './types'

export function effectIn(d: Record<string, unknown> | null | undefined): EffectDef | undefined {
  if (!d || d.kind !== 'rules' || !Object.keys(d).every((k) => ['kind', 'book', 'effects'].includes(k)) || !Array.isArray(d.effects) || d.effects.length !== 1) return undefined
  const e = d.effects[0] as EffectDef
  return e && typeof e === 'object' && typeof e.name === 'string' && e.name ? e : undefined
}
