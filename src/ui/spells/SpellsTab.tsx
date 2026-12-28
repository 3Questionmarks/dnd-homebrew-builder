import type { Caster } from '../../engine/casters'
import { useState } from 'react'
import { signed, untyped } from '../../engine/dice'
import { levelName, rollsAt, spellsOf, waysToPay, type CastRolls, type MySpell } from '../../engine/spells'
import { diceTip, statTip } from '../calcTip'
import { AttackMenu } from '../AttackMenu'
import { Icon } from '../Icon'
import { inBody } from '../InBody'
import { ItemText } from '../ItemText'
import { Line } from '../Line'
import { Pips } from '../Pips'
import { DmgLabel, Heals } from '../DmgText'
import { d20Test, K, RollTags } from '../rolls'
import { ItemSidePanel } from '../SheetInventory'
import { useGrip } from '../useGrip'
import { fits, passes, tagsOf, type SpellFilter } from '../../engine/spellFilter'
import { AddSpell } from './AddSpell'
import { CastCard, HitOrDc, type SpellDoing } from './CastCard'
import { spellTint } from '../iconTint'
import { abilityName, areaOf, capital, foundOf, freeText, fromText, inShort, kindText, rangeOf, spellIcon, timeOf } from './show'
import { Ongoing, OngoingButton } from './Ongoing'
import { resultsOf, rollSpell } from './rollSpell'
import { SpellFilters } from './SpellFilters'
import { showHits } from './SpellHits'
import { SpellPanel } from './SpellPanel'
import { SpellSlots } from './SpellSlots'

/** One caster's save DC and attack bonus: the stats they are, and rolling the attack. */
export function castStats(who: Caster | undefined, { comp, roller, onAct, onRoll }: Pick<SpellDoing, 'comp' | 'roller' | 'onAct' | 'onRoll'>) {
  const by = who?.id ? `.${who.id}` : '', hit = `spell.attack${by}`, keys = K.attack(true, who?.ability)
  return { dc: `spell.dc${by}`, hit, keys, roll: () => { const t = d20Test(comp, roller.mode, comp.stat(hit), keys); roller.roll(t.expr, `${who?.name ? `${who.name} spell` : 'Spell'} attack${t.suffix}`); onAct('attack', 'your spell attack roll'); onRoll(keys, 'your spell attack roll') } }
}
/** The save DC, to hit and spellcasting ability of your spells, with a tab for each class. What a feature gives has its own beside each spell. */
export function SpellNumbers({ comp, reg, roller, onAct, onRoll, onStat }: SpellDoing & { onStat: (id: string) => void }) {
  const [picked, setPicked] = useState(''), who = comp.casters.find((x) => x.id === picked) ?? comp.casters[0], { dc, hit, keys, roll } = castStats(who, { comp, roller, onAct, onRoll })
  const changed = !!who?.given && who.ability !== who.given
  if (!who) return null
  return (
    <div className="sp-who">
      {comp.casters.length > 1 && <span className="seg" role="tablist" aria-label="Spells from">{comp.casters.map((x) => <button key={x.id} role="tab" aria-selected={x === who} className={x === who ? 'on' : ''} onClick={() => setPicked(x.id)}>{x.name}</button>)}</span>}
      <div className="sp-nums">
        <div className="s2-box" role="button" tabIndex={0} onClick={() => onStat(dc)} onKeyDown={(e) => { if (e.key === 'Enter') onStat(dc) }}><span className="s2-label">Save DC</span><span className="s2-big" {...statTip(comp, dc, 'Spell save DC')}>{comp.stat(dc)}</span></div>
        <div className="s2-box" role="button" tabIndex={0} onClick={() => onStat(hit)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onStat(hit) }}><span className="s2-label">Spell attack</span>
          <span className="roll-box"><button className="s2-big" data-d20 {...statTip(comp, hit, 'Spell attack bonus', { bonus: true })} onClick={(e) => { e.stopPropagation(); roll() }}>{signed(comp.stat(hit))}</button><RollTags comp={comp} keys={keys} corner /></span></div>
        <div className="s2-box" role="button" tabIndex={0} onClick={() => onStat(dc)} onKeyDown={(e) => { if (e.key === 'Enter') onStat(dc) }}><span className="s2-label">Modifier</span><span className={`s2-big ${changed ? 'ovr' : ''}`} style={who.ability ? { color: comp.colors[who.ability] } : undefined} {...(who.ability ? statTip(comp, who.ability, `${abilityName(reg, who.ability)} modifier`, { bonus: true }) : {})}>{who.ability ? signed(comp.stat(who.ability)) : '—'}{changed && '*'}</span></div>
      </div>
    </div>
  )
}

