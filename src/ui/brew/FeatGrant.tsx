// One feat a background gives: a set feat, a choice of some, or any of some categories.
import type { FeatGrant } from '../../engine/brew/background'
import type { FeatDef, Registry } from '../../engine/types'
import { categoryName } from '../FeatPicker'
import { Chips, Segments } from './parts'

const KINDS = ['origin', 'general', 'racial', 'epic_boon']

export function FeatGrantCard({ g, feats, reg, onChange, onRemove }: { g: FeatGrant; feats: FeatDef[]; reg: Registry; onChange: (g: FeatGrant) => void; onRemove: () => void }) {
  const cats = [...new Set([...KINDS, ...Object.values(reg.feats).map((x) => x.category).filter((c): c is string => !!c)])]
  const byCat = cats.map((c) => [c, feats.filter((x) => x.category === c)] as const).filter(([, l]) => l.length)
  const other = feats.filter((x) => !x.category || !cats.includes(x.category))
  const add = (id: string) => id && onChange({ ...g, feats: g.way === 'one' ? [id] : [...g.feats, id] })
  return <div className="brew-group-card">
    <div className="brew-row">
      <Segments label="Which feat" value={g.way} options={[['one', 'A feat'], ['choice', 'A choice of feats'], ['any', 'Any feat of a kind']]} onChange={(v) => onChange({ ...g, way: v as FeatGrant['way'] })} />
      {g.way !== 'one' && <><span>choose</span><input type="number" min={1} aria-label="How many to choose" style={{ width: '4.5rem' }} value={g.count} onChange={(e) => onChange({ ...g, count: Math.max(1, Math.trunc(+e.target.value) || 1) })} /></>}
      <button type="button" className="linkish danger" aria-label="Remove this feat" title="Remove" onClick={onRemove}>✕</button>
    </div>
    {g.way === 'any' ? <>
      <Chips label="Kinds of feat" value={g.categories} options={cats.map((c): [string, string] => [c, categoryName(c)])} onChange={(categories) => onChange({ ...g, categories: cats.filter((c) => categories.includes(c)) })} />
      {!g.categories.length && <small className="muted">(any feat)</small>}
    </> : <div className="brew-row">
      {g.way === 'choice' && <Chips label="Feats to choose from" value={g.feats} options={g.feats.map((x): [string, string] => [x, reg.feats[x]?.name ?? x])} onChange={(v) => onChange({ ...g, feats: v })} />}
      <select aria-label={g.way === 'one' ? 'Which feat' : 'Add a feat to choose from'} value={g.way === 'one' ? g.feats[0] ?? '' : ''} onChange={(e) => add(e.target.value)}>
        <option value="">{g.way === 'one' ? 'Which feat?' : 'Add…'}</option>
        {[...byCat, ...(other.length ? [['', other] as const] : [])].map(([c, l]) => <optgroup key={c} label={c ? `${categoryName(c)} feats` : 'Other feats'}>
          {l.filter((x) => !(g.way === 'choice' && g.feats.includes(x.id))).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}
      </select></div>}
  </div>
}
