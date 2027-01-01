import { SpellMark } from './SpellMark'
import { useEffect, useState } from 'react'
import { ColorInput } from '../ColorInput'
import { Icon, type IconName } from '../Icon'
import { ICON_CREDITS } from '../iconCredits'
import { shownColour, spellTint } from '../iconTint'
import { DAMAGE_TYPES, untyped } from '../../engine/dice'
import { changeBook, changeOwn, kindOf, rollsAt, spellsOf, type MySpell } from '../../engine/spells'
import type { SpellEdit } from '../../engine/types'
import { ask } from '../Ask'
import { partsTip } from '../calcTip'
import type { TabProps } from '../common'
import { DmgFormula, Heals } from '../DmgText'
import { inBody } from '../InBody'
import { ItemText } from '../ItemText'
import { Pips } from '../Pips'
import { DamageOf, RichDoc, SourceSuffix } from '../RichText'
import { abbrOf, capital, freeText, fromText, kindText, oneType, areaOf, rangeOf, timeOf } from './show'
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
  const mark = (k: keyof SpellEdit) => (k in edit ? <span className="ovr-tag">edited</span> : null)
  const word = (k: 'name' | 'damage' | 'more' | 'range' | 'duration' | 'note', label: string, hint = 'Default') => <label>{label} {mark(k)}<input value={edit[k] ?? ''} maxLength={200} placeholder={hint} onChange={(e) => setEdit({ [k]: words(e.target.value) })} /></label>
  const number = (k: 'hit' | 'dc' | 'setHit' | 'setDc', label: string, hint: string) => <label>{label} {mark(k)}<input type="number" value={edit[k] ?? ''} placeholder={hint} onChange={(e) => setEdit({ [k]: num(e.target.value) })} /></label>
  const yesNo = (k: 'concentration' | 'ritual', label: string) => <label>{label} {mark(k)}<select value={edit[k] === undefined ? '' : edit[k] ? 'yes' : 'no'} onChange={(e) => setEdit({ [k]: e.target.value === '' ? undefined : e.target.value === 'yes' })}><option value="">Default</option><option value="yes">Yes</option><option value="no">No</option></select></label>
  const time = kindOf(def)
  return inBody(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel feat-panel sp-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={def.name}>
        <header><h3>{def.name}</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        {!s.bare && <p className="muted">{kindText(def)}</p>}
        <SpellFacts {...{ s, comp, reg }} rolls={rolls} />
        {s.free && <div className="act-uses"><Pips r={s.free} char={char} update={update} /><small className="muted">{freeText(s.free)}</small></div>}
        {edit.note && <p className="small">{edit.note}</p>}
        {own && !own.given && <details className="feat-custom"><summary>Casting options</summary>
          <OwnFields {...{ reg, own }} cantrip={def.level === 0} casters={comp.casters} best={comp.spellAbility} set={setOwn} /></details>}
        {own?.custom && <details className="feat-custom"><summary>Edit spell</summary><MadeFields reg={reg} def={own.custom} set={(p) => setOwn({ custom: { ...own.custom, ...p } })} /></details>}
        <details className="feat-custom" open={changed > 0}>
          <summary>Customize {changed > 0 && <span className="muted small">· {changed} {changed === 1 ? 'change' : 'changes'}</span>}</summary>
          <div className="sinv-edit">
            {word('name', 'Name')}
            <label>Override spellcasting ability {mark('ability')}<select value={edit.ability ?? ''} onChange={(e) => setEdit({ ability: e.target.value || undefined })}><option value="">{s.item ? 'Item default' : own?.cls && comp.casters.some((x) => x.own && x.id === own.cls) ? 'Class default' : 'Source default'}</option><AbilityOptions reg={reg} /></select></label>
            {number('hit', 'Attack bonus', '0')}{number('setHit', 'Override attack', 'Automatic')}
            {number('dc', 'Save DC bonus', '0')}{number('setDc', 'Override save DC', 'Automatic')}
            {word('damage', def.heal ? 'Healing' : 'Damage')}{word('more', def.heal ? 'Extra healing' : 'Extra damage', '2 or 1d4')}
            <label>Damage type {mark('type')}<select value={edit.type ?? ''} onChange={(e) => setEdit({ type: e.target.value || undefined })}><option value="">Default</option>{DAMAGE_TYPES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}</select></label>
            <label>Casting time {mark('time')}<select value={edit.time ?? ''} onChange={(e) => setEdit({ time: e.target.value || undefined })}><option value="">Default</option><option value="action">Action</option><option value="bonus">Bonus Action</option><option value="reaction">Reaction</option>{!time && edit.time && <option value={edit.time}>{edit.time}</option>}</select></label>
            {word('range', 'Range')}{word('duration', 'Duration')}
            {yesNo('concentration', 'Concentration')}{yesNo('ritual', 'Ritual')}
            <span className="wide">{word('note', 'Notes', '')}</span>
          </div>
          <SpellLook def={def} edit={edit} mark={mark} set={setEdit} />
          {changed > 0 && <button className="mt" onClick={() => update((c) => changeBook(c, (b) => { const { [id]: _was, ...edits } = b.edits ?? {}; void _was; return { ...b, edits } }))}>Reset to default</button>}
        </details>
        {def.description && <div className="sd-rule"><DamageOf type={oneType(rolls)}><RichDoc text={def.description} /></DamageOf>{!own?.custom && <SourceSuffix book={def.book} page={def.page} link={def.link} />}</div>}
        {!def.description && s.item && <div className="sd-rule"><p className="muted">See <ItemText text={s.item.it.name} />.</p></div>}
        {own && !own.given && <button className="mt danger" onClick={() => void remove()}>Remove spell</button>}
      </aside>
    </div>)
}

