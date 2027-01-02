import { SpellGive } from './SpellGive'
import { because } from '../../engine/why'
import { useRef, useState } from 'react'
import { slotLeft } from '../../engine/actions'
import { heal, type CastWhat } from '../../engine/casts'
import { costlyOf, fitsFor } from '../../engine/components'
import { isDead, tooLongDead, rested, restedId, restore, dispel, spellsAmong, type OnThem } from '../../engine/restore'
import { roll, signed, untyped, type RollResult } from '../../engine/dice'
import { effectDef } from '../../engine/effects'
import { itemSpellId, weaponsFor } from '../../engine/itemSpells'
import { atLevel } from '../../engine/ongoing'
import { lastCharge } from '../../engine/powers'
import { settingsOf } from '../../engine/settings'
import { formOf, lasting, pickName, spellEffectId } from '../../engine/spellEffects'
import { bestPay, castSpell, castStops, componentsUsed, rollsAt, samePay, waysToPay, type MySpell, type Pay, type Rolls } from '../../engine/spells'
import { countOf, healsArea, type Targets } from '../../engine/spellTargets'
import { gainTemp, tempModeOf } from '../../engine/temphp'
import type { Character, TargetUse } from '../../engine/types'
import type { Campaign } from '../../online/campaigns'
import { nowOf } from '../../engine/clock'
import { castOn } from '../../online/party'
import type { Roller } from '../../App'
import { partsTip, rollTip } from '../calcTip'
import { blockedEffects } from '../changeLog'
import type { TabProps } from '../common'
import { ConcWarning } from '../ConcWarning'
import { d20Test, K, RollTags } from '../rolls'
import { changesOf, PLAIN, RollTweaks, type Tweaks } from './RollTweaks'
import { reachable } from '../UseOn'
import { useTask } from '../useTask'
import { attackKeys, resultsOf, rollDamage, rollSpell, type SpellHit } from './rollSpell'
import { SpellResult, type Rolled } from './SpellResult'
import { abbrOf, abilityName, saveText } from './show'
import { afterHits, pushAll, RollOnce, TableResults } from './SpellTables'
import { rollTable, tablesFor } from '../../engine/spellTables'
import { compute } from '../../engine/compute'
import { passTime } from '../../engine/clock'
import { castRounds, dropLong, ROUND, startLong } from '../../engine/longCast'
import { span } from '../Attune'
import { fitsChoice, SummonPick, summonOptions } from '../extras/SummonPick'
import type { Summoned } from '../../engine/extras'
import { formFor, FormPick } from '../shape/Form'
import { CastDoes, CastFacts, CastText } from './CastFacts'
import { PayPick } from './PayPick'
import { HealArea, ShareHeal, TargetPick, WeaponPick, type OnWeapon, type PartyMember } from './TargetPick'

export type SpellDoing = TabProps & { roller: Roller; onAct: (event: string, what: string) => void; onRoll: (keys: string[], what: string) => void; say: (text: string, quiet?: boolean) => void; campaign?: Campaign }

/** Its to hit, as a button if there's something for it to do, or its save DC, with their tooltips. */
export function HitOrDc({ s, r, comp, reg, roller, onHit }: Pick<SpellDoing, 'comp' | 'reg' | 'roller'> & { s: MySpell; r: Rolls; onHit?: () => void }) {
  if (r.attack) {
    const keys = attackKeys(r, s.ability)
    return <span className="roll-box"><button className="s2-bonus" data-d20 {...rollTip(comp, `${s.def.name} to hit`, s.hit.total, s.hit.parts, keys, { mode: roller.mode })}
      disabled={!onHit} onClick={onHit}>{signed(s.hit.total)}</button><RollTags comp={comp} keys={keys} corner /></span>
  }
  return r.save ? <span className="sp-dc" {...partsTip(`${s.def.name} save DC`, s.dc.total, s.dc.parts, { note: `${abilityName(reg, r.save)} saving throw` })}><small style={{ color: comp.colors[r.save] }}>{abbrOf(reg, r.save)}</small>{s.dc.total}</span> : null
}

