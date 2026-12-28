import { useState } from 'react'
import { signed, untyped } from '../../engine/dice'
import { levelName, rollsAt, spellsOf, waysToPay, type MySpell } from '../../engine/spells'
import { diceTip, statTip } from '../calcTip'
import { Icon } from '../Icon'
import { inBody } from '../InBody'
import { ItemText } from '../ItemText'
import { Pips } from '../Pips'
import { DmgLabel } from '../DmgText'
import { d20Test, K, RollTags } from '../rolls'
import { ItemSidePanel } from '../SheetInventory'
import { AddSpell } from './AddSpell'
import { CastCard, HitOrDc, type SpellDoing } from './CastCard'
import { abbrOf, fromText, rangeOf, spellIcon, timeOf } from './show'
import { SpellPanel } from './SpellPanel'
import { SpellSlots } from './SpellSlots'

/** The save DC, to hit and spellcasting ability of your spells, with a tab for each class. What a feature gives has its own beside each spell. */
export function SpellNumbers({ comp, reg, roller, onAct, onRoll, onStat }: SpellDoing & { onStat: (id: string) => void }) {
  const [picked, setPicked] = useState(''), who = comp.casters.find((x) => x.id === picked) ?? comp.casters[0], by = who?.id ? `.${who.id}` : '', dc = `spell.dc${by}`, hit = `spell.attack${by}`, label = `${who?.name ? `${who.name} spell` : 'Spell'} attack`
  const keys = K.attack(true, who?.ability), changed = !!who?.given && who.ability !== who.given
  if (!who) return null
  return (
    <div className="sp-who">
      {comp.casters.length > 1 && <span className="seg" role="tablist" aria-label="Spells from">{comp.casters.map((x) => <button key={x.id} role="tab" aria-selected={x === who} className={x === who ? 'on' : ''} onClick={() => setPicked(x.id)}>{x.name}</button>)}</span>}
      <div className="sp-nums">
        <div className="s2-box" role="button" tabIndex={0} onClick={() => onStat(dc)} onKeyDown={(e) => { if (e.key === 'Enter') onStat(dc) }}><span className="s2-label">Save DC</span><span className="s2-big" {...statTip(comp, dc, 'Spell save DC')}>{comp.stat(dc)}</span></div>
        <div className="s2-box" role="button" tabIndex={0} onClick={() => onStat(hit)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onStat(hit) }}><span className="s2-label">To hit</span>
          <span className="roll-box"><button className="s2-big" data-d20 {...statTip(comp, hit, 'Spell attack bonus', { bonus: true })} onClick={(e) => { e.stopPropagation(); const t = d20Test(comp, roller.mode, comp.stat(hit), keys); roller.roll(t.expr, `${label}${t.suffix}`); onAct('attack', 'your spell attack roll'); onRoll(keys, 'your spell attack roll') }}>{signed(comp.stat(hit))}</button><RollTags comp={comp} keys={keys} corner /></span></div>
        <div className="s2-box" role="button" tabIndex={0} onClick={() => onStat(dc)} onKeyDown={(e) => { if (e.key === 'Enter') onStat(dc) }}><span className="s2-label">Ability</span><span className={`s2-big ${changed ? 'ovr' : ''}`} style={who.ability ? { color: comp.colors[who.ability] } : undefined}>{who.ability ? abbrOf(reg, who.ability) : '—'}{changed && '*'}</span></div>
      </div>
    </div>
  )
}

