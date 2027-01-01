import type { Computed } from '../../engine/compute'
import { DAMAGE_TYPES, FOR_HALF, splitTyped, untyped } from '../../engine/dice'
import { timeName, type CastRolls, type MySpell, type Rolls } from '../../engine/spells'
import type { Found } from '../../engine/spellFilter'
import type { Registry, SpellDef } from '../../engine/types'
import { iconPath, type IconName } from '../Icon'

// How a spell is shown, wherever it is: in the Spells tab, on the hotbar and in its panel.

const TYPES: Record<string, IconName> = { fire: 'spFire', cold: 'spCold', acid: 'spAcid', lightning: 'spLightning', thunder: 'spThunder', psychic: 'spPsychic', necrotic: 'spNecrotic', radiant: 'spRadiant', poison: 'spPoison', force: 'spForce' }
const SCHOOLS: Record<string, IconName> = { abjuration: 'spAbjuration', conjuration: 'spConjuration', divination: 'spDivination', enchantment: 'charmed', evocation: 'spEvocation', illusion: 'spIllusion', necromancy: 'spNecromancy', transmutation: 'spTransmutation' }
export const SCHOOL_NAMES = Object.keys(SCHOOLS)
/** The damage type a spell is shown by, of those with an icon. */
export function spellType(d: SpellDef): string | undefined {
  const type = d.types?.[0] ?? (d.damage && splitTyped(d.damage)?.[0]?.type) ?? DAMAGE_TYPES.find((t) => d.damage?.includes(t))
  return type && TYPES[type] ? type : undefined
}
/** Healing, the damage it does, or its school. */
export function spellIcon(d: SpellDef): IconName {
  if (d.icon && iconPath(d.icon)) return d.icon as IconName
  if (d.heal) return 'spHeal'
  const type = spellType(d)
  return (type && TYPES[type]) || SCHOOLS[d.school ?? ''] || 'effect'
}

export const capital = (s: string) => s.replace(/^./, (x) => x.toUpperCase())
export const timeOf = (d: SpellDef) => capital(timeName(d))
export const rangeOf = (d: SpellDef, comp: Computed) => (d.range ? comp.units.text(d.range) : '')
export const areaOf = (d: SpellDef, comp: Computed) => (d.area ? comp.units.text(d.area) : '')
/** For a narrow column: "60 ft.", "20 ft. Sphere". */
export const inShort = (s: string) => s.replace(/[ -](feet|foot)\b/, ' ft.')
export const kindText = (d: SpellDef) => (d.level ? `Level ${d.level}${d.school ? ` ${capital(d.school)}` : ''}` : `${d.school ? `${capital(d.school)} ` : ''}Cantrip`)
export const abbrOf = (reg: Registry, id: string) => reg.rules.abilities.find((a) => a.id === id)?.abbr ?? id.toUpperCase()
export const abilityName = (reg: Registry, id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id.toUpperCase()
/** Every class a spell can count as being from. */
export const classIds = (reg: Registry) => [...new Set([...Object.values(reg.spells).flatMap((s) => s.classes ?? []), ...Object.keys(reg.classes)])].sort()
export const className = (reg: Registry, id: string) => reg.classes[id]?.name ?? capital(id)
export const fromText = (s: MySpell, reg: Registry) => [...new Set([s.source, s.cls && className(reg, s.cls)])].filter(Boolean).join(' · ')
/** "DC 15 Dex save, half on a success" */
export const saveText = (reg: Registry, r: Rolls, dc: number) => (r.save ? `DC ${dc} ${abilityName(reg, r.save)} save` : '')
/** What a roll of damage says about its save: "DC 15 DEX save for half". */
export const saveNote = (reg: Registry, dc: number, ability: string, half?: boolean) => `DC ${dc} ${abbrOf(reg, ability)} save${half ? ` ${FOR_HALF}` : ''}`
/** One of a spell's numbers, under its name. */
export interface Glance { name: string; text: string; /** a damage formula, in its types' colours */ damage?: boolean; /** healing, in its colour */ heal?: boolean; /** the ability a save is made with, in its colour */ ability?: { abbr: string; color?: string } }
/** What a spell does at a glance: how it hits, what it deals or heals, how far, how wide and how long. */
export function glanceOf(s: MySpell, rolls: CastRolls, comp: Computed, reg: Registry): Glance[] {
  const { def } = s, { parts, times } = rolls, save = parts.find((p) => p.save)?.save, of = (what: 'damage' | 'heal' | 'temp') => [...new Set(parts.flatMap((p, i) => (p[what] ? [`${i === 0 && times > 1 ? `${times} × ` : ''}${what === 'damage' ? p[what] : untyped(p[what]!)}`] : [])))]
  const row = (name: string, text?: string | false, damage?: boolean): Glance[] => (text ? [{ name, text, ...(damage ? { damage } : {}) }] : [])
  return [
    ...row('To hit', parts.some((p) => p.attack) && `${s.hit.total < 0 ? '−' : '+'}${Math.abs(s.hit.total)}`),
    ...(save ? [{ name: 'Save', text: `DC ${s.dc.total}`, ability: { abbr: abbrOf(reg, save), color: comp.colors[save] } }] : []),
    ...of('damage').flatMap((d) => row('Damage', d, true)),
    ...of('heal').map((text) => ({ name: 'Healing', text, heal: true })),
    ...row('Temporary HP', of('temp')[0]),
    ...row('Range', inShort(rangeOf(def, comp))),
    ...row('Area', inShort(areaOf(def, comp))),
    ...row(def.concentration ? 'Concentration' : 'Duration', def.duration !== 'Instantaneous' && def.duration && capital(def.duration)),
  ]
}
/** The one damage type a spell deals, for dice in its text that don't say theirs. */
export function oneType(rolls: CastRolls) {
  const types = new Set(rolls.parts.flatMap((p) => (p.damage ? splitTyped(p.damage)?.map((x) => x.type) ?? [undefined] : [])))
  return types.size === 1 ? [...types][0] : undefined
}
/** How often a spell's free casts come back: "3 per long rest". */
export const freeText = (r: { max: number; reset?: string }) => (r.reset ? `${r.max} per ${r.reset === 'dawn' ? 'day' : r.reset}` : r.max === 1 ? 'One-time use' : `${r.max} in total`)
/** One of the character's spells to look through, by what it's from. */
export const foundOf = (s: MySpell, reg: Registry): Found => ({ def: s.def, classes: [...new Set([s.source, s.cls && className(reg, s.cls)].filter((x): x is string => !!x))] })
