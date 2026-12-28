import { because } from '../../engine/why'
import { useState } from 'react'
import { roll, untyped } from '../../engine/dice'
import { heal } from '../../engine/casts'
import { concentratingApart, endEarly, ongoingOf, useLater as doLater, type LaterAct, type OngoingSpell } from '../../engine/ongoing'
import { settingsOf } from '../../engine/settings'
import { castOn } from '../../online/party'
import { timesLeft } from '../ConditionTag'
import { DmgLabel, Heals } from '../DmgText'
import { setHotbarPrefs, useHotbarPrefs } from '../hotbar/prefs'
import { Icon } from '../Icon'
import { inBody } from '../InBody'
import { reachable } from '../UseOn'
import { HitOrDc, type SpellDoing } from './CastCard'
import { attackKeys, resultsOf, rollSpell } from './rollSpell'
import { changesOf, PLAIN, RollTweaks } from './RollTweaks'
import { spellTint } from '../iconTint'
import { abilityName, spellIcon } from './show'
import { showHits } from './SpellHits'
import { afterHits, pushAll, TableResults } from './SpellTables'
import { rollTable } from '../../engine/spellTables'
import { HealArea } from './TargetPick'
import { FormDialog } from '../shape/Form'

/** Opens and closes the menu of what your lasting spells let you do. Only there while one does. */
export function OngoingButton({ at, className = '', ...props }: Pick<SpellDoing, 'char' | 'comp' | 'reg'> & { at: 'going' | 'goingTab'; className?: string }) {
  const list = ongoingOf(props.char, props.comp, props.reg), apart = concentratingApart(props.char, list), on = !!useHotbarPrefs()[at], names = [...list.map((o) => o.name), ...(apart ? [apart.name] : [])]
  if (!names.length) return null
  return <button type="button" className={`going-open ${on ? 'on' : ''} ${className}`} aria-expanded={on} aria-label="Active spells" title={`Active spells\n${names.join('\n')}`} onClick={() => setHotbarPrefs({ [at]: !on })}><Icon name="effect" /><b>{names.length}</b></button>
}

const TAKES = { action: 'Action', bonus: 'Bonus Action', reaction: 'Reaction' }

