import { useState } from 'react'
import { entriesFrom, entriesText, parseBlock, PARTS, SIZES } from '../../engine/statblock'
import type { CreatureDef, Registry } from '../../engine/types'
import { num, words } from '../spells/SpellForm'

const TEXTS = [['speed', 'Speed', '30 ft.'], ['skills', 'Skills', 'Perception +3'], ['vulnerable', 'Vulnerabilities', ''], ['resist', 'Resistances', ''], ['immune', 'Immunities', ''], ['senses', 'Senses', 'Passive Perception 10'], ['languages', 'Languages', ''], ['cr', 'CR', '1/4']] as const

/** A stat block to fill in, or paste in whole. */
export function BlockForm({ reg, def, set }: { reg: Registry; def: CreatureDef; set: (d: CreatureDef) => void }) {
  const [paste, setPaste] = useState(''), [round, setRound] = useState(0), found = paste.trim() ? parseBlock(paste) : undefined, reads = !!found && Object.keys(found).length > 1
  const put = (p: Partial<CreatureDef>) => set({ ...def, ...p })
  const score = (k: 'scores' | 'saves', a: string, v: string) => { const l = { ...def[k] }, n = num(v); if (n === undefined) delete l[a]; else l[a] = n; put({ [k]: Object.keys(l).length ? l : undefined }) }
  return (
    <div className="sinv-edit sp-form">
      <details className="wide"><summary>Paste a stat block</summary>
        <textarea rows={6} value={paste} aria-label="Stat block" placeholder={'Goblin\nSmall Humanoid, Neutral\nAC 15\nHP 7 (2d6)\n…'} onChange={(e) => setPaste(e.target.value)} />
        <div className="row"><button type="button" disabled={!reads} onClick={() => { set({ id: def.id, ...found, name: found!.name ?? def.name }); setPaste(''); setRound(round + 1) }}>Fill in</button>{paste.trim() && !reads && <small className="muted">Can't read this as a stat block</small>}</div></details>
      <label className="wide">Name<input required maxLength={80} value={def.name} onChange={(e) => put({ name: e.target.value })} /></label>
      <label>Size<input list="stb-sizes" value={def.size ?? ''} maxLength={40} onChange={(e) => put({ size: words(e.target.value) })} /><datalist id="stb-sizes">{SIZES.map((s) => <option key={s} value={s} />)}</datalist></label>
      <label>Type<input value={def.type ?? ''} maxLength={60} placeholder="Beast" onChange={(e) => put({ type: words(e.target.value) })} /></label>
      <label>AC<input type="number" value={def.ac ?? ''} onChange={(e) => put({ ac: num(e.target.value) })} /></label>
      <label>Hit Points<input type="number" min={1} value={def.hp ?? ''} onChange={(e) => put({ hp: num(e.target.value) })} /></label>
      <label>Hit Point Dice<input value={def.hpDice ?? ''} maxLength={40} placeholder="2d8 + 2" onChange={(e) => put({ hpDice: words(e.target.value) })} /></label>
      <label>Initiative<input type="number" value={def.init ?? ''} placeholder="Dexterity" onChange={(e) => put({ init: num(e.target.value) })} /></label>
      <div className="wide stb-scores"><span />{reg.rules.abilities.map((a) => <b key={a.id}>{a.abbr}</b>)}
        <span>Score</span>{reg.rules.abilities.map((a) => <input key={a.id} type="number" aria-label={`${a.name} score`} placeholder="10" value={def.scores?.[a.id] ?? ''} onChange={(e) => score('scores', a.id, e.target.value)} />)}
        <span>Save</span>{reg.rules.abilities.map((a) => <input key={a.id} type="number" aria-label={`${a.name} save`} value={def.saves?.[a.id] ?? ''} placeholder={String(Math.floor(((def.scores?.[a.id] ?? 10) - 10) / 2))} onChange={(e) => score('saves', a.id, e.target.value)} />)}</div>
      {TEXTS.map(([k, name, eg]) => <label key={k}>{name}<input value={def[k] ?? ''} maxLength={300} placeholder={eg} onChange={(e) => put({ [k]: words(e.target.value) })} /></label>)}
      {PARTS.map(([k, name]) => <label key={`${k}${round}`} className="wide">{name}<textarea rows={def[k]?.length ? 4 : 2} defaultValue={entriesText(def[k])} placeholder={k === 'actions' ? 'Bite. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage.' : undefined}
        onChange={(e) => { const l = entriesFrom(e.target.value); put({ [k]: l.length ? l : undefined }) }} /></label>)}
    </div>
  )
}
