import { useMemo, useState } from 'react'
import { changeOwn, levelName, LEVELS, ownKey } from '../../engine/spells'
import type { OwnSpell, SpellDef } from '../../engine/types'
import type { TabProps } from '../common'
import { Icon } from '../Icon'
import { inBody } from '../InBody'
import { RichDoc } from '../RichText'
import { classIds, className, kindText, spellIcon } from './show'
import { MadeFields, OwnFields } from './SpellForm'
import { useEscape } from './SpellPanel'

/** Add a spell by hand: one from the books or homebrew, or one made up here. */
export function AddSpell({ char, update, comp, reg, onClose }: TabProps & { onClose: () => void }) {
  useEscape(onClose)
  const [find, setFind] = useState(''), [level, setLevel] = useState(''), [cls, setCls] = useState(''), [picked, setPicked] = useState<SpellDef | null>(null), [made, setMade] = useState<Omit<SpellDef, 'id'> | null>(null)
  const [own, setOwn] = useState<Omit<OwnSpell, 'id'>>({}), [ability, setAbility] = useState<string>()
  const all = useMemo(() => Object.values(reg.spells).filter((s) => !s.switchedOff).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)), [reg])
  const q = find.trim().toLowerCase(), list = all.filter((s) => (!level || s.level === +level) && (!cls || s.classes?.includes(cls)) && (!q || [s.name, ...(s.aliases ?? [])].some((n) => n.toLowerCase().includes(q))))
  const has = new Set((char.settings?.spells?.list ?? []).map((x) => x.spell)), def = made ?? picked
  const add = () => {
    if (!def?.name.trim()) return
    const id = crypto.randomUUID().slice(0, 8)
    update((c) => changeOwn(c, reg, (b) => ({ ...b, list: [...(b.list ?? []), { ...own, id, ...(made ? { custom: { ...made, name: made.name.trim() } } : { spell: picked!.id }) }], ...(ability ? { edits: { ...b.edits, [ownKey(id)]: { ability } } } : {}) })))
    onClose()
  }
  return inBody(
    <div className="trig-back" onClick={onClose}>
      <form className="trig-card sp-add" role="dialog" aria-label="Add a spell" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); add() }}>
        <header><h3>{def ? def.name || 'New spell' : 'Add a spell'}</h3><button type="button" className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        {!def ? <>
          <div className="row wrap sp-find">
            <input type="search" autoFocus value={find} placeholder="Search" aria-label="Search spells" onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (list.length === 1 || q) setPicked(list[0] ?? null) } }} />
            <select aria-label="Level" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">Every level</option><option value="0">Cantrips</option>{LEVELS.map((l) => <option key={l} value={l}>{levelName(l)}</option>)}</select>
            <select aria-label="Class" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">Every class</option>{classIds(reg).map((id) => <option key={id} value={id}>{className(reg, id)}</option>)}</select>
          </div>
          <div className="sp-list">{list.map((s) => <button type="button" key={s.id} className="sp-pick" onClick={() => setPicked(s)}><Icon name={spellIcon(s)} /><span>{s.name}</span><small className="muted">{has.has(s.id) ? 'Added · ' : ''}{kindText(s)}</small></button>)}{!list.length && <p className="muted">Nothing found.</p>}</div>
          <div className="row"><button type="button" onClick={() => setMade({ name: find.trim(), level: 1, time: 'action' })}>Make your own</button></div>
        </> : <>
          <div className="sp-scroll">
            {made ? <MadeFields reg={reg} def={made} set={(p) => setMade({ ...made, ...p })} /> : <p className="muted">{kindText(picked!)}</p>}
            {made && <h4>How you have it</h4>}
            <OwnFields {...{ reg, ability, setAbility }} own={{ id: '', ...own }} cantrip={def.level === 0} best={comp.spellAbility} set={(p) => setOwn((o) => ({ ...o, ...p }))} />
            {picked && <details><summary>What it does</summary><RichDoc text={picked.description} /></details>}
          </div>
          <div className="row"><button className="on" disabled={!def.name.trim()}>Add</button><button type="button" onClick={() => { setPicked(null); setMade(null) }}>Back</button></div>
        </>}
      </form>
    </div>)
}
