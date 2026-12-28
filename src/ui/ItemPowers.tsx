import { useContext, useState } from 'react'
import { KIND_NAME, slotLeft } from '../engine/actions'
import { sunIn, timeText } from '../engine/calendar'
import { holdUp } from '../engine/deck'
import { critExpr, critRoll, critRuleOf, roll as rollDice, setD20, signed } from '../engine/dice'
import { changeDice, dicePools } from '../engine/classes'
import { gain, gainBack } from '../engine/casts'
import { compute, itemOf } from '../engine/compute'
import { saveText } from '../engine/hits'
import { chargesOf } from '../engine/items'
import { chargesGone, chargesLeft, coat, coatable, maxCharges, setGone, costOf, dawnCharges, entriesOf, entryFor, isSwitch, lastCharge, lastsFor, poolLeft, powersOf, powerStop, RESET, rollOf, setUses, unitsOf, usesOf, useUp as oneLess, usePower, type PowerOf } from '../engine/powers'
import { settingsOf } from '../engine/settings'
import { eatNow } from '../engine/daily'
import { tempModeOf } from '../engine/temphp'
import { kindsOf, pull, randomIn, receiveGift, rowAt, startContents, tipOut } from '../engine/contents'
import { change, drinkOf, mixed, partOf, potionsOn, sip, type Dose, type Mixed } from '../engine/mixing'
import type { DamagePart } from '../engine/damageTaken'
import type { Character, InventoryEntry, ItemDef, MixStep, TargetUse } from '../engine/types'
import { findOut } from '../online/party'
import type { Campaign } from '../online/campaigns'
import { getStored, uid as newUid } from '../state'
import { useAccess } from './access'
import { ask, tell } from './Ask'
import { die, diceTotal } from './ItemContents'
import { MixAsk, rollStep } from './Mixing'
import { openDraw } from './deckOpen'
import { dcText, savedNote } from './hitExtra'
import type { TabProps } from './common'
import { calOf } from './CalendarView'
import { anchorOf, RichCtx, RichDoc, SourceSuffix } from './RichText'
import type { Roller } from '../App'
import { d20Test, K } from './rolls'
import { UseOn, waysFor } from './UseOn'
import { roundsText } from './SheetTab'

/** What the character's items can be used for that takes this kind of action, item by item. The spells they cast are with the other spells. */
export const powersFor = (comp: TabProps['comp'], kind: PowerOf['p']['action']): PowerOf[][] => {
  const shown = comp.powers.filter((x) => !x.p.spell && x.p.action === kind && (x.works || x.on) && (!x.p.during || x.uid.startsWith('used:') || comp.powers.some((y) => y.uid === x.uid && y.p.id === x.p.during && y.on)))
  return [...new Set(shown.map((x) => x.uid))].map((u) => shown.filter((x) => x.uid === u))
}

/** "Drink Potion" for a Potion of Healing is "Drink Potion of Healing", to tell several apart. */
const fullName = (name: string, it: PowerOf['it']) => { const last = name.split(' ').at(-1)!; return it.name.startsWith(`${last} `) ? name.slice(0, -last.length) + it.name : name }

/** Who it can be used on besides you, as the menu for that offers it. */
const ways = (char: TabProps['char'], { it, p, id, uid }: PowerOf, hitDie: number): TargetUse[] => {
  const others = p.others ?? (it.type === 'potion' && !!p.consumes && (isSwitch(p) || !!p.heal || !!p.cures)), lasts = lastsFor(char, { uid, p })
  // the most an effect's name can be online
  if (!others || id.length > 60) return []
  const gives: TargetUse = { ...(isSwitch(p) || p.cures ? { effect: id, rounds: lasts ?? (isSwitch(p) ? undefined : 1) } : {}), ...(p.heal ? { heal: p.roll?.replaceAll('{hitDie}', `d${hitDie}`) } : {}), ...(p.temp ? { temp: p.temp } : {}) }
  return typeof others === 'number' ? [{ label: 'You and others', targets: others, ...gives }, { label: 'Only you', applies: 'self' }] : [{ label: 'Yourself', applies: 'self' }, { label: 'Someone else', ...gives }]
}

