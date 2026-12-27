import { useContext, useState } from 'react'
import { KIND_NAME, slotLeft } from '../engine/actions'
import { sunIn, timeText } from '../engine/calendar'
import { critExpr, critRoll, critRuleOf, roll as rollDice, signed } from '../engine/dice'
import { holdUp } from '../engine/deck'
import { gain, gainBack } from '../engine/casts'
import { compute, itemOf } from '../engine/compute'
import { saveText } from '../engine/hits'
import { chargesOf } from '../engine/items'
import { chargesGone, chargesLeft, coat, coatable, maxCharges, setGone, costOf, dawnCharges, entriesOf, entryFor, isSwitch, lastCharge, lastsFor, poolLeft, powersOf, powerStop, RESET, rollOf, setUses, unitsOf, usesOf, useUp, usePower as spendPower, type PowerOf } from '../engine/powers'
import { settingsOf } from '../engine/settings'
import { eatNow } from '../engine/daily'
import { tempModeOf } from '../engine/temphp'
import type { DamagePart } from '../engine/damageTaken'
import type { Character, InventoryEntry, TargetUse } from '../engine/types'
import { findOut } from '../online/party'
import type { Campaign } from '../online/campaigns'
import { getStored, uid as newUid } from '../state'
import { useAccess } from './access'
import { tell } from './Ask'
import { openDraw } from './deckOpen'
import { dcText, savedNote } from './hitExtra'
import type { TabProps } from './common'
import { calOf } from './CalendarView'
import { anchorOf, RichCtx, RichDoc, SourceSuffix } from './RichText'
import type { Roller } from '../App'
import { d20Test, K } from './rolls'
import { UseOn, waysFor } from './UseOn'
import { roundsText } from './SheetTab'

/** What the character's items can be used for that takes this kind of action, item by item. */
export const powersFor = (comp: TabProps['comp'], kind: PowerOf['p']['action']): PowerOf[][] => {
  const shown = comp.powers.filter((x) => x.p.action === kind && (x.works || x.on) && (!x.p.during || x.uid.startsWith('used:') || comp.powers.some((y) => y.uid === x.uid && y.p.id === x.p.during && y.on)))
  return [...new Set(shown.map((x) => x.uid))].map((u) => shown.filter((x) => x.uid === u))
}

/** "Drink Potion" for a Potion of Healing is "Drink Potion of Healing", to tell several apart. */
const fullName = (name: string, it: PowerOf['it']) => { const last = name.split(' ').at(-1)!; return it.name.startsWith(`${last} `) ? name.slice(0, -last.length) + it.name : name }

/** Who it can be used on besides you, as the menu for that offers it. */
const ways = (char: TabProps['char'], { it, p, id, uid }: PowerOf): TargetUse[] => {
  const others = p.others ?? (it.type === 'potion' && !!p.consumes && (isSwitch(p) || !!p.heal || !!p.cures)), lasts = lastsFor(char, { uid, p })
  // the most an effect's name can be online
  if (!others || id.length > 60) return []
  const gives: TargetUse = { ...(isSwitch(p) || p.cures ? { effect: id, rounds: lasts ?? (isSwitch(p) ? undefined : 1) } : {}), ...(p.heal ? { heal: p.roll } : {}), ...(p.temp ? { temp: p.temp } : {}) }
  return typeof others === 'number' ? [{ label: 'You and others', targets: others, ...gives }, { label: 'Only you', applies: 'self' }] : [{ label: 'Yourself', applies: 'self' }, { label: 'Someone else', ...gives }]
}

