import { useState } from 'react'
import { roll, untyped } from '../../engine/dice'
import { heal } from '../../engine/casts'
import { endOngoing, ongoingOf, useLater as doLater, type LaterAct, type OngoingSpell } from '../../engine/ongoing'
import { settingsOf } from '../../engine/settings'
import { castOn } from '../../online/party'
import { timesLeft } from '../ConditionTag'
import { DmgLabel } from '../DmgText'
import { Icon } from '../Icon'
import { inBody } from '../InBody'
import { reachable } from '../UseOn'
import { HitOrDc, type SpellDoing } from './CastCard'
import { attackKeys, resultsOf, rollSpell } from './rollSpell'
import { changesOf, PLAIN, RollTweaks } from './RollTweaks'
import { abilityName, spellIcon } from './show'
import { showHits } from './SpellHits'
import { HealArea } from './TargetPick'

const TAKES = { action: 'Action', bonus: 'Bonus Action', reaction: 'Reaction' }

/** What your spells let you do while they last: attack with one again, move it, roll its damage. Above the hotbar, and at the top of Spells. */
export function Ongoing({ className = '', ...props }: SpellDoing & { className?: string }) {
  const { char, comp, reg, update, roller, onAct, onRoll, say, campaign } = props, list = ongoingOf(char, comp, reg), units = settingsOf(char, reg).durationUnits
  const [asking, setAsking] = useState<{ id: string; name: string } | null>(null), [tweaks, setTweaks] = useState(PLAIN)
  const asked = list.find((o) => o.id === asking?.id), ask = asked?.acts.find((a) => a.l.name === asking?.name), shut = () => { setAsking(null); setTweaks(PLAIN) }

  const go = (o: OngoingSpell, a: LaterAct) => {
    const { l, rolls, s } = a, p = rolls?.parts[0]
    update((c) => doLater(c, comp, reg, o, l))
    shut()
    if (l.dice) return roller.roll(l.dice, `${o.name}: ${l.name}`)
    if (!rolls || !p) return say(`${o.name}: ${l.name}`)
    if (p.heal) {
      const r = roll(untyped(p.heal), `${o.name}: ${l.name}`), party = (reachable(campaign, reg, [{ self: true }]) ?? []).filter((m) => m.character !== reg.party?.character)
      roller.push(r)
      return showHits(o.name, [], [{ name: l.name, roll: r, more: <HealArea amount={r.total} party={party} onHeal={async (t) => {
        if (t.party.length) await castOn(campaign!.id, char.id, t.party, { name: `${o.name}: ${l.name}`.slice(0, 80), heal: r.total }, false, crypto.randomUUID())
        if (t.me) update((c) => heal(c, r.total, comp.stat('hp'), reg))
      }} /> }])
    }
    if (!p.attack && !p.damage) return say(`${o.name}: ${l.name}. DC ${s.dc.total} ${abilityName(reg, p.save!)} save`)
    const hits = rollSpell({ s, rolls, char, comp, reg, mode: roller.mode, change: changesOf(tweaks) })
    for (const r of resultsOf(hits)) roller.push(r)
    if (p.attack) { onAct('attack', `your ${o.name} attack roll`); onRoll(attackKeys(p, s.ability), `your ${o.name} attack roll`) }
    showHits(o.name, hits)
  }
  if (!list.length) return null
  return <>
    <div className={`going ${className}`} role="group" aria-label="Active spells">
      {list.map((o) => <div key={o.id} className="going-spell">
        <span className="going-name"><Icon name={spellIcon(o.def)} /> <strong>{o.name}</strong>{o.to && <small className="muted"> on {o.to}</small>}{o.left > 0 && <small className="muted"> · {timesLeft([o.left], units)}</small>}</span>
        <span className="going-acts">{o.acts.map((a) => { const p = a.rolls?.parts[0]
          return <button key={a.l.name} type="button" className="going-act" disabled={!!a.why} title={[a.l.name, a.l.takes && TAKES[a.l.takes], a.l.note, p?.save && `DC ${a.s.dc.total} ${abilityName(reg, p.save)} saving throw${p.saved === 'half' ? ', half damage on a success' : ''}`, a.why && `Can't: ${a.why}`].filter(Boolean).join('\n')}
            onClick={() => (p?.attack ? setAsking({ id: o.id, name: a.l.name }) : go(o, a))}>
            {a.l.takes && <span className={`econ-${a.l.takes}`}><i className="econ-shape" /></span>}{a.l.name}{p?.damage && <small><DmgLabel expr={p.damage} /></small>}{p?.heal && <small>{untyped(p.heal)} HP</small>}{p?.save && <small className="muted">DC {a.s.dc.total}</small>}</button> })}</span>
        <button type="button" className="linkish" aria-label={`End ${o.name}`} title={`End ${o.name}`} onClick={() => update((c) => endOngoing(c, o.id))}>✕</button>
      </div>)}
    </div>
    {asked && ask?.rolls && inBody(<div className="trig-back" onClick={shut} onKeyDown={(e) => e.key === 'Escape' && shut()}>
      <div className="trig-card cast-card" role="dialog" aria-label={`${asked.name}: ${ask.l.name}`} onClick={(e) => e.stopPropagation()}>
        <h3>{asked.name}{ask.l.name !== 'Attack' && `: ${ask.l.name}`}</h3>
        <div className="sp-cast">
          <div className="sp-rolls"><div><HitOrDc {...{ comp, reg, roller }} s={ask.s} r={ask.rolls.parts[0]} />{ask.rolls.parts[0].damage && <DmgLabel expr={ask.rolls.parts[0].damage} />}</div></div>
          {ask.l.note && <small>{ask.l.note}</small>}
          <RollTweaks part={ask.rolls.parts[0]} rolls={ask.rolls} {...{ tweaks, setTweaks }} />
          <div className="row"><button type="button" className="hot-go on" autoFocus disabled={!!ask.why} onClick={() => go(asked, ask)}>Roll</button><button type="button" onClick={shut}>Cancel</button></div>
        </div>
      </div></div>)}
  </>
}
