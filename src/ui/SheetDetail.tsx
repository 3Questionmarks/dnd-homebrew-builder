import type React from 'react'
import { useEffect } from 'react'
import { d20, signed } from '../engine/dice'
import { toolOf } from '../engine/describe'
import { RichDoc, SourceSuffix } from './RichText'
import { AbilityCalc } from './BuildTab'
import type { Roller } from '../App'
import type { TabProps } from './common'

export type Detail =
  | { kind: 'ability' | 'save' | 'skill' | 'passive' | 'tool'; id: string }
  | { kind: 'stat'; id: 'initiative' | 'ac' | 'speed' | 'prof' | 'hp' }

type Row = [string, number, string?]

/** D&D Beyond-style side panel: how a number is worked out, what it's for, and a roll button. */
export function SheetDetail({ detail, onClose, onOpen, roller, ...props }: TabProps & {
  detail: Detail; onClose: () => void; onOpen: (d: Detail) => void; roller: Roller
}) {
  const { reg, comp } = props
  const { stat } = comp
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const ab = (id: string) => reg.rules.abilities.find((a) => a.id === id)
  const gloss = (name: string) => Object.values(reg.glossary).find((g) => g.name === name)
  const contrib = (s: string): Row[] => comp.contributions(s).map((c) => [c.source, c.amount, c.label])
  const prof = stat('prof')
  const roll = (mod: number, label: string) => roller.roll(d20(mod, roller.mode), label)

  let title = '', value = '', color: string | undefined
  let rows: Row[] = [], total = 0, rollMod: number | null = null, rollLabel = ''
  let body: React.ReactNode = null
  const rules: string[] = []

  // a breakdown that adds up to the stat; anything the rules formulas add beyond the listed parts shows as "Other"
  const finish = (target: number) => {
    const sum = rows.reduce((n, r) => n + r[1], 0)
    if (sum !== target) rows.push(['Other (rules)', target - sum])
    total = target
  }

  if (detail.kind === 'ability') {
    const a = ab(detail.id)!
    title = `${a.name} ${stat(`score.${a.id}`)}`; value = signed(stat(a.id)); color = comp.colors[a.id]
    rollMod = stat(a.id); rollLabel = `${a.name} check`
    const skills = reg.rules.skills.filter((s) => s.ability === a.id)
    const tools = [...comp.proficiencies].filter((p) => p.startsWith('tool.')).map((p) => toolOf(p.slice(5), reg)).filter((t) => t?.ability === a.id)
    body = (
      <>
        <AbilityCalc {...props} abilityId={a.id} bare />
        {a.measures && <p><strong>{a.name}</strong> measures: {a.measures.toLowerCase()}.</p>}
        <h4>Used for</h4>
        <ul className="sd-uses">
          <li><button className="linkish" onClick={() => onOpen({ kind: 'save', id: a.id })}>{a.name} saving throw</button> <b>{signed(stat(`save.${a.id}`))}</b></li>
          {skills.map((s) => <li key={s.id}><button className="linkish" onClick={() => onOpen({ kind: 'skill', id: s.id })}>{s.name}</button> <b>{signed(stat(`skill.${s.id}`))}</b>{s.uses && <small className="muted block">{s.uses}</small>}</li>)}
          {tools.map((t) => <li key={t!.id}><button className="linkish" onClick={() => onOpen({ kind: 'tool', id: t!.id })}>{t!.name}</button></li>)}
          {a.id === 'dex' && <li><button className="linkish" onClick={() => onOpen({ kind: 'stat', id: 'initiative' })}>Initiative</button> and unarmored Armor Class</li>}
          {a.id === 'con' && <li><button className="linkish" onClick={() => onOpen({ kind: 'stat', id: 'hp' })}>Hit Points</button> gained each level</li>}
          <li className="muted">{a.name} checks with no skill, and attacks or spells that use it</li>
        </ul>
      </>
    )
    rules.push(...(a.see ?? []), 'Ability Check', 'Ability Score and Modifier')
  } else if (detail.kind === 'save') {
    const a = ab(detail.id)!
    title = `${a.name} saving throw`; color = comp.colors[a.id]
    rows = [[`${a.name} modifier`, stat(a.id)]]
    if (comp.proficiencies.has(`save.${a.id}`)) rows.push(['Proficiency bonus', prof])
    rows.push(...contrib(`save.${a.id}`)); finish(stat(`save.${a.id}`))
    rollMod = total; rollLabel = `${a.name} save`
    rules.push('Saving Throw')
  } else if (detail.kind === 'skill' || detail.kind === 'passive') {
    const s = reg.rules.skills.find((x) => x.id === detail.id)!
    const a = ab(s.ability)!
    color = comp.colors[a.id]
    rows = [[`${a.name} modifier`, stat(a.id)]]
    if (comp.proficiencies.has(`skill.${s.id}`) || comp.expertise.has(`skill.${s.id}`)) rows.push(['Proficiency bonus', prof])
    if (comp.expertise.has(`skill.${s.id}`)) rows.push(['Expertise', prof])
    rows.push(...contrib(`skill.${s.id}`)); finish(stat(`skill.${s.id}`))
    if (detail.kind === 'passive') {
      title = `Passive ${s.name}`
      rows = [['Base', 10], [`${s.name} bonus`, total]]
      finish(stat(`passive.${s.id}`))
      rules.push('Passive Perception')
    } else {
      title = `${s.name} (${a.abbr})`; rollMod = total; rollLabel = s.name
      body = s.uses && <p><strong>Example uses:</strong> {s.uses}</p>
      rules.push(...(s.see ?? []), 'Skill')
    }
  } else if (detail.kind === 'tool') {
    const t = toolOf(detail.id, reg)
    const isProf = comp.proficiencies.has(`tool.${detail.id}`)
    title = t?.name ?? detail.id
    if (t?.ability) { rows.push([`${ab(t.ability)?.name} modifier`, stat(t.ability)]); color = comp.colors[t.ability] }
    if (isProf) rows.push(['Proficiency bonus', prof])
    if (comp.expertise.has(`tool.${detail.id}`)) rows.push(['Expertise', prof])
    total = rows.reduce((n, r) => n + r[1], 0)
    rollMod = total; rollLabel = `${title} check`
    body = <>
      {!isProf && <p className="muted">You aren't proficient with this tool, so its checks don't add your Proficiency Bonus.</p>}
      {t?.utilize && <p><strong>Utilize:</strong> {t.utilize}</p>}
      <p className="muted small">If you have proficiency in a skill that's also used for the check, you have Advantage on it.</p>
    </>
  } else {
    const id = detail.id
    const parts = contrib(id)
    if (id === 'initiative') {
      title = 'Initiative'; rows = [['Dexterity modifier', stat('dex')], ...parts]; finish(stat('initiative'))
      rollMod = total; rollLabel = 'Initiative'; rules.push('Initiative')
    } else if (id === 'ac') {
      title = 'Armor Class'
      const armor = comp.equippedArmor, shield = comp.equippedShield
      const extra = parts.reduce((n, r) => n + r[1], 0)
      const sh = shield ? Number(shield.ac ?? 2) + Number(shield.bonus ?? 0) : 0
      rows = [[armor ? `Base (${armor.name})` : 'Base (unarmored: 10 + Dexterity)', stat('ac') - extra - sh]]
      if (shield) rows.push([shield.name, sh])
      rows.push(...parts); finish(stat('ac')); rules.push('Armor Class')
    } else if (id === 'speed') {
      title = 'Speed'
      const extra = parts.reduce((n, r) => n + r[1], 0)
      rows = [['Base speed', stat('speed') - extra], ...parts]; finish(stat('speed')); rules.push('Speed')
      value = comp.units.distance(total)
    } else if (id === 'prof') {
      title = 'Proficiency Bonus'; rows = [[`Level ${props.char.level}`, prof]]; finish(prof); rules.push('Proficiency Bonus')
    } else {
      title = 'Hit Points'
      const extra = parts.reduce((n, r) => n + r[1], 0)
      rows = [['From your class levels (hit die + Constitution)', stat('hp') - extra], ...parts]; finish(stat('hp')); rules.push('Hit Points', 'Temporary Hit Points')
    }
  }
  if (!value) value = rollMod !== null ? signed(total) : String(total)

  return (
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel" style={{ '--ab': color } as React.CSSProperties} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header>
          <h3>{title} <span className="sd-value">{value}</span></h3>
          <button className="linkish" onClick={onClose} aria-label="Close">✕</button>
        </header>
        {rows.length > 0 && (
          <table className="sd-calc">
            <tbody>
              {rows.map(([label, n, sub], i) => <tr key={i}><td>{label}{sub && <small className="muted"> · {sub}</small>}</td><td className="num">{detail.kind === 'stat' && (detail.id === 'ac' || detail.id === 'hp' || detail.id === 'speed') && i === 0 ? n : signed(n)}</td></tr>)}
              <tr className="sd-total"><td>Total</td><td className="num">{value}</td></tr>
            </tbody>
          </table>
        )}
        {rollMod !== null && <button className="sd-roll" onClick={() => roll(rollMod!, rollLabel)}>🎲 Roll {rollLabel} ({signed(rollMod)})</button>}
        {body}
        {[...new Set(rules)].map((r) => {
          const g = gloss(r)
          return g ? <div key={r} className="sd-rule"><h4>{g.name}</h4><RichDoc text={g.description} /><SourceSuffix book={g.book} page={g.page} link={g.link} /></div> : null
        })}
      </aside>
    </div>
  )
}