/** One item's part of Actions: an entry for each thing it does, named, worded and used like a feature. */
export function ItemPowers({ list, char: char0, comp: comp0, reg, update, roller, say, onItem, onRoll, hurt, campaign }: TabProps & { list: PowerOf[]; roller: Roller; onRoll: (keys: string[], what: string) => void; /** damage to take */ hurt: (damage: DamagePart[]) => void; campaign?: Campaign; say: (text: string, quiet?: boolean) => void; onItem: (uid: string) => void }) {
  const theirs = useAccess(), rich = useContext(RichCtx), char = char0, comp = comp0
  const { it, uid } = list[0], e = entryFor(char, list[0]), gone = uid.startsWith('used:'), units = unitsOf(it), Unit = unitsOf(it, 1).replace(/^./, (c) => c.toUpperCase())
  const [spend, setSpend] = useState<Record<string, number>>({}), [asking, setAsking] = useState<{ x: PowerOf; n: number; uses: TargetUse[] } | null>(null), [onto, setOnto] = useState('')
  if (!e) return null
  const left = chargesLeft(it, e)
  const diceFor = (x: PowerOf, n: number) => rollOf(comp, x, x.p.roll!, n, left)
  // what an oil can coat
  const coats = list.some((x) => x.p.coats) ? char.inventory.flatMap((x) => { const w = x.unid ? undefined : itemOf(reg, x); return w && coatable(reg, w) ? [{ uid: x.uid, name: w.name }] : [] }) : [], coated = coats.find((x) => x.uid === onto) ?? coats[0]
  const press = (x: PowerOf, n: number) => {
    const uses = x.on ? [] : ways(char, x), open = waysFor(campaign, reg, uses)
    if (open.length > 1) setAsking({ x, n, uses: open }); else void tryIt(x, n)
  }
  /** `who`: those it's used on. `spent`: it does nothing to you. */
  const applyUse = (x: PowerOf, n: number, who?: string, spent?: boolean, char = char0, comp = comp0) => {
    if (x.it.deck && x.p.action === 'other' && !isSwitch(x.p)) { if (theirs) tell(`Only ${char.name || 'the player'} can draw`, null); else openDraw(char.id, x.uid); return }
    const { p, it, uid } = x, kind = x.on ? p.off : p.action === 'other' ? undefined : p.action
    if (kind && !slotLeft(char, comp, kind)) { say(`${it.name}: ${p.name}: you had no ${KIND_NAME[kind]}s left this turn`, true); return }
    // a card does what it does when it comes out of a deck
    if (it.card && p.consumes && !uid.startsWith('used:')) {
      if (theirs) { tell(`Only ${char.name || 'the player'} can use it`, null); return }
      if (!char.draw || char.draw.over) { const id = newUid(); update((c) => holdUp(spendPower(c, comp, x, 0, true), it, id)) }
      openDraw(char.id); return
    }
    const title = p.consumes && !powersOf(it).some((y) => y.id !== p.id && y.during !== p.id) ? it.name : `${it.name}: ${p.name}`
    // one that attacks rolls to hit and its damage, as often as it does
    const own = p.strikes ? comp.attacks.find((a) => a.itemUid === uid) : undefined, bonus = own?.toHit ?? p.attack, attacks = bonus !== undefined
    if (attacks && !x.on) for (let i = 0; i < (p.attacks ?? 1); i++) {
      const rule = critRuleOf(settingsOf(char, reg).options), t = d20Test(comp, roller.mode, bonus, K.attack(false, own?.ability), p.strikes === 'advantage' ? [it.name] : [], own?.dis), hit = rollDice(t.expr, `${title} attack${t.suffix}`), dice = own?.damage ?? diceFor(x, n), crit = hit.natural === 20, more = crit ? critExpr(dice, rule.rule) : dice
      roller.push(hit)
      if (hit.natural !== 1) roller.push(more ? rollDice(more, `${title} damage${crit ? ' (Crit)' : ''}`) : critRoll(dice, `${title} damage (Crit)`, rule.rule, rule.floor))
    }
    if (p.absorbs?.over && chargesGone(it, e) < n) tell(`${it.name} takes in too much`, <p>{p.absorbs.over}</p>)
    const out = p.roll && !attacks && !x.on && !(spent && p.heal) ? rollDice(diceFor(x, n), title) : null
    if (out) {
      if (p.forces) out.label = `${title} (${savedNote(reg, p, out.total)})`
      roller.push(out)
    }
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
    if (!isSwitch(p) || spent || who) say(`${title}${p.absorbs ? ` (level ${n})` : n ? ` (${n} ${unitsOf(it, n)})` : ''}${who ? ` on ${who}` : ''}${p.forces && !out ? `: ${savedNote(reg, p)}` : ''}`)
    if (lastCharge(it, char, next, uid)) roller.push(rollDice('1d20', `${it.name}: last charge`))
    update((c) => {
      const used = spendPower(c, comp, x, n, safe), paid = back ? setUses(used, x, 0) : used, done = struck && risk.destroys ? useUp(paid, uid) : paid
      if (x.on || spent) return done
      if (p.consumes && it.food) return eatNow(done, it.food)
      return p.coats && coated ? coat(done, reg, p, coated.uid, made) : gainBack(gain(done, p, it.name, out?.total ?? 0, reg, comp.stat('hp'), tempModeOf(settingsOf(c, reg).options)), p.gives, out?.total ?? 0, it.name, reg, comp.stat('hp'), tempModeOf(settingsOf(c, reg).options))
    })
    const taken = [...(p.hurts && out && !spent ? [out] : []), ...(harm ? [harm] : [])]
    if (taken.length) hurt(taken.flatMap((r) => r.split?.map((s) => ({ amount: s.total, type: s.type })) ?? [{ amount: r.total }]))
  }
  /** Whether what's used is really something else: that's known now, with what it does as an item that's used up. */
  const unmask = async (who?: string): Promise<{ now: InventoryEntry; name: string; x?: PowerOf; char: Character; comp: TabProps['comp'] } | null> => {
    const now = await findOut(reg, e)
    if (!now) return null
    const real = itemOf(reg, now), name = real?.name ?? 'something else', next = theirs ? char0 : getStored<Character[]>('chars', []).find((c) => c.id === char0.id) ?? char0, m = compute(next, reg)
    const x = theirs ? undefined : m.powers.find((y) => y.uid === now.uid && y.p.consumes)
    tell(`${it.name} was really ${name}`, <RichCtx.Provider value={rich}><RichDoc text={(!who && x ? entriesOf(x.it, [x.p])[0].text : real?.description) ?? ''} />{who && <p>Used on {who}.</p>}</RichCtx.Provider>)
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
    const rolled = chargesOf(it)?.dice, from = own.find((x) => x.p.from)?.p.from, max = maxCharges(it, e, from), left = chargesLeft(it, e, from), regain = dawnCharges(it, from)
    if (own.some((x) => costOf(x.p)[1]) && left === undefined && rolled) return <div className="act-uses"><button className="small" onClick={() => {
      const r = rollDice(rolled, `${it.name}: ${units}`)
      roller.push(r)
      update((c) => ({ ...c, inventory: c.inventory.map((x) => (x.uid === uid ? { ...x, chargesMax: r.total, chargesUsed: undefined } : x)) }))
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
    const tip = why || [on ? `End ${p.name}` : p.attack !== undefined ? `${p.attacks ? `${p.attacks} attacks` : 'Attack'}, ${signed(p.attack)} to hit, ${diceFor(x, n)}` : p.strikes ? `Attack with it${p.strikes === 'advantage' ? ' with Advantage' : ''}` : p.roll ? `Roll ${diceFor(x, n)}${p.heal ? ' and regain that many Hit Points' : ''}` : isSwitch(p) && !p.consumes ? 'Switch it on' : 'Use it', !on && p.consumes && 'It is used up', !on && p.forces && saveText(reg, p.forces), p.note && comp.interp(p.note), kind && char.turnBased && `Uses your ${KIND_NAME[kind]}`].filter(Boolean).join('\n')
    const time = rounds > 0 && <small> · {roundsText(rounds, timeUnits)}</small>, count = uses > 0 && <small> · {uses} left</small>
    const pick = p.coats && coats.length > 0 ? <select aria-label="What to coat" value={coated?.uid} onChange={(ev) => setOnto(ev.target.value)}>{coats.map((w) => <option key={w.uid} value={w.uid}>{w.name}</option>)}</select>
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
        const done = (on: string) => applyUse(x, costOf(x.p)[0], on, true, was.char, was.comp), way = ways(was.char, x).find((w) => !w.applies)
        if (!way) done(who)
        return { name: was.name, ...(way ? { use: way, done } : {}) }
      } : undefined}
      onUse={(who, self) => (who ? applyUse(asking.x, asking.n, who, typeof asking.x.p.others !== 'number') : void tryIt(asking.x, asking.n, undefined, !self))} />}
  </>
}