/** One item's part of Actions: an entry for each thing it does, named, worded and used like a feature. */
export function ItemPowers({ list, char: char0, comp: comp0, reg, update, roller, say, onItem, onRoll, hurt, campaign, paid: alsoPaid }: TabProps & { list: PowerOf[]; /** what using one changes besides (what was readied is over) */ paid?: (c: Character) => Character; roller: Roller; onRoll: (keys: string[], what: string) => void; /** damage to take */ hurt: (damage: DamagePart[], name: string) => void; campaign?: Campaign; say: (text: string, quiet?: boolean) => void; onItem: (uid: string) => void }) {
  const theirs = useAccess(), rich = useContext(RichCtx), char = char0, comp = comp0
  const { it, uid } = list[0], own = entryFor(char, list[0]), e = own && !own.holds && it.inside?.fixed && chargesOf(it)?.max ? startContents(it, own, die) : own, gone = uid.startsWith('used:'), units = unitsOf(it), Unit = unitsOf(it, 1).replace(/^./, (c) => c.toUpperCase())
  const [picked, setPicked] = useState<Record<string, string>>({}), [spend, setSpend] = useState<Record<string, number>>({}), [asking, setAsking] = useState<{ x: PowerOf; n: number; uses: TargetUse[] } | null>(null), [onto, setOnto] = useState('')
  if (!e) return null
  const left = chargesLeft(it, e)
  const spendPower: typeof usePower = (...a) => { const c = usePower(...a); return alsoPaid && !a[2].on ? alsoPaid(c) : c }
  // the Hit Point Die it would spend: the largest there is
  const hitDie = dicePools(char, reg).find((p) => p.spent < p.max)?.die || 8
  const diceFor = (x: PowerOf, n: number) => rollOf(comp, x, x.p.roll!.replaceAll('{hitDie}', `d${hitDie}`), n, left)
  // what an oil can coat
  const coats = list.some((x) => x.p.coats) ? char.inventory.flatMap((x) => { const w = x.unid ? undefined : itemOf(reg, x); return w && coatable(reg, w) ? [{ uid: x.uid, name: w.name }] : [] }) : [], coated = coats.find((x) => x.uid === onto) ?? coats[0]
  /** which of what it holds is picked: '?' for one left to chance */
  const choiceOf = (p: PowerOf['p']): string | undefined => { const has = Object.keys(e.holds ?? {}); return has.includes(picked[p.id]) ? picked[p.id] : randomIn(it, e) ? '?' : kindsOf(it).find((k) => has.includes(k.id))?.id }
  const show = (title: string, text: string) => tell(title, <RichCtx.Provider value={rich}><RichDoc text={text} /></RichCtx.Provider>)
  const patch = (c: Character, to: Partial<InventoryEntry>): Character => ({ ...c, inventory: c.inventory.map((y) => (y.uid === uid ? { ...y, ...to } : y)) })
  /** Potions that were mixed, each as much as the mixture leaves of it. `was`: those already at work, and what becomes of them. */
  const drink = (x: PowerOf, parts: { it: ItemDef; dose: Dose }[], m: Mixed, was: { id: string; dose: Dose }[], note: string | undefined, char: Character, comp: TabProps['comp']) => {
    const st = settingsOf(char, reg).options, sips: { it: ItemDef; p: PowerOf['p']; dose: Dose; total: number; kept: boolean }[] = [], hits: DamagePart[] = [], maxHp = comp.stat('hp')
    for (const { it, dose } of parts) {
      const p = drinkOf(it)
      if (!p || dose.times <= 0) continue
      const r = p.roll ? rollDice(comp.interp(p.roll), `${it.name}${dose.times !== 1 ? ` × ${dose.times}` : ''}`) : null
      let kept = false
      if (r) roller.push(r)
      if (p.save) {
        const keys = K.save(p.save.ability), t = d20Test(comp, roller.mode, comp.stat(`save.${p.save.ability}`), keys), s = rollDice(t.expr, '')
        kept = !t.autoFail && s.total >= p.save.dc
        s.label = `${it.name}: ${reg.rules.abilities.find((a) => a.id === p.save!.ability)?.name} save (DC ${p.save.dc}, ${kept ? 'success' : 'failed'})${t.suffix}`
        roller.push(s)
      }
      if (r && p.hurts) hits.push(...(r.split?.map((s) => ({ amount: Math.floor(s.total * dose.times), type: s.type })) ?? [{ amount: Math.floor(r.total * dose.times) }]))
      sips.push({ it, p, dose, total: Math.floor((r?.total ?? 0) * dose.times), kept })
    }
    if (m.explodes) { const r = rollDice('4d10 force', `${x.it.name}: magical explosion`); roller.push(r); hits.push({ amount: r.total, type: 'force' }) }
    say(`${x.it.name}: ${x.p.name}`)
    update((c) => {
      let next = spendPower(c, comp, x, 0, true)
      for (const w of was) next = change(next, w.id, w.dose)
      for (const s of sips) next = sip(next, reg, s.it, s.p, s.dose, s.total, maxHp, tempModeOf(st), s.kept)
      // which poison it is, or what lasts for good, stays with the character
      return note?.trim() ? { ...next, notes: [next.notes, `${x.it.name}: ${note.trim()}`].filter(Boolean).join('\n') } : next
    })
    if (hits.length) hurt(hits, x.it.name)
  }
  const rowsText = (steps: MixStep[]) => steps.map((s) => reg.rules.potionMix?.find((r) => r.id === s.row)?.text).filter(Boolean).join('\n\n')
  /** A Mixed Potion: what hasn't been decided about it is rolled now. */
  const drinkMix = (x: PowerOf, char: Character, comp: TabProps['comp']) => {
    const mix = x.it.mix!, items = mix.parts.flatMap((p) => { const it = partOf(reg, p); return it ? [{ it }] : [] }), steps = items.slice(1).map((_, i) => mix.steps?.[i] ?? rollStep(reg).step), m = mixed(reg, steps)
    drink(x, items.map(({ it }, i) => ({ it, dose: m.doses[i] })), m, [], mix.note, char, comp)
    void show(x.it.name, [items.map(({ it }) => it.name).join(', '), rowsText(steps), mix.note].filter(Boolean).join('\n\n') || 'Nothing is in it.')
  }
  /** With the rule on: a potion on top of others that still work. */
  const mixWith = async (x: PowerOf, on: ReturnType<typeof potionsOn>, char: Character, comp: TabProps['comp']) => {
    let picked: MixStep | undefined, note = ''
    const old = on.map((o) => o.it.name).join(' and ')
    if (!await ask({ title: `Drink ${x.it.name}?`, yes: 'Drink', body: <MixAsk reg={reg} old={old} now={x.it.name} onChange={(s, n) => { picked = s; note = n }} /> })) return
    const steps = [picked ?? rollStep(reg).step], m = mixed(reg, steps, on.length)
    drink(x, [{ it: x.it, dose: m.doses[on.length] }], m, on.map((o, i) => ({ id: o.id, dose: m.doses[i] })), note, char, comp)
    if (!picked) void show('Mixing potions', rowsText(steps))
  }
  const press = (x: PowerOf, n: number) => {
    const uses = x.on ? [] : ways(char, x, hitDie), open = waysFor(campaign, reg, uses)
    if (open.length > 1) setAsking({ x, n, uses: open }); else void tryIt(x, n)
  }
  /** `who`: those it's used on. `spent`: it does nothing to you. */
  const applyUse = (x: PowerOf, n: number, who?: string, spent?: boolean, char = char0, comp = comp0, /** how many were used before */ before?: number) => {
    if (x.it.deck && x.p.action === 'other' && !isSwitch(x.p)) { if (theirs) tell(`Only ${char.name || 'the player'} can draw`, null); else openDraw(char.id, x.uid); return }
    const { p, it, uid } = x, kind = x.on ? p.off : p.action === 'other' ? undefined : p.action
    if (kind && !slotLeft(char, comp, kind)) { say(`${it.name}: ${p.name}: you had no ${KIND_NAME[kind]}s left this turn`, true); return }
    // a card does what it does when it comes out of a deck
    if (it.card && p.consumes && !uid.startsWith('used:')) {
      if (theirs) { tell(`Only ${char.name || 'the player'} can use it`, null); return }
      if (!char.draw || char.draw.over) { const id = newUid(); update((c) => holdUp(spendPower(c, comp, x, 0, true), it, id)) }
      openDraw(char.id); return
    }
    const last = p.d20 && !x.on ? roller.last() : undefined, turned = last && (p.only === undefined || last.natural === p.only) ? setD20(last, p.d20!, it.name) : null
    if (p.d20 && !x.on && !turned) { say(`${it.name}: ${p.name}: ${p.only !== undefined ? `your last d20 didn't roll a ${p.only}` : 'you have no d20 roll to change'}`, true); return }
    if (turned) roller.push(turned)
    if (p.consumes && !who && !spent && it.mix) { drinkMix(x, char, comp); return }
    const others = p.consumes && !who && !spent && it.type === 'potion' && settingsOf(char, reg).options.potionMixing === true ? potionsOn(char, reg) : []
    if (others.length) { void mixWith(x, others, char, comp); return }
    if (p.gamble && !who && !spent && before === undefined) {
      let had = 0
      const g = p.gamble
      void ask({ title: it.name, yes: p.name, body: <label className="row wrap"><span>{g.ask}</span><input type="number" className="qty-in" min={0} defaultValue={0} onChange={(ev) => { had = Math.max(0, Math.floor(+ev.target.value || 0)) }} /></label> }).then((ok) => { if (ok) applyUse(x, n, who, spent, char, comp, had) })
      return
    }
    const title = p.consumes && !powersOf(it).some((y) => y.id !== p.id && y.during !== p.id) ? it.name : `${it.name}: ${p.name}`
    // one that attacks rolls to hit and its damage, as often as it does
    const own = p.strikes ? comp.attacks.find((a) => a.itemUid === uid) : undefined, bonus = own?.toHit ?? p.attack, attacks = bonus !== undefined
    if (attacks && !x.on) for (let i = 0; i < (p.attacks ?? 1); i++) {
      const rule = critRuleOf(settingsOf(char, reg).options), t = d20Test(comp, roller.mode, bonus, K.attack(false, own?.ability), p.strikes === 'advantage' ? [it.name] : [], own?.dis), hit = rollDice(t.expr, `${title} attack${t.suffix}`), dice = own?.damage ?? (p.roll ? diceFor(x, n) : ''), crit = hit.natural === 20, more = crit ? critExpr(dice, rule.rule) : dice
      roller.push(hit)
      if (hit.natural !== 1 && dice) roller.push(more ? rollDice(more, `${title} damage${crit ? ' (Crit)' : ''}`) : critRoll(dice, `${title} damage (Crit)`, rule.rule, rule.floor))
    }
    if (p.absorbs?.over && chargesGone(it, e) < n) tell(`${it.name} takes in too much`, <p>{p.absorbs.over}</p>)
    const out = p.roll && !attacks && !x.on && !(spent && p.heal) ? rollDice(diceFor(x, n), title) : null
    if (out) {
      if (p.forces) out.label = `${title} (${savedNote(reg, p, out.total)})`
      if (p.gamble && before) {
        const g = p.gamble, r = rollDice('1d100', ''), bad = r.total <= before * g.per
        r.label = `${it.name}: ${g.instead} on ${Math.min(100, before * g.per)} or lower`
        roller.push(r)
        out.label = `${it.name}: ${bad ? g.instead : g.name}`
      } else if (p.gamble) out.label = `${it.name}: ${p.gamble.name}`
      roller.push(out)
      // what the roll means, where the item has a table for it
      const row = p.roll && rowAt(it.description, p.roll, out.total)
      if (row) void show(title, row.text)
    }
    if (p.sides && !x.on) {
      // it looks like any other roll of the die
      const want = picked[p.id] ? +picked[p.id] : 0
      let r = rollDice(`1d${p.sides}`, it.name)
      while (want && r.total !== want) r = rollDice(`1d${p.sides}`, it.name)
      roller.push(r)
    }
    if (p.check && !x.on) {
      const skill = reg.rules.skills.find((k) => k.id === p.check!.skill)!, keys = K.skill(skill.id, skill.ability), t = d20Test(comp, roller.mode, comp.stat(`skill.${skill.id}`), keys), r = rollDice(t.expr, '')
      r.label = `${title}: ${skill.name} (DC ${p.check.dc}, ${!t.autoFail && r.total >= p.check.dc ? 'success' : 'failed'})${t.suffix}`
      roller.push(r)
      onRoll(keys, `your ${skill.name} check`)
    }
    const odds = x.on ? undefined : p.chance, fate = odds ? rollDice(`1d${odds.die ?? 100}`, '') : null, happens = !!odds && fate!.total <= odds.of
    if (odds && fate) {
      const gems = it.pools?.reduce((k, y) => k + (chargesLeft(it, e, y.id) ?? 0), 0)
      fate.label = `${it.name}: ${odds.name} on ${odds.of} or lower (${happens ? 'happens' : "doesn't happen"})`
      roller.push(fate)
      say(`${happens ? `${it.name}: ${odds.name}` : title}${happens && gems && p.forces ? `, ${gems} Radiant damage, ${savedNote(reg, p)}` : ''}`)
    }
    // one of what it holds comes out, or several unseen
    const drawn = p.pulls ? pull(it, e, die, p.pulls === 'pick' ? choiceOf(p) : undefined) : undefined, after = drawn?.after ?? (p.tips ? tipOut(it, e, n, die) : undefined)
    if (drawn) { say(`${title}: ${drawn.kind.name}`); void (drawn.kind.text === drawn.kind.name ? show(title, drawn.kind.name) : show(drawn.kind.name, drawn.kind.text)) }
    const luck = p.again && !x.on ? rollDice('1d6', '') : undefined, back = !!luck && luck.total >= p.again!
    if (luck) { luck.label = `${title}: ${back ? 'can be cast again' : 'gone until dawn'}`; roller.push(luck) }
    let safe = !!spent
    // what using it can do to you
    const risk = x.on ? undefined : p.risk, chance = risk?.chance ? rollDice('1d100', '') : null, struck = !!risk && (!chance || chance.total <= risk.chance!), harm = struck ? rollDice(rollOf(comp, x, risk.roll, n, left), `${it.name}: ${risk.name}`) : null
    if (risk && chance) { chance.label = `${it.name}: ${risk.name} on ${risk.chance} or lower (${struck ? 'happens' : "doesn't happen"})`; roller.push(chance) }
    if (harm) { roller.push(harm); say(`${it.name}: ${risk!.name}`) }
    if (p.save && !x.on && !spent) {
      const { ability, dc } = p.save, keys = K.save(ability), t = d20Test(comp, roller.mode, comp.stat(`save.${ability}`), keys), save = rollDice(t.expr, '')
      safe = !t.autoFail && save.total >= dc
      save.label = `${it.name}: ${reg.rules.abilities.find((a) => a.id === ability)?.name} save (DC ${dc}, ${safe ? 'success' : 'failed'})${t.suffix}`
      roller.push(save)
      onRoll(keys, `your ${it.name} save`)
    }
    const next = spendPower(char, comp, x, n, safe), made = newUid()
    if ((!isSwitch(p) || spent || who) && !drawn && !odds) say(`${title}${p.absorbs ? ` (level ${n})` : n ? ` (${n} ${unitsOf(it, n)})` : ''}${who ? ` on ${who}` : ''}${p.forces && !out ? `: ${savedNote(reg, p)}` : ''}`)
    if (lastCharge(it, char, next, uid)) roller.push(rollDice('1d20', `${it.name}: last charge`))
    update((c) => {
      const paidFor = spendPower(c, comp, x, n, safe), diced = p.hitDie && !x.on ? changeDice(paidFor, reg, 0, 1) : paidFor, used = p.records && out ? patch(diced, { spent: { ...diced.inventory.find((y) => y.uid === uid)?.spent, [p.id]: { ...(diced.inventory.find((y) => y.uid === uid)?.spent?.[p.id] ?? { n: 0 }), rolled: out.total } } }) : diced, paid = back ? setUses(used, x, 0) : used, kept = after ? receiveGift(patch(paid, after), drawn?.kind.gives, reg, newUid) : paid, done = (struck && risk.destroys) || (happens && odds!.destroys) ? oneLess(kept, uid) : kept
      if (x.on || spent) return done
      if (p.consumes && it.food) return eatNow(done, it.food)
      return p.coats && coated ? coat(done, reg, p, coated.uid, made) : gainBack(gain(done, p, it.name, out?.total ?? 0, reg, comp.stat('hp'), tempModeOf(settingsOf(c, reg).options)), p.gives, out?.total ?? 0, it.name, reg, comp.stat('hp'), tempModeOf(settingsOf(c, reg).options))
    })
    const taken = [...(p.hurts && out && !spent ? [out] : []), ...(harm ? [harm] : [])]
    if (taken.length) hurt(taken.flatMap((r) => r.split?.map((s) => ({ amount: s.total, type: s.type })) ?? [{ amount: r.total }]), it.name)
  }
  /** Whether what's used is really something else: that's known now, with what it does as an item that's used up. */
  const unmask = async (who?: string): Promise<{ now: InventoryEntry; name: string; x?: PowerOf; char: Character; comp: TabProps['comp'] } | null> => {
    const now = await findOut(reg, e)
    if (!now) return null
    const real = itemOf(reg, now), name = real?.name ?? 'something else', next = theirs ? char0 : getStored<Character[]>('chars', []).find((c) => c.id === char0.id) ?? char0, m = compute(next, reg)
    const found = theirs ? undefined : m.powers.find((y) => y.uid === now.uid && y.p.consumes)
    // readied, it takes a Reaction whatever it is
    const x = found && alsoPaid ? { ...found, p: { ...found.p, action: list[0].p.action } } : found
    // a Mixed Potion says what was in it when it's drunk
    if (name !== it.name || who) tell(`${it.name} was really ${name}`, <RichCtx.Provider value={rich}><RichDoc text={(!who && x ? entriesOf(x.it, [x.p])[0].text : real?.description) ?? ''} />{who && <p>Used on {who}.</p>}</RichCtx.Provider>)
    return { now, name, x, char: next, comp: m }
  }
  /** Use it as what it really is. */
  const tryIt = async (x: PowerOf, n: number, who?: string, spent?: boolean) => {
    const kind = x.p.action === 'other' ? undefined : x.p.action
    if (x.on || !e.odd?.length || (kind && !slotLeft(char, comp, kind))) return applyUse(x, n, who, spent)
    try {
      const was = await unmask(who)
      if (!was) applyUse(x, n, who, spent)
      else if (was.x) applyUse(was.x, costOf(was.x.p)[0], who, spent, was.char, was.comp)
    } catch (err) { say(`${it.name}: ${(err as Error).message}`, true) }
  }
  const { cal, dateOf } = calOf(char, reg)
  const timeUnits = settingsOf(char, reg).durationUnits, dawn = `Dawn is at ${timeText(sunIn(cal, dateOf(char.clock?.day ?? 0).month).dawn)}`
  /** boxes to spend and get back by hand, as features have */
  const pips = (total: number, used: number, what: string, set: (used: number) => void) => <span className="pips">{Array.from({ length: total }, (_, i) => {
    const has = i < total - used
    return <button key={i} className={`pip ${has ? 'on' : ''}`} aria-label={`${what} ${i + 1}`} title={has ? 'Click to spend' : 'Click to restore'} onClick={() => set(has ? total - i : total - i - 1)} />
  })}</span>
  const resetText = (reset: string) => <small className="muted" title={reset.startsWith('dawn') ? dawn : undefined}>/ {reset}</small>
  const setCharges = (from?: string) => (n: number) => update((c) => ({ ...c, inventory: c.inventory.map((x) => (x.uid === uid ? setGone(it, x, n, from) : x)) }))
  /** what an entry's powers have left, and when it's back */
  const limits = (own: PowerOf[]) => {
    const counted = own.flatMap((x) => { const u = usesOf(x, e); return u ? [{ x, u }] : [] }), resets = [...new Set(counted.map((k) => k.u.reset))]
    const pools = own.filter((x) => x.p.pool)
    if (own.some((x) => x.p.consumes)) return <div className="act-uses"><small className="muted">{e.qty} left</small></div>
    const sizes = it.pools?.filter((y) => y.dice && !e.poolMax) ?? []
    if (own.some((x) => x.p.from || x.p.needs) && sizes.length) return <div className="act-uses"><button className="small" onClick={() => { const poolMax = Object.fromEntries(sizes.map((y) => [y.id, diceTotal(y.dice!)])); update((c) => patch(c, { poolMax })) }}>Roll its {units}</button></div>
    const rolled = chargesOf(it)?.dice, from = own.find((x) => x.p.from)?.p.from, max = maxCharges(it, e, from), left = chargesLeft(it, e, from), regain = dawnCharges(it, from)
    if (own.some((x) => costOf(x.p)[1]) && left === undefined && rolled) return <div className="act-uses"><button className="small" onClick={() => {
      const r = rollDice(rolled, `${it.name}: ${units}`)
      roller.push(r)
      update((c) => ({ ...c, inventory: c.inventory.map((x) => (x.uid === uid ? (it.inside ? startContents(it, { ...x, chargesMax: r.total, chargesUsed: undefined }, die) : { ...x, chargesMax: r.total, chargesUsed: undefined }) : x)) }))
    }}>Roll {rolled} for its {units}</button></div>
    if (own.some((x) => costOf(x.p)[1] || x.p.absorbs) && left !== undefined && max !== undefined) return <div className="act-uses">
      {max <= 20 ? pips(max, max - left, Unit, setCharges(from)) : <small>{left} of {max}</small>}<small className="muted">{units}</small>{own.map((x) => x.p.absorbs?.all && <small key={x.p.id} className="muted">· {e.spent?.[x.p.id]?.n ?? 0} of {x.p.absorbs.all} absorbed in all</small>)}{resetText(regain ? `dawn${regain === 'all' ? '' : ` (${regain})`}` : 'never')}</div>
    if (counted.length) return <div className="act-uses">
      {counted.map(({ x, u }, i) => <span key={x.p.id} className="act-uses">{own.length > 1 && <small>{x.p.name}</small>}{pips(u.max, u.used, x.p.name, (n) => update((c) => setUses(c, x, n)))}{(resets.length > 1 || i === counted.length - 1) && resetText(u.reset)}</span>)}</div>
    return pools.map(({ p }) => <div key={p.id} className="act-uses"><small>{roundsText(poolLeft(p, e), timeUnits)} left</small>{resetText(p.burnsUp ? 'never' : RESET[p.per ?? 'long'])}</div>)
  }
  /** what a power's button shows and does now */
  const state = (x: PowerOf) => {
    const { p, on } = x, left = chargesLeft(it, e, p.from), [least, most] = p.absorbs ? [1, Math.min(9, p.absorbs.all ? p.absorbs.all - (e.spent?.[p.id]?.n ?? 0) : 9)] : costOf(p), cap = p.absorbs ? most : left ?? most, n = Math.min(Math.max(spend[p.id] ?? least, least), Math.max(least, Math.min(most, cap)))
    const kind = on ? p.off : p.action === 'other' ? undefined : p.action, why = powerStop(char, comp, x) || (p.coats && !coated ? 'you have nothing it can coat' : '')
    const rounds = on ? char.effectRounds?.[x.id] ?? 0 : 0, uses = p.uses && p.during && !gone ? p.uses - (e.spent?.[p.id]?.n ?? 0) : 0
    const tip = why || [on ? `End ${p.name}` : p.attack !== undefined ? `${p.attacks ? `${p.attacks} attacks` : 'Attack'}, ${signed(p.attack)} to hit${p.roll ? `, ${diceFor(x, n)}` : ''}` : p.strikes ? `Attack with it${p.strikes === 'advantage' ? ' with Advantage' : ''}` : p.roll ? `Roll ${diceFor(x, n)}${p.heal ? ' and regain that many Hit Points' : ''}` : isSwitch(p) && !p.consumes ? 'Switch it on' : 'Use it', !on && p.consumes && 'It is used up', !on && p.forces && saveText(reg, p.forces), p.d20 && `Turns the d20 of your last D20 Test into ${p.d20}`, p.hitDie && 'Spends a Hit Point Die', p.note && comp.interp(p.note), kind && char.turnBased && `Uses your ${KIND_NAME[kind]}`].filter(Boolean).join('\n')
    const time = rounds > 0 && <small> · {roundsText(rounds, timeUnits)}</small>, rolled = e.spent?.[(on ? undefined : p.during) ?? p.id]?.rolled, count = rolled && (on || p.during) ? <small> · rolled {rolled}</small> : uses > 0 && <small> · {uses} left</small>
    const holds = p.pulls === 'pick' ? kindsOf(it).filter((k) => e.holds?.[k.id]) : [], random = randomIn(it, e), choice = choiceOf(p)
    const pick = holds.length ? <select aria-label="Which one" value={choice} onChange={(ev) => setPicked({ ...picked, [p.id]: ev.target.value })}>{random > 0 && <option value="?">Random ({random})</option>}{holds.map((k) => <option key={k.id} value={k.id}>{k.name} ({e.holds![k.id]})</option>)}</select>
      : p.sides ? <select aria-label="Which number" value={picked[p.id] ?? ''} onChange={(ev) => setPicked({ ...picked, [p.id]: ev.target.value })}><option value="">Any number</option>{Array.from({ length: p.sides }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
      : p.coats && coats.length > 0 ? <select aria-label="What to coat" value={coated?.uid} onChange={(ev) => setOnto(ev.target.value)}>{coats.map((w) => <option key={w.uid} value={w.uid}>{w.name}</option>)}</select>
      : most > least && !on && <select aria-label={p.absorbs ? "The spell's level" : `${units} for ${p.name}`} value={n} disabled={!!why} onChange={(ev) => setSpend({ ...spend, [p.id]: +ev.target.value })}>
      {Array.from({ length: Math.max(1, Math.min(most, cap) - least + 1) }, (_, i) => <option key={i} value={least + i}>{least + i}</option>)}</select>
    return { p, on, n: on ? 0 : n, least, most, why, tip, time, count, pick, pressed: isSwitch(p) && !p.consumes ? on : undefined }
  }
  const link = it.book === "Dungeon Master's Guide (2024)" && it.link === 'magic-items-a-z' ? `${it.link}#${anchorOf(it.name)}` : it.link
  return <>{entriesOf(it, list.map((x) => x.p)).map((en) => {
    const own = en.ids.map((id) => list.find((x) => x.p.id === id)!), one = own.length === 1 ? state(own[0]) : undefined, name = own[0].p.consumes ? fullName(en.name, it) : en.name
    return (
      <article key={en.name} className="act-entry item-entry">
        <header>
          {gone ? <strong className="act-name">{name}</strong> : <button className="linkish act-name" onClick={() => onItem(uid)}>{name}</button>}
          {one ? <>
            {one.why && <small className="act-blocked">Can't: {one.why}</small>}
            <span className={`act-chip split act-use ${one.on ? 'on' : ''} ${one.why ? 'blocked' : ''}`}>
              <button title={one.tip} aria-pressed={one.pressed} disabled={!!one.why} onClick={() => press(own[0], one.n)}>{one.on ? '✓ On' : 'Use'}{one.time}{one.count}</button>{one.pick}
            </span>
          </> : <span className="spacer" />}
          {one?.p.forces && <small className="act-save">{dcText(reg, one.p.forces)}</small>}
          {one && !one.on && one.most > 0 && !one.p.absorbs && <small className="muted">uses {one.least}{one.most > one.least ? `–${one.most}` : ''} {unitsOf(it, one.most)}</small>}
          <small className="muted">{gone ? it.name : <button className="linkish" onClick={() => onItem(uid)}>{it.name}</button>}{it.book && ' · '}<SourceSuffix book={it.book} page={it.page} link={link} /></small>
        </header>
        {!one && <div className="act-chips">{own.map((x) => {
          const s = state(x)
          return (
            <span key={x.p.id} className={`act-chip split ${s.on ? 'on' : ''} ${s.why ? 'blocked' : ''}`}>
              <button title={s.tip} aria-pressed={s.pressed} disabled={!!s.why} onClick={() => press(x, s.n)}>{s.on ? '✓ ' : ''}{s.p.name}{s.p.forces && !s.on ? <small> · {dcText(reg, s.p.forces)}</small> : null}{s.most > 0 && s.least === s.most && !s.on ? <small> · {s.least}</small> : null}{s.time}{s.count}</button>{s.pick}
            </span>
          )
        })}</div>}
        <div className="act-text"><RichDoc text={en.text} /></div>
        {limits(own)}
      </article>
    )
  })}
    {asking && <UseOn {...{ campaign, reg, char, comp, roller }} name={it.name} uses={asking.uses} spends={asking.x.p.action === 'other' ? undefined : KIND_NAME[asking.x.p.action]} onClose={() => setAsking(null)}
      before={e.odd?.length ? async (who) => {
        const was = await unmask(who), x = was?.x
        if (!was || !x) return was && { name: was.name }
        const done = (on: string) => applyUse(x, costOf(x.p)[0], on, true, was.char, was.comp), way = ways(was.char, x, hitDie).find((w) => !w.applies)
        if (!way) done(who)
        return { name: was.name, ...(way ? { use: way, done } : {}) }
      } : undefined}
      onUse={(who, self) => (who ? applyUse(asking.x, asking.n, who, typeof asking.x.p.others !== 'number') : void tryIt(asking.x, asking.n, undefined, !self))} />}
  </>
}
