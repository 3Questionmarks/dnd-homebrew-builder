import { useState } from 'react'
import { slotLeft } from '../../engine/actions'
import { heal } from '../../engine/casts'
import { cursesOn, liftCurse } from '../../engine/curses'
import { roll, signed, untyped, type RollMode } from '../../engine/dice'
import { lastCharge } from '../../engine/powers'
import { settingsOf } from '../../engine/settings'
import { lasting, spellEffectId } from '../../engine/spellEffects'
import { bestPay, castSpell, castStops, rollsAt, samePay, waysToPay, type MySpell, type Pay, type Rolls } from '../../engine/spells'
import { gainTemp, tempModeOf } from '../../engine/temphp'
import type { Character, TargetUse } from '../../engine/types'
import type { Campaign } from '../../online/campaigns'
import type { Roller } from '../../App'
import { partsTip, rollTip } from '../calcTip'
import { blockedEffects } from '../changeLog'
import type { TabProps } from '../common'
import { DmgLabel } from '../DmgText'
import { RollTags, useHolding } from '../rolls'
import { reachable, UseOn } from '../UseOn'
import { attackKeys, resultsOf, rollSpell } from './rollSpell'
import { abilityName, saveText } from './show'
import { showHits } from './SpellHits'

export type SpellDoing = TabProps & { roller: Roller; onAct: (event: string, what: string) => void; onRoll: (keys: string[], what: string) => void; say: (text: string, quiet?: boolean) => void; campaign?: Campaign }

/** Its to hit, as a button if there's something for it to do, or its save DC, with their tooltips. */
export function HitOrDc({ s, r, comp, reg, roller, onHit }: Pick<SpellDoing, 'comp' | 'reg' | 'roller'> & { s: MySpell; r: Rolls; onHit: () => void }) {
  if (r.attack) {
    const keys = attackKeys(r, s.ability)
    return <span className="roll-box"><button className="s2-bonus" data-d20 {...rollTip(comp, `${s.def.name} to hit`, s.hit.total, s.hit.parts, keys, { mode: roller.mode })}
      onClick={onHit}>{signed(s.hit.total)}</button><RollTags comp={comp} keys={keys} corner /></span>
  }
  return r.save ? <span className="sp-dc" {...partsTip(`${s.def.name} save DC`, s.dc.total, s.dc.parts, { note: `${abilityName(reg, r.save)} saving throw` })}>DC {s.dc.total}</span> : null
}

