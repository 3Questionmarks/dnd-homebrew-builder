import { useSettled } from '../dice3d'
import { DamagePick } from './DamagePick'
import { withDamage } from './damageChoice'
import { AttackReactions } from './AttackReactions'
import { GiveConditions } from './GiveConditions'
import { useEffect, useMemo, useRef, useState } from 'react'
import { compute, type Computed, type ComputedAttack } from '../engine/compute'
import { itemSpellId } from '../engine/itemSpells'
import { addDamage, bonusInput, bonusOf, critRuleOf, diceOf, mergeSplit, rerollDie, roll, rollHit, signed, type RollResult } from '../engine/dice'
import { settingsOf } from '../engine/settings'
import type { Character, Registry } from '../engine/types'
import type { Roller } from '../App'
import { bonusText, d20Test, K, RollTags, useHolding } from './rolls'
import { attacked } from '../engine/equipment'
import { ammoCounts, fire, isSpecial, noAmmo, setFaded, shotsFor, type Shot } from '../engine/ammo'
import { findOut } from '../online/party'
import { against, attackHits, beforeText, foesOf, hitOptions, isBefore, isPress, withShot, type HitOption } from '../engine/hits'
import { flip, takeHitExtra } from './hitExtra'
import { put, useGear } from './useGear'
import { slotLeft, spendSlot, takeAttack } from '../engine/actions'
import { DiceDetail, RollTotal, SplitTotals } from './DiceDetail'
import type { RollMode } from '../engine/dice'
import { ItemText } from './ItemText'
import { damageTip, hitTip } from './calcTip'
import { itemOf } from '../engine/compute'
import { tell } from './Ask'
import { RichCtx, RichDoc } from './RichText'
import { DmgFormula } from './DmgText'
import { ConcWarning } from './ConcWarning'
import { inBody } from './InBody'
import { bestPay, castSpell, castStops, hitSpells, samePay, spellsOf, waysToPay, type HitSpell, type Pay } from '../engine/spells'
import { blockedEffects } from './changeLog'
import { saveText } from './spells/show'

type Rider = Computed['riders'][number]
/** a roll's detail is the formula, then the dice as rolled: show the rolled line(s) */
const lines = (d: string) => { const ls = d.split('\n'); return ls.length > 1 ? ls.slice(1) : ls }

const on20 = (h: HitOption) => (h.on20 === 20 ? 'A 20' : `${h.on20} or higher`)
/** " (+2d10 radiant, DC 15 Wisdom save or Prone)" */
const hitWords = (h: HitOption) => { const t = [h.dice && `+${h.dice}`, h.save].filter(Boolean).join(', '); return t && ` (${t})` }

const KIND_NAME = { action: 'Action', bonus: 'Bonus Action', reaction: 'Reaction' } as const

/** The piece that's fired, as what it really is if it only looked like that. */
export const trueShot = async <T extends Shot | undefined>(reg: Registry, comp: Computed, s: T): Promise<T | Shot> => {
  const now = s && await findOut(reg, s.e).catch(() => null), it = now && itemOf(reg, now)
  if (!it) return s
  tell(`It was really ${it.name}`, <RichCtx.Provider value={{ reg, comp }}><RichDoc text={it.description ?? ''} /></RichCtx.Provider>)
  return { it, e: now }
}

/**
 * The Attack menu: pick a weapon, tick any extras (maneuvers, Sneak Attack…), and roll the attack and its damage together.
 * Extras you decide on after seeing the roll (on a hit, or a miss for Precision Attack) can be added afterwards.
 */
