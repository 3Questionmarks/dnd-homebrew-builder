import { useMemo, useState } from 'react'
import { addExtra, resolveBlock } from '../../engine/extras'
import type { CreatureDef } from '../../engine/types'
import type { TabProps } from '../common'
import { Icon } from '../Icon'
import { inBody } from '../InBody'
import { SourceSuffix } from '../RichText'
import { useEscape } from '../spells/SpellPanel'
import { BlockForm } from './BlockForm'
import { StatBlock } from './StatBlock'

/** Add a creature: one from the books or homebrew, or a stat block of the player's own. */
export function AddExtra({ update, reg, onClose }: Pick<TabProps, 'update' | 'reg'> & { onClose: () => void }) {
  useEscape(onClose)
  const [find, setFind] = useState(''), [type, setType] = useState(''), [picked, setPicked] = useState<CreatureDef | null>(null), [form, setForm] = useState<string>(), [made, setMade] = useState<CreatureDef | null>(null), [name, setName] = useState('')
  const all = useMemo(() => Object.values(reg.creatures).filter((d) => !d.switchedOff && !d.spellOnly).sort((a, b) => a.name.localeCompare(b.name)), [reg]), kind = (d: CreatureDef) => (d.type ?? '').replace(/ \(.*/, '')
  const q = find.trim().toLowerCase(), list = all.filter((d) => (!type || kind(d) === type) && d.name.toLowerCase().includes(q))
  const add = () => {
    if (made ? !made.name.trim() : !picked) return
    const own = name.trim() ? { name: name.trim() } : {}
    update((c) => addExtra(c, made ? { block: { ...made, name: made.name.trim() } } : { from: picked!.id, ...(form ? { form } : {}), ...own }))
    onClose()
  }
  return inBody(
    <div className="trig-back" onClick={onClose}>
      <form className="trig-card sp-add" role="dialog" aria-label="Add creature" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); add() }}>
        <header><h3>{made ? made.name || 'New creature' : picked?.name ?? 'Add creature'}</h3><button type="button" className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        {!picked && !made ? <>
          <div className="row"><input className="grow" type="search" autoFocus placeholder="Search creatures" aria-label="Search creatures" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (list.length) setPicked(list[0]) } }} />
            <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{[...new Set(all.map(kind))].filter(Boolean).sort().map((t) => <option key={t}>{t}</option>)}</select></div>
          <div className="sp-list">{list.map((d) => <button type="button" key={d.id} className="sp-pick" onClick={() => setPicked(d)}><Icon name="rolePaw" /><span>{d.name}</span><small className="muted">{[[d.size, d.type].filter(Boolean).join(' '), d.cr && `CR ${d.cr}`].filter(Boolean).join(' · ')}</small></button>)}{!list.length && <p className="muted">No creatures match.</p>}</div>
          <div className="row"><button type="button" onClick={() => setMade({ id: 'own', name: find.trim() })}>Create custom creature</button></div>
        </> : <>
          <div className="sp-scroll">
            {made ? <BlockForm reg={reg} def={made} set={setMade} /> : <>
              <label>Name <input value={name} maxLength={80} placeholder={picked!.name} onChange={(e) => setName(e.target.value)} /></label>
              {picked!.forms && <span className="cast-kinds">{picked!.forms.map((f, i) => { const on = form ? form === f.name : !i; return <button type="button" key={f.name} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setForm(f.name)}>{f.name}</button> })}</span>}
              <StatBlock b={resolveBlock(picked!, form)} reg={reg} /><p className="muted"><SourceSuffix book={picked!.book} page={picked!.page} link={picked!.link} /></p></>}
          </div>
          <div className="row"><button className="on" disabled={!!made && !made.name.trim()}>Add</button><button type="button" onClick={() => { setPicked(null); setMade(null); setForm(undefined); setName('') }}>Back</button></div>
        </>}
      </form>
    </div>)
}
