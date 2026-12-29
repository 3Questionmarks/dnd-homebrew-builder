// Taking on a new form (Polymorph, Shapechange, Magic Jar): the character's numbers come from a stat block until the
// spell ends. The form is known by the spell's effect with the creature picked for it, "spell:polymorph~wolf", so it can
// be cast on others like any other. compute.ts puts the numbers together; here is what form it is, and its Hit Points.
import { because } from './why'
import { defOf, extrasOf, resolveBlock, type Block } from './extras'
import { endNotices } from './timed'
import { modOf, PARTS, rollsOf, skillsOf } from './statblock'
import { gainTemp, setSources, tempModeOf, type TempSource } from './temphp'
import { settingsOf } from './settings'
import type { Character, CreatureDef, Registry, ShapeRule, SpellDef } from './types'

export interface Shape { /** the effect's id */ id: string; spell: SpellDef; rule: ShapeRule; block: Block }
/** What a form changed that has to be put back: its Temporary Hit Points, or the character's own Hit Points while a body's are used. */
export interface ShapeKept { spell: string; temp?: number; own?: { hp: Character['hp']; deathSaves?: Character['deathSaves'] } }

const OWN = 'x.'
const parse = (id: string) => { const m = id.match(/^spell:([^~@]+)~([^@]+)/); return m && { spell: m[1], pick: m[2] } }
/** A stat block by its id, or one of the player's own in Extras ("x.<uid>"). */
export function formBlock(reg: Registry, pick: string, c?: Character): CreatureDef | undefined {
  if (!pick.startsWith(OWN)) return Object.hasOwn(reg.creatures, pick) ? reg.creatures[pick] : undefined
  const x = c && extrasOf(c).find((y) => y.uid === pick.slice(OWN.length))
  return x && { ...defOf(x, reg), ...(x.block ? {} : x.change) }
}
/** The form the character is in, by the last spell that gave one. */
export function shapeOf(c: Character, reg: Registry): Shape | undefined {
  for (const id of [...(c.activeEffects ?? [])].reverse()) {
    const p = parse(id), spell = p && Object.hasOwn(reg.spells, p.spell) ? reg.spells[p.spell] : undefined, def = spell?.shape && formBlock(reg, p!.pick, c)
    if (def) return { id, spell: spell!, rule: spell!.shape!, block: resolveBlock(def) }
  }
  return undefined
}
/** What was carried when it took on a form that melds gear: the inventory uids, none of which work or can be used until it's out of it. Anything got since does. Undefined when nothing is melded. */
export function meldedOf(c: Character, reg: Registry): Set<string> | undefined {
  const s = shapeOf(c, reg)
  if (!s || s.rule.gear || s.rule.pool) return undefined
  return new Set(c.settings?.melded ?? c.inventory.map((e) => e.uid))
}
/** Keep the list of what melded on the sheet: made when a form starts, gone when it ends. */
export function tidyMelded(c: Character, reg: Registry): Character {
  const s = shapeOf(c, reg), melds = !!s && !s.rule.gear && !s.rule.pool, has = c.settings?.melded !== undefined
  if (melds === has) return c
  return { ...c, settings: { ...c.settings, melded: melds ? c.inventory.map((e) => e.uid) : undefined } as Character['settings'] }
}
/** The same character without its forms. */
export const unshaped = (c: Character, reg: Registry): Character => ({ ...c, activeEffects: c.activeEffects?.filter((id) => { const p = parse(id); return !(p && Object.hasOwn(reg.spells, p.spell) && reg.spells[p.spell].shape) }) })

// ---------- which forms ----------