/** The spell, cast in one of its ways: only the first gives a new form. */
const castAs = (d: MySpell['def'], way: string | undefined): MySpell['def'] => (d.ways ? { ...d, ...(way === d.ways[0] ? {} : { shape: undefined }), ...(d.summons?.way && d.summons.way !== way ? { summons: undefined } : {}) } : d)
/** Casting a spell: what pays for it, what's chosen for it, who it's for. `held`: it was readied, and is only let go. */
export function CastCard({ s, held, long, onDone, onCancel, ...props }: SpellDoing & { s: MySpell; held?: { pay: Pay; level: number; /** it's over with this */ over: (c: Character) => Character }; /** its time to cast has gone by: it's cast now (longCast.ts), as a Ritual if it was begun as one */ long?: { ritual?: boolean }; onDone: () => void; onCancel?: () => void }) {
  const { char, comp, reg, update, roller, say, campaign, onAct, onRoll } = props
  const ways = waysToPay(s, char, comp), [picked, setPicked] = useState<Pay | null>(() => (long?.ritual ? ways.find((w) => w.pay.by === 'ritual')?.pay ?? null : null)), way = ways.find((w) => picked && samePay(w.pay, picked) && !w.why) ?? bestPay(ways)
  const [pick, setPick] = useState(s.def.picks?.[0]), level = held?.level ?? way?.level ?? s.def.level, castWays = s.def.ways, [castWay, setCastWay] = useState(castWays?.[0]), def = atLevel(formOf(castAs(s.def, castWay), pick), level, char.level), quiet = !!def.quiet, pay: Pay = held ? held.pay : way?.pay ?? { by: 'none' }
  const types = def.types?.length && !s.edit.type ? def.types : undefined, [type, setType] = useState(types?.[0])
  const rolls = rollsAt({ ...s, def }, level, comp, char.level, type), area = healsArea(def), heals = !area && rolls.parts.some((p) => p.heal), temps = rolls.parts.some((p) => p.temp), lasts = lasting(def)
  // what it does can go on this sheet, or someone else's
  const formed = !!def.forms && !def.effects?.length && !def.conditions?.length && def.on !== 'self', fixes = def.restores, given = (lasts && !formed) || heals || temps || !!fixes || !!def.dispels, gives = given, any = gives && def.on !== 'self' && !(temps && !heals && !lasts && def.range === 'Self')
  // or on a weapon
  const arms = def.onWeapon ? weaponsFor(char, comp, reg, def) : [], [arm = arms[0] && { who: 'me' as const, ...arms[0] }, setArm] = useState<OnWeapon>(), armOf = arm && typeof arm.who === 'object' ? arm.who.party : undefined
  const natures = def.onWeapon?.type ? [def.onWeapon.type, 'normal'] : undefined, [nature, setNature] = useState(natures?.[0])
  // a number that stays as it is at the cast: rolled once for everyone
  const amountRef = useRef<number | undefined>(undefined), dicey = !!def.amount && def.amount !== 'mod', fixed = def.amount === 'mod' ? (s.ability ? comp.stat(s.ability) : 0) : undefined
  const amountNow = () => {
    if (!dicey) return fixed ?? 0
    if (amountRef.current === undefined) { const r = roll(def.amount!, `${def.name}: Hit Points`); roller.push(r); amountRef.current = r.total }
    return amountRef.current
  }
  const shape = def.shape && !def.shape.later ? def.shape : undefined, [forms, setForms] = useState<Record<string, string>>({})
  const use: TargetUse = { ...(armOf ? { effect: itemSpellId(def, arm!.uid, level) } : lasts || fixes || def.dispels ? { effect: spellEffectId(def, level, shape ? formFor(undefined, shape, reg, char.level) : pick ?? type, s.dc.total, fixed ?? 0) } : {}), self: true }
  const party = def.onWeapon ? (def.onWeapon.held ? [] : (reachable(campaign, reg, [{ effect: itemSpellId(def, '?', level), self: true }]) ?? []).filter((m) => m.character !== reg.party?.character)) : (given || area) && (any || area) ? (reachable(campaign, reg, [use]) ?? []).filter((m) => m.character !== reg.party?.character) : [], limit = rolls.targets
  // how long they've been dead: with party time on, everyone's clock is the party's, which keeps going while their sheet is shut
  const deadOf = (m: PartyMember) => (reg.campaign?.time && char.partyTime && m.card?.died !== undefined ? Math.max(0, nowOf(char) - m.card.died) : m.card?.deadFor)
  // the dead only come back with a spell for it, and the dying are who Spare the Dying is for
  const wont = (m: PartyMember) => { const dead = m.card?.dying === 'Dead'; return fixes?.revives !== undefined ? (!dead ? 'Not dead' : tooLongDead(deadOf(m), char, fixes, reg) ? `Dead longer than ${fixes.within!.n === 100 && fixes.within!.unit === 'year' ? 'a century' : `${fixes.within!.n} ${fixes.within!.unit}${fixes.within!.n === 1 ? '' : 's'}`}` : undefined) : fixes?.stable ? (m.card?.dying === 'Dying' ? undefined : dead ? 'Dead' : 'Not dying') : (heals || fixes) && dead ? 'Dead' : fixes?.rest && m.card?.tags?.some((t) => t.id === `e:${restedId(def)}`) ? 'Not until a Long Rest' : undefined }
  const notMe = (fixes?.revives !== undefined && !isDead(char, reg)) || !!fixes?.stable || (!!fixes?.rest && rested(char, def)), sure = fixes?.revives !== undefined || fixes?.stable
  const [picked0, setTo] = useState<Targets>(() => { const first = sure ? party.find((m) => !wont(m)) : undefined; return { me: !notMe, party: first ? [first.character] : [], others: notMe && !first ? 1 : 0 } }), [amounts, setAmounts] = useState<Record<string, number>>({}), [castId] = useState(() => crypto.randomUUID()), task = useTask()
  const to: Targets = any ? { ...picked0, party: picked0.party.filter((x) => party.some((m) => m.character === x)) } : { me: gives, party: [], others: 0 }
  // what each turns into
  const levelOf = (who: string) => (who === 'me' ? char.level : party.find((m) => m.character === who)?.card?.level ?? 20), formOn = (who: string) => shape && formFor(forms[who], shape, reg, levelOf(who), who === 'me' ? char : undefined)
  // shared out: at first each gets what they're missing
  const missing: Record<string, number> = { me: Math.max(0, comp.stat('hp') - (char.hp.current ?? comp.stat('hp'))), ...Object.fromEntries(party.map((m) => [m.character, Math.max(0, (m.card?.max ?? 0) - (m.card?.hp ?? 0))])) }, share = { ...missing, ...amounts }
  const pool = def.split ? roll(untyped(rolls.parts.find((p) => p.heal)?.heal ?? '0'), '').total : 0, over = def.split && (to.me ? share.me : 0) + to.party.reduce((n, x) => n + share[x], 0) + (to.others ? share.others ?? 0 : 0) > pool
  // what it uses up
  const [comps, setComps] = useState<Record<number, string>>({}), uses = held ? [] : componentsUsed(char, reg, s, comps), takes = held || s.item || settingsOf(char, reg).options.spellComponents === false ? [] : costlyOf(def.material, def.costs).map((x, i) => ({ x, i, fits: x.used ? fitsFor(char, reg, x) : [] })).filter((x) => x.fits.length)
  const once = useRef<Partial<Record<'heal' | 'temp', number>>>({}), sent = useRef<Set<string>>(new Set()), formIds = useRef<string[]>([])
  const [brings, setBrings] = useState<Summoned[] | null>(null), choice = def.summons && !s.item?.on ? summonOptions(char, reg, s, comp, level) : undefined, summon = choice && (brings && fitsChoice(brings, choice) ? brings : choice.start)
  // longer than an Action: begun now and cast once the time has gone by, or on your own the time goes by at once
  const rounds = held || long || s.item?.on ? 0 : castRounds(def, pay.by === 'ritual'), begins = rounds > 0 && (!!char.turnBased || !!reg.campaign?.time), castTime = rounds ? span(rounds * ROUND) : ''
  const stops = held ? (slotLeft(char, comp, 'reaction') ? [] : ['No Reactions left this turn']) : castStops(char, comp, reg, s, way?.pay, blockedEffects(comp, reg).get('concentrating')).concat(begins && char.turnBased && !slotLeft(char, comp, 'action') ? ['No Actions left this turn'] : [])
  const none = !held && !way ? ways.map((w) => w.why).filter(Boolean)[0] : undefined
  const out = !held && !way ? (ways.length ? (s.item ? `Can't: ${none}` : 'No uses left') : 'No spell slots left') : ''

  // this cast only: how it's rolled, and what's added
  const first = rolls.parts[0], hits = !!first?.attack && !quiet, [tweaks, setTweaks] = useState<Tweaks>(PLAIN)
  /** `reroll`: the same attack rolled again, which isn't another attack */
  const rollAll = (reroll = false) => {
    const list = rollSpell({ s: { ...s, def }, rolls, char, comp, reg, mode: roller.mode, change: changesOf(tweaks) })
    for (const r of resultsOf(list)) roller.push(r)
    if (reroll) return list
    if (hits) onAct('attack', `your ${def.name} attack roll`)
    for (const h of list) if (h.hit) onRoll(attackKeys(first, s.ability), `your ${def.name} attack roll`)
    return list
  }
  /** What the attacks lead to: life drained, or another target. */
  const after = (list: SpellHit[]) => afterHits({ def, list, level, spell: def.name, again: () => rollAll(), onHeal: (n) => update((c) => because(c, heal(c, n, comp.stat('hp'), reg), def.name, { max: comp.stat('hp') })) })
  const [rolled, setRolled] = useState<Rolled | null>(null)
  const adds = { hit: tweaks.hit.trim(), damage: tweaks.damage }
  const rollOnly = () => { const list = rollAll(); setRolled((r) => ({ list, earlier: r ? [r.list, ...r.earlier].slice(0, 5) : [], cast: r?.cast ?? false, extra: r?.extra, heals: r?.heals, applied: adds })) }
  const damageAgain = (h: SpellHit) => { const d = h.damage; return d && rollDamage(d.hit?.expr ?? d.expr, d.label.replace(' (Crit)', ''), h.crit, char, reg) }
  /** A hit with its attack roll changed: a critical hit or a miss now, and its damage to match. */
  const rehit = (h: SpellHit, hit: RollResult): SpellHit => {
    const crit = tweaks.crit || hit.natural === 20, miss = hit.natural === 1 && !crit
    const damage = miss || !h.dmg ? undefined : h.damage && crit === h.crit ? h.damage : rollDamage(h.dmg.expr, h.dmg.label, crit, char, reg)
    if (damage && damage !== h.damage) roller.push(damage)
    return { ...h, hit, crit, miss, damage }
  }
  /** Its attack rolled again, as Roll and Add are now. */
  const attackAgain = (h: SpellHit): SpellHit => {
    if (!h.hit || !first) return h
    const ch = changesOf(tweaks), t = d20Test(comp, ch.mode ?? roller.mode, s.hit.total + (ch.toHit ?? 0), attackKeys(first, s.ability)), hit = roll(`${t.expr}${ch.hitDice ?? ''}`, `${h.name} attack${t.suffix}`)
    roller.push(hit)
    return rehit(h, hit)
  }
  const damageMore = (expr: string, h: SpellHit) => rollDamage(expr, `${h.name}: added`, h.crit, char, reg)
  /** Rolled once for everyone, and not again when sending it has to be tried again. */
  const amount = (k: 'heal' | 'temp') => {
    const p = rolls.parts.find((x) => x[k])
    if (!p || once.current[k] !== undefined) return once.current[k] ?? 0
    const r = roll(untyped(p[k]!), `${p.name && p.name !== def.name ? `${def.name}: ${p.name}` : def.name}${k === 'heal' ? ' healing' : ': Temporary Hit Points'}`)
    roller.push(r)
    return (once.current[k] = Math.max(0, r.total))
  }
  const what = (n: number): CastWhat => {
    const temp = amount('temp'), rounds = use.effect ? def.rounds ?? effectDef(reg, use.effect)?.duration : undefined
    const effect = dicey && use.effect ? spellEffectId(def, level, pick, 0, amountNow()) : use.effect
    return { name: def.name.slice(0, 80), ...(effect ? { effect } : {}), ...(rounds ? { rounds } : {}), ...(n ? { heal: n } : {}), ...(temp ? { temp } : {}) }
  }
  /** On the sheets of those picked in the party, with your own among them. */
  const send = async () => {
    const all = [...(to.me ? [reg.party!.character] : []), ...to.party]
    if (shape) {
      for (const [i, x] of all.entries()) if (!sent.current.has(x)) { await castOn(campaign!.id, char.id, [x], { ...what(0), effect: spellEffectId(def, level, formOn(x === reg.party!.character ? 'me' : x)) }, !!def.concentration, formIds.current[i] ??= i ? crypto.randomUUID() : castId); sent.current.add(x) }
      return
    }
    if (!def.split) return castOn(campaign!.id, char.id, all, what(heals ? amount('heal') : dicey ? amountNow() : 0), !!def.concentration, castId)
    for (const x of to.party) if (share[x] > 0 && !sent.current.has(x)) { await castOn(campaign!.id, char.id, [x], what(share[x]), false, crypto.randomUUID()); sent.current.add(x) }
  }
  /** Those in its area, after the roll. */
  const healArea = async (n: number, name: string, t: Targets) => {
    if (t.party.length) await castOn(campaign!.id, char.id, t.party, { name: name.slice(0, 80), heal: n }, false, crypto.randomUUID())
    if (t.me) update((c) => because(c, heal(c, n, comp.stat('hp'), reg), name, { max: comp.stat('hp') }))
  }
  /** Who it's on, for keeping track of it. */
  const whom = (self: boolean, on?: string) => (any ? [on ?? (self ? 'yourself' : ''), to.others ? (to.others === 1 ? 'someone else' : `${to.others} others`) : ''].filter(Boolean).join(', ') || undefined : undefined)
  /** `on`: who has it instead, when what it gives went on their sheets. */
  const cast = (self: boolean, on?: string, ended?: { text: string; beat: OnThem[] }) => {
    const id = castId, st = settingsOf(char, reg)
    onAct('spell', `casting ${def.name}`)
    if (def.components?.includes('V') && !s.item) onAct('verbal', `casting ${def.name}`)
    // rolled even when it's only for someone without a sheet
    const local = !on && !s.item?.on, rolledHeal = local && dicey ? amountNow() : local && heals && !def.split ? amount('heal') : 0, rolledTemp = local && temps ? amount('temp') : 0
    const healed = def.split ? (to.me ? share.me : 0) : self ? rolledHeal : 0, temp = self ? rolledTemp : 0
    const list = s.item?.on || quiet ? [] : rollAll()
    const how = { pay, level, pick: shape ? formOn('me') : pick, self, others: !!on, id: on && formIds.current.length ? formIds.current.join(',') : id, type: natures ? nature : type, to: def.onWeapon ? on ?? (arm?.who === 'other' ? "someone else's weapon" : undefined) : whom(self, on), weapon: arm?.who === 'me' ? arm.uid : undefined, readied: !!held, uses, summon, amount: local ? amountNow() : 0 }
    if (s.item && !held && lastCharge(s.item.it, char, castSpell(char, comp, reg, s, how), s.item.uid)) roller.push(roll('1d20', `${s.item.it.name}: last charge`))
    update((c) => {
      let next = castSpell(held ? held.over(c) : long ? dropLong(c) : rounds ? passTime(c, rounds * ROUND, reg) : c, comp, reg, s, how)
      if (healed > 0) next = heal(next, healed, on || !lasts ? comp.stat('hp') : compute(next, reg).stat('hp'), reg)
      if (self && fixes) next = restore(next, def, pick, level, reg, comp.stat('hp'))
      if (self && def.dispels) next = [undefined, ...ended?.beat.map((x) => x.spell) ?? []].reduce<Character>((x, spell) => dispel(x, reg, level, spell), next)
      if (temp > 0) next = { ...next, hp: gainTemp(next.hp, tempModeOf(st.options), temp, def.name) }
      return because(c, next, def.name, { max: comp.stat('hp') })
    })
    const saves = rolls.parts.find((p) => p.save && !p.damage)
    say(`${s.item?.on ? 'Ended' : 'Cast'} ${def.name}${def.level && level > def.level ? ` at level ${level}` : ''}${pay.by === 'ritual' ? ' as a Ritual' : ''}${rounds ? ` (${castTime})` : ''}${on ? ` on ${on}` : ''}${saves ? `: ${saveText(reg, saves, s.dc.total)}` : ''}${ended ? `: ${ended.text}` : ''}`, !!on)
    const lights = area ? rolls.parts.filter((p) => p.heal).map((p) => { const name = p.name ?? def.name, r = roll(untyped(p.heal!), `${def.name}: ${name}`); roller.push(r); return { name, r } }) : []
    const got = s.item?.on ? [] : tablesFor(def.tables, pick).map((t) => ({ t, first: rollTable(t, def.name, pick) }))
    for (const x of got) pushAll(x.first, roller.push)
    const extra = <>{got.map(({ t, first }, i) => <TableResults key={i} spell={def.name} table={t} first={first} pick={pick} reg={reg} dc={s.dc.total} push={roller.push} />)}
      {!s.item?.on && def.aside?.map((p) => <div key={p.name} className="sp-odds-line"><div><strong>{p.name}</strong>{p.save && <small className="muted block">{saveText(reg, p, s.dc.total)}</small>}{p.check && (() => { const t = d20Test(comp, roller.mode, comp.stat(s.ability), K.check(s.ability)); return <span className="block"><RollOnce expr={t.expr} label={`${def.name}: ${p.name}${t.suffix}`} push={roller.push} /></span> })()}{p.damage && <span className="block"><RollOnce expr={p.damage} label={`${def.name}: ${p.name}`} push={roller.push} /></span>}</div></div>)}</>
    // what it rolled, under the menu, where it can still be changed
    if (hits || !!def.afflicts?.length || list.some((h) => h.damage) || list.length > 1 || lights.length || got.length || (def.aside && !s.item?.on)) setRolled({ list, earlier: [], cast: true, extra, applied: adds, heals: lights.map(({ name, r }) => ({ name, roll: r, more: <HealArea amount={r.total} party={party} onHeal={(t) => healArea(r.total, name, t)} /> })) })
    else onDone()
  }
  // Dispel Magic: what's on them, and a check for each spell above the slot's level, made once
  const onThem = !def.dispels ? [] : to.party.length ? spellsAmong(reg, (party.find((m) => m.character === to.party[0])?.card?.tags ?? []).flatMap((t) => (t.id?.startsWith('e:') ? [t.id.slice(2)] : []))) : to.me ? spellsAmong(reg, char.activeEffects ?? []) : []
  const checks = useRef<Record<string, number>>({}), checkFor = (what: string) => {
    if (checks.current[what] !== undefined) return checks.current[what]
    const t = d20Test(comp, roller.mode, comp.stat(s.ability), K.check(s.ability)), r = roll(t.expr, `${def.name}: ${what}${t.suffix}`)
    roller.push(r); return (checks.current[what] = r.total)
  }
  const dispelIt = async () => {
    const who = to.party[0], name = party.find((m) => m.character === who)?.name, low = onThem.filter((x) => x.level <= level), high = onThem.filter((x) => x.level > level)
    const beat: OnThem[] = high.filter((x) => checkFor(x.name) >= 10 + x.level), over = [...low, ...beat]
    if (who) for (const [key, effect] of [...(low.length ? [['', spellEffectId(def, level)]] : []), ...beat.map((x) => [x.spell, `spell:${def.id}~${x.spell}@${level}`])]) if (!sent.current.has(key)) { await castOn(campaign!.id, char.id, [who], { name: def.name, effect }, false, crypto.randomUUID()); sent.current.add(key) }
    const free = to.others ? checkFor('ability check') - 10 : 0
    return { on: name, over, text: to.others ? `spells up to level ${Math.min(9, Math.max(level, free))} end` : over.length ? `${over.map((x) => x.name).join(', ')} ended` : 'nothing ended', beat }
  }
  /** Begin it: the time is for later, and the spell, with what it's paid with, comes once it's done. */
  const begin = () => {
    update((c) => startLong(c, comp, reg, { spell: s.key, name: def.name, rounds, ...(pay.by === 'ritual' ? { ritual: true } : {}) }))
    say(`Began casting ${def.name}${pay.by === 'ritual' ? ' as a Ritual' : ''}: ${char.turnBased ? `${Math.ceil(rounds)} rounds, an Action each turn` : castTime}`)
    onDone()
  }
  const go = () => {
    if (begins) return begin()
    if (def.dispels) {
      let d: Awaited<ReturnType<typeof dispelIt>> | undefined
      return void task.run(async () => { d = await dispelIt() }).then((ok) => { if (ok && d) cast(to.me, d.on, d) })
    }
    if (armOf) {
      const to = `${party.find((m) => m.character === armOf)?.name ?? 'someone'}'s ${arm!.uid === '?' ? 'weapon' : arm!.name}`
      return void task.run(() => castOn(campaign!.id, char.id, [armOf], what(0), !!def.concentration, castId)).then((ok) => { if (ok) cast(false, to) })
    }
    if (!to.party.length) return cast(to.me)
    const names = [...(to.me && !def.split ? ['yourself'] : []), ...party.filter((m) => to.party.includes(m.character)).map((m) => m.name)].join(', ')
    void task.run(send).then((ok) => { if (ok) cast(false, names) })
  }
  const chips = <T,>(label: string, list: { v: T; name: string; why?: string }[], on: (v: T) => boolean, set: (v: T) => void) => (
    <div className="cast-line"><span>{label}</span><span className="cast-kinds">{list.map((x, i) => <button type="button" key={i} className={`role-chip ${on(x.v) ? 'on' : ''}`} aria-pressed={on(x.v)} disabled={!!x.why} title={x.why || undefined} onClick={() => set(x.v)}>{x.name}</button>)}</span></div>)
  const shown = { ...s, def }
  return (
    <div className="sp-cast">
      <CastFacts s={shown} comp={comp} />
      <CastDoes s={shown} rolls={rolls} hit={(p) => <HitOrDc {...{ s, comp, reg, roller }} r={p} onHit={quiet ? undefined : rollOnly} />} />
      <CastText s={shown} rolls={rolls} />
      {!held && ways.length > 1 && (s.item ? chips('Charges', ways.map((w) => ({ v: w.pay, name: w.label, why: w.why })), (v) => !!way && samePay(v, way.pay), setPicked) : <PayPick ways={ways} value={way?.pay} set={setPicked} />)}
      {types && types.length > 1 && chips('Damage type', types.map((v) => ({ v, name: v[0].toUpperCase() + v.slice(1) })), (v) => v === type, setType)}
      {def.picks && (def.picks.length > 8 ? <div className="cast-line"><span>Choose</span><select aria-label="Choose" value={pick} onChange={(e) => setPick(e.target.value)}>{def.picks.map((v) => <option key={v} value={v}>{pickName(reg, def, v)}</option>)}</select></div>
        : chips('Choose', def.picks.map((v) => ({ v, name: pickName(reg, def, v) })), (v) => v === pick, setPick))}
      {castWays && chips('Cast as', castWays.map((v) => ({ v, name: v })), (v) => v === castWay, setCastWay)}
      {natures && chips('Damage type', natures.map((v) => ({ v, name: v === 'normal' ? "The weapon's own" : v[0].toUpperCase() + v.slice(1) })), (v) => v === nature, setNature)}
      {def.onWeapon && !s.item?.on && <WeaponPick {...{ def, party, own: arms, value: arm, set: setArm }} />}
      {any && !s.item?.on && <TargetPick value={to} set={setTo} limit={limit} party={party} own={{ hp: char.hp.current ?? comp.stat('hp'), max: comp.stat('hp') }} notMe={notMe} wont={wont} />}
      {shape && [...(to.me ? ['me'] : []), ...to.party].map((who) => <FormPick key={who} rule={shape} reg={reg} level={levelOf(who)} char={who === 'me' ? char : undefined} value={formOn(who)} set={(id) => setForms({ ...forms, [who]: id })} name={countOf(to) > 1 ? who === 'me' ? 'Your form' : `${party.find((m) => m.character === who)?.name}'s form` : 'Form'} />)}
      {def.dispels && !to.others && <div className="cast-line"><span>Spells on {to.me ? 'you' : party.find((m) => m.character === to.party[0])?.name}</span><span>{onThem.map((x) => <span key={x.id} className="block">{x.name} <small className="muted">level {x.level}{x.level > level ? `, DC ${10 + x.level} check` : ''}</small></span>)}{!onThem.length && <small className="muted">None</small>}</span></div>}
      {def.dispels && !!to.others && <small className="muted">Spells above level {level} need an ability check, DC 10 + the spell's level</small>}
      {choice && <SummonPick choice={choice} value={summon!} set={setBrings} />}
      {def.split && <ShareHeal value={to} party={party} pool={pool} amounts={share} set={setAmounts} />}
      {!s.item?.on && !quiet && <RollTweaks part={first} rolls={rolls} {...{ tweaks, setTweaks }} />}
      {rolled && <SpellResult spell={def.name} rolled={rolled} set={setRolled} now={adds} again={() => rollAll(true)} damageAgain={damageAgain} attackAgain={attackAgain} rehit={rehit} damageMore={damageMore} push={roller.push} after={after}
        inspired={comp.activeEffects.includes('inspired') ? char.inspirationDie ?? 6 : undefined} spendInspiration={() => update((c) => ({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => x !== 'inspired') }))} />}
      {rolled && !!def.afflicts?.length && <div className="cast-give"><SpellGive def={def} targets={rolls.targets} {...{ char, comp, reg, roller }} /></div>}
      {takes.map(({ i, fits }) => <label key={i} className="cast-line"><span>Uses up</span><select value={comps[i] ?? fits[0].e.uid} onChange={(e) => setComps({ ...comps, [i]: e.target.value })}>
        {fits.map((f) => <option key={f.e.uid} value={f.e.uid}>{f.n > 1 ? `${f.n} × ` : ''}{f.it.name} ({[f.it.cost, `${f.e.qty} left`].filter(Boolean).join(', ')})</option>)}<option value="">Nothing</option></select></label>)}
      {out && !rolled && <small className="hot-why">{out}</small>}
      {!rolled && stops.map((x) => <small key={x} className="hot-why">{x}</small>)}
      {(def.concentration || begins) && char.concentratingOn && !held && !long && !s.item?.on && <ConcWarning on={char.concentratingOn.name} />}
      {rolled ? <div className="row cast-go">
        <button type="button" className="hot-go on" autoFocus onClick={onDone}>Done</button>
        {(hits || rolled.list.some((h) => h.damage)) && <button type="button" title="Doesn't cast it again, such as for an attack on a later turn" onClick={rollOnly}>Roll again without casting</button>}
      </div> : <div className="row cast-go">
        <button type="button" className="hot-go on" autoFocus disabled={task.busy || (!!choice?.options.length && !summon?.length) || (!!def.onWeapon && !s.item?.on && !arm) || (any && !s.item?.on && (!countOf(to) || countOf(to) > limit || over))} onClick={go}>{s.item?.on ? 'End spell' : stops.length || out ? `${begins ? 'Begin casting' : 'Cast'} anyway${rounds ? ` · ${castTime}` : ''}` : begins ? `Begin casting · ${castTime}` : pay.by === 'ritual' ? `Cast as Ritual${rounds ? ` · ${castTime}` : ''}` : rounds ? `Cast · ${castTime}` : 'Cast'}</button>
        {hits && !held && !s.item?.on && <button type="button" title="Doesn't cast it again, such as for an attack on a later turn" onClick={rollOnly}>Roll without casting</button>}
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>}
      {task.error && <p className="err small" role="alert">{task.error}</p>}
    </div>
  )
}
