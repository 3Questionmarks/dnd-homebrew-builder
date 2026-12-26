import { useState } from 'react'
import { KIND_NAME, slotLeft } from '../engine/actions'
import { sunIn, timeText } from '../engine/calendar'
import { roll as rollDice } from '../engine/dice'
import { chargesOf } from '../engine/items'
import { chargesLeft, costOf, dawnCharges, entriesOf, isSwitch, lastCharge, poolLeft, powerStop, RESET, setUses, usesOf, usePower as spendPower, type PowerOf } from '../engine/powers'
import { settingsOf } from '../engine/settings'
import type { TabProps } from './common'
import { calOf } from './CalendarView'
import { anchorOf, RichDoc, SourceSuffix } from './RichText'
import type { Roller } from '../App'
import { roundsText } from './SheetTab'

/** What the character's items can be used for that takes this kind of action, item by item. */
export const powersFor = (comp: TabProps['comp'], kind: PowerOf['p']['action']): PowerOf[][] => {
  const shown = comp.powers.filter((x) => x.p.action === kind && (x.works || x.on) && (!x.p.during || comp.powers.some((y) => y.uid === x.uid && y.p.id === x.p.during && y.on)))
  return [...new Set(shown.map((x) => x.uid))].map((u) => shown.filter((x) => x.uid === u))
}

