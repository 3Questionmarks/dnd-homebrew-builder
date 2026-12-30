import { blockedKind, KIND_NAME, slotLeft, type Kind } from '../../engine/actions'
import { ammoCounts, noAmmo, shotsFor } from '../../engine/ammo'
import { itemOf, type ComputedAttack, type ResolvedFeature } from '../../engine/compute'
import { signed } from '../../engine/dice'
import { featureText, type TextPart } from '../../engine/featureText'
import { entriesOf, entryFor, powerStop, usesOf, type PowerOf } from '../../engine/powers'
import { chargesLeft } from '../../engine/powers'
import { END_FORM, STAND, STD_ACTIONS, usable, type Act, type useActs } from '../acts'
import type { TabProps } from '../common'
import type { IconName } from '../Icon'
import { powersFor } from '../ItemPowers'
import { bestPay, castStops, kindOf, levelName, rollsAt, slotName, spellsOf, usesSlots, waysToPay, type MySpell } from '../../engine/spells'
import { fromText, glanceOf, oneType, saveText, spellIcon, type Glance } from '../spells/show'
import { weaponIcon } from '../weaponIcon'
import { featureTint, itemTint, spellTint, TINTS, weaponTint } from '../iconTint'
import { K } from '../rolls'
import { commonIcon, featureIcon, itemIcon, skillIcon } from './icons'

// The book: everything the character can do now that can go on the hotbar.

export const GROUPS = ['Attacks', 'Spells', 'Common actions', 'Features', 'Items', 'Potions and supplies', 'Checks and saves'] as const
export type Group = (typeof GROUPS)[number]
export const TABS = [
  { id: 'attacks', name: 'Attacks', icon: 'attack', tint: TINTS.attack }, { id: 'spells', name: 'Spells', icon: 'spellBook', tint: TINTS.spell }, { id: 'common', name: 'Common', icon: 'party', tint: TINTS.common }, { id: 'class', name: 'Class', icon: 'dieLaurel', tint: TINTS.class }, { id: 'other', name: 'Species and feats', icon: 'dieStar', tint: TINTS.other },
  { id: 'items', name: 'Items', icon: 'bag', tint: TINTS.item }, { id: 'checks', name: 'Checks and saves', icon: 'dice', tint: TINTS.check },
] as const satisfies { id: string; name: string; icon: IconName; tint: string }[]
export type TabId = (typeof TABS)[number]['id']
const ITEM_KINDS: Record<string, string> = { potion: 'Potions', scroll: 'Scrolls', wand: 'Wands', rod: 'Rods', staff: 'Staffs', ring: 'Rings', weapon: 'Weapons', 'magic weapon': 'Weapons', armor: 'Armor', 'magic armor': 'Armor', shield: 'Armor', wondrous: 'Wondrous items', food: 'Food', ammunition: 'Ammunition', tool: 'Tools' }
export interface Entry {
  id: string
  group: Group
  /** the book's page it's on, and the heading there */
  tab: TabId
  under: string
  name: string
  /** under its name in the book */
  sub: string
  icon: IconName
  /** the colour of its icon */
  tint?: string
  kind?: Kind
  /** on its square: what tells it from another with the same icon */
  mark?: string
  /** how many uses, charges, shots or pieces are left */
  count?: number
  item?: string
  /** why it can't be used now, or '' */
  why: string
  /** its effect is on */
  lit: boolean
  times?: number
  /** the limited use it spends */
  res?: string
  /** what it does, in short */
  text?: TextPart[]
  /** the feature it is */
  feature?: ResolvedFeature
  act?: Act
  attack?: { name: string; two?: boolean; uid?: string; reaction?: boolean; /** it has no attack roll */ damage?: boolean }
  powers?: PowerOf[]
  spell?: MySpell
  /** a spell's numbers, and the damage type of the dice in its text */
  glance?: Glance[]
  damage?: string
  /** what its details and customizing are found under */
  about?: { item: string } | { attack: string } | { feature: string } | { rule: string } | { spell: string }
  /** a D20 Test, with nothing to pay */
  test?: { mod: number; keys: string[]; label: string }
}

