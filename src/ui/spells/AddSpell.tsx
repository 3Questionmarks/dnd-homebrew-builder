import { useMemo, useState } from 'react'
import { changeOwn, timeName } from '../../engine/spells'
import { fits, passes, type SpellFilter } from '../../engine/spellFilter'
import type { OwnSpell, SpellDef } from '../../engine/types'
import type { TabProps } from '../common'
import { Icon } from '../Icon'
import { inBody } from '../InBody'
import { RichDoc } from '../RichText'
import { spellTint } from '../iconTint'
import { capital, inShort, kindText, rangeOf, spellIcon } from './show'
import { SpellFilters } from './SpellFilters'
import { MadeFields, OwnFields } from './SpellForm'
import { useEscape } from './SpellPanel'

/** Add a spell by hand: one from the books or homebrew, or one made up here. */
export function AddSpell({ char, update, comp, reg, onClose }: TabProps & { onClose: () => void }) {
  useEscape(onClose)
  const [find, setFind] = useState(''), [filter, setFilter] = useState<SpellFilter>({}), [picked, setPicked] = useState<SpellDef | null>(null), [made, setMade] = useState<Omit<SpellDef, 'id'> | null>(null)
  const [own, setOwn] = useState<Omit<OwnSpell, 'id'>>({})
  const all = useMemo(() => Object.values(reg.spells).filter((s) => !s.switchedOff).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)), [reg])
  const q = find.trim(), list = all.filter((def) => passes({ def }, filter)).map((def) => ({ def, fit: fits({ def }, q, reg) })).filter((x) => x.fit).sort((a, b) => b.fit - a.fit).map((x) => x.def)
  const every = useMemo(() => all.map((def) => ({ def })), [all]), has = new Set((char.settings?.spells?.list ?? []).map((x) => x.spell)), def = made ?? picked
  const add = () => {
    if (!def?.name.trim()) return
    const id = crypto.randomUUID().slice(0, 8)
    update((c) => changeOwn(c, reg, (b) => ({ ...b, list: [...(b.list ?? []), { ...own, id, ...(made ? { custom: { ...made, name: made.name.trim() } } : { spell: picked!.id }) }] })))
    onClose()
  }
  return inBody(
    <div className="trig-back" onClick={onClose}>
      <form className="trig-card sp-add" role="dialog" aria-label="Add spell" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); add() }}>
        <header><h3>{def ? def.name || 'New spell' : 'Add spell'}</h3><button type="button" className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        {!def ? <>
          <SpellFilters reg={reg} list={every} value={filter} onChange={setFilter} find={find} onFind={setFind} autoFocus onEnter={() => { if (list.length === 1 || (q && list.length)) setPicked(list[0]) }} />
          <div className="sp-list">{list.map((s) => <button type="button" key={s.id} className="sp-pick" onClick={() => setPicked(s)}><Icon name={spellIcon(s)} tint={spellTint(s)} /><span>{s.name}</span><small className="muted">{has.has(s.id) ? 'Known · ' : ''}{[kindText(s), capital(timeName(s)), s.range && inShort(rangeOf(s, comp))].filter(Boolean).join(' · ')}</small></button>)}{!list.length && <p className="muted">No spells match.</p>}</div>
          <div className="row"><button type="button" onClick={() => setMade({ name: find.trim(), level: 1, time: 'action' })}>Create custom spell</button></div>
        </> : <>
          <div className="sp-scroll">
            {made ? <MadeFields reg={reg} def={made} set={(p) => setMade({ ...made, ...p })} /> : <p className="muted">{kindText(picked!)}</p>}
            {made && <h4>Casting options</h4>}
            <OwnFields {...{ reg }} casters={comp.casters} own={{ id: '', ...own }} cantrip={def.level === 0} best={comp.spellAbility} set={(p) => setOwn((o) => ({ ...o, ...p }))} />
            {picked && <details><summary>Description</summary><RichDoc text={picked.description} /></details>}
          </div>
          <div className="row"><button className="on" disabled={!def.name.trim()}>Add</button><button type="button" onClick={() => { setPicked(null); setMade(null) }}>Back</button></div>
        </>}
      </form>
    </div>)
}