/** What your spells let you do while they last: attack with one again, move it, roll its damage. Above the hotbar, and at the top of Spells. */
export function Ongoing({ at, className = '', ...props }: SpellDoing & { /** where it is, as each is opened on its own */ at: 'going' | 'goingTab'; className?: string }) {
  const { char, comp, reg, update, roller, onAct, onRoll, say, campaign } = props, list = ongoingOf(char, comp, reg), apart = concentratingApart(char, list), units = settingsOf(char, reg).durationUnits
  const [asking, setAsking] = useState<{ id: string; name: string } | null>(null), [tweaks, setTweaks] = useState(PLAIN), open = !!useHotbarPrefs()[at]
  const asked = list.find((o) => o.id === asking?.id), ask = asked?.acts.find((a) => a.l.name === asking?.name), shut = () => { setAsking(null); setTweaks(PLAIN) }

  const [forming, setForming] = useState<{ o: OngoingSpell; a: LaterAct } | null>(null)
  const go = (o: OngoingSpell, a: LaterAct) => {
    const { l, rolls, s } = a, p = rolls?.parts[0]
    // someone else's form is changed on their own sheet
    if (l.forms && (o.def.shape?.later || comp.shape?.spell.id === o.def.id)) return setForming({ o, a })
    update((c) => doLater(c, comp, reg, o, l))
    shut()
    const tables = (l.tables ?? []).map((t) => ({ t, first: rollTable(t, o.name) }))
    for (const x of tables) pushAll(x.first, roller.push)
    const foot = tables.map(({ t, first }, i) => <TableResults key={i} spell={o.name} table={t} first={first} reg={reg} dc={s.dc.total} push={roller.push} />)
    if (tables.length && !p) return showHits(o.name, [], undefined, foot)
    if (l.dice) return roller.roll(l.dice, `${o.name}: ${l.name}`)
    if (!rolls || !p) return say(`${o.name}: ${l.name}`)
    if (p.heal) {
      const r = roll(untyped(p.heal), `${o.name}: ${l.name}`), party = (reachable(campaign, reg, [{ self: true }]) ?? []).filter((m) => m.character !== reg.party?.character)
      roller.push(r)
      return showHits(o.name, [], [{ name: l.name, roll: r, more: <HealArea amount={r.total} party={party} onHeal={async (t) => {
        if (t.party.length) await castOn(campaign!.id, char.id, t.party, { name: `${o.name}: ${l.name}`.slice(0, 80), heal: r.total }, false, crypto.randomUUID())
        if (t.me) update((c) => because(c, heal(c, r.total, comp.stat('hp'), reg), o.name, { max: comp.stat('hp') }))
      }} /> }])
    }
    if (!p.attack && !p.damage) return say(`${o.name}: ${l.name}. DC ${s.dc.total} ${abilityName(reg, p.save!)} save`)
    const hits = rollSpell({ s, rolls, char, comp, reg, mode: roller.mode, change: changesOf(tweaks) })
    for (const r of resultsOf(hits)) roller.push(r)
    if (p.attack) { onAct('attack', `your ${o.name} attack roll`); onRoll(attackKeys(p, s.ability), `your ${o.name} attack roll`) }
    // one roll of damage is in the rolls already
    if (hits.length < 2 && !p.attack && !tables.length && !(l.rolls && (o.def.drains || o.def.leaps))) return
    showHits(o.name, hits, undefined, <>{l.rolls && afterHits({ def: o.def, list: hits, level: o.def.level, spell: o.name, again: () => hits, onHeal: (n) => update((c) => because(c, heal(c, n, comp.stat('hp'), reg), o.name, { max: comp.stat('hp') })) })}{foot}</>)
  }
  if ((!list.length && !apart) || !open) return null
  const end = (o?: OngoingSpell) => <button type="button" className="going-end" title={`End ${o?.name ?? apart?.name}\nEnds Concentration`} onClick={() => update((c) => endEarly(c, o))}>End</button>
  return <>
    <div className={`going ${className}`} role="group" aria-label="Active spells">
      {list.map((o) => <div key={o.id} className="going-spell">
        <span className="going-name"><Icon name={spellIcon(o.def)} tint={spellTint(o.def)} /> <strong>{o.name}</strong>{o.to && <small className="muted"> on {o.to}</small>}{o.left > 0 && <small className="muted"> · {timesLeft([o.left], units)}</small>}</span>
        <span className="going-acts">{o.acts.map((a) => { const p = a.rolls?.parts[0]
          return <button key={a.l.name} type="button" className="going-act" disabled={!!a.why} title={[a.l.name, a.l.takes && TAKES[a.l.takes], a.l.note, p?.save && `DC ${a.s.dc.total} ${abilityName(reg, p.save)} saving throw${p.saved === 'half' ? ', half damage on a success' : ''}`, a.why && `Can't: ${a.why}`].filter(Boolean).join('\n')}
            onClick={() => (p?.attack ? setAsking({ id: o.id, name: a.l.name }) : go(o, a))}>
            {a.l.takes && <span className={`econ-${a.l.takes}`}><i className="econ-shape" /></span>}{a.l.name}{p?.damage && <small><DmgLabel expr={p.damage} /></small>}{p?.heal && <small><Heals>{untyped(p.heal)} HP</Heals></small>}{p?.save && <small className="muted">DC {a.s.dc.total}</small>}</button> })}</span>
        {o.stop && end(o)}
      </div>)}
      {apart && <div className="going-spell"><span className="going-name"><Icon name="concentrating" /> <strong>{apart.name}</strong>{apart.left > 0 && <small className="muted"> · {timesLeft([apart.left], units)}</small>}</span><span className="going-acts" />{end()}</div>}
    </div>
    {forming && <FormDialog title={forming.o.def.shape!.later ? `${forming.o.name}: ${forming.a.l.name}` : 'Change form'} rule={forming.o.def.shape!} {...{ reg, char }} now={comp.shape?.id.match(/~([^@]+)/)?.[1]} yes={forming.o.def.shape!.later ? forming.a.l.name : 'Change'} onClose={() => setForming(null)}
      note={forming.a.l.save && `DC ${forming.a.s.dc.total} ${abilityName(reg, forming.a.l.save)} saving throw. Pick the body's stat block if it fails.`}
      onPick={(pick) => { update((c) => doLater(c, comp, reg, forming.o, { ...forming.a.l, pick })); setForming(null) }} />}
    {asked && ask?.rolls && inBody(<div className="trig-back" onClick={shut} onKeyDown={(e) => e.key === 'Escape' && shut()}>
      <div className="trig-card cast-card" role="dialog" aria-label={`${asked.name}: ${ask.l.name}`} onClick={(e) => e.stopPropagation()}>
        <h3>{asked.name}{ask.l.name !== 'Attack' && `: ${ask.l.name}`}</h3>
        <div className="sp-cast">
          <div className="sp-rolls"><div><HitOrDc {...{ comp, reg, roller }} s={ask.s} r={ask.rolls.parts[0]} />{ask.rolls.parts[0].damage && <DmgLabel expr={ask.rolls.parts[0].damage} />}</div></div>
          {ask.l.note && <small>{ask.l.note}</small>}
          <RollTweaks part={ask.rolls.parts[0]} rolls={ask.rolls} {...{ tweaks, setTweaks }} />
          <div className="row cast-go"><button type="button" className="hot-go on" autoFocus disabled={!!ask.why} onClick={() => go(asked, ask)}>Roll</button><button type="button" onClick={shut}>Cancel</button></div>
        </div>
      </div></div>)}
  </>
}