export const crOf = (cr: string | undefined) => { const [a, b] = (cr ?? '').split('/').map(Number); return Number.isFinite(a) ? a / (b || 1) : 0 }
const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan']
export interface FormChoice { id: string; name: string; cr: string; own?: boolean }
/** What a spell can turn someone of this level into. `c`: the character it's for, whose own stat blocks can be used too. */
export function formsFor(rule: ShapeRule, reg: Registry, level: number, c?: Character): FormChoice[] {
  const most = rule.cr ?? level
  const fits = (d: CreatureDef) => crOf(d.cr) <= most && (!rule.types || rule.types.some((t) => d.type?.startsWith(t))) && !rule.not?.some((t) => d.type?.startsWith(t)) && (!rule.size || SIZES.indexOf((d.size ?? 'Medium').split(' ')[0]) <= SIZES.indexOf(rule.size))
  const made = c ? extrasOf(c).filter((x) => x.block && fits(x.block)).map((x): FormChoice => ({ id: OWN + x.uid, name: x.name?.trim() || x.block!.name, cr: x.block!.cr ?? '', own: true })) : []
  return [...made, ...Object.values(reg.creatures).filter((d) => !d.switchedOff && !d.spellOnly && fits(d)).map((d) => ({ id: d.id, name: d.name, cr: d.cr ?? '0' })).sort((a, b) => crOf(b.cr) - crOf(a.cr) || a.name.localeCompare(b.name))]
}

// ---------- its numbers ----------

/** "40 ft., Climb 30 ft." as walk and climb. */
export function speedsOf(b: Pick<CreatureDef, 'speed'>): Record<string, number> {
  const out: Record<string, number> = { walk: 0 }
  for (const m of (b.speed ?? '').matchAll(/(?:(Climb|Swim|Fly|Burrow)\s+)?(\d+)\s*ft/gi)) out[m[1]?.toLowerCase() ?? 'walk'] = +m[2]
  return out
}
export const senseOf = (b: Pick<CreatureDef, 'senses'>, k: string) => +(b.senses?.match(new RegExp(`${k}\\s+(\\d+)`, 'i'))?.[1] ?? 0)
/** What a stat block adds to a skill past its ability modifier, or nothing if the skill isn't in it. */
export function skillExtra(b: Block, name: string, ability: string): number | undefined {
  const s = skillsOf(b.skills).find((x) => x.name.toLowerCase() === name.toLowerCase())
  return s && s.bonus - modOf(b.scores?.[ability] ?? 10)
}
const list = (s: string | undefined, known: string[]) => known.filter((k) => new RegExp(`\\b${k}\\b`, 'i').test(s ?? ''))
export function defensesOf(b: Block, damage: string[], conditions: string[]): string[] {
  return [...list(b.resist, damage).map((x) => `resist.${x}`), ...list(b.immune, damage).map((x) => `immune.${x}`), ...list(b.vulnerable, damage).map((x) => `vulnerable.${x}`), ...list(b.immune, conditions).map((x) => `conditionImmune.${x}`)]
}
const COUNT: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }
/** How many attacks its Multiattack is. */
export function multiattack(b: Block): number {
  const t = b.actions?.find((e) => /^Multiattack/i.test(e.name))?.text.split(/\. /)[0]
  return t ? Math.max(1, [...t.matchAll(/\b(one|two|three|four|five|six)\b(?=[^.]*?\battacks?\b)/gi)].reduce((n, m) => n + COUNT[m[1].toLowerCase()], 0)) : 1
}
/** The attacks in its stat block. */
export const attacksIn = (b: Block) => PARTS.flatMap(([k]) => (b[k] ?? []).map((e) => ({ e, r: rollsOf(e) }))).filter((x) => x.r.attack)

// ---------- its Hit Points ----------