/** The Spells part of the sheet: your numbers, your slots, and every spell you can cast, whatever it's from. */
export function SpellsTab({ onStat, ...props }: SpellDoing & { onStat: (id: string) => void }) {
  const { char, comp, reg, update, roller, onAct, onRoll } = props, all = spellsOf(char, comp, reg), notes = char.settings?.spells?.slotNotes ?? {}
  const [find, setFind] = useState(''), [open, setOpen] = useState<string | null>(null), [casting, setCasting] = useState<string | null>(null), [adding, setAdding] = useState(false), [slotsOpen, setSlotsOpen] = useState(false), [item, setItem] = useState<string | null>(null)
  const q = find.trim().toLowerCase(), shown = all.filter((s) => !q || `${s.def.name} ${fromText(s, reg)} ${s.def.school ?? ''} ${levelName(s.def.level)}`.toLowerCase().includes(q)), levels = [...new Set(shown.map((s) => s.def.level))], slots = comp.resources.filter((r) => r.slot), cast = all.find((s) => s.key === casting)
  const row = (s: MySpell) => {
    const { def } = s, rolls = rollsAt(s, s.level, comp, char.level), p = rolls.parts[0], ways = waysToPay(s, char, comp), out = !ways.some((w) => !w.why), left = s.item && ways.length ? ways[0].why : '', from = fromText(s, reg)
    return (
      <tr key={s.key} className={out ? 'sp-out' : undefined}>
        <td className="sp-go"><button className={`act-use ${s.item?.on ? 'on' : ''}`} onClick={() => setCasting(s.key)}>{s.item?.on ? '✓ On' : 'Cast'}</button></td>
        <td className="s2-att-name clickable" onClick={() => setOpen(s.key)}><Icon name={spellIcon(def)} /> <strong className={Object.keys(s.edit).some((k) => k !== 'note' && k !== 'ability') ? 'ovr' : ''}>{def.name}</strong>
          {def.concentration && <abbr className="sp-tag" title="Concentration">C</abbr>}{def.ritual && <abbr className="sp-tag" title="Ritual">R</abbr>}
          <small className="muted block">{s.item ? <button className="linkish" onClick={(e) => { e.stopPropagation(); setItem(s.item!.uid) }}><ItemText text={from} /></button> : from}{left && ` · ${left}`}{s.edit.note && ` · ${s.edit.note}`}</small>
          {s.free && <span className="act-uses" onClick={(e) => e.stopPropagation()}><Pips r={s.free} char={char} update={update} /><small className="muted">free{s.free.reset ? ` / ${s.free.reset}` : ''}</small></span>}</td>
        <td><small>{timeOf(def).replace('Bonus Action', 'Bonus')}</small></td>
        <td><small>{rangeOf(def, comp)}</small></td>
        <td className="s2-attack-hit">{p && <HitOrDc {...{ s, comp, reg, roller, onAct, onRoll }} r={p} />}</td>
        <td>{p?.damage ? <button className="s2-dmg" {...diceTip(`${def.name} damage`, p.damage)} onClick={() => roller.roll(p.damage!, `${def.name} damage`)}>{rolls.times > 1 && `${rolls.times} × `}<DmgLabel expr={p.damage} /></button>
          : p?.heal ? <button className="s2-dmg" {...diceTip(`${def.name} healing`, p.heal)} onClick={() => roller.roll(untyped(p.heal!), `${def.name} healing`)}>{untyped(p.heal)} HP</button>
          : p?.temp ? <button className="s2-dmg" {...diceTip(`${def.name}: Temporary Hit Points`, p.temp)} onClick={() => roller.roll(untyped(p.temp!), `${def.name}: Temporary Hit Points`)}>{untyped(p.temp)} temp</button> : null}</td>
      </tr>)
  }
  return (
    <div className="sp-tab">
      <div className="sp-head">
        <SpellNumbers {...props} onStat={onStat} />
        <div className="sp-slots">
          <h3 className="s2-sec s2-sec-row">Spell slots <button className="linkish" title="Set your spell slots" aria-label="Set your spell slots" onClick={() => setSlotsOpen(true)}>✎</button></h3>
          {slots.length ? <div className="sp-slot-row">{slots.map((r) => <span key={r.name} className="sp-slot" title={notes[r.slot!]}><b>{r.slot}</b><Pips r={r} char={char} update={update} />{notes[r.slot!] && <small className="muted">{notes[r.slot!]}</small>}</span>)}</div> : <p className="muted small">None.</p>}
        </div>
      </div>
      <div className="row sp-bar">{all.length > 6 && <input type="search" value={find} placeholder="Search" aria-label="Search your spells" onChange={(e) => setFind(e.target.value)} />}<button onClick={() => setAdding(true)}>Add a spell</button></div>
      {comp.noSpells.length > 0 && all.length > 0 && <p className="hot-why">You can't cast spells: {comp.noSpells.join(', ')}</p>}
      {levels.map((l) => <section key={l}><h3 className="s2-sec">{l ? levelName(l) : 'Cantrips'}</h3>
        <table className="s2-attacks sp-table"><thead><tr><th /><th>Spell</th><th>Time</th><th>Range</th><th>Hit / DC</th><th>Effect</th></tr></thead><tbody>{shown.filter((s) => s.def.level === l).map(row)}</tbody></table></section>)}
      {!all.length && <p className="muted">No spells yet.</p>}
      {all.length > 0 && !shown.length && <p className="muted">Nothing found.</p>}
      {cast && <CastDialog {...props} s={cast} onClose={() => setCasting(null)} onName={() => { setCasting(null); setOpen(cast.key) }} />}
      {open && <SpellPanel {...props} id={open} onClose={() => setOpen(null)} />}
      {adding && <AddSpell {...props} onClose={() => setAdding(false)} />}
      {slotsOpen && <SpellSlots {...props} onStat={(id) => { setSlotsOpen(false); onStat(id) }} onClose={() => setSlotsOpen(false)} />}
      {item && <ItemSidePanel {...props} u={item} onClose={() => setItem(null)} />}
    </div>
  )
}

/** The casting menu over the page. */
export function CastDialog({ s, onClose, onName, held, ...props }: SpellDoing & { s: MySpell; onClose: () => void; onName?: () => void; held?: Parameters<typeof CastCard>[0]['held'] }) {
  return inBody(
    <div className="trig-back" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="trig-card cast-card" role="dialog" aria-label={`Cast ${s.def.name}`} onClick={(e) => e.stopPropagation()}>
        <h3>{onName ? <button className="linkish" title="Details" onClick={onName}>{s.def.name}</button> : s.def.name}</h3>
        <CastCard {...props} s={s} held={held} onDone={onClose} onCancel={onClose} />
      </div>
    </div>)
}