export function AttackMenu({ char, update, comp, reg, roller, onAct, onClose, gripOf, foes, setFoes, initialUses = 'action', initialAttack, initialSpell, only, inline, onAttacked }: {
  /** just this attack with this grip, inside something else (the hotbar) */ only?: { name: string; two?: boolean }; /** drawn where it is, not as a panel over the page */ inline?: boolean; onAttacked?: () => void
  char: Character; update: (fn: (c: Character) => Character) => void; comp: Computed; reg: Registry; roller: Roller
  /** what the weapons are used against, as "weapon:what" */ foes: Set<string>; setFoes: (s: Set<string>) => void
  onAct: (event: string, what: string) => void; onClose: () => void; /** how a Versatile weapon is held, and whether two hands can */ gripOf: (uid: string) => { two: boolean; can: boolean }; initialUses?: 'action' | 'bonus' | 'reaction' | 'free'; /** the attack it opens on, by name */ initialAttack?: string; /** a spell to cast on the hit, by its key */ initialSpell?: string
}) {
  const pickedFor = (w: ComputedAttack) => against(w, (n) => foes.has(`${w.name}:${n}`), comp), attacks = comp.attacks.filter((a) => a.toHit !== null).map(pickedFor)
  const [pick, setPick] = useState((attacks.find((x) => x.name === (only?.name ?? initialAttack)) ?? attacks.find((x) => x.name === char.defaultAttack) ?? attacks[0])?.name ?? '')
  // a spell that is an attack with the weapon (True Strike), and whether it deals its own damage type
  const strikes = spellsOf(char, comp, reg).filter((s) => s.def.onWeapon?.strike), [striking, setStriking] = useState(strikes.some((s) => s.key === initialSpell) ? initialSpell! : ''), [ownType, setOwnType] = useState(true)
  const plain0 = attacks.find((x) => x.name === pick) ?? attacks[0], canStrike = !!plain0?.itemUid && plain0.proficient, strike = canStrike ? strikes.find((s) => s.key === striking) : undefined
  const struckId = strike && itemSpellId(strike.def, plain0.itemUid!, strike.def.level, ownType ? strike.def.onWeapon!.type : undefined, { ability: strike.ability, level: char.level })
  const struck = useMemo(() => (struckId ? compute({ ...char, activeEffects: [...(char.activeEffects ?? []), struckId] }, reg) : undefined), [struckId, char, reg]), from = struck ?? comp
  const bare = struck ? pickedFor(struck.attacks.find((w) => w.name === plain0.name && w.itemUid === plain0.itemUid) ?? plain0) : plain0
  // the grip picked for this attack, or else how it's held
  const [grip, setTwo] = useState<boolean | null>(only?.two ?? null), held2 = bare?.itemUid ? gripOf(bare.itemUid) : { two: false, can: true }, two = held2.can && (grip ?? held2.two)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  // Advantage / Disadvantage for this attack ('auto' = the top-right toggle, or Shift / Ctrl held while clicking Roll), and a forced crit
  const [mode, setMode] = useState<'auto' | RollMode>('auto')
  const [forceCrit, setForceCrit] = useState(false)
  const forcedRef = useRef(false), resRef = useRef<HTMLElement>(null)
  // one-off changes for this attack: +bonus or a set total to hit; extra damage, or damage replaced
  const [hitAdd, setHitAdd] = useState(''), [hitSet, setHitSet] = useState(''), [dmgAdd, setDmgAdd] = useState(''), [dmgSet, setDmgSet] = useState('')
  const [note, setNote] = useState('')
  // a number, or more damage, added once the roll's seen
  const [lateHit, setLateHit] = useState(''), [lateDmg, setLateDmg] = useState('')
  // spells cast on the hit: those picked beforehand, and the slot for each
  const [spells, setSpells] = useState<Set<string>>(new Set(initialSpell ? [initialSpell] : [])), [slots, setSlots] = useState<Record<string, Pay>>({})
  const [uses, setUses] = useState<'action' | 'bonus' | 'reaction' | 'free'>(initialUses)
  const held = useHolding(), gear = useGear({ char, update, comp, reg })
  // the ammunition picked for this weapon, by its place in the inventory. Where all of it counts, the ordinary kind until one's picked
  const [ammo, setAmmo] = useState(''), counted = ammoCounts(char, reg), shots = shotsFor(char, reg, bare?.ammo), picked = shots.find((x) => x.e.uid === ammo) ?? (counted && !bare?.makesAmmo && shots[0] && !isSpecial(shots[0]) ? shots[0] : undefined)
  // the weapon with what the ammunition in it is better against
  const own = from.attacks.find((w) => w.name === bare?.name && w.itemUid === bare.itemUid), a0 = own && picked?.it.onHit ? pickedFor(withShot(own, picked.it)) : bare
  // the damage picked, for an attack that deals one of several
  const [dmgPick, setDmgPick] = useState(0), a = withDamage(a0, dmgPick)
  const none = noAmmo(char, reg, a ?? {}) || (counted && !a?.makesAmmo && shots.length && !picked ? 'no ammunition picked' : '')
  const [res0, setRes] = useState<{ a: ComputedAttack; shot?: Shot; faded?: boolean; hit: RollResult; dmg: RollResult; crit: boolean; added: { name: string; total: number; to: string; split?: RollResult['split'] }[]; /** the damage, while it hasn't been rolled */ later?: { expr: string; extras: Rider[] }; /** groups of extras one has been picked from */ groups?: string[]; hitHist?: RollResult[]; dmgHist?: RollResult[] } | null>(null)
  // a reroll keeps the old numbers on show until the dice stop; the first roll shows nothing till then
  const { shown: resShown, waiting: resWaiting } = useSettled(res0), res = resShown ?? res0, resHide = resWaiting && !resShown
  // a new roll: brought into sight, as the menu above it can be long
  useEffect(() => { resRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }) }, [res?.hit])
  const st = settingsOf(char, reg)
  const crit = critRuleOf(st.options)
  const baseCrit = comp.stat('critRange') || 20
  const critOf = (w?: ComputedAttack) => (w && char.attackOverrides?.[w.name]?.critRange) || Math.min(baseCrit, w?.crit ?? 20)

  const used = char.turnUsed ?? {}
  const left = (r: Rider) => {
    if (!r.resource) return Infinity
    const res = comp.resources.find((x) => x.name === r.resource)
    return res ? res.max - (char.resourcesUsed[res.name] ?? 0) : 0
  }
  const fits = (r: Rider, w: ComputedAttack) =>
    (!r.weapons || r.weapons.some((p) => (p === 'ranged' ? w.ranged : p === 'melee' ? !w.ranged : w.properties?.includes(p)))) && (!r.ability || w.ability === r.ability)
  const why = (r: Rider, w: ComputedAttack) =>
    !fits(r, w) ? `Needs ${r.ability ? `a ${r.ability.toUpperCase()}-based attack` : (r.weapons ?? []).join(' or ') + ' weapon'}`
      : r.oncePerTurn && used[`rider:${r.name}`] ? 'Already used this turn'
      : left(r) <= 0 ? `No ${r.resource} left` : r.takes && !slotLeft(char, comp, r.takes) ? `No ${KIND_NAME[r.takes]} left` : ''
  const spend = (rs: Rider[]) => update((c0) => {
    const c = rs.reduce((n, r) => (r.takes ? spendSlot(n, comp, r.takes) : n), c0)
    const ru = { ...c.resourcesUsed }, tu = { ...(c.turnUsed ?? {}) }
    for (const r of rs) {
      if (r.resource) ru[r.resource] = (ru[r.resource] ?? 0) + 1
      if (r.oncePerTurn) tu[`rider:${r.name}`] = 1
    }
    return { ...c, resourcesUsed: ru, turnUsed: tu }
  })
  const mainType = (w: ComputedAttack) => (w.damageType ?? '').split(' + ')[0].trim()
  const damageRoll = (expr: string, label: string, isCrit: boolean) => rollHit(comp.damageDice(expr, a?.damageKeys ?? [], a ? mainType(a) : undefined), label, isCrit && crit)

  if (!a) return inBody(
    <div className="sd-backdrop" onClick={onClose}><aside className="sd-panel atk-menu" onClick={(e) => e.stopPropagation()}>
      <header><h3>Attack</h3><button className="linkish" onClick={onClose}>✕</button></header>
      <p className="muted">No attacks yet. Equip a weapon in Build → Equipment.</p>
    </aside></div>)

  const onHit = hitSpells(char, comp, reg, !!a.ranged, slots, blockedEffects(comp, reg).get('concentrating'))
  const spellSave = (x: HitSpell) => saveText(reg, { save: x.save }, x.s.dc.total)
  const slotPick = (x: HitSpell) => x.ways.length > 1 && <select aria-label={`Spell slot for ${x.s.def.name}`} value={x.ways.findIndex((w) => samePay(w.pay, x.way.pay))} onChange={(e) => setSlots({ ...slots, [x.key]: x.ways[+e.target.value].pay })}>{x.ways.map((w, i) => <option key={i} value={i}>{w.label}</option>)}</select>
  /** Cast it on the hit: pay for it, and roll what it adds. */
  const castOnHit = (x: HitSpell, isCrit: boolean) => {
    const { def } = x.s, out = x.damage ? damageRoll(x.damage, `${a.name}: ${def.name}`, isCrit) : undefined
    if (out) roller.push(out)
    onAct('spell', `casting ${def.name}`)
    if (def.components?.includes('V') && !x.s.item) onAct('verbal', `casting ${def.name}`)
    update((c) => castSpell(c, comp, reg, x.s, { pay: x.way.pay, level: x.way.level, id: crypto.randomUUID() }))
    return { name: def.name, total: out?.total ?? 0, to: out ? 'damage' : 'none', split: out?.split }
  }
  const riders = comp.riders
  const before = riders.filter((r) => r.when === 'before' || (r.when === 'hit' && r.to === 'damage'))
  /** The damage as it's set up now, and the extras in it. */
  const setUp = (shot?: Shot) => {
    const extras = before.filter((r) => chosen.has(r.name) && !why(r, a)), base = dmgSet.trim() || (two && a.altDamage ? a.altDamage : a.damage)
    return { extras, expr: addDamage([base, dmgSet.trim() || !shot?.it.bonus ? '' : String(shot.it.bonus), dmgAdd, ...extras.filter((r) => r.add && r.to !== 'attack').map((r) => r.add!)], mainType(a)),
      label: `${a.name} damage${two && a.altDamage ? ' (two-handed)' : ''}${extras.length ? ` + ${extras.map((r) => r.name).join(', ')}` : ''}` }
  }
  /** Only the damage, for an attack that was rolled some other way. It spends nothing but the extras. */
  const justDamage = () => {
    const { extras, expr, label } = setUp(picked)
    roller.push(damageRoll(expr, label, forceCrit))
    if (extras.length) spend(extras)
    setChosen(new Set()); setForceCrit(false); setNote('')
  }
  const go = async (force = false, only = false) => {
    if (none && !force) { setNote(none); return }
    const action = uses === 'action' && !strike, ready = await gear.drawn(a.itemUid, action)
    if (!ready) return
    // the attack uses your action (Extra Attack: several attacks per action)
    const pay = strike && bestPay(waysToPay(strike, ready.char, comp)), stop = strike && (pay ? castStops(ready.char, comp, reg, strike, pay.pay)[0] : 'No uses left')
    const take = !strike ? takeAttack(ready.char, comp, uses) : { ok: !stop, note: stop ? `can't cast ${strike.def.name} (${stop})` : `cast as ${strike.def.name}`, char: castSpell(ready.char, comp, reg, strike, { pay: pay?.pay ?? { by: 'none' }, level: pay?.level ?? strike.def.level, id: crypto.randomUUID() }) }
    if (!take.ok && !force) { setNote(take.note); return }
    const now = take.ok || strike ? take.char : ready.char
    update(put(comp.gear && action && !ready.note ? attacked(now) : now))
    setNote([take.ok ? take.note : `rolled without an action (${take.note})`, ready.note].filter(Boolean).join(' · '))
    if (strike) onAct('spell', `casting ${strike.def.name}`)
    onAct('attack', `your ${a.name} attack roll`)
    const shot = await trueShot(reg, comp, picked)
    const added = bonusOf(hitAdd), toHit = hitSet.trim() !== '' && !isNaN(+hitSet) ? +hitSet : a.toHit! + added.flat + (shot?.it.bonus ?? 0)
    const critRange = critOf(a)
    const t = d20Test(comp, mode === 'auto' ? roller.mode : mode, toHit, K.attackOf(a), a.adv, a.dis)
    const hit = roll(`${t.expr}${hitSet.trim() !== '' && !isNaN(+hitSet) ? '' : added.dice}`, `${strike ? `${strike.def.name}: ` : ''}${a.name} attack${shot && isSpecial(shot) ? ` with ${shot.it.name}` : ''}${t.suffix}`)
    roller.push(hit)
    forcedRef.current = forceCrit
    const isCrit = forceCrit || (hit.natural ?? 0) >= critRange
    const { extras, expr, label } = setUp(shot), missed = hit.natural === 1 && !forceCrit
    const dmg = missed || only ? null : damageRoll(expr, label, isCrit)
    if (dmg) { roller.push(dmg); if (extras.length) spend(extras) }
    const faded = shot?.it.fades === 'hit' && (hit.natural !== 1 || forceCrit)
    if (shot) update((c) => fire(c, reg, shot, faded))
    onAttacked?.()
    const cast = missed || only ? [] : onHit.filter((x) => spells.has(x.key) && !x.stop).map((x) => castOnHit(x, isCrit))
    setSpells(new Set())
    setRes({ a, shot, faded, hit, dmg: dmg ?? { ...hit, total: 0, detail: 'A natural 1 always misses', split: undefined, label }, crit: isCrit, added: [...extras.map((r) => ({ name: r.name, total: 0, to: 'pre' })), ...cast], later: only && !missed ? { expr, extras } : undefined })
    setChosen(new Set()); setForceCrit(false)
  }
  const addLate = (to: 'attack' | 'damage') => {
    if (!res) return
    const name = `Added${res.added.some((x) => x.name.startsWith('Added')) ? ` ${res.added.length + 1}` : ''}`
    if (to === 'attack') {
      const expr = lateHit.trim().replace(/^\+\s*/, '')
      if (!expr) return
      const r = roll(expr, `${res.a.name} attack: added`)
      if (/d/i.test(expr)) roller.push(r)
      setRes({ ...res, added: [...res.added, { name, total: r.total, to }] }); setLateHit(''); return
    }
    if (!lateDmg.trim()) return
    const out = damageRoll(addDamage([lateDmg.trim()], mainType(res.a)), `${res.a.name}: added`, res.crit)
    roller.push(out)
    setRes({ ...res, added: [...res.added, { name, total: out.total, to, split: out.split }] }); setLateDmg('')
  }
  const rollLater = () => {
    if (!res?.later) return
    const { expr, extras } = res.later, dmg = damageRoll(expr, res.dmg.label, res.crit)
    roller.push(dmg)
    if (extras.length) spend(extras)
    setRes({ ...res, dmg, later: undefined })
  }
  const after = (r: Rider) => {
    if (!res || !r.add) return
    const toAttack = r.to === 'attack'
    const out = toAttack ? roll(r.add, `${res.a.name} attack: ${r.name}`) : damageRoll(addDamage([r.add], mainType(res.a)), `${res.a.name}: ${r.name}`, res.crit)
    roller.push(out)
    spend([r])
    setRes({ ...res, added: [...res.added, { name: r.name, total: out.total, to: toAttack ? 'attack' : 'damage', split: out.split }] })
  }

  const hitTotal = res ? res.hit.total + res.added.filter((x) => x.to === 'attack').reduce((n, x) => n + x.total, 0) : 0
  const dmgTotal = res ? res.dmg.total + res.added.filter((x) => x.to === 'damage').reduce((n, x) => n + x.total, 0) : 0
  const plain = (total: number) => [{ type: 'other', total }]
  const dmgSplit = res ? mergeSplit([...(res.dmg.split ?? plain(res.dmg.total)), ...res.added.filter((x) => x.to === 'damage').flatMap((x) => x.split ?? plain(x.total))]) : []
  // one type: name it (a type of the user's own isn't in the formula, so it comes from the attack)
  const oneType = dmgSplit.length === 1 ? (dmgSplit[0].type === 'other' && res ? mainType(res.a) : dmgSplit[0].type) : ''
  const miss = res?.hit.natural === 1 && !res.crit, noDmg = miss || !!res?.later
  // Bardic Inspiration: add the die to the attack roll after seeing it (once, then it's used up)
  const die = char.inspirationDie ?? 6
  const inspired = !!res && comp.activeEffects.includes('inspired') && !res.added.some((x) => x.name === 'Bardic Inspiration')
  const spellsNow = res && !noDmg ? onHit.filter((x) => !res.added.some((y) => y.name === x.s.def.name)) : []
  const laters = res ? riders.filter((r) => (miss ? false : (r.when === 'hit' && !noDmg) || r.when === 'miss') && !res.added.some((x) => x.name === r.name)) : []

  // what the weapon and what it fired can do more on this hit; the weapon as it is now, as using one can take a charge
  const offered: { h: HitOption; shot?: boolean }[] = !res ? [] : [
    ...attackHits(char, comp, reg, attacks.find((w) => w.name === res.a.name && w.itemUid === res.a.itemUid) ?? res.a).map((h) => ({ h })),
    ...hitOptions(char, comp, reg, [res.shot?.it.onHit ?? []].flat().filter((h) => !isBefore(h)), mainType(res.a)).map((h) => ({ h, shot: true })),
  ].filter(({ h }) => (!h.on20 || (res.hit.natural ?? 0) >= h.on20) && !(h.group && (res.groups?.includes(h.group) || foesOf(res.a).some((f) => f.group === h.group && foes.has(`${res.a.name}:${f.name}`))) && !res.added.some((x) => x.name === h.name)))
  const addHit = (h: HitOption, shot?: boolean) => {
    if (!res) return
    const out = takeHitExtra(h, `${shot ? res.shot!.it.name : res.a.name}: ${h.name}`, { char, comp, reg, update, roller, damage: (expr, label) => damageRoll(expr, label, res.crit) })
    if (shot && res.shot!.it.fades === 'effect') update((c) => setFaded(c, reg, res.shot!, true))
    setRes({ ...res, groups: h.group ? [...(res.groups ?? []), h.group] : res.groups, added: [...res.added, { name: h.name, total: out?.total ?? 0, to: out ? 'damage' : 'none', split: out?.split }] })
  }

  const menu = <>
      <div className="atk-cols"><div className="atk-col">
        {!only && <div className="atk-weapons">
          {attacks.map((w) => (w === plain0 ? bare : w)).map((w) => (
            <button key={w.name} className={`atk-w ${w.name === a.name ? 'on' : ''}`} aria-pressed={w.name === a.name}
              onClick={() => { setPick(w.name); setTwo(null); setDmgPick(0); setRes(null); setNote('') }}>
              <strong><ItemText text={w.name} /></strong>
              <small><span {...hitTip(comp, w, { mode: mode === 'auto' ? roller.mode : mode })}>{signed(w.toHit!)}{(() => { const bt = bonusText(comp, K.attackOf(w)); return bt && <span className="in-bonus"> {bt.text}</span> })()} to hit</span><RollTags comp={comp} keys={K.attackOf(w)} extraAdv={w.adv} extraDis={w.dis} noBonus /> · <span {...damageTip(w, two && w.name === a.name)}><DmgFormula expr={two && w.name === a.name && w.altDamage ? w.altDamage : w.damage} /></span></small>
            </button>
          ))}
        </div>}
        <DamagePick a={a0} at={dmgPick} set={setDmgPick} />
        {a.altDamage && !only && (
          <div className="atk-opt">
            <span className="atk-opt-name">Grip <small className="muted">(versatile)</small></span>
            <div className="seg">
              <button className={!two ? 'on' : ''} aria-pressed={!two} onClick={() => setTwo(false)}>One-handed <small><DmgFormula expr={a.damage.split(' + ')[0]} /></small></button>
              <button className={two ? 'on' : ''} aria-pressed={two} disabled={!held2.can} title={held2.can ? undefined : 'Your other hand is full'} onClick={() => setTwo(true)}>Two-handed <small><DmgFormula expr={a.altDamage.split(' + ')[0]} /></small></button>
            </div>
          </div>
        )}
        {shots.length > 0 && (
          <label className="atk-opt">
            <span className="atk-opt-name">Ammunition</span>
            <select value={picked?.e.uid ?? ''} onChange={(e) => { setAmmo(e.target.value); setNote('') }}>
              {(!counted || !picked || a.makesAmmo) && <option value="">{a.makesAmmo ? 'Its own' : counted ? 'Choose one…' : `Ordinary ${a.ammo}`}</option>}
              {shots.map(({ it, e }) => <option key={e.uid} value={e.uid}>{it.name} ({e.qty})</option>)}
            </select>
          </label>
        )}
        {strikes.length > 0 && (
          <div className="atk-opt">
            <span className="atk-opt-name">Spell</span>
            <div className="seg">
              <button className={!strike ? 'on' : ''} aria-pressed={!strike} onClick={() => setStriking('')}>None</button>
              {strikes.map((s) => <button key={s.key} className={strike === s ? 'on' : ''} aria-pressed={strike === s} disabled={!canStrike} title={canStrike ? undefined : 'Needs a weapon you have proficiency with'} onClick={() => { setStriking(s.key); setNote('') }}>{s.def.name}</button>)}
            </div>
          </div>
        )}
        {strike?.def.onWeapon?.type && (
          <div className="atk-opt">
            <span className="atk-opt-name">Damage type</span>
            <div className="seg">
              <button className={ownType ? 'on' : ''} aria-pressed={ownType} onClick={() => setOwnType(true)}>{strike.def.onWeapon.type[0].toUpperCase() + strike.def.onWeapon.type.slice(1)}</button>
              <button className={!ownType ? 'on' : ''} aria-pressed={!ownType} onClick={() => setOwnType(false)}>The weapon's own</button>
            </div>
          </div>
        )}
      </div><div className="atk-col">
        {!strike && <div className="atk-opt">
          <span className="atk-opt-name">Uses</span>
          <div className="seg">
            {([['action', 'Action'], ['bonus', 'Bonus Action'], ['reaction', 'Reaction'], ['free', 'Nothing']] as const).map(([k, n]) => (
              <button key={k} className={uses === k ? 'on' : ''} aria-pressed={uses === k} onClick={() => { setUses(k); setNote('') }}
                title={k === 'action' ? `The Attack action${comp.attacksPerAction > 1 ? `: ${comp.attacksPerAction} attacks for one action (Extra Attack)` : ''}` : k === 'bonus' ? 'An attack a feature lets you make as a Bonus Action' : k === 'reaction' ? 'An Opportunity Attack, or another attack made as a Reaction' : "Doesn't spend anything (an attack something else grants)"}>{n}</button>
            ))}
          </div>
        </div>}
        <div className="atk-opt">
          <span className="atk-opt-name">Roll</span>
          <div className="seg">
            {(['disadvantage', 'auto', 'advantage'] as const).map((m) => {
              const lit = mode === m || (mode === 'auto' && m !== 'auto' && held === m)
              return <button key={m} className={`${lit ? 'on' : ''} ${m === 'advantage' ? 'adv' : m === 'disadvantage' ? 'dis' : ''}`} aria-pressed={mode === m}
                title={m === 'auto' ? 'Uses the roll toggle at the top right; hold Shift for Advantage or Ctrl for Disadvantage while clicking Roll' : undefined}
                onClick={() => setMode(m)}>{m === 'auto' ? 'Normal' : m === 'advantage' ? 'Advantage' : 'Disadvantage'}</button>
            })}
          </div>
        </div>
        <div className="atk-opt atk-crit">
          <span className="atk-opt-name">Critical hit</span>
          <span className="atk-crit-row"><button className={`switch ${forceCrit ? 'on' : ''}`} aria-label="Critical hit" aria-pressed={forceCrit} onClick={() => setForceCrit(!forceCrit)}><span /></button>
          <span className="atk-opt-name">Crits on</span>
          <span className="atk-crange">
            <input type="number" min={2} max={20} value={char.attackOverrides?.[a.name]?.critRange ?? ''} placeholder={String(baseCrit)}
              className={char.attackOverrides?.[a.name]?.critRange ? 'ovr-num' : ''}
              onChange={(e) => update((c) => { const all = { ...(c.attackOverrides ?? {}) }; const o = { ...(all[a.name] ?? {}) }; if (e.target.value === '') delete o.critRange; else o.critRange = Math.max(2, Math.min(20, +e.target.value)); all[a.name] = o; return { ...c, attackOverrides: all } })} />
            <span>{critOf(a) >= 20 ? '20 only' : `– 20`}</span>
          </span></span>
        </div>
        <details className="atk-mods" open={!!(hitAdd || hitSet || dmgAdd || dmgSet)}>
          <summary>Change this roll</summary>
          <div className="atk-mod-grid">
            <label>To hit +<input value={hitAdd} onChange={(e) => setHitAdd(bonusInput(e.target.value))} placeholder="e.g. 1d4" /></label>
            <label>or set to<input value={hitSet} onChange={(e) => setHitSet(e.target.value.replace(/[^-\d]/g, ''))} placeholder={signed(a.toHit!)} className={hitSet ? 'ovr-num' : ''} /></label>
            <label>Damage +<input value={dmgAdd} onChange={(e) => setDmgAdd(e.target.value)} placeholder="e.g. 1d6 fire" /></label>
            <label>or replace with<input value={dmgSet} onChange={(e) => setDmgSet(e.target.value)} placeholder={two && a.altDamage ? a.altDamage : a.damage} className={dmgSet ? 'ovr-num' : ''} /></label>
          </div>
          <small className="muted">For this attack only.</small>
        </details>

        {(before.length > 0 || foesOf(a).length > 0 || onHit.length > 0) && (
          <section>
            <h4>Add to this attack</h4>
            {foesOf(a).map((h) => (
              <label key={h.name} className="atk-rider">
                <input type="checkbox" checked={foes.has(`${a.name}:${h.name}`)} onChange={() => setFoes(flip(foes, `${a.name}:${h.name}`))} />
                <span><strong>{h.name}</strong> <span className="muted">{beforeText(comp, h)}</span></span>
              </label>
            ))}
            {before.map((r) => {
              const no = why(r, a)
              return (
                <label key={r.name} className={`atk-rider ${no ? 'off' : ''}`} title={no || r.note}>
                  <input type="checkbox" disabled={!!no} checked={chosen.has(r.name) && !no}
                    onChange={(e) => setChosen((s) => { const n = new Set(s); if (e.target.checked) n.add(r.name); else n.delete(r.name); return n })} />
                  <span><strong>{r.name}</strong> {r.add && <span className="muted">+{r.add}</span>}
                    <small className="muted block">{no || [r.note, r.takes && `takes a ${KIND_NAME[r.takes]}`, r.resource && `uses 1 of ${r.resource} (${left(r)} left)`, r.oncePerTurn && 'once per turn'].filter(Boolean).join(' · ')}</small></span>
                </label>
              )
            })}
            {onHit.map((x) => (
              <div key={x.key} className={`atk-rider atk-spell ${x.stop ? 'off' : ''}`} title={x.stop || undefined}>
                <label><input type="checkbox" disabled={!!x.stop} checked={spells.has(x.key) && !x.stop} onChange={() => setSpells(flip(spells, x.key))} />
                  <span><strong>{x.s.def.name}</strong> <span className="muted">{x.damage ? `+${x.damage}` : spellSave(x)}</span><small className="muted block">{x.stop || 'Bonus Action, cast if it hits'}</small></span></label>{slotPick(x)}
              </div>))}
          </section>
        )}
        {char.concentratingOn && onHit.some((x) => x.s.def.concentration && spells.has(x.key) && !x.stop) && <ConcWarning on={char.concentratingOn.name} />}

        <button className="primary atk-go" onClick={() => go()}>Roll attack and damage</button>
        <div className="atk-apart"><button onClick={() => go(false, true)}>Attack roll only</button><button onClick={justDamage}>Damage only</button></div>
        {note && <small className={`atk-note ${note.startsWith('no ') || note.startsWith("can't") ? 'warn' : ''}`}>{note.startsWith('no ') || note.startsWith("can't")
          ? <>{note.startsWith("can't cast") ? note[0].toUpperCase() + note.slice(1) : `Can't attack: ${note}`}. <button className="linkish" onClick={() => go(true)}>Roll anyway</button></> : note.startsWith('rolled') ? `Rolled without spending anything (${note.replace(/^rolled without an action \((.*)\)$/, '$1')}).` : `This was ${note}.`}</small>}

      </div></div>

        {res && (
          <section className={`atk-result ${resHide ? 'dice-wait' : ''}`} ref={resRef}>
            <div className={`atk-num rtip ${res.crit ? 'crit' : miss ? 'miss' : ''}`}>
              <span className="s2-label">To hit</span>
              <b className={res.hit.natural === 20 ? 'die-max' : res.hit.natural === 1 ? 'die-min' : ''}>{hitTotal}</b>
              <small>{res.crit ? 'Critical hit! · ' : miss ? 'Natural 1: miss · ' : ''}d20 rolled {res.hit.natural ?? '?'}</small>
              <span className="tip"><strong><ItemText text={res.hit.label.replace(/ \(.*\)$/, '')} /></strong>
                {lines(res.hit.detail).map((l, k) => <span key={k} className="tip-body"><DiceDetail text={l} /></span>)}
                {/\((.*)\)$/.test(res.hit.label) && <ul className="tip-list">{res.hit.label.match(/\((.*)\)$/)![1].split('; ').map((x) => <li key={x}><ItemText text={x} /></li>)}</ul>}
                {res.added.filter((x) => x.to === 'attack').map((x) => <span key={x.name} className="tip-body">+{x.total} {x.name}</span>)}
              </span>
            </div>
            <div className="atk-num rtip">
              <span className="s2-label">Damage</span>{res.later && !miss ? <button className="primary" onClick={rollLater}>Roll damage{res.crit ? ' (crit)' : ''}</button> : miss ? <b>—</b> : res.added.some((x) => x.to === 'damage') ? <b>{dmgTotal}</b> : <RollTotal expr={res.dmg.expr} total={dmgTotal} />}
              {!noDmg && oneType && <small className={`dmg-${oneType}`}>{oneType}</small>}
              {!noDmg && <small className="atk-split"><SplitTotals split={dmgSplit} /></small>}
              {!noDmg && <span className="tip"><strong><ItemText text={res.dmg.label} /></strong>
                {lines(res.dmg.detail).map((l, k) => <span key={k} className="tip-body"><DiceDetail text={l} /></span>)}
                {res.added.filter((x) => x.to === 'damage').map((x) => <span key={x.name} className="tip-body">{x.name}: {x.total}</span>)}
              </span>}
            </div>
            {res.added.filter((x) => x.to === 'attack').map((x) => <small key={x.name} className="muted">{x.total < 0 ? '−' : '+'}{Math.abs(x.total)} to hit {x.name.startsWith('Added') ? 'added' : `from ${x.name}`}</small>)}
            {((!noDmg && offered.length > 0) || (res.shot && res.shot.it.fades === 'hit')) && <div className="atk-after">
              {!noDmg && offered.map(({ h, shot }) => isPress(h)
                ? <button key={h.key} disabled={!!h.stop || res.added.some((x) => x.name === h.name)} title={h.stop || h.note} onClick={() => addHit(h, shot)}>{h.on20 ? `${on20(h)}: ` : 'Hit? '}{h.name}{hitWords(h)}</button>
                : <small key={h.key}>{h.on20 ? `${on20(h)}: ` : 'Hit? '}{h.name}{hitWords(h)}{h.note && `. ${h.note}`}</small>)}
              {res.shot?.it.fades === 'hit' && <button onClick={() => { update((c) => setFaded(c, reg, res.shot!, !res.faded)); setRes({ ...res, faded: !res.faded }) }}>{res.faded ? 'Missed? It keeps its magic' : 'Hit? It loses its magic'}</button>}
            </div>}
            {!miss && (res.a.conditions?.length || res.a.after) ? <div className="atk-after"><GiveConditions a={res.a} {...{ char, comp, reg, roller }} /></div> : null}
            {!miss && <AttackReactions className="atk-after" a={res.a} {...{ char, update, comp, reg, roller }} />}
            {(laters.length > 0 || inspired || spellsNow.length > 0) && (
              <div className="atk-after">
                <h4>After the roll</h4>
                {inspired && (
                  <button onClick={() => {
                    const out = roll(`1d${die}`, `${res.a.name} attack: Bardic Inspiration`)
                    roller.push(out)
                    update((c) => ({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => x !== 'inspired') }))
                    setRes({ ...res, added: [...res.added, { name: 'Bardic Inspiration', total: out.total, to: 'attack' }] })
                  }}>Use <span className="effect-text">Bardic Inspiration</span> (+1d{die} to hit)</button>
                )}
                {spellsNow.map((x) => <div key={x.key} className="atk-spell"><button disabled={!!x.stop} title={x.stop || undefined} onClick={() => setRes({ ...res, added: [...res.added, castOnHit(x, res.crit)] })}>Hit? Cast {x.s.def.name} ({x.damage ? `+${x.damage}` : spellSave(x)})</button>{slotPick(x)}</div>)}
                {laters.map((r) => {
                  const no = why(r, res.a)
                  return (
                    <button key={r.name} disabled={!!no} title={no || r.note} onClick={() => after(r)}>
                      {r.when === 'miss' ? 'Missed? ' : 'Hit? '}Add {r.name} (+{r.add}{r.to === 'attack' ? ' to hit' : ''})
                    </button>
                  )
                })}
              </div>
            )}
            <div className="atk-add-after">
              <strong>Add to it</strong>
              {!miss && <label>To hit +<input value={lateHit} placeholder="e.g. 1d4" onChange={(e) => setLateHit(bonusInput(e.target.value))} onKeyDown={(e) => e.key === 'Enter' && addLate('attack')} /></label>}
              {!miss && <button disabled={!bonusOf(lateHit).dice && !bonusOf(lateHit).flat} onClick={() => addLate('attack')}>Add</button>}
              {!noDmg && <label>Damage +<input value={lateDmg} placeholder="e.g. 1d6 fire" onChange={(e) => setLateDmg(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addLate('damage')} /></label>}
              {!noDmg && <button disabled={!lateDmg.trim()} onClick={() => addLate('damage')}>Add</button>}
            </div>
            <div className="atk-reroll">
              <strong>Reroll</strong> <small className="muted">(doesn't use an attack)</small>
              <div className="atk-reroll-btns">
                <button onClick={() => {
                  const h = roll(res.hit.expr, `${res.hit.label.replace(/ \(reroll\)$/, '')} (reroll)`); roller.push(h)
                  setRes({ ...res, hit: h, hitHist: [res.hit, ...(res.hitHist ?? [])], crit: res.crit && forcedRef.current ? true : (h.natural ?? 0) >= critOf(res.a) })
                }}>↻ Attack roll</button>
                {!noDmg && <button onClick={() => { const out = damageRoll(res.dmg.hit?.expr ?? res.dmg.expr, res.dmg.label.replace(/ \(Crit\)$/, ''), res.crit); roller.push(out); setRes({ ...res, dmg: out, dmgHist: [res.dmg, ...(res.dmgHist ?? [])] }) }}>↻ All damage</button>}
              </div>
              {!noDmg && diceOf(res.dmg).length > 0 && (
                <div className="atk-dice">
                  <small className="muted">Or one damage die:</small>
                  {diceOf(res.dmg).map((d, i) => (
                    <button key={i} className={`atk-die ${d.type ? `dmg-${d.type}` : ''} ${d.value === d.sides ? 'die-max' : d.value === 1 ? 'die-min' : ''}`} title={`Reroll this d${d.sides}${d.type ? ` (${d.type})` : ''}`}
                      onClick={() => { const out = rerollDie(res.dmg, i); if (out) { roller.push(out); setRes({ ...res, dmg: out, dmgHist: [res.dmg, ...(res.dmgHist ?? [])] }) } }}>
                      <small>d{d.sides}</small>{d.value}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {((res.hitHist ?? []).length > 0 || (res.dmgHist ?? []).length > 0) && (
              <div className="atk-hist">
                <strong>Earlier rolls</strong> <small className="muted">(click one to use it instead)</small>
                {(res.hitHist ?? []).length > 0 && (
                  <div className="atk-hist-row"><span className="muted small">To hit:</span>
                    {res.hitHist!.map((h, i) => (
                      <button key={h.id + '-' + i} className="rtip" onClick={() => setRes({ ...res, hit: h, hitHist: [res.hit, ...res.hitHist!.filter((_, j) => j !== i)], crit: res.crit && forcedRef.current ? true : (h.natural ?? 0) >= critOf(res.a) })}>
                        <b className={h.natural === 20 ? 'die-max' : h.natural === 1 ? 'die-min' : ''}>{h.total}</b>
                        <span className="tip">{lines(h.detail).map((l, k) => <span key={k} className="tip-body"><DiceDetail text={l} /></span>)}</span>
                      </button>
                    ))}
                  </div>
                )}
                {(res.dmgHist ?? []).length > 0 && (
                  <div className="atk-hist-row"><span className="muted small">Damage:</span>
                    {res.dmgHist!.map((d, i) => (
                      <button key={d.id + '-' + i} className="rtip" onClick={() => setRes({ ...res, dmg: d, dmgHist: [res.dmg, ...res.dmgHist!.filter((_, j) => j !== i)] })}>
                        <b>{d.total}</b>
                        <span className="tip">{lines(d.detail).map((l, k) => <span key={k} className="tip-body"><DiceDetail text={l} /></span>)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button onClick={() => go()}>Attack again</button>
          </section>
        )}
  </>
  if (inline) return <div className="atk-menu atk-only">{menu}</div>
  return inBody(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel atk-menu" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Attack">
        <header><h3>{only ? <ItemText text={a.name} /> : 'Attack'}</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>

        {menu}
      </aside>
    </div>)
}