/** Its icon and colour, chosen from the icons the hotbar has. */
function SpellLook({ def, edit, mark, set }: { def: MySpell['def']; edit: SpellEdit; mark: (k: keyof SpellEdit) => React.ReactNode; set: (p: Partial<SpellEdit>) => void }) {
  const [find, setFind] = useState(''), q = find.trim().toLowerCase()
  const own = { ...def, icon: undefined, tint: undefined }, all = (Object.keys(ICON_CREDITS) as IconName[]).filter((n) => !q || ICON_CREDITS[n].title.toLowerCase().includes(q))
  return <div className="sp-look">
    <div className="row tight"><span>Picture {mark('rune')}</span><span className="seg">{([[undefined, 'As in settings'], [false, 'Icon'], [true, 'Spell writing']] as const).map(([v, name]) => <button key={name} className={edit.rune === v ? 'on' : ''} aria-pressed={edit.rune === v} onClick={() => set({ rune: v })}>{name}</button>)}</span></div>
    <div className="row tight"><span className="sp-look-now"><SpellMark def={def} /></span>
      <label>Colour {mark('color')}<ColorInput value={edit.color ?? shownColour(spellTint(own))} onChange={(color) => set({ color })} aria-label="Icon colour" /></label>
      {edit.color && <button className="small" onClick={() => set({ color: undefined })}>Its own colour</button>}
      {edit.icon && <button className="small" onClick={() => set({ icon: undefined })}>Its own icon</button>}</div>
    <label>Icon {mark('icon')}<input type="search" value={find} placeholder="Search icons" aria-label="Search icons" onChange={(e) => setFind(e.target.value)} /></label>
    <div className="die-icons hot-icons">{all.map((n) => <button key={n} className={n === edit.icon ? 'on' : ''} aria-pressed={n === edit.icon} aria-label={ICON_CREDITS[n].title} title={ICON_CREDITS[n].title} onClick={() => set({ icon: n })}><Icon name={n} tint={spellTint(def)} /></button>)}</div>
  </div>
}

/** Its facts, with its rolls. */
export function SpellFacts({ s, comp, reg, rolls }: Pick<TabProps, 'comp' | 'reg'> & { s: MySpell; rolls: ReturnType<typeof rollsAt> }) {
  const { def } = s, p = rolls.parts[0], comps = def.components && [def.components.split('').join(', '), def.material && `(${def.material})`].filter(Boolean).join(' '), from = fromText(s, reg)
  const attack = rolls.parts.some((x) => x.attack), save = rolls.parts.find((x) => x.save)
  const hit = [p?.damage && <DmgFormula expr={p.damage} key="d" />, p?.heal && <Heals key="h">{untyped(p.heal)}</Heals>, p?.temp && `${untyped(p.temp)} temporary`].filter(Boolean)
  return (
    <dl className="feat-stats">
      {from && <><dt>Source</dt><dd><ItemText text={from} /></dd></>}
      {def.time && <><dt>Casting time</dt><dd>{timeOf(def)}{def.ritual && ' or Ritual'}{def.trigger && <small className="muted block">{def.trigger}</small>}</dd></>}
      {def.range && <><dt>Range</dt><dd>{rangeOf(def, comp)}</dd></>}
      {def.area && <><dt>Area</dt><dd>{areaOf(def, comp)}</dd></>}
      {comps && <><dt>Components</dt><dd>{comps}</dd></>}
      {def.duration && <><dt>Duration</dt><dd>{def.concentration && 'Concentration, '}{def.concentration ? def.duration.replace(/^./, (x) => x.toLowerCase()) : def.duration}</dd></>}
      {attack && <><dt>To hit</dt><dd><span {...partsTip(`${def.name} to hit`, s.hit.total, s.hit.parts, { bonus: true })}>{s.hit.total < 0 ? '−' : '+'}{Math.abs(s.hit.total)}</span></dd></>}
      {save && <><dt>Save DC</dt><dd><span {...partsTip(`${def.name} save DC`, s.dc.total, s.dc.parts)}>{s.dc.total}</span> <span style={{ color: comp.colors[save.save!] }}>{abbrOf(reg, save.save!)}</span></dd></>}
      {hit.length > 0 && <><dt>{p?.heal ? 'Healing' : p?.damage ? 'Damage' : 'Hit Points'}</dt><dd>{rolls.times > 1 && `${rolls.times} × `}{hit}</dd></>}
    </dl>
  )
}
