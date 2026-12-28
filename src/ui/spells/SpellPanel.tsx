import { useEffect } from 'react'
import { DAMAGE_TYPES, untyped } from '../../engine/dice'
import { changeBook, changeOwn, kindOf, rollsAt, spellsOf, type MySpell } from '../../engine/spells'
import type { SpellEdit } from '../../engine/types'
import { ask } from '../Ask'
import { partsTip } from '../calcTip'
import type { TabProps } from '../common'
import { DmgFormula } from '../DmgText'
import { inBody } from '../InBody'
import { ItemText } from '../ItemText'
import { Pips } from '../Pips'
import { RichDoc, SourceSuffix } from '../RichText'
import { abilityName, capital, fromText, kindText, areaOf, rangeOf, timeOf } from './show'
import { AbilityOptions, MadeFields, num, OwnFields, words } from './SpellForm'

export function useEscape(onClose: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
}

/** One of the character's spells: what it is, its numbers, and what can be changed about it. */
export function SpellPanel({ id, onClose, char, update, comp, reg }: TabProps & { id: string; onClose: () => void }) {
  useEscape(onClose)
  const s = spellsOf(char, comp, reg).find((x) => x.key === id)
  if (!s) return null
  const { def, own, edit } = s, rolls = rollsAt(s, s.level, comp, char.level), changed = Object.keys(edit).length
  const setEdit = (p: Partial<SpellEdit>) => update((c) => changeOwn(c, reg, (b) => {
    const next = Object.fromEntries(Object.entries({ ...b.edits?.[id], ...p }).filter(([, v]) => v !== undefined && v !== '')), { [id]: _was, ...rest } = b.edits ?? {}
    void _was
    return { ...b, edits: Object.keys(next).length ? { ...rest, [id]: next } : rest }
  }))
  const setOwn = (p: object) => update((c) => changeOwn(c, reg, (b) => ({ ...b, list: b.list?.map((x) => (x.id === own!.id ? { ...x, ...p } : x)) })))
  const remove = async () => {
    if (!await ask({ title: `Remove ${def.name}?`, yes: 'Remove', body: null })) return
    onClose()
    update((c) => changeOwn(c, reg, (b) => { const { [id]: _was, ...edits } = b.edits ?? {}; void _was; return { ...b, list: b.list?.filter((x) => x.id !== own!.id), edits } }))
  }
  const mark = (k: keyof SpellEdit) => (k in edit ? <span className="ovr-tag">changed</span> : null)
  const word = (k: 'name' | 'damage' | 'more' | 'range' | 'duration' | 'note', label: string, hint = 'As the spell says') => <label>{label} {mark(k)}<input value={edit[k] ?? ''} maxLength={200} placeholder={hint} onChange={(e) => setEdit({ [k]: words(e.target.value) })} /></label>
  const number = (k: 'hit' | 'dc' | 'setHit' | 'setDc', label: string, hint: string) => <label>{label} {mark(k)}<input type="number" value={edit[k] ?? ''} placeholder={hint} onChange={(e) => setEdit({ [k]: num(e.target.value) })} /></label>
  const yesNo = (k: 'concentration' | 'ritual', label: string) => <label>{label} {mark(k)}<select value={edit[k] === undefined ? '' : edit[k] ? 'yes' : 'no'} onChange={(e) => setEdit({ [k]: e.target.value === '' ? undefined : e.target.value === 'yes' })}><option value="">As the spell says</option><option value="yes">Yes</option><option value="no">No</option></select></label>
  const time = kindOf(def)
  return inBody(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel feat-panel sp-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={def.name}>
        <header><h3>{def.name}</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        {!s.bare && <p className="muted">{kindText(def)}</p>}
        <SpellFacts {...{ s, comp, reg }} rolls={rolls} />
        {s.free && <div className="act-uses"><Pips r={s.free} char={char} update={update} /><small className="muted">free{s.free.reset ? ` / ${s.free.reset}` : ', once spent they stay spent'}</small></div>}
        {edit.note && <p className="small">{edit.note}</p>}
        {own && <details className="feat-custom"><summary>How you have it</summary>
          <OwnFields {...{ reg, own }} cantrip={def.level === 0} casters={comp.casters} best={comp.spellAbility} set={setOwn} /></details>}
        {own?.custom && <details className="feat-custom"><summary>The spell</summary><MadeFields reg={reg} def={own.custom} set={(p) => setOwn({ custom: { ...own.custom, ...p } })} /></details>}
        <details className="feat-custom" open={changed > 0}>
          <summary>Customize {changed > 0 && <span className="muted small">· {changed} changed</span>}</summary>
          <div className="sinv-edit">
            {word('name', 'Name')}
            <label>Override spellcasting ability {mark('ability')}<select value={edit.ability ?? ''} onChange={(e) => setEdit({ ability: e.target.value || undefined })}><option value="">{s.item ? 'As the item says' : own?.cls && comp.casters.some((x) => x.own && x.id === own.cls) ? `As the class says` : 'As its source says'}</option><AbilityOptions reg={reg} /></select></label>
            {number('hit', 'Bonus to hit', '0')}{number('setHit', 'Set to hit', 'calculated')}
            {number('dc', 'Bonus to save DC', '0')}{number('setDc', 'Set save DC', 'calculated')}
            {word('damage', def.heal ? 'Healing dice' : 'Damage')}{word('more', def.heal ? 'Added to its healing' : 'Added to its damage', '2 or 1d4')}
            <label>Damage type {mark('type')}<select value={edit.type ?? ''} onChange={(e) => setEdit({ type: e.target.value || undefined })}><option value="">As the spell says</option>{DAMAGE_TYPES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}</select></label>
            <label>Casting time {mark('time')}<select value={edit.time ?? ''} onChange={(e) => setEdit({ time: e.target.value || undefined })}><option value="">As the spell says</option><option value="action">Action</option><option value="bonus">Bonus Action</option><option value="reaction">Reaction</option>{!time && edit.time && <option value={edit.time}>{edit.time}</option>}</select></label>
            {word('range', 'Range')}{word('duration', 'Duration')}
            {yesNo('concentration', 'Concentration')}{yesNo('ritual', 'Ritual')}
            <span className="wide">{word('note', 'Notes', '')}</span>
          </div>
          {changed > 0 && <button className="mt" onClick={() => update((c) => changeBook(c, (b) => { const { [id]: _was, ...edits } = b.edits ?? {}; void _was; return { ...b, edits } }))}>Undo all changes</button>}
        </details>
        {def.description && <div className="sd-rule"><RichDoc text={def.description} />{!own?.custom && <SourceSuffix book={def.book} page={def.page} link={def.link} />}</div>}
        {!def.description && s.item && <div className="sd-rule"><p className="muted">See <ItemText text={s.item.it.name} />.</p></div>}
        {own && <button className="mt danger" onClick={() => void remove()}>Remove this spell</button>}
      </aside>
    </div>)
}