/** One item's part of Actions: an entry for each thing it does, named, worded and used like a feature. */
export function ItemPowers({ list, char, comp, reg, update, roller, say, onItem }: TabProps & { list: PowerOf[]; roller: Roller; say: (text: string, quiet?: boolean) => void; onItem: (uid: string) => void }) {
  const { it, uid } = list[0], e = char.inventory.find((x) => x.uid === uid)
  const [spend, setSpend] = useState<Record<string, number>>({})
  if (!e) return null
  const max = chargesOf(it)?.max ?? e.chargesMax, left = chargesLeft(it, e)
  const use = (x: PowerOf, n: number) => {
    const { p } = x, kind = x.on ? p.off : p.action === 'other' ? undefined : p.action
    if (kind && !slotLeft(char, comp, kind)) { say(`${it.name}: ${p.name}: you had no ${KIND_NAME[kind]}s left this turn`, true); return }
    const out = p.roll && !x.on ? rollDice(comp.interp(p.roll), `${it.name}: ${p.name}`) : null
    if (out) roller.push(out)
    const next = spendPower(char, comp, x, n)
    if (!isSwitch(p)) say(`${it.name}: ${p.name}${n ? ` (${n} charge${n === 1 ? '' : 's'})` : ''}`)
    if (lastCharge(it, char, next, uid)) roller.push(rollDice('1d20', `${it.name}: last charge`))
    update((c) => {
      const done = spendPower(c, comp, x, n), full = comp.stat('hp')
      return p.heal && out ? { ...done, hp: { ...done.hp, current: Math.min(full, (done.hp.current ?? full) + out.total) } } : done
    })
  }
  const { cal, dateOf } = calOf(char, reg)
  const units = settingsOf(char, reg).durationUnits, dawn = `Dawn is at ${timeText(sunIn(cal, dateOf(char.clock?.day ?? 0).month).dawn)}`
  /** boxes to spend and get back by hand, as features have */
  const pips = (total: number, used: number, what: string, set: (used: number) => void) => <span className="pips">{Array.from({ length: total }, (_, i) => {
    const has = i < total - used
    return <button key={i} className={`pip ${has ? 'on' : ''}`} aria-label={`${what} ${i + 1}`} title={has ? 'Click to spend' : 'Click to restore'} onClick={() => set(has ? total - i : total - i - 1)} />
  })}</span>
  const resetText = (reset: string) => <small className="muted" title={reset.startsWith('dawn') ? dawn : undefined}>/ {reset}</small>
  const regain = dawnCharges(it), setCharges = (n: number) => update((c) => ({ ...c, inventory: c.inventory.map((x) => (x.uid === uid ? { ...x, chargesUsed: n || undefined } : x)) }))
  /** what an entry's powers have left, and when it's back */
  const limits = (own: PowerOf[]) => {
    const counted = own.flatMap((x) => { const u = usesOf(x, e); return u ? [{ x, u }] : [] }), resets = [...new Set(counted.map((k) => k.u.reset))]
    const pools = own.filter((x) => x.p.pool)
    if (own.some((x) => costOf(x.p)[1]) && left !== undefined && max !== undefined) return <div className="act-uses">
      {max <= 20 ? pips(max, max - left, 'Charge', setCharges) : <small>{left} of {max}</small>}<small className="muted">charges</small>{resetText(regain ? `dawn${regain === 'all' ? '' : ` (${regain})`}` : 'never')}</div>
    if (counted.length) return <div className="act-uses">
      {counted.map(({ x, u }, i) => <span key={x.p.id} className="act-uses">{own.length > 1 && <small>{x.p.name}</small>}{pips(u.max, u.used, x.p.name, (n) => update((c) => setUses(c, x, n)))}{(resets.length > 1 || i === counted.length - 1) && resetText(u.reset)}</span>)}</div>
    return pools.map(({ p }) => <div key={p.id} className="act-uses"><small>{roundsText(poolLeft(p, e), units)} left</small>{resetText(p.burnsUp ? 'never' : RESET[p.per ?? 'long'])}</div>)
  }
  /** what a power's button shows and does now */
  const state = (x: PowerOf) => {
    const { p, on } = x, [least, most] = costOf(p), n = Math.min(Math.max(spend[p.id] ?? least, least), Math.max(least, Math.min(most, left ?? most)))
    const kind = on ? p.off : p.action === 'other' ? undefined : p.action, why = powerStop(char, comp, x)
    const rounds = on ? char.effectRounds?.[x.id] ?? 0 : 0, uses = p.uses && p.during ? p.uses - (e.spent?.[p.id]?.n ?? 0) : 0
    const tip = why || [on ? `End ${p.name}` : p.roll ? `Roll ${comp.interp(p.roll)}${p.heal ? ' and regain that many Hit Points' : ''}` : isSwitch(p) ? 'Switch it on' : 'Use it', p.note && comp.interp(p.note), kind && char.turnBased && `Uses your ${KIND_NAME[kind]}`].filter(Boolean).join('\n')
    const time = rounds > 0 && <small> · {roundsText(rounds, units)}</small>, count = uses > 0 && <small> · {uses} left</small>
    const pick = most > least && !on && <select aria-label={`Charges for ${p.name}`} value={n} disabled={!!why} onChange={(ev) => setSpend({ ...spend, [p.id]: +ev.target.value })}>
      {Array.from({ length: Math.max(1, Math.min(most, left ?? most) - least + 1) }, (_, i) => <option key={i} value={least + i}>{least + i}</option>)}</select>
    return { p, on, n: on ? 0 : n, least, most, why, tip, time, count, pick, pressed: isSwitch(p) ? on : undefined }
  }
  const link = it.book === "Dungeon Master's Guide (2024)" && it.link === 'magic-items-a-z' ? `${it.link}#${anchorOf(it.name)}` : it.link
  return <>{entriesOf(it, list.map((x) => x.p)).map((en) => {
    const own = en.ids.map((id) => list.find((x) => x.p.id === id)!), one = own.length === 1 ? state(own[0]) : undefined
    return (
      <article key={en.name} className="act-entry item-entry">
        <header>
          <button className="linkish act-name" onClick={() => onItem(uid)}>{en.name}</button>
          {one ? <>
            {one.why && <small className="act-blocked">Can't: {one.why}</small>}
            <span className={`act-chip split act-use ${one.on ? 'on' : ''} ${one.why ? 'blocked' : ''}`}>
              <button title={one.tip} aria-pressed={one.pressed} disabled={!!one.why} onClick={() => use(own[0], one.n)}>{one.on ? '✓ On' : 'Use'}{one.time}{one.count}</button>{one.pick}
            </span>
          </> : <span className="spacer" />}
          {one && !one.on && one.most > 0 && <small className="muted">uses {one.least}{one.most > one.least ? `–${one.most}` : ''} charge{one.most === 1 ? '' : 's'}</small>}
          <small className="muted"><button className="linkish" onClick={() => onItem(uid)}>{it.name}</button>{it.book && ' · '}<SourceSuffix book={it.book} page={it.page} link={link} /></small>
        </header>
        {!one && <div className="act-chips">{own.map((x) => {
          const s = state(x)
          return (
            <span key={x.p.id} className={`act-chip split ${s.on ? 'on' : ''} ${s.why ? 'blocked' : ''}`}>
              <button title={s.tip} aria-pressed={s.pressed} disabled={!!s.why} onClick={() => use(x, s.n)}>{s.on ? '✓ ' : ''}{s.p.name}{s.most > 0 && s.least === s.most && !s.on ? <small> · {s.least}</small> : null}{s.time}{s.count}</button>{s.pick}
            </span>
          )
        })}</div>}
        <div className="act-text"><RichDoc text={en.text} /></div>
        {limits(own)}
      </article>
    )
  })}</>
}
