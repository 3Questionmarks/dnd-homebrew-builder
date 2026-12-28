import { useState } from 'react'
import { d20, roll, signed } from '../../engine/dice'
import { blockOf, calledOf, DAMAGE_KINDS, extrasOf, healed, hpOf, hurtExtra, nameOf, removeExtra, setExtra, through, withTemp, type Block, type Extra } from '../../engine/extras'
import { settingsOf } from '../../engine/settings'
import { spellsOf } from '../../engine/spells'
import { rollsOf, type EntryRolls } from '../../engine/statblock'
import type { CreatureDef } from '../../engine/types'
import type { Roller } from '../../App'
import { useAccess } from '../access'
import { ask } from '../Ask'
import type { TabProps } from '../common'
import { timesLeft } from '../ConditionTag'
import { DmgLabel } from '../DmgText'
import { setHotbarPrefs, useHotbarPrefs } from '../hotbar/prefs'
import { Icon } from '../Icon'
import { inBody } from '../InBody'
import { conditionTip } from '../RichText'
import { resultsOf } from '../spells/rollSpell'
import { changesOf, PLAIN, RollTweaks } from '../spells/RollTweaks'
import { abilityName } from '../spells/show'
import { showHits } from '../spells/SpellHits'
import { useEscape } from '../spells/SpellPanel'
import { AddExtra } from './AddExtra'
import { BlockForm } from './BlockForm'
import { modeFor, rollEntry } from './rollCreature'
import { limited, plainName, StatBlock } from './StatBlock'

type Props = TabProps & { roller: Roller }
const here = (x: Extra) => !x.away

export function ExtrasTab(props: Props) {
  const [adding, setAdding] = useState(false), n = extrasOf(props.char).length, watching = !!useAccess()
  return <div className="ex-tab">
    {!watching && <div className="row"><button onClick={() => setAdding(true)}>Add creature</button></div>}
    {n ? <Extras {...props} /> : <p className="muted">No creatures yet.</p>}
    {adding && <AddExtra {...props} onClose={() => setAdding(false)} />}
  </div>
}

/** Opens and closes the creatures above the hotbar. Only there while one is with the character. */
export function ExtrasButton({ char, reg }: Pick<TabProps, 'char' | 'reg'>) {
  const list = extrasOf(char).filter(here), on = !!useHotbarPrefs().extras
  if (!list.length) return null
  return <button type="button" className={`going-open hot-side ${on ? 'on' : ''}`} aria-expanded={on} aria-label="Extras" title={`Extras\n${list.map((x) => calledOf(x, reg)).join('\n')}`} onClick={() => setHotbarPrefs({ extras: !on })}><Icon name="rolePaw" /><b>{list.length}</b></button>
}
export function ExtrasMenu(props: Props) {
  const open = !!useHotbarPrefs().extras
  return open && extrasOf(props.char).some(here) ? <div className="hot-side ex-menu" role="group" aria-label="Extras"><Extras {...props} only={here} /></div> : null
}

function Extras({ only, ...props }: Props & { only?: (x: Extra) => boolean }) {
  const { char, comp, reg } = props, [open, setOpen] = useState<string>(), spells = extrasOf(char).some((x) => x.cast) ? spellsOf(char, comp, reg) : [], list = extrasOf(char).filter((x) => !only || only(x))
  const sorted = [...list.filter(here), ...list.filter((x) => x.away)], same: Record<string, number> = {}
  // two skeletons are told apart by a number
  return <div className="ex-list">{sorted.map((x) => {
    const b = blockOf(x, reg, spells, comp), name = nameOf(x, b), n = (same[name] = (same[name] ?? 0) + 1), many = list.filter((y) => calledOf(y, reg) === name).length > 1
    return <OneExtra key={x.uid} {...props} x={x} b={b} name={many ? `${name} ${n}` : name} open={open === x.uid} toggle={() => setOpen(open === x.uid ? undefined : x.uid)} />
  })}</div>
}