/** What sets your spells up, behind one icon. */
export function SpellMenu({ onAdd, onSlots, small }: { onAdd: () => void; onSlots: () => void; small?: boolean }) {
  const [open, setOpen] = useState(false), pick = (go: () => void) => () => { setOpen(false); go() }
  return (
    <span className="sp-menu" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <button type="button" className={`${small ? 'small ' : ''}${open ? 'on' : ''}`} title="Spell settings" aria-label="Spell settings" aria-expanded={open} onClick={() => setOpen(!open)}><Line d="set" /></button>
      {open && <span className="sp-menu-list"><button type="button" onClick={pick(onAdd)}>Add spell</button><button type="button" onClick={pick(onSlots)}>Edit slots</button></span>}
    </span>)
}

/** The Spells part of the sheet: your numbers, your slots, and every spell you can cast, whatever it's from. */
export function SpellsTab({ onStat, ...props }: SpellDoing & { onStat: (id: string) => void }) {
  const { char, comp, reg, update, roller } = props, all = spellsOf(char, comp, reg), notes = char.settings?.spells?.slotNotes ?? {}
  const [find, setFind] = useState(''), [filter, setFilter] = useState<SpellFilter>({}), [open, setOpen] = useState<string | null>(null), [casting, setCasting] = useState<string | null>(null), [adding, setAdding] = useState(false), [slotsOpen, setSlotsOpen] = useState(false), [item, setItem] = useState<string | null>(null)
  const shown = all.filter((s) => passes(foundOf(s, reg), filter) && fits(foundOf(s, reg), find, reg)), slots = comp.resources.filter((r) => r.slot), cast = all.find((s) => s.key === casting)
  // a level with slots is there without spells of its own, unless something is being looked for
  const looking = !!find.trim() || Object.values(filter).some((x) => x.length), levels = [...new Set([...shown.map((s) => s.def.level), ...(looking ? [] : slots.map((r) => r.slot!))])].sort((a, b) => a - b)
  const dash = <small className="muted">—</small>
  /** Only the damage. Several rays or darts are each rolled, and shown together. */
  const rollDamage = (s: MySpell, rolls: CastRolls) => {
    if (rolls.times < 2) return roller.roll(rolls.parts[0].damage!, `${s.def.name} damage`)
    const list = rollSpell({ s, rolls, char, comp, reg, mode: roller.mode, only: 'damage' })
    for (const r of resultsOf(list)) roller.push(r)
    showHits(s.def.name, list)
  }
  const row = (s: MySpell) => {
    const { def } = s, rolls = rollsAt(s, s.level, comp, char.level), p = rolls.parts[0], ways = waysToPay(s, char, comp), out = !ways.some((w) => !w.why), left = s.item && ways.length ? ways[0].why : '', from = fromText(s, reg)
    return (
      <tr key={s.key} className={out ? 'sp-out' : undefined}>
        <td className="sp-go"><button className={`act-use ${s.item?.on ? 'on' : ''}`} onClick={() => setCasting(s.key)}>{s.item?.on ? 'Active' : 'Cast'}</button></td>
        <td className="s2-att-name clickable" onClick={() => setOpen(s.key)}><Icon name={spellIcon(def)} tint={spellTint(def)} /> <strong className={Object.keys(s.edit).some((k) => k !== 'note' && k !== 'ability') ? 'ovr' : ''}>{def.name}</strong>
          {def.concentration && <abbr className="sp-tag" title="Concentration">C</abbr>}{def.ritual && <abbr className="sp-tag" title="Ritual">R</abbr>}
          <small className="muted block">{s.item ? <button className="linkish" onClick={(e) => { e.stopPropagation(); setItem(s.item!.uid) }}><ItemText text={from} /></button> : from}{left && ` · ${left}`}{s.edit.note && ` · ${s.edit.note}`}</small>
          {s.free && <span className="act-uses" onClick={(e) => e.stopPropagation()}><Pips r={s.free} char={char} update={update} /><small className="muted">{freeText(s.free)}</small></span>}</td>
        <td><small>{timeOf(def).replace('Bonus Action', 'Bonus')}</small></td>
        <td>{def.range ? <small>{inShort(rangeOf(def, comp))}</small> : dash}</td>
        <td>{def.area ? <small>{inShort(areaOf(def, comp))}</small> : dash}</td>
        <td className="s2-attack-hit">{p && <HitOrDc {...{ s, comp, reg, roller }} r={p} onHit={() => setCasting(s.key)} />}{!p?.attack && !p?.save && dash}</td>
        <td>{p?.damage ? <button className="s2-dmg" {...diceTip(`${def.name} damage`, p.damage)} onClick={() => rollDamage(s, rolls)}>{rolls.times > 1 && `${rolls.times} × `}<DmgLabel expr={p.damage} /></button>
          : p?.heal ? <button className="s2-dmg" {...diceTip(`${def.name} healing`, p.heal)} onClick={() => roller.roll(untyped(p.heal!), `${def.name} healing`)}><Heals>{untyped(p.heal)} HP</Heals></button>
          : p?.temp ? <button className="s2-dmg" {...diceTip(`${def.name}: Temporary Hit Points`, p.temp)} onClick={() => roller.roll(untyped(p.temp!), `${def.name}: Temporary Hit Points`)}>{untyped(p.temp)} temp</button> : <small className="muted">{capital(tagsOf(def).find((x) => x !== 'damage') ?? '') || '—'}</small>}</td>
      </tr>)
  }
  return (
    <div className="sp-tab">
      <div className="sp-head">
        <SpellNumbers {...props} onStat={onStat} />
        <OngoingButton {...props} at="goingTab" />
      </div>
      <Ongoing {...props} at="goingTab" />
      <SpellFilters reg={reg} list={all.map((s) => foundOf(s, reg))} value={filter} onChange={setFilter} find={find} onFind={all.length ? setFind : undefined} clsName="Source" nameOf={(x) => x}>
        <SpellMenu onAdd={() => setAdding(true)} onSlots={() => setSlotsOpen(true)} />
      </SpellFilters>
      {comp.noSpells.length > 0 && all.length > 0 && <p className="hot-why">You can't cast spells: {comp.noSpells.join(', ')}</p>}
      {levels.map((l) => { const own = shown.filter((s) => s.def.level === l), r = slots.find((x) => x.slot === l); return <section key={l}>
        <h3 className="s2-sec s2-sec-row sp-level">{l ? levelName(l) : 'Cantrips'}{r && <span className="sp-slot"><Pips r={r} char={char} update={update} />{notes[l] && <small className="muted" title={notes[l]}>{notes[l]}</small>}</span>}</h3>
        {own.length > 0 && <table className="s2-attacks sp-table"><thead><tr><th /><th>Spell</th><th>Time</th><th>Range</th><th>Area</th><th>Hit / DC</th><th>Effect</th></tr></thead><tbody>{own.map(row)}</tbody></table>}</section> })}
      {!all.length && <p className="muted">No spells yet.</p>}
      {all.length > 0 && !shown.length && <p className="muted">No spells match.</p>}
      {(cast?.def.onHit || cast?.def.onWeapon?.strike) && <HitWith {...props} spell={cast.key} onClose={() => setCasting(null)} />}
      {cast && !cast.def.onHit && !cast.def.onWeapon?.strike && <CastDialog {...props} s={cast} onClose={() => setCasting(null)} onName={() => { setCasting(null); setOpen(cast.key) }} />}
      {open && <SpellPanel {...props} id={open} onClose={() => setOpen(null)} />}
      {adding && <AddSpell {...props} onClose={() => setAdding(false)} />}
      {slotsOpen && <SpellSlots {...props} onStat={(id) => { setSlotsOpen(false); onStat(id) }} onClose={() => setSlotsOpen(false)} />}
      {item && <ItemSidePanel {...props} u={item} onClose={() => setItem(null)} />}
    </div>
  )
}

/** The attack menu, with a spell that's cast on the hit picked already. */
function HitWith({ spell, onClose, ...props }: SpellDoing & { spell: string; onClose: () => void }) {
  const { gripOf } = useGrip(props), [foes, setFoes] = useState<Set<string>>(new Set())
  return <AttackMenu {...props} {...{ gripOf, foes, setFoes, onClose }} initialSpell={spell} />
}

/** The casting menu over the page. */
export function CastDialog({ s, onClose, onName, held, long, ...props }: SpellDoing & { s: MySpell; onClose: () => void; onName?: () => void; held?: Parameters<typeof CastCard>[0]['held']; long?: Parameters<typeof CastCard>[0]['long'] }) {
  return inBody(
    <div className="trig-back" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="trig-card cast-card" role="dialog" aria-label={`Cast ${s.def.name}`} onClick={(e) => e.stopPropagation()}>
        <header className="cast-head"><Icon name={spellIcon(s.def)} tint={spellTint(s.def)} /><div><h3>{onName ? <button className="linkish" title="Details" onClick={onName}>{s.def.name}</button> : s.def.name}</h3>
          <small className="muted">{[!s.bare && kindText(s.def), fromText(s, props.reg)].filter(Boolean).join(' · ')}</small></div></header>
        <CastCard {...props} s={s} held={held} long={long} onDone={onClose} onCancel={onClose} />
      </div>
    </div>)
}
