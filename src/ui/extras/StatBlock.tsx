import { Fragment } from 'react'
import { signed } from '../../engine/dice'
import { saveBonus, type Block } from '../../engine/extras'
import { modOf, PARTS, rollsOf, skillsOf, type EntryRolls } from '../../engine/statblock'
import type { Registry } from '../../engine/types'
import { DmgLabel, DmgText, Heals } from '../DmgText'
import { abilityName } from '../spells/show'

/** What the rolls in a stat block do. Without it, it's only to read. */
export interface BlockRolls {
  check: (label: string, bonus: number, ability?: string) => void
  save: (ability: string, bonus: number) => void
  entry: (name: string, r: EntryRolls) => void
  /** actions that are used up, and marking one */
  used: string[]
  use: (name: string) => void
  /** it can't attack, and why */
  peaceful?: string
  /** the sheet has its numbers already: only what isn't there can be rolled here */
  elsewhere?: boolean
  /** with the sheet's numbers, its attacks open the attack menu: by name, with what it adds up to (undefined: not one of the sheet's) */
  attack?: { open: (name: string) => void; toHit: (name: string) => number | undefined }
}
/** "Web (Recharge 5–6)" and "Scare (1/Day)" can be used up. */
export const limited = (name: string) => /\((?:Recharge|\d+\/Day)/i.test(name)
export const plainName = (name: string) => name.replace(/ \([^)]*\)$/, '')

export function StatBlock({ b, reg, rolls }: { b: Block; reg: Registry; rolls?: BlockRolls }) {
  const nums = rolls && !rolls.elsewhere
  const lines: [string, string | undefined][] = [['Skills', b.skills], ['Gear', b.gear], ['Vulnerabilities', b.vulnerable], ['Resistances', b.resist], ['Immunities', b.immune], ['Senses', b.senses], ['Languages', b.languages], ['CR', b.cr]]
  return (
    <div className="stb-wrap"><div className="stb"><div className="stb-a">
      <p className="muted stb-kind">{[b.size, b.type].filter(Boolean).join(' ')}{b.alignment && `, ${b.alignment}`}</p>
      <p className="stb-top"><span><b>AC</b> {b.ac}</span><span><b>HP</b> {b.hp}{b.hpDice && ` (${b.hpDice})`}</span>{b.speed && <span><b>Speed</b> {b.speed}</span>}
        {nums ? <button type="button" className="s2-bonus" title="Roll Initiative" onClick={() => rolls.check('Initiative', b.init ?? modOf(b.scores?.dex ?? 10), 'dex')}>Initiative {signed(b.init ?? modOf(b.scores?.dex ?? 10))}</button>
          : <span><b>Initiative</b> {signed(b.init ?? modOf(b.scores?.dex ?? 10))}</span>}</p>
      {b.scores && <div className="stb-abilities">{reg.rules.abilities.filter((a) => b.scores![a.id] !== undefined).map((a) => { const n = b.scores![a.id], mod = modOf(n), save = saveBonus(b, a.id)
        return <div key={a.id}><b>{a.abbr}</b><span>{n}</span>
          <button type="button" className="s2-bonus" disabled={!nums} title={`${a.name} check`} onClick={() => rolls!.check(`${a.name} check`, mod, a.id)}>{signed(mod)}</button>
          <button type="button" className="s2-bonus" disabled={!nums} title={`${a.name} saving throw`} onClick={() => rolls!.save(a.id, save)}><small>Save</small> {signed(save)}</button></div> })}</div>}
      {lines.map(([name, v]) => v && <p key={name} className="stb-line"><b>{name}</b> {name === 'Skills' && nums && skillsOf(v).length ? skillsOf(v).map((s) => <button type="button" key={s.name} className="linkish" title={`Roll ${s.name}`} onClick={() => rolls.check(s.name, s.bonus)}>{s.name} {signed(s.bonus)}</button>) : <DmgText text={v} />}</p>)}
      {part('traits')}</div>
      <div className="stb-b">{PARTS.filter(([k]) => k !== 'traits').map(([k]) => part(k))}</div>
    </div></div>
  )
  function part(key: (typeof PARTS)[number][0]) {
    return PARTS.filter(([k]) => k === key).map(([k, title]) => !!b[k]?.length && <Fragment key={k}><h4>{title}</h4>{b[k]!.map((e, i) => { const r = rollsOf(e), gone = rolls?.used.includes(e.name), limits = limited(e.name) || /Recharges after/i.test(e.name), no = r.attack && rolls?.peaceful
        return <div key={i} className={`stb-entry ${gone ? 'stb-gone' : ''}`}><p>{e.name && <b>{e.name}. </b>}<DmgText text={e.text} /></p>
          {rolls && (r.attack || r.damage || r.heal || limits) && <span className="stb-do">
            {r.attack && rolls.elsewhere && rolls.attack && rolls.attack.toHit(plainName(e.name)) !== undefined && <button type="button" className="going-act" disabled={!!no} title={no || 'Opens the attack menu'} onClick={() => rolls.attack!.open(plainName(e.name))}>Attack {signed(rolls.attack.toHit(plainName(e.name))!)}{r.damage && <small><DmgLabel expr={r.damage} /></small>}</button>}
            {(r.attack ? !rolls.elsewhere : r.damage || r.heal) && <button type="button" className="going-act" disabled={!!no} title={no || undefined} onClick={() => rolls.entry(e.name, r)}>{r.attack ? `Attack ${signed(r.attack.bonus)}` : r.heal ? 'Heal' : 'Damage'}{r.damage && <small><DmgLabel expr={r.damage} /></small>}{r.heal && <small><Heals>{r.heal}</Heals></small>}{r.save && <small className="muted">DC {r.save.dc} {abilityName(reg, r.save.ability)}</small>}</button>}
            {limits && <button type="button" className={`role-chip ${gone ? 'on' : ''}`} aria-pressed={gone} onClick={() => rolls.use(e.name)}>Used</button>}
          </span>}</div> })}</Fragment>)
  }
}