/** Its facts, with its rolls. */
export function SpellFacts({ s, comp, reg, rolls }: Pick<TabProps, 'comp' | 'reg'> & { s: MySpell; rolls: ReturnType<typeof rollsAt> }) {
  const { def } = s, p = rolls.parts[0], comps = def.components && [def.components.split('').join(', '), def.material && `(${def.material})`].filter(Boolean).join(' '), from = fromText(s, reg)
  const attack = rolls.parts.some((x) => x.attack), save = rolls.parts.find((x) => x.save)
  const hit = [p?.damage && <DmgFormula expr={p.damage} key="d" />, p?.heal && untyped(p.heal), p?.temp && `${untyped(p.temp)} temporary`].filter(Boolean)
  return (
    <dl className="feat-stats">
      {from && <><dt>Source</dt><dd><ItemText text={from} /></dd></>}
      {def.time && <><dt>Casting time</dt><dd>{timeOf(def)}{def.ritual && ' or Ritual'}{def.trigger && <small className="muted block">{def.trigger}</small>}</dd></>}
      {def.range && <><dt>Range</dt><dd>{rangeOf(def, comp)}</dd></>}
      {def.area && <><dt>Area</dt><dd>{areaOf(def, comp)}</dd></>}
      {comps && <><dt>Components</dt><dd>{comps}</dd></>}
      {def.duration && <><dt>Duration</dt><dd>{def.concentration && 'Concentration, '}{def.concentration ? def.duration.replace(/^./, (x) => x.toLowerCase()) : def.duration}</dd></>}
      {attack && <><dt>To hit</dt><dd><span {...partsTip(`${def.name} to hit`, s.hit.total, s.hit.parts, { bonus: true })}>{s.hit.total < 0 ? '−' : '+'}{Math.abs(s.hit.total)}</span></dd></>}
      {save && <><dt>Save DC</dt><dd><span {...partsTip(`${def.name} save DC`, s.dc.total, s.dc.parts)}>{s.dc.total}</span> {abilityName(reg, save.save!)}</dd></>}
      {hit.length > 0 && <><dt>{p?.heal ? 'Healing' : p?.damage ? 'Damage' : 'Hit Points'}</dt><dd>{rolls.times > 1 && `${rolls.times} × `}{hit}</dd></>}
    </dl>
  )
}
