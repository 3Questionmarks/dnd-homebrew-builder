import { useState } from 'react'
import { d20, roll } from '../../engine/dice'
import { resolveBlock, type Extra } from '../../engine/extras'
import { takeAction } from '../../engine/actions'
import { formBlock, formsFor, leaveForm, takeForm } from '../../engine/shape'
import { settingsOf } from '../../engine/settings'
import type { Character, Registry, ShapeRule } from '../../engine/types'
import type { Roller } from '../../App'
import { useAccess } from '../access'
import type { TabProps } from '../common'
import { timesLeft } from '../ConditionTag'
import { rollEntry } from '../extras/rollCreature'
import { limited, plainName, StatBlock } from '../extras/StatBlock'
import { setHotbarPrefs, useHotbarPrefs } from '../hotbar/prefs'
import { AttackMenu } from '../AttackMenu'
import { Icon } from '../Icon'
import { inBody } from '../InBody'
import { resultsOf } from '../spells/rollSpell'
import { showHits } from '../spells/SpellHits'
import { useEscape } from '../spells/SpellPanel'

/** Picks the creature to turn into, with its stat block to look at. `char`: the character it's for, when that's this one. */
export function FormPick({ rule, reg, level, char, value, set, name = 'Form' }: { rule: ShapeRule; reg: Registry; level: number; char?: Character; value?: string; set: (id: string) => void; name?: string }) {
  const list = formsFor(rule, reg, level, char), def = value ? formBlock(reg, value, char) : undefined
  if (!list.length) return <small>No creature fits. Add one in Extras first.</small>
  const crs = [...new Set(list.filter((x) => !x.own).map((x) => x.cr))]
  return <>
    <label className="cast-line"><span>{name}</span><select value={value} onChange={(e) => set(e.target.value)}>
      {list.some((x) => x.own) && <optgroup label="From Extras">{list.filter((x) => x.own).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>}
      {crs.map((cr) => <optgroup key={cr} label={`CR ${cr}`}>{list.filter((x) => !x.own && x.cr === cr).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}
    </select></label>
    {def && <details className="form-block"><summary>Stat block</summary><StatBlock b={resolveBlock(def)} reg={reg} /></details>}
  </>
}
/** What's picked, or the first that fits. */
export const formFor = (picked: string | undefined, rule: ShapeRule, reg: Registry, level: number, char?: Character) => { const l = formsFor(rule, reg, level, char); return (l.find((x) => x.id === picked) ?? l.find((x) => !x.own) ?? l[0])?.id }

/** Changing to another form, or taking on the first. */
export function FormDialog({ title, rule, reg, char, note, now, yes, onPick, onClose }: { title: string; rule: ShapeRule; reg: Registry; char: Character; note?: string; now?: string; yes: string; onPick: (id: string) => void; onClose: () => void }) {
  useEscape(onClose)
  const [picked, setPicked] = useState(now), id = formFor(picked, rule, reg, char.level, char)
  return inBody(<div className="trig-back" onClick={onClose}>
    <div className="trig-card cast-card" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
      <h3>{title}</h3>
      <div className="sp-cast">{note && <small>{note}</small>}<FormPick {...{ rule, reg, char }} level={char.level} value={id} set={setPicked} />
        <div className="row cast-go"><button type="button" className="hot-go on" disabled={!id} onClick={() => onPick(id!)}>{yes}</button><button type="button" onClick={onClose}>Cancel</button></div></div>
    </div></div>)
}

type At = 'form' | 'formTab'
/** Opens and closes the stat block of the form you're in. Only there while you're in one. */
export function FormButton({ comp, at, className = '' }: Pick<TabProps, 'comp'> & { at: At; className?: string }) {
  const on = !!useHotbarPrefs()[at], s = comp.shape
  return s ? <button type="button" className={`going-open ${on ? 'on' : ''} ${className}`} aria-expanded={on} aria-label="Your form" title={`${s.block.name}\n${s.spell.name}`} onClick={() => setHotbarPrefs({ [at]: !on })}><Icon name="rolePaw" /><b>{s.block.name}</b></button> : null
}
export function FormMenu({ char, comp, reg, update, roller, onAct = () => {}, at, className = '' }: TabProps & { roller: Roller; onAct?: (event: string, what: string) => void; at: At; className?: string }) {
  const open = !!useHotbarPrefs()[at], s = comp.shape, watching = !!useAccess(), [changing, setChanging] = useState(false), [used, setUsed] = useState<string[]>([]), [attacking, setAttacking] = useState<string>(), [foes, setFoes] = useState<Set<string>>(() => new Set())
  if (!s || !open) return null
  const left = char.effectRounds?.[s.id] ?? 0, pick = s.id.match(/~([^@]+)/)?.[1], name = s.block.name, end = () => update((c) => leaveForm(c, s.spell))
  const spend = (e: string) => { if (limited(e)) setUsed((l) => (l.includes(e) ? l : [...l, e])) }
  // attacks are with the character's own; this is for the rest of what it can do
  const entry = (e: string, r: Parameters<typeof rollEntry>[0]['r']) => {
    spend(e)
    if (r.heal) return roller.push(roll(r.heal, `${plainName(e)} healing`))
    const h = rollEntry({ x: { uid: 'form', conditions: comp.conditions.map((c) => c.id) } as Extra, who: name, name: plainName(e), r, char, reg, mode: roller.mode })
    for (const y of resultsOf([h])) roller.push(y)
    showHits(name, [h])
  }
  return <section className={`form-menu ${className}`} role="group" aria-label="Your form">
    <div className="form-head"><Icon name="rolePaw" /><strong>{name}</strong><small className="muted">{[s.spell.name, left > 0 && timesLeft([left], settingsOf(char, reg).durationUnits)].filter(Boolean).join(' · ')}</small>
      {!watching && s.rule.again && <button type="button" className="small" onClick={() => setChanging(true)}>Change form</button>}
      {!watching && !s.rule.pool && <button type="button" className="small" onClick={end}>End</button>}</div>
    <StatBlock b={s.block} reg={reg} rolls={watching ? undefined : { check: (label, bonus) => roller.roll(d20(bonus, roller.mode), label), save: (a, bonus) => roller.roll(d20(bonus, roller.mode), `${reg.rules.abilities.find((x) => x.id === a)?.name} save`), entry, used, use: (e) => setUsed((l) => (l.includes(e) ? l.filter((x) => x !== e) : [...l, e])), elsewhere: true,
      attack: { open: setAttacking, toHit: (n) => comp.attacks.find((a) => a.name === n && !a.itemUid)?.toHit ?? undefined } }} />
    {attacking && <AttackMenu {...{ char, update, comp, reg, roller, onAct, foes, setFoes }} gripOf={() => ({ two: false, can: false })} initialAttack={attacking} onClose={() => setAttacking(undefined)} />}
    {changing && <FormDialog title="Change form" rule={s.rule} {...{ reg, char }} now={pick} yes="Change" onClose={() => setChanging(false)} onPick={(id) => { update((c) => takeForm(takeAction(c, comp, 'action', `${s.spell.name}: Change Form`), s.spell, id)); setChanging(false); setUsed([]) }} />}
  </section>
}