const say = (text?: string): TextPart[] | undefined => (text ? [{ text }] : undefined)

export function bookOf({ char, comp, reg }: Pick<TabProps, 'char' | 'comp' | 'reg'>, acts: Pick<ReturnType<typeof useActs>, 'common' | 'own' | 'stand' | 'unform'>, gripOf: (uid: string) => { two: boolean; can: boolean }): Entry[] {
  const out: Entry[] = [], ammo = ammoCounts(char, reg)
  const spent = (k?: Kind) => (k && !slotLeft(char, comp, k) ? `no ${KIND_NAME[k]}s ${blockedKind(comp, k) ? `(${blockedKind(comp, k)})` : 'left this turn'}` : '')
  const attackOff = (char.turnUsed?.attacksLeft ?? 0) > 0 && !blockedKind(comp, 'action') ? '' : spent('action')

  const attack = (a: ComputedAttack, two?: boolean) => {
    const e = char.inventory.find((x) => x.uid === a.itemUid), dmg = two ? a.altDamage! : a.damage, shots = ammo && a.ammo && !a.makesAmmo ? shotsFor(char, reg, a.ammo).reduce((n, s) => n + s.e.qty, 0) : undefined
    const hands = two === undefined ? '' : two ? ', two-handed' : ', one-handed', id = e ? itemOf(reg, e) : undefined
    const none = noAmmo(char, reg, a)
    out.push({
      id: `atk:${a.itemUid ?? a.name}${two === undefined ? '' : two ? ':2' : ':1'}`, group: 'Attacks', tab: 'attacks', under: a.sideArm && !a.sheathed ? 'Side arms' : e ? 'Weapons' : 'Without a weapon', about: e ? { item: e.uid } : { attack: a.name }, name: `${a.name}${hands}`, sub: `${signed(a.toHit!)} to hit · ${dmg}${a.damageType && !dmg.includes(a.damageType) ? ` ${a.damageType}` : ''}`,
      icon: (e && weaponIcon(reg, e)) || (id ? itemIcon(reg, id, e) : /unarmed/i.test(a.name) ? 'slotGloves' : 'attack'), tint: weaponTint(reg, e), kind: 'action', mark: two === undefined ? undefined : two ? '2H' : '1H', count: shots, item: id?.variantId ?? id?.id,
      why: (two && a.itemUid && !gripOf(a.itemUid).can ? 'your other hand is full' : '') || (none ? `you have ${none}` : '') || attackOff, lit: false, attack: { name: a.name, two, uid: a.itemUid }, text: say(a.notes),
    })
  }
  for (const a of comp.attacks) if (a.toHit !== null) { if (a.altDamage && a.itemUid) { attack(a, false); attack(a, true) } else attack(a) }
  // damage with no attack roll of its own
  for (const a of comp.attacks) if (a.toHit === null) out.push({ id: `atk:${a.name}`, group: 'Attacks', tab: 'attacks', under: 'Damage only', about: { attack: a.name }, name: a.name, sub: `${a.damage}${a.damageType && !a.damage.includes(a.damageType) ? ` ${a.damageType}` : ''}`, icon: 'attack', tint: TINTS.attack, why: '', lit: false, attack: { name: a.name, damage: true }, text: say(a.notes) })

  for (const s of spellsOf(char, comp, reg)) {
    const { def } = s, kind = kindOf(def), ways = waysToPay(s, char, comp), way = bestPay(ways), rolls = rollsAt(s, way?.level ?? s.level, comp, char.level), p = rolls.parts[0], free = ways.find((w) => w.pay.by === 'free'), charges = s.item && ways[0]?.pay.by === 'item' && s.item.p.charges ? chargesLeft(s.item.it, entryFor(char, s.item)!, s.item.p.from) : undefined
    const does = p && [p.attack && `${signed(s.hit.total)} to hit`, saveText(reg, p, s.dc.total), p.damage ?? p.heal ?? p.temp].filter(Boolean).join(' · ')
    out.push({
      id: `spell:${s.key}`, group: 'Spells', tab: 'spells', under: def.level ? levelName(def.level) : 'Cantrips', about: { spell: s.key }, name: def.name, sub: does || fromText(s, reg), icon: spellIcon(def), tint: spellTint(def), kind, count: free?.left ?? charges,
      why: (way ? castStops(char, comp, reg, s, way.pay)[0] : ways[0]?.why ? `${ways[0].why[0].toLowerCase()}${ways[0].why.slice(1)}` : 'no spell slots left') ?? '', lit: !!s.item?.on || !!char.concentratingOn && char.concentratingOn.name === def.name, res: s.free?.name ?? (usesSlots(s) ? slotName(def.level) : undefined), text: say(def.description), item: s.item && `${s.item.it.variantId ?? s.item.it.id}`, spell: s, glance: glanceOf(s, rolls, comp, reg), damage: oneType(rolls),
    })
  }

  const seen = new Set<string>()
  const common = (n: string, kind: Kind, from?: string) => {
    const g = reg.glossary[`action:${n.toLowerCase().replace(/ /g, '_')}`] ?? Object.values(reg.glossary).find((x) => x.name === n), id = `std:${kind}:${n}`
    if (!g || seen.has(id)) return
    seen.add(id)
    const base = { id, group: 'Common actions' as const, tab: 'common' as const, under: from ?? `${KIND_NAME[kind]}s`, about: { rule: n }, name: n, sub: `${KIND_NAME[kind]}${from ? ` · ${from}` : ''}`, icon: commonIcon(n), tint: commonIcon(n) === 'attack' ? TINTS.attack : TINTS.common, kind, text: say(g.short ?? g.description) }
    if (n === 'Attack' || n === 'Opportunity Attack') { out.push({ ...base, why: kind === 'action' ? attackOff : spent(kind), lit: false, attack: { name: '', reaction: kind === 'reaction' } }); return }
    const act = acts.common(n, kind)
    out.push({ ...base, why: act.why || (act.on && !act.end ? '' : spent(kind)), lit: act.on, times: act.times, act })
  }
  for (const n of STD_ACTIONS) common(n, 'action')
  common('Opportunity Attack', 'reaction')
  const stand = acts.stand(), prone = reg.glossary['condition:prone']
  out.push({ id: `std:move:${STAND}`, group: 'Common actions', tab: 'common', under: 'Movement', about: { rule: prone?.name ?? 'Prone' }, name: STAND, sub: 'Half your Speed', icon: 'prone', tint: TINTS.common,
    text: say('Spend half your Speed to stand up and end the [c]Prone[/c] condition.'), why: stand.why, lit: false, act: stand })
  const unform = acts.unform()
  if (unform && comp.shape) out.push({ id: `std:${unform.kind}:${END_FORM}`, group: 'Common actions', tab: 'common', under: `${KIND_NAME[unform.kind]}s`, name: END_FORM, sub: `${KIND_NAME[unform.kind]} · ${comp.shape.spell.name}`, icon: 'rolePaw', tint: TINTS.common, kind: unform.kind,
    text: say(`Go back to your own shape, ending ${comp.shape.spell.name} on you.`), why: unform.why, lit: false, act: unform })

  for (const a of comp.actions) {
    const f = a.feature.feature, kind = a.type === 'other' ? undefined : a.type
    if (f.takes && kind) for (const n of f.takes) common(n, kind, f.name)
    if (!usable(a, kind)) continue
    const act = acts.own(a, kind), key = a.feature.key, own = /^(sub)?class:/.test(key) && !a.feature.source.startsWith('Feat: '), max = act.res?.max
    out.push({
      id: `feat:${a.feature.key}`, group: 'Features', tab: own ? 'class' : 'other', under: a.feature.source.startsWith('Feat: ') ? 'Feats' : `${a.feature.source}${own && f.level ? ` level ${f.level}` : ''}`, about: { feature: key }, name: f.name, sub: [kind && KIND_NAME[kind], max !== undefined && `${max} use${max === 1 ? '' : 's'} / ${act.res!.reset}`].filter(Boolean).join(' · '), icon: featureIcon(f), tint: featureTint(f, own), kind, count: act.res && act.left,
      why: act.why || (act.none ? 'no uses left' : '') || (act.on && !act.end ? '' : spent(kind)), lit: act.on, times: act.times, res: act.res?.name, text: featureText(a.feature, comp.features, reg).short, feature: a.feature, act,
    })
  }

  for (const kind of ['action', 'bonus', 'reaction', 'other'] as const) for (const list of powersFor(comp, kind)) {
    const { it, uid } = list[0], e = entryFor(char, list[0])
    if (!e) continue
    // what was used up and still works, to use or end
    const after = uid.startsWith('used:')
    for (const en of entriesOf(it, list.map((x) => x.p))) {
      const powers = en.ids.map((id) => list.find((x) => x.p.id === id)!), used = !after && powers.some((x) => x.p.consumes), on = powers.some((x) => x.on), k = kind === 'other' ? undefined : kind
      const u = powers.length === 1 ? usesOf(powers[0], e) : undefined, stops = powers.map((x) => powerStop(char, comp, x)), left = powers.some((x) => x.p.charges || x.p.absorbs) ? chargesLeft(it, e, powers[0].p.from) : undefined
      out.push({
        id: `item:${uid}:${en.name}`, group: used ? 'Potions and supplies' : 'Items', tab: 'items', under: after ? 'Still working' : ITEM_KINDS[it.type] ?? 'Other', about: after ? undefined : { item: uid }, name: used ? it.name : `${it.name}: ${en.name}`, sub: [k && KIND_NAME[k], used ? en.name : undefined].filter(Boolean).join(' · '), icon: itemIcon(reg, it, char.inventory.find((x) => x.uid === uid)), tint: powers.some((x) => x.p.heal) ? TINTS.heal : itemTint(it), kind: k,
        count: used ? e.qty : u ? u.max - u.used : left, item: it.variantId ?? it.id, why: (stops.every(Boolean) ? stops[0] : '') || (on ? '' : spent(k)), lit: on, text: say(en.text), powers,
      })
    }
  }

  const test = (id: string, name: string, mod: number, keys: string[], icon: IconName, mark: string, under: string, text?: string, ability?: string) => out.push({ id, group: 'Checks and saves', tab: 'checks', under, name, sub: signed(mod), icon, tint: (ability && comp.colors[ability]) || TINTS.check, mark, why: '', lit: false, text: say(text), test: { mod, keys, label: name } })
  test('init', 'Initiative', comp.stat('initiative'), K.initiative, 'time', '', 'Initiative')
  for (const s of comp.skills) test(`skill:${s.id}`, s.name, comp.stat(`skill.${s.id}`), K.skill(s.id, s.ability), skillIcon(s.id), '', 'Skills', reg.rules.skills.find((x) => x.id === s.id)?.uses, s.ability)
  for (const a of reg.rules.abilities) test(`check:${a.id}`, `${a.name} check`, comp.stat(`check.${a.id}`), K.check(a.id), 'dice', a.abbr, 'Ability checks', undefined, a.id)
  for (const a of reg.rules.abilities) test(`save:${a.id}`, `${a.name} save`, comp.stat(`save.${a.id}`), K.save(a.id), 'ac', a.abbr, 'Saving throws', undefined, a.id)
  return out
}
