import { useState } from 'react'
import { KIND_NAME, slotLeft } from '../engine/actions'
import { roll as rollDice } from '../engine/dice'
import { chargesOf } from '../engine/items'
import { chargesLeft, costOf, isSwitch, lastCharge, poolLeft, powerStop, powerText, usePower as spendPower, type PowerOf } from '../engine/powers'
import { settingsOf } from '../engine/settings'
import type { TabProps } from './common'
import { rarityClass } from './EquipmentTab'
import { RichDoc } from './RichText'
import type { Roller } from '../App'
import { roundsText } from './SheetTab'

/** What the character's items can be used for that takes this kind of action, item by item. */
export const powersFor = (comp: TabProps['comp'], kind: PowerOf['p']['action']): PowerOf[][] => {
  const shown = comp.powers.filter((x) => x.p.action === kind && (x.works || x.on) && (!x.p.during || comp.powers.some((y) => y.uid === x.uid && y.p.id === x.p.during && y.on)))
  return [...new Set(shown.map((x) => x.uid))].map((u) => shown.filter((x) => x.uid === u))
}

/** One item under Actions: its charges, a button for each thing it does, and what its description says of them. */
export function ItemPowers({ list, char, comp, reg, update, roller, say, onItem }: TabProps & { list: PowerOf[]; roller: Roller; say: (text: string, quiet?: boolean) => void; onItem: (uid: string) => void }) {
  const { it, uid } = list[0], e = char.inventory.find((x) => x.uid === uid), units = settingsOf(char, reg).durationUnits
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
  return (
    <article className="act-entry item-powers">
      <header>
        <button className={`linkish act-name ${rarityClass(it.rarity)}`} style={{ color: it.color ?? 'var(--rar, inherit)' }} onClick={() => onItem(uid)}>{it.name}</button>
        {left !== undefined && list.some((x) => costOf(x.p)[1]) && <small className="muted">{left} / {max} charges</small>}
      </header>
      <div className="act-chips">{list.map((x) => {
        const { p, on } = x, [least, most] = costOf(p), n = Math.min(Math.max(spend[p.id] ?? least, least), Math.max(least, Math.min(most, left ?? most)))
        const why = powerStop(char, comp, x), rounds = on ? char.effectRounds?.[x.id] ?? 0 : p.pool && poolLeft(p, e) < p.pool ? poolLeft(p, e) : 0, uses = p.uses && p.uses > 1 && !on ? p.uses - (e.spent?.[p.id]?.n ?? 0) : 0
        const kind = on ? p.off : p.action === 'other' ? undefined : p.action
        const tip = why || [on ? `End ${p.name}` : p.roll ? `Roll ${comp.interp(p.roll)}${p.heal ? ' and regain that many Hit Points' : ''}` : isSwitch(p) ? 'Switch it on' : 'Use it', p.note && comp.interp(p.note), kind && char.turnBased && `Uses your ${KIND_NAME[kind]}`].filter(Boolean).join('\n')
        return (
          <span key={p.id} className={`act-chip split ${on ? 'on' : ''} ${why ? 'blocked' : ''}`}>
            <button title={tip} aria-pressed={isSwitch(p) ? on : undefined} disabled={!!why} onClick={() => use(x, on ? 0 : n)}>
              {on ? '✓ ' : ''}{p.name}{most > 0 && least === most && !on ? <small> · {least}</small> : null}{rounds > 0 && <small> · {roundsText(rounds, units)}{on ? '' : ' left'}</small>}{uses > 0 && <small> · {uses} left</small>}</button>
            {most > least && !on && <select aria-label={`Charges for ${p.name}`} value={n} disabled={!!why} onChange={(ev) => setSpend({ ...spend, [p.id]: +ev.target.value })}>
              {Array.from({ length: Math.max(1, Math.min(most, left ?? most) - least + 1) }, (_, i) => <option key={i} value={least + i}>{least + i}</option>)}</select>}
          </span>
        )
      })}</div>
      <div className="act-text"><RichDoc text={powerText(it, list.map((x) => x.p))} /></div>
    </article>
  )
}