function OneExtra({ x, b, name, open, toggle, char, reg, update, roller }: Props & { x: Extra; b: Block; name: string; open: boolean; toggle: () => void }) {
  const watching = !!useAccess(), hp = hpOf(x, b.hp), units = settingsOf(char, reg).durationUnits, left = x.cast?.on ? timesLeft([char.effectRounds?.[x.cast.on] ?? 0], units) : undefined
  const [amount, setAmount] = useState(''), [type, setType] = useState(''), [asking, setAsking] = useState<{ name: string; r: EntryRolls } | null>(null), [tweaks, setTweaks] = useState(PLAIN), [editing, setEditing] = useState<CreatureDef | null>(null)
  const n = Math.max(0, Math.floor(+amount || 0)), set = (fn: (x: Extra) => Extra) => update((c) => setExtra(c, x.uid, fn)), done = () => { setAmount(''); setType('') }
  const gets = through(n, type || undefined, b), conditions = x.conditions ?? [], shut = () => { setAsking(null); setTweaks(PLAIN) }
  const known = Object.keys(reg.rules.conditionRules ?? {}).filter((id) => id !== 'exhaustion' && reg.glossary[`condition:${id}`])
  const test = (what: 'check' | 'save', label: string, bonus: number, ability?: string) => { const m = modeFor(x, reg, what, roller.mode, ability); roller.roll(d20(bonus, m.mode), `${name}: ${label}${m.note}`) }
  const spend = (e: string) => { if ((limited(e) || /Recharges after/i.test(e)) && !x.used?.includes(e)) set((y) => ({ ...y, used: [...(y.used ?? []), e] })) }
  const go = (e: string, r: EntryRolls) => {
    spend(e); shut()
    if (r.heal) return roller.push(roll(r.heal, `${name}: ${plainName(e)} healing`))
    const h = rollEntry({ x, who: name, name: plainName(e), r, char, reg, mode: roller.mode, change: changesOf(tweaks) })
    for (const y of resultsOf([h])) roller.push(y)
    showHits(name, [h])
  }
  const act = (e: string, r: EntryRolls) => (r.attack ? setAsking({ name: e, r }) : go(e, r))
  const peaceful = x.cast?.peaceful ? `${x.cast.name}: it can't attack` : undefined
  const quick = [...(b.actions ?? []), ...(b.bonusActions ?? [])].map((e) => ({ e, r: rollsOf(e) })).filter(({ r }) => r.attack && !peaceful)
  const remove = async () => { if (x.cast && !x.cast.kept || await ask({ title: `Remove ${name}?`, body: 'Its stat block and notes go too.', yes: 'Remove', danger: true })) update((c) => removeExtra(c, x.uid, !x.cast)) }
  const wraps = x.cast?.kept
  return (
    <section className={`ex-one ${x.away ? 'ex-away' : ''} ${hp <= 0 ? 'ex-down' : ''}`}>
      <div className="ex-head">
        <button type="button" className="linkish ex-name" aria-expanded={open} onClick={toggle}><Icon name="rolePaw" /><span><strong>{name}</strong><small className="muted block">{[[b.size, b.type].filter(Boolean).join(' '), b.form && b.type !== b.form && b.size !== b.form && b.form, x.cast?.name !== name && x.cast?.name, left, x.away && 'Away'].filter(Boolean).join(' · ')}</small></span></button>
        <span className="ex-num"><small>AC</small><b>{b.ac}</b></span>
        <span className="ex-num ex-hp" title={x.temp ? `${x.temp} Temporary Hit Points` : undefined}><small>HP</small><b>{hp}{x.temp ? <i>+{x.temp}</i> : null}<small> / {b.hp}</small></b><span className="ex-bar"><i style={{ width: `${(100 * hp) / b.hp}%` }} /></span></span>
        {!watching && !x.away && <form className="ex-hurt" onSubmit={(e) => e.preventDefault()}>
          <input type="number" min={0} aria-label={`Amount for ${name}`} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <button type="button" className="small" disabled={!n} title={gets !== n ? `Takes ${gets}` : undefined} onClick={() => { update((c) => hurtExtra(c, x.uid, gets, b.hp)); done() }}>Damage{type && gets !== n && ` (${gets})`}</button>
          <button type="button" className="small" disabled={!n} onClick={() => { set((y) => healed(y, n, b.hp)); done() }}>Heal</button>
        </form>}
      </div>
      {(conditions.length > 0 || (quick.length > 0 && !x.away && hp > 0 && !watching)) && <div className="ex-quick">
        {conditions.map((id) => <span key={id} className="def-chip cond-chip" {...conditionTip(reg, id)}>{reg.glossary[`condition:${id}`]?.name ?? id}{!watching && <button type="button" className="linkish" aria-label={`End ${id}`} onClick={() => set((y) => ({ ...y, conditions: y.conditions?.filter((c) => c !== id) }))}>✕</button>}</span>)}
        {!watching && !x.away && hp > 0 && quick.map(({ e, r }) => <button key={e.name} type="button" className="going-act" disabled={x.used?.includes(e.name)} onClick={() => act(e.name, r)}>{plainName(e.name)} <b>{signed(r.attack!.bonus)}</b>{r.damage && <small><DmgLabel expr={r.damage} /></small>}</button>)}</div>}
      {open && <div className="ex-body">
        {!watching && <div className="ex-tools">
          <label>Damage type<select value={type} onChange={(e) => setType(e.target.value)}><option value="">Any</option>{DAMAGE_KINDS.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</select></label>
          <button type="button" className="small" disabled={!n} onClick={() => { set((y) => withTemp(y, n)); done() }}>Add temporary HP</button>
          <label>Condition<select value="" onChange={(e) => { const id = e.target.value; if (id) set((y) => ({ ...y, conditions: [...(y.conditions ?? []), id] })) }}><option value="">Add</option>{known.filter((id) => !conditions.includes(id)).map((id) => <option key={id} value={id}>{reg.glossary[`condition:${id}`].name}</option>)}</select></label>
        </div>}
        <StatBlock b={b} reg={reg} rolls={watching || x.away ? undefined : { check: (label, bonus, a) => test('check', label, bonus, a), save: (a, bonus) => test('save', `${abilityName(reg, a)} save`, bonus, a), entry: act, used: x.used ?? [], use: (e) => set((y) => ({ ...y, used: y.used?.includes(e) ? y.used.filter((u) => u !== e) : [...(y.used ?? []), e] })), peaceful }} />
        {!watching && <>
          <label className="ex-notes">Notes<textarea rows={2} maxLength={2000} value={x.notes ?? ''} onChange={(e) => set((y) => ({ ...y, notes: e.target.value || undefined }))} /></label>
          <div className="row wrap"><label>Name <input maxLength={80} value={x.name ?? ''} placeholder={b.name} onChange={(e) => set((y) => ({ ...y, name: e.target.value || undefined }))} /></label>
            {!x.cast?.on && <button type="button" className="small" onClick={() => set((y) => ({ ...y, away: y.away ? undefined : true }))}>{x.away ? 'Bring back' : 'Send away'}</button>}
            <button type="button" className="small" onClick={() => { const { form: _f, ...d } = b; void _f; setEditing({ ...d, id: 'own' }) }}>Edit stat block</button>
            <button type="button" className="small danger" onClick={() => void remove()}>{wraps ? 'Dismiss' : 'Remove'}</button></div>
        </>}
        {watching && x.notes && <p>{x.notes}</p>}
      </div>}
      {asking && inBody(<div className="trig-back" onClick={shut} onKeyDown={(e) => e.key === 'Escape' && shut()}>
        <div className="trig-card cast-card" role="dialog" aria-label={`${name}: ${asking.name}`} onClick={(e) => e.stopPropagation()}>
          <h3>{name}: {plainName(asking.name)}</h3>
          <div className="sp-cast"><div className="sp-rolls"><div><b>{signed(asking.r.attack!.bonus)}</b>{asking.r.damage && <DmgLabel expr={asking.r.damage} />}</div></div>
            <RollTweaks part={{ attack: asking.r.attack!.ranged ? 'ranged' : 'melee', damage: asking.r.damage }} rolls={{ parts: [], times: 1, targets: 1 }} {...{ tweaks, setTweaks }} />
            <div className="row cast-go"><button type="button" className="hot-go on" autoFocus onClick={() => go(asking.name, asking.r)}>Roll</button><button type="button" onClick={shut}>Cancel</button></div></div>
        </div></div>)}
      {editing && <EditBlock {...{ reg }} def={editing} set={setEditing} onClose={() => setEditing(null)} onSave={() => { set((y) => ({ ...y, block: { ...editing, name: editing.name.trim() || b.name } })); setEditing(null) }} onReset={x.block && x.from ? () => { set((y) => ({ ...y, block: undefined })); setEditing(null) } : undefined} />}
    </section>
  )
}

function EditBlock({ reg, def, set, onSave, onClose, onReset }: Pick<TabProps, 'reg'> & { def: CreatureDef; set: (d: CreatureDef) => void; onSave: () => void; onClose: () => void; onReset?: () => void }) {
  useEscape(onClose)
  return inBody(<div className="trig-back" onClick={onClose}><form className="trig-card sp-add" role="dialog" aria-label="Edit stat block" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); onSave() }}>
    <header><h3>Edit stat block</h3><button type="button" className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
    <div className="sp-scroll"><BlockForm reg={reg} def={def} set={set} /></div>
    <div className="row"><button className="on">Save</button><button type="button" onClick={onClose}>Cancel</button>{onReset && <button type="button" onClick={onReset}>Back to the original</button>}</div></form></div>)
}