const own = (c: Character, shape: ShapeKept | undefined): Character => ({ ...c, settings: { ...c.settings, shape } as Character['settings'] })
const named = (l: TempSource[] | undefined, spell: SpellDef | undefined) => l?.some((s) => s.name === spell?.name)
/** The form is over: what's left of its Hit Points goes with it. */
export function endShape(c: Character, reg: Registry): Character {
  const k = c.settings?.shape
  return k ? because(c, outOf(c, k, reg), `${(Object.hasOwn(reg.spells, k.spell) && reg.spells[k.spell]?.name) || 'The form'} ended`) : c
}
function outOf(c: Character, k: ShapeKept, reg: Registry): Character {
  const next = own(c, undefined), spell = Object.hasOwn(reg.spells, k.spell) ? reg.spells[k.spell] : undefined
  if (k.own) return { ...next, hp: k.own.hp, deathSaves: k.own.deathSaves }
  if (!k.temp) return next
  if (named(c.hp.tempSources, spell)) return { ...next, hp: setSources(c.hp, c.hp.tempSources!.filter((s) => s.name !== spell!.name)) }
  // more than the form gave came from something else since
  return c.hp.temp <= k.temp ? { ...next, hp: { ...c.hp, temp: 0 } } : next
}
/** Give a form its Hit Points when it's taken on, take them back when it's over, and end one that depends on them. */
export function settleShape(c: Character, reg: Registry): Character {
  const k = c.settings?.shape, s = shapeOf(c, reg)
  if (!k && !s) return c
  if (k && k.spell !== s?.spell.id) return endShape(c, reg)
  const drop = (why: string) => { endNotices.ended.set(`e:${s!.id}`, why); return endShape({ ...c, activeEffects: c.activeEffects!.filter((x) => x !== s!.id) }, reg) }
  if (!s) return c
  // a body is only possessed for as long as the spell goes on
  if (s.rule.later && !c.activeEffects!.some((id) => id.startsWith(`caster:${s.spell.id}@`))) return drop(`${s.spell.name} is over`)
  if (!k) {
    if (s.rule.pool) return because(c, own({ ...c, hp: { current: null, temp: 0 }, deathSaves: undefined }, { spell: s.spell.id, own: { hp: c.hp, deathSaves: c.deathSaves } }), s.spell.name)
    const hp = gainTemp(c.hp, tempModeOf(settingsOf(c, reg).options), s.block.hp, s.spell.name)
    return because(c, own({ ...c, hp }, { spell: s.spell.id, temp: s.block.hp }), s.spell.name)
  }
  if (s.rule.pool && c.hp.current === 0) return drop('the body died. Make a Charisma save against your own spell save DC: on a failure, you die')
  return s.rule.fragile && c.hp.temp <= 0 ? drop('no Temporary Hit Points left') : c
}
/** Into another form of the same spell, or into its first. */
export function takeForm(c: Character, spell: SpellDef, pick: string): Character {
  const mine = (id: string) => id.startsWith(`spell:${spell.id}~`), was = c.activeEffects?.find(mine), now = `spell:${spell.id}~${pick}`, rest = { ...c.effectRounds }, swap = (x: string) => (x === was ? now : x)
  if (was) delete rest[was]
  const casting = c.settings?.casting, held = casting && was && casting[was]
  return { ...c, activeEffects: was ? c.activeEffects!.map(swap) : [...(c.activeEffects ?? []), now], effectRounds: { ...rest, [now]: was ? c.effectRounds?.[was] ?? -1 : -1 },
    effectFrom: c.effectFrom?.map((f) => (f.on === `e:${was}` ? { ...f, on: `e:${now}` } : f)),
    concentratingOn: c.concentratingOn && { ...c.concentratingOn, holds: c.concentratingOn.holds?.map(swap), ...(c.concentratingOn.by ? { by: swap(c.concentratingOn.by) } : {}) },
    ...(held ? { settings: { ...c.settings, casting: { ...Object.fromEntries(Object.entries(casting!).filter(([k]) => k !== was)), [now]: { ...held, pick } } } as Character['settings'] } : {}) }
}
export const leaveForm = (c: Character, spell: SpellDef): Character => ({ ...c, activeEffects: c.activeEffects?.filter((id) => !id.startsWith(`spell:${spell.id}~`)) })