/** Casting a spell: what pays for it, what's chosen for it, who it's for. `held`: it was readied, and is only let go. */
export function CastCard({ s, held, onDone, onCancel, ...props }: SpellDoing & { s: MySpell; held?: { pay: Pay; level: number; /** it's over with this */ over: (c: Character) => Character }; onDone: () => void; onCancel?: () => void }) {
  const { char, comp, reg, update, roller, say, campaign, onAct, onRoll } = props, { def } = s
  const ways = waysToPay(s, char, comp), [picked, setPicked] = useState<Pay | null>(null), way = ways.find((w) => picked && samePay(w.pay, picked) && !w.why) ?? bestPay(ways)
  const level = held?.level ?? way?.level ?? def.level, pay: Pay = held ? held.pay : way?.pay ?? { by: 'none' }
  const types = def.types?.length && !s.edit.type ? def.types : undefined, [type, setType] = useState(types?.[0]), [pick, setPick] = useState(def.picks?.[0])
  const rolls = rollsAt(s, level, comp, char.level, type), heals = rolls.parts.some((p) => p.heal), temps = rolls.parts.some((p) => p.temp), lasts = lasting(def)
  // what it does can go on this sheet, or someone else's
  const curses = def.liftsCurses ? cursesOn(char, reg) : [], given = lasts || heals || temps, gives = given || curses.length > 0, any = gives && def.on !== 'self' && !(temps && !heals && !lasts && def.range === 'Self')
  const use: TargetUse = { ...(lasts ? { effect: spellEffectId(def, level, pick) } : {}), heal: rolls.parts.find((p) => p.heal)?.heal, temp: rolls.parts.find((p) => p.temp)?.temp, targets: rolls.targets, self: true, concentration: def.concentration, rounds: def.rounds }
  for (const k of ['heal', 'temp'] as const) if (use[k]) use[k] = untyped(String(use[k])); else delete use[k]
  const party = given && any && reachable(campaign, reg, [use]), [onMe, setOnMe] = useState(true), [asking, setAsking] = useState(false)
  const stops = held ? (slotLeft(char, comp, 'reaction') ? [] : ['No Reactions left this turn']) : castStops(char, comp, reg, s, way?.pay, blockedEffects(comp, reg).get('concentrating'))
  const none = !held && !way ? ways.map((w) => w.why).filter(Boolean)[0] : undefined
  const out = !held && !way ? (ways.length ? (s.item ? `Can't: ${none}` : 'No uses left') : 'No spell slots left') : ''

  // this cast only: how it's rolled, and what's added
  const first = rolls.parts[0], hits = !!first?.attack, [mode, setMode] = useState<'auto' | RollMode>('auto'), [crit, setCrit] = useState(false), [hitAdd, setHitAdd] = useState(''), [dmgAdd, setDmgAdd] = useState(''), holding = useHolding()
  const rollAll = () => {
    const list = rollSpell({ s, rolls, char, comp, reg, mode: roller.mode, change: { mode: mode === 'auto' ? undefined : mode, toHit: parseInt(hitAdd, 10) || 0, damage: dmgAdd, crit: hits && crit } })
    for (const r of resultsOf(list)) roller.push(r)
    if (hits) onAct('attack', `your ${def.name} attack roll`)
    for (const h of list) if (h.hit) onRoll(attackKeys(first, s.ability), `your ${def.name} attack roll`)
    return list
  }
  const rollOnly = () => { const list = rollAll(); onDone(); showHits(def.name, list) }
  /** `on`: who has it instead, when what it gives went on their sheets. */
  const cast = (self: boolean, on?: string) => {
    const id = crypto.randomUUID(), st = settingsOf(char, reg)
    onAct('spell', `casting ${def.name}`)
    if (def.components?.includes('V') && !s.item) onAct('verbal', `casting ${def.name}`)
    let healed = 0, temp = 0
    const list = s.item?.on ? [] : rollAll()
    // someone else's is rolled as it goes on their sheet
    if (!s.item?.on && !on) for (const p of rolls.parts) {
      const name = p.name && p.name !== def.name ? `${def.name}: ${p.name}` : def.name
      if (p.heal) { const r = roll(untyped(p.heal), `${name} healing`); roller.push(r); if (self) healed += r.total }
      if (p.temp) { const r = roll(untyped(p.temp), `${name}: Temporary Hit Points`); roller.push(r); if (self) temp += r.total }
    }
    const how = { pay, level, pick, self, others: !!on, id, readied: !!held }
    if (s.item && !held && lastCharge(s.item.it, char, castSpell(char, comp, reg, s, how), s.item.uid)) roller.push(roll('1d20', `${s.item.it.name}: last charge`))
    update((c) => {
      let next = castSpell(held ? held.over(c) : c, comp, reg, s, how)
      if (healed > 0) next = heal(next, healed, comp.stat('hp'), reg)
      if (self) for (const x of curses) next = liftCurse(next, reg, x.id)
      if (temp > 0) next = { ...next, hp: gainTemp(next.hp, tempModeOf(st.options), temp, def.name) }
      return next
    })
    const saves = rolls.parts.find((p) => p.save && !p.damage)
    say(`${s.item?.on ? 'Ended' : 'Cast'} ${def.name}${def.level && level > def.level ? ` at level ${level}` : ''}${pay.by === 'ritual' ? ' as a Ritual' : ''}${on ? ` on ${on}` : ''}${saves ? `: ${saveText(reg, saves, s.dc.total)}` : ''}`, !!on)
    onDone()
    if (hits || list.length > 1) showHits(def.name, list)
  }
  const go = () => (any && !onMe && party ? setAsking(true) : cast(gives && (def.on === 'self' || !any || onMe)))
  const chips = <T,>(label: string, list: { v: T; name: string; why?: string; left?: number }[], on: (v: T) => boolean, set: (v: T) => void) => (
    <div className="cast-line"><span>{label}</span><span className="cast-kinds">{list.map((x, i) => <button type="button" key={i} className={`role-chip ${on(x.v) ? 'on' : ''}`} aria-pressed={on(x.v)} disabled={!!x.why} title={x.why || undefined} onClick={() => set(x.v)}>{x.name}{x.left !== undefined && <small> ×{Math.max(0, x.left)}</small>}</button>)}</span></div>)
  return (
    <div className="sp-cast">
      {(rolls.parts.length > 0) && <div className="sp-rolls">{rolls.parts.map((p, i) => <div key={i}>
        {p.name && p.name !== def.name && <small className="muted">{p.name}</small>}
        {!i && rolls.times > 1 && <b>{rolls.times} ×</b>}
        <HitOrDc {...{ s, comp, reg, roller }} r={p} onHit={rollOnly} />
        {p.damage && <DmgLabel expr={p.damage} />}
        {p.damage && p.save && p.saved === 'half' && <small className="muted">half on save</small>}
        {p.heal && <span>{untyped(p.heal)} Hit Points</span>}
        {p.temp && <span>{untyped(p.temp)} Temporary Hit Points</span>}
      </div>)}</div>}
      {!held && ways.length > 1 && chips(s.item ? 'Charges' : 'Spell slot', ways.map((w) => ({ v: w.pay, name: w.label, why: w.why, left: s.item ? undefined : w.left })), (v) => !!way && samePay(v, way.pay), setPicked)}
      {types && types.length > 1 && chips('Damage type', types.map((v) => ({ v, name: v[0].toUpperCase() + v.slice(1) })), (v) => v === type, setType)}
      {def.picks && chips('Choose', def.picks.map((v, i) => ({ v, name: def.pickNames?.[i] ?? reg.rules.abilities.find((a) => a.id === v)?.name ?? v[0].toUpperCase() + v.slice(1) })), (v) => v === pick, setPick)}
      {any && !s.item?.on && chips('Target', [{ v: true, name: 'Yourself' }, { v: false, name: party ? 'Party member' : 'Someone else' }], (v) => v === onMe, setOnMe)}
      {hits && !s.item?.on && <div className="cast-line"><span>Roll</span><span className="cast-kinds">{(['disadvantage', 'auto', 'advantage'] as const).map((m) => <button type="button" key={m} className={`role-chip ${mode === m || (mode === 'auto' && holding === m) ? 'on' : ''}`} aria-pressed={mode === m} onClick={() => setMode(m)}>{m === 'auto' ? 'Normal' : m === 'advantage' ? 'Advantage' : 'Disadvantage'}</button>)}
        <button type="button" className={`role-chip ${crit ? 'on' : ''}`} aria-pressed={crit} onClick={() => setCrit(!crit)}>Critical hit</button></span></div>}
      {first?.damage && !s.item?.on && <div className="cast-line"><span>{rolls.times > 1 ? `Add to each ${rolls.timesName ?? 'hit'}` : 'Add'}</span><span className="cast-kinds sp-adds">
        {hits && <label>To hit +<input value={hitAdd} placeholder="0" onChange={(e) => setHitAdd(e.target.value.replace(/[^-\d]/g, ''))} /></label>}
        <label>Damage +<input value={dmgAdd} placeholder="e.g. 1d6 fire" onChange={(e) => setDmgAdd(e.target.value)} /></label></span></div>}
      {def.concentration && char.concentratingOn && !held && <small>Ends Concentration on {char.concentratingOn.name}</small>}
      {out && <small className="hot-why">{out}</small>}
      {stops.map((x) => <small key={x} className="hot-why">{x}</small>)}
      <div className="row">
        <button type="button" className="hot-go on" autoFocus onClick={go}>{s.item?.on ? 'End spell' : stops.length || out ? 'Cast anyway' : pay.by === 'ritual' ? 'Cast as Ritual' : 'Cast'}</button>
        {hits && !held && !s.item?.on && <button type="button" title="Doesn't cast it again, such as for an attack on a later turn" onClick={rollOnly}>Roll without casting</button>}
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
      {asking && <UseOn {...{ campaign, reg, char, comp, roller }} name={def.name} uses={[use]} onUse={(on) => cast(false, on)} onClose={() => setAsking(false)} />}
    </div>
  )
}
