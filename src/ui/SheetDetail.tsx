import { because, BY_HAND } from '../engine/why'
import { effectDef, timesOn, withPick } from '../engine/effects'
import { effectChoices, withAmount, type EffectChoice } from '../engine/effectList'
import { ColorInput } from './ColorInput'
import { PickSkill } from './UseOn'
import { Icon } from './Icon'
import { clampExh } from '../engine/exhaustion'
import { Revived, roundsText } from './SheetTab'
import type React from 'react'
import { useEffect } from 'react'
import { d20, signed } from '../engine/dice'
import { toolOf } from '../engine/describe'
import { blockedEffects } from './changeLog'
import { RichDoc, SourceSuffix, conditionTip, effectTip, glossLink } from './RichText'
import { AbilityCalc, DurPick, ModRows } from './BuildTab'
import { knownProfs, toolInfo } from './tools'
import { applyAdjust, othersSum, endCondition, DAMAGE_TYPES, DEFENSE_KINDS, SENSE_KINDS, SENSE_NAMES, SPEED_KINDS, SPEED_NAMES, slug } from '../engine/compute'
import type { Character, ProfLevel, Registry } from '../engine/types'
import type { Computed } from '../engine/compute'
import { settingsOf } from '../engine/settings'
import { kill, undie } from '../engine/restore'
import { activeSource, gainTemp, setSources, sourceColor, tempModeOf, tempSourcesOf } from '../engine/temphp'
import { useState } from 'react'
import { changeBook, slotName } from '../engine/spells'
import { evaluate } from '../engine/formula'
import type { Roller } from '../App'
import type { TabProps } from './common'

export type Detail =
  | { kind: 'ability' | 'save' | 'skill' | 'passive' | 'tool' | 'sense'; id: string }
  | { kind: 'custom'; id: 'skill' | 'prof' }
  | { kind: 'defenses'; id: 'all' }
  | { kind: 'conditions'; id: 'all' }
  | { kind: 'stat'; id: 'initiative' | 'ac' | 'speed' | 'prof' | 'hp' | 'attunementSlots' | CarryId | SpellStat; /** temp HP amount to start adding */ amount?: number }

/** what your spells go by, and how many spell slots of a level there are */
export type SpellStat = `spell.${'dc' | 'attack'}${'' | `.${string}`}` | `slots.${number}`

type Row = [string, number, string?]

/** D&D Beyond-style side panel: how a number is worked out, what it's for, and a roll button. */
export type CarryId = 'carryingCapacity' | 'dragLimit' | 'encumberedAt' | 'heavilyEncumberedAt' | 'gradedLightAt' | 'gradedMidAt' | 'gradedHeavyAt'
const CARRY_NAMES: Record<string, string> = { carryingCapacity: 'Carrying capacity', dragLimit: 'Drag / lift / push', encumberedAt: 'Encumbered over', heavilyEncumberedAt: 'Heavily encumbered over', gradedLightAt: 'Light load up to', gradedMidAt: 'Heavy load over', gradedHeavyAt: 'Encumbered over' }

/** How the carrying limits are worked out: Strength, size, the Rules bonuses. */
export function carryCalc(char: Character, comp: Computed, reg: Registry) {
  const o = settingsOf(char, reg).options
  const enc = String(o.encumbrance ?? 'standard')
  const str = comp.vars('score.str') ?? 10, mult = comp.vars('carryMult') ?? 1, bPct = Number(o.carryBonusPct) || 0, bLb = Number(o.carryBonusLb) || 0
  const sizeName = String(reg.species[char.speciesId ?? '']?.size ?? 'Medium')
  const ruleName = reg.rules.options?.find((x) => x.id === 'encumbrance')?.values?.find((v) => v.id === enc)?.name ?? enc
  // the rule's multipliers are pounds per point of Strength, so they change with the unit too (× 15 lb = × 7.5 kg)
  const n = comp.units.weightNum
  const calc = (k: number, lbShare: number) => `Strength ${str} × ${n(k)}${mult !== 1 ? ` × ${mult} (size)` : ''}${bPct ? ` × ${1 + bPct / 100} (${bPct > 0 ? '+' : ''}${bPct}%)` : ''}${bLb ? ` ${bLb < 0 ? '−' : '+'} ${comp.units.weight(Math.abs(bLb * lbShare))}` : ''}`
  const bonus = [bPct && `${bPct > 0 ? '+' : ''}${bPct}%`, bLb && `${bLb < 0 ? '−' : '+'}${comp.units.weight(Math.abs(bLb))}`].filter(Boolean).join(', ')
  return { enc, str, mult, bPct, bLb, bonus, sizeName, ruleName, calc }
}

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
  const contrib = (s: string): Row[] => comp.contributions(s).map((c) => { const src = c.source.replace(/^Effect: /, ''); return [src, c.amount, c.label === src ? undefined : c.label] })
  const prof = stat('prof')
  const roll = (mod: number, label: string) => roller.roll(d20(mod, roller.mode), label)
  const profRows = (k: string): Row[] => {
    const lv = comp.profLevel(k)
    return lv === 'expertise' ? [['Proficiency bonus', prof], ['Expertise', prof]] : lv === 'prof' ? [['Proficiency bonus', prof]]
      : lv === 'half' ? [['Half proficiency', Math.floor(prof / 2)]] : []
  }

  let title = '', value = '', color: string | undefined
  let rows: Row[] = [], total = 0, rollMod: number | null = null, rollLabel = ''
  let lateRows: [string, number][] = []
  let body: React.ReactNode = null
  let adjKey: string | undefined
  let rollAdv = false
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
    const skills = comp.skills.filter((s) => s.abilities.includes(a.id))
    const tools = [...comp.proficiencies].filter((p) => p.startsWith('tool.')).map((p) => toolOf(p.slice(5), reg)).filter((t) => t?.ability === a.id)
    body = (
      <>
        <AbilityCalc {...props} abilityId={a.id} bare />
        {a.measures && <p><strong>{a.name}</strong> measures: {a.measures.toLowerCase()}.</p>}
        {a.spellcasting && <p className="sd-casting">✦ <strong>Spellcasting ability</strong> for the {a.spellcasting}. It sets their spell save DC (8 + {a.abbr} modifier + Proficiency Bonus) and spell attack bonus ({a.abbr} modifier + Proficiency Bonus).</p>}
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
    rows.push(...profRows(`save.${a.id}`))
    body = <ProfLevelPicker {...props} k={`save.${a.id}`} />
    rows.push(...contrib(`save.${a.id}`)); finish(comp.baseStat(`save.${a.id}`))
    rollMod = total; rollLabel = `${a.name} save`; adjKey = `save.${a.id}`
    rules.push('Saving Throw')
  } else if (detail.kind === 'skill' || detail.kind === 'passive') {
    const s = comp.skills.find((x) => x.id === detail.id)!
    const a = ab(s.ability)!
    color = comp.colors[a.id]
    rows = [[`${a.name} modifier`, stat(a.id)]]
    rows.push(...profRows(`skill.${s.id}`))
    rows.push(...contrib(`skill.${s.id}`)); finish(comp.baseStat(`skill.${s.id}`))
    if (detail.kind === 'passive') {
      title = `Passive ${s.name}`
      rows = [['Base', 10], [`${s.name} bonus`, total]]
      finish(comp.baseStat(`passive.${s.id}`)); adjKey = `passive.${s.id}`
      rules.push(s.id === 'perception' ? 'Passive Perception' : 'Passive Checks')
    } else {
      title = `${s.name} (${a.abbr})`; rollMod = total; rollLabel = s.name; adjKey = `skill.${s.id}`
      body = <>
        <SkillAbilityPicker {...props} skill={s} />
        <ProfLevelPicker {...props} k={`skill.${s.id}`} />
        {s.uses && <p><strong>Example uses:</strong> {s.uses}</p>}
      </>
      rules.push(...(s.see ?? []), 'Skill')
    }
  } else if (detail.kind === 'tool') {
    const t = toolInfo(detail.id, props.char, reg, comp)
    title = t.name
    if (t.ability) { rows.push([`${ab(t.ability)?.name} modifier`, stat(t.ability)]); color = comp.colors[t.ability] }
    rows.push(...profRows(t.key))
    total = rows.reduce((n, r) => n + r[1], 0)
    rollMod = total; rollLabel = `${title} check`; adjKey = t.key
    rollAdv = t.advantage
    body = <>
      {t.advantage && <p className="adv-note"><span className="adv-tag">ADV</span> Advantage on checks with this tool: you're proficient in it and in {t.advSkills.map((s) => comp.skills.find((x) => x.id === s)?.name).join(', ')}.</p>}
      <ToolAbilityPicker {...props} tool={t} />
      <ProfLevelPicker {...props} k={t.key} />
      <ToolSkillsPicker {...props} tool={t} />
      {t.utilize && <p><strong>Utilize:</strong> {t.utilize}</p>}
    </>
    rules.push('Tool Proficiency')
  } else if (detail.kind === 'sense') {
    title = detail.id === 'all' ? 'Senses' : SENSE_NAMES[detail.id]
    body = <Senses {...props} only={detail.id === 'all' ? undefined : detail.id} />
    rules.push(...(detail.id === 'all' ? SENSE_KINDS.map((k) => SENSE_NAMES[k]) : [SENSE_NAMES[detail.id]]))
  } else if (detail.kind === 'conditions') {
    title = 'Conditions & effects'
    body = <ConditionEditor {...props} />
  } else if (detail.kind === 'defenses') {
    title = 'Defenses'
    body = <DefenseEditor {...props} />
    rules.push('Resistance', 'Immunity', 'Vulnerability')
  } else if (detail.kind === 'custom') {
    title = detail.id === 'skill' ? 'Skills & tools' : 'Proficiencies & training'
    body = <CustomProfs {...props} focus={detail.id} />
  } else {
    const id = detail.id
    adjKey = id
    const parts = contrib(id)
    if (id === 'initiative') {
      title = 'Initiative'; rows = [['Dexterity modifier', stat('dex')], ...profRows('initiative'), ...parts]; finish(comp.baseStat('initiative'))
      body = <ProfLevelPicker {...props} k="initiative" />
      rollMod = total; rollLabel = 'Initiative'; rules.push('Initiative')
    } else if (id === 'ac') {
      title = 'Armor Class'
      const armor = comp.equippedArmor, shield = comp.equippedShield
      const extra = parts.reduce((n, r) => n + r[1], 0)
      const sh = shield ? Number(shield.ac ?? 2) + Number(shield.bonus ?? 0) : 0
      rows = [[armor ? `Base (${armor.name})` : 'Base (unarmored: 10 + Dexterity)', comp.baseStat('ac') - extra - sh]]
      if (shield) rows.push([shield.name, sh])
      rows.push(...parts); finish(comp.baseStat('ac')); rules.push('Armor Class')
    } else if (id === 'speed') {
      title = 'Speed'; color = comp.speedColors.walk
      const extra = parts.reduce((n, r) => n + r[1], 0)
      comp.baseStat('speed') // works out the adjustments below
      const later = (comp.adjusted.speed ?? []).map(({ source, delta }) => [source.split(': ').at(-1)!, delta] as [string, number])
      const lateSum = later.reduce((n, r) => n + r[1], 0)
      const setBase = props.char.statAdjust?.baseSet?.speed
      rows = [[setBase != null ? 'Base walking speed (set)' : 'Base walking speed', comp.baseStat('speed') - extra - lateSum - othersSum(props.char, 'speed')], ...parts]
      lateRows = later; finish(comp.baseStat('speed') - lateSum - othersSum(props.char, 'speed')); total = comp.baseStat('speed'); rules.push('Speed')
      body = <Speeds {...props} />
    } else if (id.startsWith('spell.')) {
      const [, kind, by = ''] = id.split('.'), all = `spell.${kind}`, dc = kind === 'dc', caster = comp.casters.find((x) => x.id === by) ?? comp.casters[0] ?? { id: '', name: '', ability: comp.spellAbility, own: false }, ability = caster.ability && ab(caster.ability), mine = props.char.settings?.spells
      title = `${caster.name ? `${caster.name} spell` : 'Spell'} ${dc ? 'save DC' : 'attack bonus'}`
      rows = [...(dc ? [['Base', 8] as Row] : []), ...(ability ? [[`${ability.name} modifier`, stat(ability.id)] as Row] : []), ['Proficiency bonus', prof], ...parts,
        ...(by ? [...contrib(all), ...(props.char.statAdjust?.others?.[all] ?? []).map((m): Row => [m.note || 'All your spells', m.amount || 0])] : []), ...(ability && by !== ability.id ? contrib(`${all}.${ability.id}`) : [])]
      finish(comp.baseStat(id))
      if (!dc) { value = signed(stat(id)); rollMod = stat(id); rollLabel = `${caster.name ? `${caster.name} spell` : 'Spell'} attack` }
      const setAbility = (v?: string) => props.update((c) => changeBook(c, (b) => { if (!caster.id) return { ...b, ability: v }; const { [caster.id]: _was, ...rest } = b.classAbility ?? {}; void _was; return { ...b, classAbility: v ? { ...rest, [caster.id]: v } : rest } }))
      if (caster.own) body = <details className="feat-custom" open={!!(caster.id ? mine?.classAbility?.[caster.id] : mine?.ability)}><summary>Override</summary>
        <label className="row wrap">Spellcasting ability <select value={(caster.id ? mine?.classAbility?.[caster.id] : mine?.ability) ?? ''} onChange={(e) => setAbility(e.target.value || undefined)}>
          <option value="">{caster.given ? `Class default (${ab(caster.given)?.name})` : 'None'}</option>{reg.rules.abilities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label></details>
    } else if (id.startsWith('slots.')) {
      title = slotName(+id.slice(6))
      rows = [['From your classes', comp.baseStat(id) - parts.reduce((n, r) => n + r[1], 0)], ...parts]; finish(comp.baseStat(id)); rules.push('Spell Slot')
    } else if (id === 'attunementSlots') {
      title = 'Attunement slots'
      const extra = parts.reduce((n, r) => n + r[1], 0)
      rows = [['Standard', comp.baseStat(id) - extra], ...parts]; finish(comp.baseStat(id)); rules.push('Attunement')
    } else if (id in CARRY_NAMES) {
      const c = carryCalc(props.char, comp, props.reg)
      const k = ({ carryingCapacity: [15, 1], dragLimit: [30, 2], encumberedAt: [5, 1 / 3], heavilyEncumberedAt: [10, 2 / 3] } as Record<string, [number, number]>)[id]
      const pctKey = ({ gradedLightAt: 'encLightAt', gradedMidAt: 'encMidAt', gradedHeavyAt: 'encHeavyAt' } as Record<string, string>)[id]
      title = CARRY_NAMES[id]
      const extra = parts.reduce((n, r) => n + r[1], 0)
      const how = k ? c.calc(k[0], k[1]) : `${settingsOf(props.char, props.reg).options[pctKey]}% of carrying capacity (${comp.units.weight(Math.round(comp.stat('carryingCapacity') * 10) / 10)})`
      rows = [[how, Math.round((comp.baseStat(id) - extra) * 10) / 10], ...parts]; finish(comp.baseStat(id)); rules.push('Carrying Capacity')
      body = <div className="carry-body">
        <p className="small">Rule: <b>{c.ruleName}</b> · Size: <b>{c.sizeName}</b> (×{c.mult}){c.bonus ? <> · Rules bonus: <b>{c.bonus}</b></> : null}</p>
        <p className="small">Changes here are for this character only.</p>
        <div className="row tight">{(c.enc === 'variant' ? ['encumberedAt', 'heavilyEncumberedAt', 'carryingCapacity', 'dragLimit'] : c.enc === 'graded' ? ['gradedLightAt', 'gradedMidAt', 'gradedHeavyAt', 'carryingCapacity', 'dragLimit'] : ['carryingCapacity', 'dragLimit']).map((s) => (
          <button key={s} className={s === id ? 'on' : ''} onClick={() => onOpen({ kind: 'stat', id: s as CarryId })}>{CARRY_NAMES[s]} <b>{comp.units.weight(Math.round(comp.stat(s) * 10) / 10)}</b></button>))}</div>
      </div>
    } else if (id === 'prof') {
      title = 'Proficiency Bonus'; rows = [[`Level ${props.char.level}`, prof]]; finish(prof); rules.push('Proficiency Bonus')
      body = <ProfTable {...props} />
    } else {
      title = 'Hit Points'
      const extra = parts.reduce((n, r) => n + r[1], 0)
      rows = [['From your class levels (hit die + Constitution)', comp.baseStat('hp') - extra], ...parts]; finish(comp.baseStat('hp')); rules.push('Hit Points', 'Temporary Hit Points')
      body = <><TempHp {...props} start={(detail as { amount?: number }).amount} /><Revived char={props.char} update={props.update} /></>
    }
  }
  // the sheet's own other modifiers / set value
  const adj = props.char.statAdjust ?? {}
  const mods = adjKey ? adj.others?.[adjKey] ?? [] : []
  const setAdj = (fn: (a: NonNullable<typeof props.char.statAdjust>) => NonNullable<typeof props.char.statAdjust>) =>
    props.update((c) => ({ ...c, statAdjust: fn(c.statAdjust ?? {}) }))
  if (adjKey) {
    total = detail.kind === 'tool' ? applyAdjust(props.char, adjKey, total) : stat(adjKey)
    if (rollMod !== null) rollMod = total
  }
  if (detail.kind === 'stat' && detail.id === 'speed') value = comp.units.distance(total)
  // carrying limits are saved in pounds, but shown and typed in the unit setting
  const carry = detail.kind === 'stat' && detail.id in CARRY_NAMES
  const toShow = carry ? comp.units.weightNum : (n: number) => n, toSave = carry ? comp.units.toLb : (n: number) => n
  const signedWeight = (n: number) => `${n < 0 ? '−' : '+'}${comp.units.weight(Math.abs(n))}`
  if (carry) value = comp.units.weight(Math.round(total * 10) / 10)
  if (!value) value = rollMod !== null ? signed(total) : String(total)

  return (
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel" style={{ '--ab': color } as React.CSSProperties} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header>
          <h3>{title} {(rows.length > 0 || rollMod !== null) && <span className="sd-value">{value}</span>}</h3>
          <button className="linkish" onClick={onClose} aria-label="Close">✕</button>
        </header>
        {rows.length > 0 && (
          <table className="sd-calc">
            <tbody>
              {rows.map(([label, n, sub], i) => <tr key={i}><td>{label}{sub && <small className="muted"> · {sub}</small>}</td><td className="num">{detail.kind === 'stat' && detail.id === 'speed' ? (i === 0 ? comp.units.distance(n) : `${n < 0 ? '−' : '+'}${comp.units.distance(Math.abs(n))}`) : carry ? (i === 0 ? comp.units.weight(n) : signedWeight(n)) : detail.kind === 'stat' && (detail.id === 'ac' || detail.id === 'hp') && i === 0 ? n : signed(n)}</td></tr>)}
              {adjKey && <>
                {adjKey === 'speed' && <SetBaseRow adj={adj} k="speed" setAdj={setAdj} />}
                <ModRows step={adjKey === 'speed' ? 5 : 1} label={carry ? `Other modifiers (${comp.units.weightUnit})` : 'Other modifiers'} mods={mods.map((m) => ({ ...m, amount: toShow(m.amount) }))} fmt={adjKey === 'speed' ? (n) => `${n < 0 ? '−' : '+'}${comp.units.distance(Math.abs(n))}` : undefined}
                  onChange={(m) => setAdj((a) => ({ ...a, others: { ...(a.others ?? {}), [adjKey!]: m.map((x) => ({ ...x, amount: toSave(x.amount) })) } }))} />
                {lateRows.map(([label, n], i) => <tr key={`late${i}`}><td>{label}</td><td className="num">{`${n < 0 ? '−' : '+'}${comp.units.distance(Math.abs(n))}`}</td></tr>)}
                <tr><td>Set value{carry && ` (${comp.units.weightUnit})`}</td><td className="num">
                  <input type="number" step={adjKey === 'speed' ? 5 : 1} placeholder="—" value={adj.override?.[adjKey] != null ? toShow(adj.override[adjKey]!) : ''}
                    onChange={(e) => setAdj((a) => ({ ...a, override: { ...(a.override ?? {}), [adjKey!]: e.target.value === '' ? null : toSave(+e.target.value) } }))} />
                {adj.override?.[adjKey] != null && <DurPick dur={adj.overrideDur?.[adjKey]} onChange={(d) => setAdj((a) => ({ ...a, overrideDur: { ...(a.overrideDur ?? {}), [adjKey!]: d! } }))} />}
                </td></tr>
              </>}
              <tr className="sd-total"><td>Total</td><td className="num">{value}</td></tr>
            </tbody>
          </table>
        )}
        {rollMod !== null && <button className="sd-roll" data-d20 onClick={() => rollAdv ? roller.roll(d20(rollMod!, roller.mode === 'disadvantage' ? 'normal' : 'advantage'), `${rollLabel} (Advantage)`) : roll(rollMod!, rollLabel)}><Icon name="dice" /> Roll {rollLabel} ({signed(rollMod)}){rollAdv && ' with Advantage'}</button>}
        {body}
        {[...new Set(rules)].map((r) => {
          const g = gloss(r)
          return g ? <div key={r} className="sd-rule"><h4>{g.name}</h4><RichDoc text={g.description} /><SourceSuffix book={g.book} page={g.page} link={glossLink(g)} /></div> : null
        })}
      </aside>
    </div>
  )
}

/** Temporary hit points: one pool (standard) or a list of sources (homebrew modes). */
function TempHp({ char, update, reg, start }: TabProps & { start?: number }) {
  const mode = tempModeOf(settingsOf(char, reg).options)
  const [name, setName] = useState('')
  const [amount, setAmount] = useState(start ? String(start) : '')
  const list = tempSourcesOf(char.hp)
  const n = parseInt(amount, 10) || 0
  const add = () => { if (n) { update((c) => because(c, { ...c, hp: gainTemp(c.hp, mode, n, name) }, name.trim() || BY_HAND)); setAmount('') } }
  const act = activeSource(list)
  const edit = (i: number, patch: Partial<{ name: string; amount: number; max: number | null; color: string }>) =>
    update((c) => because(c, { ...c, hp: setSources(c.hp, tempSourcesOf(c.hp).map((s, j) => (j === i ? { ...s, ...patch } : s))) }, BY_HAND))
  const remove = (i: number) => update((c) => because(c, { ...c, hp: setSources(c.hp, tempSourcesOf(c.hp).filter((_, j) => j !== i)) }, BY_HAND))
  const known = [...new Set(list.map((s) => s.name))]
  const same = list.find((s) => s.name.toLowerCase() === (name.trim() || 'Temporary hit points').toLowerCase())
  const preview = !n ? '' : mode === 'standard' ? (n > char.hp.temp ? `Temp HP becomes ${n}` : `You keep your ${char.hp.temp} (higher)`)
    : !same ? `New source: +${n}` : mode === 'stacking' && same.max ? `Stacks to ${Math.min(same.max, same.amount + n)} (max ${same.max})` : n > same.amount ? `Replaces ${same.amount} with ${n}` : `Keeps ${same.amount} (higher)`
  return (
    <section className="sd-temp">
      <h4>Temporary hit points <span className="muted small">· {mode === 'standard' ? 'standard rule' : mode === 'sources' ? 'separate sources' : 'sources + self-stacking'}</span></h4>
      {mode !== 'standard' && (list.length === 0 ? <p className="muted small">No temporary hit points.</p> : (
        <table className="sd-calc temp-list">
          <thead><tr><th>Source</th><th className="num">Amount{mode === 'stacking' ? ' · Max' : ''}</th></tr></thead>
          <tbody>
            {list.map((s, i) => (
              <tr key={i} className={`mod-row ${i === act ? 'temp-active' : ''}`} style={{ '--src': sourceColor(list, i) } as React.CSSProperties}>
                <td className="temp-src">
                  <ColorInput className="temp-color" value={sourceColor(list, i)} onChange={(color) => edit(i, { color })} />
                  <input className="mod-note" value={s.name} onChange={(e) => edit(i, { name: e.target.value })} />
                </td>
                <td className="num">
                  <input type="number" value={s.amount} min={0} onChange={(e) => edit(i, { amount: Math.max(0, +e.target.value) })} />
                  {mode === 'stacking' && <input type="number" className="temp-max" placeholder="max" title="Self-stacking maximum for this source (blank = doesn't stack with itself)"
                    value={s.max ?? ''} onChange={(e) => edit(i, { max: e.target.value === '' ? null : +e.target.value })} />}
                  <button className="link danger" onClick={() => remove(i)}>✕</button>
                </td>
              </tr>
            ))}
            <tr className="sd-total"><td>Total</td><td className="num">{char.hp.temp}</td></tr>
          </tbody>
        </table>
      ))}
      <div className="temp-add">
        {mode !== 'standard' && <input list="temp-sources" placeholder="Source (e.g. Heroism)" value={name} onChange={(e) => setName(e.target.value)} />}
        <input type="number" min={0} placeholder="Amount" value={amount} autoFocus={!!start || undefined}
          onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button onClick={add} disabled={!n}>Gain</button>
        <datalist id="temp-sources">{known.map((k) => <option key={k} value={k} />)}</datalist>
      </div>
      {preview && <p className="muted small">{preview}</p>}
      {mode === 'stacking' && <p className="muted small">Give a source a max to let it stack with itself up to that amount. Without one, the same source keeps the higher amount.</p>}
    </section>
  )
}

/** The other kinds of speed, each worked out and editable like walking: base, bonuses, other modifiers, set value. */
function Speeds(props: TabProps) {
  const { comp } = props
  return (
    <section className="sd-speeds">
      <h4>Other speeds</h4>
      {SPEED_KINDS.map((k) => <SpeedCalc key={k} {...props} kind={k} />)}
      <p className="muted small">Without a Climb or Swim Speed, each foot of climbing or swimming costs 1 extra foot.{comp.units.system !== 'imperial' ? ' Modifiers and set values are entered in feet.' : ''}</p>
    </section>
  )
}

function SpeedCalc({ char, update, comp, kind }: TabProps & { kind: string }) {
  const key = `speed.${kind}`
  const v = comp.stat(key)
  const parts = comp.contributions(key)
  const later = comp.adjusted[key] ?? []
  const base = comp.baseStat(key) - parts.reduce((n, c) => n + c.amount, 0) - later.reduce((n, c) => n + c.delta, 0) - othersSum(char, key)
  const adj = char.statAdjust ?? {}
  const mods = adj.others?.[key] ?? []
  const match = !!adj.matchWalk?.[key]
  const setAdj = (fn: (a: NonNullable<typeof char.statAdjust>) => NonNullable<typeof char.statAdjust>) =>
    update((c) => ({ ...c, statAdjust: fn(c.statAdjust ?? {}) }))
  const d = (n: number) => comp.units.distance(n)
  const sd = (n: number) => `${n < 0 ? '−' : '+'}${d(Math.abs(n))}`
  return (
    <details className="sd-speed" style={{ '--sp': comp.speedColors[kind] } as React.CSSProperties}>
      <summary><span className="sp-name">{SPEED_NAMES[kind]}</span><span className="sp-val">{v ? d(v) : '—'}</span></summary>
      <table className="sd-calc">
        <tbody>
          <tr><td>Base{adj.baseSet?.[key] != null ? ' (set)' : match ? <small className="muted"> · equal to walking speed</small> : null}</td><td className="num">{d(base)}</td></tr>
          <SetBaseRow adj={adj} k={key} setAdj={setAdj} off={match} />
          <tr><td>Equal to walking speed</td><td className="num">
            <button className={`switch ${match ? 'on' : ''}`} aria-pressed={match}
              onClick={() => setAdj((a) => ({ ...a, matchWalk: { ...(a.matchWalk ?? {}), [key]: !match } }))}><span /></button>
          </td></tr>
          {parts.map((c, i) => <tr key={i}><td>{c.source.replace(/^Effect: /, '')}</td><td className="num">{sd(c.amount)}</td></tr>)}
          <ModRows step={5} label="Other modifiers" mods={mods} fmt={sd} onChange={(m) => setAdj((a) => ({ ...a, others: { ...(a.others ?? {}), [key]: m } }))} />
          {later.map((c, i) => <tr key={`l${i}`}><td>{c.source.split(': ').at(-1)}</td><td className="num">{sd(c.delta)}</td></tr>)}
          <tr><td>Set value</td><td className="num">
            <input type="number" step={5} placeholder="—" value={adj.override?.[key] ?? ''}
              onChange={(e) => setAdj((a) => ({ ...a, override: { ...(a.override ?? {}), [key]: e.target.value === '' ? null : Math.max(0, +e.target.value) } }))} />
          {adj.override?.[key] != null && <DurPick dur={adj.overrideDur?.[key]} onChange={(d) => setAdj((a) => ({ ...a, overrideDur: { ...(a.overrideDur ?? {}), [key]: d! } }))} />}
                </td></tr>
          <tr className="sd-total"><td>Total</td><td className="num">{v ? d(v) : '—'}</td></tr>
        </tbody>
      </table>
    </details>
  )
}

type StatAdj = NonNullable<TabProps['char']['statAdjust']>
/** "Set base": replaces a speed's base, and every modifier (Haste, Dash, encumbrance, your own) then applies to it. */
function SetBaseRow({ adj, k, setAdj, off }: { adj: StatAdj; k: string; setAdj: (fn: (a: StatAdj) => StatAdj) => void; /** greyed out: the base follows walking speed */ off?: boolean }) {
  return (
    <tr className={off ? 'row-off' : undefined}><td>Set base<small className="muted block">{off ? 'Off while the base follows your walking speed' : 'Replaces the base; everything else still applies'}</small></td><td className="num">
      <input type="number" step={5} min={0} placeholder="—" disabled={off} value={off ? '' : adj.baseSet?.[k] ?? ''}
        onChange={(e) => setAdj((a) => ({ ...a, baseSet: { ...(a.baseSet ?? {}), [k]: e.target.value === '' ? null : Math.max(0, +e.target.value) } }))} />
    </td></tr>
  )
}

/** Proficiency Bonus by level, worked out from rules.yaml's formula (so homebrew changes show here too). */
function ProfTable({ reg, char }: TabProps) {
  const f = reg.rules.formulas.proficiencyBonus
  const ranges: { from: number; to: number; bonus: number }[] = []
  for (let lv = 1; lv <= 20; lv++) {
    const bonus = evaluate(f, (n) => (n === 'level' ? lv : undefined))
    const last = ranges[ranges.length - 1]
    if (last && last.bonus === bonus) last.to = lv
    else ranges.push({ from: lv, to: lv, bonus })
  }
  return (
    <section>
      <h4>Proficiency Bonus by level</h4>
      <table className="sd-calc prof-table">
        <thead><tr><th>Levels</th><th className="num">Bonus</th></tr></thead>
        <tbody>
          {ranges.map((r) => (
            <tr key={r.from} className={char.level >= r.from && char.level <= r.to ? 'current' : ''}>
              <td>{r.from === r.to ? r.from : `${r.from}–${r.to}`}{char.level >= r.from && char.level <= r.to && <small className="muted"> · you</small>}</td>
              <td className="num">{signed(r.bonus)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

const LEVELS: [ProfLevel, string][] = [['none', 'None'], ['half', 'Half'], ['prof', 'Proficient'], ['expertise', 'Expertise']]

/** Proficiency level for a skill or save, overriding what features give (shown with a dashed ring on the sheet). */
function ProfLevelPicker({ char, update, comp, k }: TabProps & { k: string }) {
  const ovr = char.profOverride?.[k]
  const set = (lv: ProfLevel | undefined) => update((c) => {
    const o = { ...(c.profOverride ?? {}) }
    if (lv === undefined) delete o[k]; else o[k] = lv
    return { ...c, profOverride: o }
  })
  const from = comp.profSources(k)
  return (
    <div className="sd-field">
      <h4>Proficiency {ovr && <span className="ovr-tag">overridden</span>}</h4>
      <div className="seg">
        {LEVELS.map(([lv, name]) => <button key={lv} className={comp.profLevel(k) === lv ? 'on' : ''} onClick={() => set(lv)}>{name}</button>)}
      </div>
      <p className="muted small">{ovr ? <>Set by hand. <button className="link" onClick={() => set(undefined)}>Use your features again</button></> : from.length ? `From ${from.join(', ')}` : 'No feature gives proficiency here.'}</p>
    </div>
  )
}

/** Which ability a skill uses: highest of its abilities, one of them, or (override) any ability. */
function SkillAbilityPicker({ char, update, comp, reg, skill }: TabProps & { skill: { id: string; abilities: string[] } }) {
  const pick = char.skillAbility?.[skill.id]
  const set = (a: string | undefined) => update((c) => {
    const o = { ...(c.skillAbility ?? {}) }
    if (a === undefined) delete o[skill.id]; else o[skill.id] = a
    return { ...c, skillAbility: o }
  })
  const ovr = !!pick && !skill.abilities.includes(pick)
  const abbr = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.abbr ?? id
  return (
    <div className="sd-field">
      <h4>Ability {ovr && <span className="ovr-tag">overridden</span>}</h4>
      <div className="seg">
        {skill.abilities.length > 1 && <button className={!pick ? 'on' : ''} onClick={() => set(undefined)}>Highest</button>}
        {skill.abilities.map((a) => (
          <button key={a} className={(pick === a || (!pick && skill.abilities.length === 1)) ? 'on' : ''} style={{ '--ab': comp.colors[a] } as React.CSSProperties}
            onClick={() => set(skill.abilities.length === 1 ? undefined : a)}>{abbr(a)} {signed(comp.stat(a))}</button>
        ))}
      </div>
      <label className="muted small sd-ovr">Override with any ability:{' '}
        <select value={ovr ? pick : ''} onChange={(e) => set(e.target.value || undefined)}>
          <option value="">—</option>
          {reg.rules.abilities.filter((a) => !skill.abilities.includes(a.id)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
    </div>
  )
}

/** Darkvision, blindsight, tremorsense, truesight: base, bonuses, other modifiers and a set value, like speeds. */
function Senses(props: TabProps & { only?: string }) {
  const kinds = props.only ? [props.only] : SENSE_KINDS
  return (
    <section className="sd-speeds">
      {kinds.map((k) => <RangeCalc key={k} {...props} statKey={`sense.${k}`} name={SENSE_NAMES[k]} color="#9aa7c8" open={!!props.only} />)}
      {props.comp.units.system !== 'imperial' && <p className="muted small">Modifiers and set values are entered in feet.</p>}
    </section>
  )
}

function RangeCalc({ char, update, comp, statKey: key, name, color, open }: TabProps & { statKey: string; name: string; color: string; open?: boolean }) {
  const v = comp.stat(key)
  const parts = comp.contributions(key)
  const base = comp.baseStat(key) - parts.reduce((n, c) => n + c.amount, 0)
  const adj = char.statAdjust ?? {}
  const mods = adj.others?.[key] ?? []
  const setAdj = (fn: (a: NonNullable<typeof char.statAdjust>) => NonNullable<typeof char.statAdjust>) =>
    update((c) => ({ ...c, statAdjust: fn(c.statAdjust ?? {}) }))
  const d = (n: number) => comp.units.distance(n)
  const sd = (n: number) => `${n < 0 ? '−' : '+'}${d(Math.abs(n))}`
  return (
    <details className="sd-speed" open={open} style={{ '--sp': color } as React.CSSProperties}>
      <summary><span className="sp-name">{name}{adj.override?.[key] != null && <span className="ovr-tag">set</span>}</span><span className="sp-val">{v ? d(v) : '—'}</span></summary>
      <table className="sd-calc">
        <tbody>
          <tr><td>Base</td><td className="num">{d(base)}</td></tr>
          {parts.map((c, i) => <tr key={i}><td>{c.source}</td><td className="num">{sd(c.amount)}</td></tr>)}
          <ModRows step={5} label="Other modifiers" mods={mods} onChange={(m) => setAdj((a) => ({ ...a, others: { ...(a.others ?? {}), [key]: m } }))} />
          <tr><td>Set value</td><td className="num">
            <input type="number" step={5} placeholder="—" value={adj.override?.[key] ?? ''}
              onChange={(e) => setAdj((a) => ({ ...a, override: { ...(a.override ?? {}), [key]: e.target.value === '' ? null : Math.max(0, +e.target.value) } }))} />
          {adj.override?.[key] != null && <DurPick dur={adj.overrideDur?.[key]} onChange={(d) => setAdj((a) => ({ ...a, overrideDur: { ...(a.overrideDur ?? {}), [key]: d! } }))} />}
                </td></tr>
          <tr className="sd-total"><td>Total</td><td className="num">{v ? d(v) : '—'}</td></tr>
        </tbody>
      </table>
    </details>
  )
}

const PROF_KINDS: [string, string][] = [['tool', 'Tools'], ['armor', 'Armor'], ['weapon', 'Weapons'], ['language', 'Languages'], ['other', 'Other training']]

/** Add proficiencies from the game's lists (or custom ones) straight from the sheet. Anything added here is marked * on the sheet. */
function CustomProfs({ char, update, reg, comp, focus }: TabProps & { focus: 'skill' | 'prof' }) {
  const [kind, setKind] = useState(focus === 'skill' ? 'skill' : 'tool')
  const [name, setName] = useState('')
  const [ability, setAbility] = useState('int')
  const [q, setQ] = useState('')
  const skills = char.customSkills ?? []
  const added = char.customProfs ?? []
  const addProf = (key: string, n: string, ab?: string) =>
    update((c) => ({ ...c, customProfs: [...(c.customProfs ?? []).filter((p) => p.key !== key), { key, name: n, ability: ab }] }))
  const removeProf = (key: string) => update((c) => ({ ...c, customProfs: (c.customProfs ?? []).filter((x) => x.key !== key) }))
  /** take away (or give back) a proficiency the character gets from a class, species, feat… */
  const setRemoved = (key: string, removed: boolean) => update((c) => {
    const o = { ...(c.profOverride ?? {}) }
    if (removed) o[key] = 'none'; else delete o[key]
    return { ...c, profOverride: o }
  })
  const removedHere = (key: string) => char.profOverride?.[key] === 'none' && comp.profSources(key).length > 0
  const setSkillProf = (id: string, on: boolean) => update((c) => {
    const o = { ...(c.profOverride ?? {}) }
    if (on) o[`skill.${id}`] = 'prof'; else delete o[`skill.${id}`]
    return { ...c, profOverride: o }
  })
  const addCustom = () => {
    const n = name.trim(); if (!n) return
    const id = slug(n)
    if (kind === 'skill') update((c) => ({ ...c, customSkills: [...(c.customSkills ?? []).filter((s) => s.id !== `custom_${id}`), { id: `custom_${id}`, name: n, ability }] }))
    else addProf(`${kind}.${id}`, n, kind === 'tool' ? ability : undefined)
    setName('')
  }
  const known = knownProfs(kind, reg).filter((x) => !q || x.name.toLowerCase().includes(q.toLowerCase()) || x.group?.toLowerCase().includes(q.toLowerCase()))
  const kinds: [string, string][] = [['skill', 'Skills'], ...PROF_KINDS]
  const groups = [...new Set(known.map((x) => x.group ?? ''))]
  return (
    <section className="sd-custom">
      <div className="seg">{kinds.map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setQ('') }}>{l}</button>)}</div>
      <p className="muted small">Click to add or take away.</p>

      {kind === 'skill' && (
        <ul className="prof-pick">
          {comp.skills.filter((s) => !s.custom).map((s) => {
            const k = `skill.${s.id}`
            const fromSheet = props_isSheet(char, k)
            const removed = removedHere(k)
            const has = ['prof', 'expertise'].includes(comp.profLevel(k))
            const given = has && !fromSheet
            return <li key={s.id}><button className={`chip ${has ? 'on' : ''} ${fromSheet || removed ? 'sheet' : ''} ${removed ? 'removed' : ''}`}
              title={removed ? `Removed on the sheet (normally from ${comp.profSources(k).join(', ')}). Click to give it back.` : given ? `From ${comp.profSources(k).join(', ')}. Click to remove it.` : undefined}
              onClick={() => (removed ? setRemoved(k, false) : given ? setRemoved(k, true) : setSkillProf(s.id, !fromSheet))}>{s.name}{(fromSheet || removed) && '*'}</button></li>
          })}
        </ul>
      )}

      {kind !== 'skill' && kind !== 'other' && <>
        <input type="search" className="prof-search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="prof-pick-groups">
          {groups.map((g) => (
            <div key={g}>
              {g && <h5>{g}</h5>}
              <ul className="prof-pick">
                {known.filter((x) => (x.group ?? '') === g).map((x) => {
                  const mine = added.some((p) => p.key === x.key)
                  const has = comp.proficiencies.has(x.key)
                  const removed = removedHere(x.key)
                  const given = has && !mine
                  return <li key={x.key}><button className={`chip ${has ? 'on' : ''} ${mine || removed ? 'sheet' : ''} ${removed ? 'removed' : ''}`}
                    title={removed ? `Removed on the sheet (normally from ${comp.profSources(x.key).join(', ')}). Click to give it back.` : given ? `From ${comp.profSources(x.key).join(', ')}. Click to remove it.` : undefined}
                    onClick={() => (removed ? setRemoved(x.key, false) : given ? setRemoved(x.key, true) : mine ? removeProf(x.key) : addProf(x.key, x.name))}>{x.name}{(mine || removed) && '*'}</button></li>
                })}
              </ul>
            </div>
          ))}
        </div>
      </>}

      <h4>{kind === 'other' ? 'Add training' : 'Or add a custom one'}</h4>
      <div className="temp-add">
        <input placeholder={kind === 'skill' ? 'Skill name, e.g. Cooking' : kind === 'tool' ? 'Tool name' : 'Name'} value={name}
          onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCustom()} />
        {(kind === 'skill' || kind === 'tool') && (
          <select value={ability} onChange={(e) => setAbility(e.target.value)}>
            {reg.rules.abilities.map((a) => <option key={a.id} value={a.id}>{a.abbr}</option>)}
          </select>
        )}
        <button onClick={addCustom} disabled={!name.trim()}>Add</button>
      </div>

      {(skills.length > 0 || added.length > 0) && <h4>Added on the sheet</h4>}
      <ul className="sd-custom-list">
        {skills.map((s) => <li key={s.id}>{s.name} <small className="muted">custom skill · {reg.rules.abilities.find((a) => a.id === s.ability)?.abbr}</small>
          <button className="link danger" onClick={() => update((c) => ({ ...c, customSkills: (c.customSkills ?? []).filter((x) => x.id !== s.id) }))}>✕</button></li>)}
        {added.map((p) => <li key={p.key}>{p.name} <small className="muted">{PROF_KINDS.find(([k]) => k === p.key.split('.')[0])?.[1]?.toLowerCase()}{p.ability ? ` · ${reg.rules.abilities.find((a) => a.id === p.ability)?.abbr}` : ''}</small>
          <button className="link danger" onClick={() => removeProf(p.key)}>✕</button></li>)}
      </ul>
    </section>
  )
}

const props_isSheet = (char: TabProps['char'], k: string) => char.profOverride?.[k] === 'prof' || char.profOverride?.[k] === 'expertise'

/** The ability a tool uses: its usual one, or any ability as an override (marked with * on the sheet). */
function ToolAbilityPicker({ update, comp, reg, tool }: TabProps & { tool: ReturnType<typeof toolInfo> }) {
  const set = (a: string | undefined) => update((c) => {
    const o = { ...(c.toolAbility ?? {}) }
    if (a === undefined || a === tool.defaultAbility) delete o[tool.id]; else o[tool.id] = a
    return { ...c, toolAbility: o }
  })
  return (
    <div className="sd-field">
      <h4>Ability {tool.abilityOverridden && <span className="ovr-tag">overridden</span>}</h4>
      <div className="seg">
        {reg.rules.abilities.map((a) => (
          <button key={a.id} className={tool.ability === a.id ? 'on' : ''} style={{ '--ab': comp.colors[a.id] } as React.CSSProperties}
            title={a.id === tool.defaultAbility ? 'Usual ability for this tool' : undefined} onClick={() => set(a.id)}>
            {a.abbr}{a.id === tool.defaultAbility && <sup>•</sup>}
          </button>
        ))}
      </div>
      {tool.abilityOverridden && <p className="muted small"><button className="link" onClick={() => set(undefined)}>Back to {reg.rules.abilities.find((a) => a.id === tool.defaultAbility)?.name ?? 'the usual ability'}</button></p>}
    </div>
  )
}

/** Skills that go with this tool's checks: proficiency in the tool and one of these gives Advantage. */
function ToolSkillsPicker({ char, update, comp, tool }: TabProps & { tool: ReturnType<typeof toolInfo> }) {
  const set = (list: string[]) => update((c) => ({ ...c, toolSkills: { ...(c.toolSkills ?? {}), [tool.id]: list } }))
  return (
    <div className="sd-field">
      <h4>Skills used with it</h4>
      <div className="chips tool-skills">
        {comp.skills.map((s) => {
          const on = tool.skills.includes(s.id), prof = ['prof', 'expertise'].includes(comp.profLevel(`skill.${s.id}`))
          return <button key={s.id} className={`chip ${on ? 'on' : ''} ${prof ? 'has-prof' : ''}`} title={prof ? 'You are proficient in this skill' : undefined}
            onClick={() => set(on ? tool.skills.filter((x) => x !== s.id) : [...tool.skills, s.id])}>{s.name}{prof && ' •'}</button>
        })}
      </div>
      <p className="muted small">If you're proficient with the tool and in a skill that's used with the check, you have Advantage on it (PHB). Pick the skills that apply in your game; • marks skills you're proficient in.{char.toolSkills?.[tool.id] ? '' : ''}</p>
    </div>
  )
}

/** Defenses: every damage type / condition per kind. Click to add one by hand (*), or to switch off one a feature gives. */
function DefenseEditor({ char, update, comp, reg }: TabProps) {
  const conditions = Object.values(reg.glossary).filter((g) => g.category === 'condition' && !g.switchedOff).sort((a, b) => a.name.localeCompare(b.name))
  const byKey = new Map(comp.defenses.map((d) => [d.key, d]))
  const toggle = (key: string) => update((c) => {
    const add = new Set(c.defenses?.add ?? []), remove = new Set(c.defenses?.remove ?? [])
    const d = byKey.get(key)
    if (d && !d.manual) { if (remove.has(key)) remove.delete(key); else remove.add(key) }
    else if (add.has(key)) add.delete(key)
    else add.add(key)
    return { ...c, defenses: { add: [...add], remove: [...remove] } }
  })
  const touched = (char.defenses?.add?.length ?? 0) + (char.defenses?.remove?.length ?? 0) > 0
  return (
    <section className="sd-custom">
      {DEFENSE_KINDS.map(([kind, title]) => {
        const cap = (t: string) => (t === 'all' ? 'All damage' : t[0].toUpperCase() + t.slice(1))
        const base = kind === 'conditionImmune' ? conditions.map((g) => ({ id: g.id, name: g.name })) : ['all', ...DAMAGE_TYPES].map((t) => ({ id: t, name: cap(t) }))
        // ones only to magical or non-magical damage, as features give them
        const limited = kind === 'conditionImmune' ? [] : comp.defenses.filter((d) => d.key.startsWith(`${kind}.`) && d.key.split('.').length === 3).map((d) => { const [, t, m] = d.key.split('.'); return { id: `${t}.${m}`, name: `${cap(t)} (${m === 'magical' ? 'magical' : 'non-magical'})` } })
        const types = [...base, ...limited]
        return (
          <div key={kind} className="sd-field">
            <h4>{title}</h4>
            <ul className="prof-pick">
              {types.map((t) => {
                const key = `${kind}.${t.id}`, d = byKey.get(key)
                const cls = !d ? '' : d.suppressed ? 'suppressed' : d.manual ? 'on sheet' : 'on'
                const tip = !d ? undefined : d.manual ? 'Added on the sheet' : `From ${d.sources.join(', ')}${d.suppressed ? ' (switched off on the sheet; click to turn back on)' : ' (click to switch off)'}`
                return <li key={key}><button className={`chip ${cls}`} title={tip} onClick={() => toggle(key)}>{t.name}{d && (d.manual || d.suppressed) && '*'}</button></li>
              })}
            </ul>
          </div>
        )
      })}
      <p className="muted small">* Changed on the sheet. Struck through: switched off.</p>
      {touched && <button className="link small" onClick={() => update((c) => ({ ...c, defenses: undefined }))}>Undo all sheet changes</button>}
    </section>
  )
}

/** Every effect there is, by section, to switch on or off. */
function EffectMenu({ comp, reg, q, setQ, amounts, setAmounts, blocked, onToggle }: Pick<TabProps, 'comp' | 'reg'> & { q: string; setQ: (q: string) => void; amounts: Record<string, string>; setAmounts: (a: Record<string, string>) => void; blocked: Map<string, string>; onToggle: (id: string) => void }) {
  const on = (c: EffectChoice) => comp.activeEffects.some((id) => id === c.id || (c.amount && id.startsWith(`${c.id}+`)) || c.picks?.some((p) => p.id === id))
  const find = q.trim().toLowerCase(), shown = effectChoices(reg).filter((c) => (!find || c.name.toLowerCase().includes(find))
    && (c.group !== 'Automatic' || on(c) || !reg.rules.effects?.find((d) => d.id === c.id)?.showWhen || !!comp.evalF(reg.rules.effects!.find((d) => d.id === c.id)!.showWhen!)))
  const picks = (reg.rules.effects ?? []).filter((d) => d.pick && (!find || d.name.toLowerCase().includes(find)))
  const sections: [string, EffectChoice[]][] = [['General', shown.filter((c) => c.group === 'General')], ['Features', shown.filter((c) => c.group === 'Features')],
    ...[...new Set(shown.filter((c) => c.group === 'Spells').map((c) => c.level ?? 0))].map((l): [string, EffectChoice[]] => [`Spells · ${l ? `Level ${l}` : 'Cantrips'}`, shown.filter((c) => c.group === 'Spells' && (c.level ?? 0) === l)]),
    ['Automatic', shown.filter((c) => c.group === 'Automatic')]]
  const chip = (c: EffectChoice) => {
    const d = effectDef(reg, withAmount(c, 0)), by = blocked.get(c.id), now = on(c), tip = d ? effectTip(reg, d, by && `Blocked: ${by} rules it out`) : {}
    if (c.picks) return <li key={c.id} className="eff-pick" {...tip}><span>{c.name}</span>
      <select aria-label={c.name} value="" onChange={(e) => { const id = e.target.value; if (id) onToggle(id) }}><option value="">Choose one…</option>
        {c.picks.map((p) => <option key={p.id} value={p.id}>{comp.activeEffects.includes(p.id) ? `✓ ${p.name}` : p.name}</option>)}</select></li>
    if (c.amount && !now) return <li key={c.id} className="eff-pick" {...tip}><span>{c.name}</span>
      <input type="number" className="eff-amount" aria-label={`${c.name}: ${c.spell?.amount === 'mod' ? "its caster's spellcasting modifier" : `the ${c.spell?.amount} rolled`}`} placeholder={c.spell?.amount === 'mod' ? 'Mod' : c.spell?.amount} value={amounts[c.id] ?? ''} onChange={(e) => setAmounts({ ...amounts, [c.id]: e.target.value })} />
      <button className="chip eff" disabled={amounts[c.id] === undefined || amounts[c.id] === ''} onClick={() => onToggle(withAmount(c, +amounts[c.id]))}>Add</button></li>
    return <li key={c.id}><button className={`chip eff ${now ? 'on' : ''} ${by ? 'blocked' : ''}`} aria-disabled={!!by} {...tip}
      onClick={() => { if (by) return; onToggle(now ? comp.activeEffects.find((id) => id === c.id || id.startsWith(`${c.id}+`))! : c.id) }}>{c.name}</button></li>
  }
  return <div className="eff-menu">
    <input type="search" className="prof-search" placeholder="Search…" aria-label="Search effects" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
    <div className="prof-pick-groups">
      {sections.map(([name, list]) => (list.length > 0 || (name === 'General' && picks.length > 0)) && <div key={name}>
        <h5>{name}</h5>
        <ul className="prof-pick">{list.map(chip)}
          {name === 'General' && picks.map((d) => <li key={d.id} className="eff-pick" title={d.description?.replaceAll('{pickName}', 'the chosen skill or tool')}><span>{d.name}</span>
            <PickSkill reg={reg} value="" label={d.name} onChange={(k) => { const id = withPick(d.id, k); if (k && !comp.activeEffects.includes(id)) onToggle(id) }} /></li>)}
        </ul></div>)}
      {!sections.some(([, l]) => l.length) && !picks.length && <p className="muted small">No effects match.</p>}
    </div>
  </div>
}

/** Conditions (with what each brings along) and effects. Auto ones (0 HP, Bloodied) show why; click to toggle. */
function ConditionEditor({ char, update, comp, reg }: TabProps) {
  const active = new Map(comp.conditions.map((c) => [c.id, c]))
  const conds = Object.values(reg.glossary).filter((g) => g.category === 'condition' && (!g.switchedOff || active.has(g.id.replace('condition:', '')))).sort((a, b) => a.name.localeCompare(b.name))
  const toggleCond = (id: string) => update((c) => {
    if (id === 'exhaustion') return { ...c, exhaustion: (c.exhaustion ?? 0) > 0 ? 0 : 1, conditions: (c.conditions ?? []).filter((x) => x !== id) }
    const on = (c.conditions ?? []).map((x) => x.replace(/^condition:/, ''))
    return { ...c, conditions: on.includes(id) ? endCondition(reg, on, id) : [...on, id] }
  })
  const ex = char.exhaustion ?? 0
  const setEx = (n: number) => update((c) => ({ ...c, exhaustion: clampExh(n, settingsOf(c, reg).options) }))
  // what's on, or switched off, is shown; everything else is added from the menu
  const defs = [...new Set([...comp.activeEffects, ...(char.effectsOff ?? [])])].flatMap((id) => effectDef(reg, id) ?? []).sort((a, b) => a.name.localeCompare(b.name))
  const [adding, setAdding] = useState(false), [q, setQ] = useState(''), [amounts, setAmounts] = useState<Record<string, string>>({})
  const blocked = blockedEffects(comp, reg)
  const toggleEffect = (id: string) => update((c) => {
    const on = c.activeEffects ?? [], off = c.effectsOff ?? []
    const d = defs.find((x) => x.id === id)
    if (id === 'dead' && comp.activeEffects.includes(id)) return undie(c, reg)
    if (on.includes(id)) return { ...c, activeEffects: on.filter((x) => !timesOn(on, id).includes(x)) }
    if (d?.auto && comp.activeEffects.includes(id)) return { ...c, effectsOff: [...off, id] }
    if (id === 'dead') return because(c, kill(c), BY_HAND)
    if (off.includes(id)) return { ...c, effectsOff: off.filter((x) => x !== id) }
    return { ...c, activeEffects: [...on, id] }
  })
  return (
    <section className="sd-custom">
      <div className="sd-field">
        <h4>Conditions</h4>
        <ul className="prof-pick">
          {conds.map((g0) => {
            const g = { ...g0, id: g0.id.replace(/^condition:/, '') }
            const a = active.get(g.id)
            const brought = a && !a.manual
            return <li key={g.id}><button className={`chip ${a ? 'on' : ''} ${brought ? 'brought' : ''}`}
              {...conditionTip(reg, g.id, brought ? a!.from : undefined)}
              disabled={brought} onClick={() => toggleCond(g.id)}>{g.name}{g.id === 'exhaustion' && ex > 0 ? ` ${ex}` : ''}{brought && ` · ${a!.from.join(', ')}`}</button></li>
          })}
        </ul>
        <div className="ex-row">
          <span>Exhaustion level</span>
          <button onClick={() => setEx(ex - 1)} disabled={ex <= 0}>−</button><b>{ex}</b><button onClick={() => setEx(ex + 1)} disabled={ex >= 6}>+</button>
          {ex > 0 && <span className="muted small">D20 Tests −{2 * ex}, Speed −{comp.units.distance(5 * ex)}{ex >= 6 ? ' · level 6: you die' : ''}</span>}
        </div>
        <p className="muted small">Conditions another one brings (Unconscious → Incapacitated and Prone) come on with it. Most end with it too, but Prone stays when Unconscious ends, since you wake up on the ground. Unconscious comes on by itself at 0 Hit Points.</p>
      </div>
      <div className="sd-field">
        <h4>Effects</h4>
        <ul className="prof-pick">
          {!defs.length && <li className="muted small">None</li>}
          {defs.map((d) => {
            const on = comp.activeEffects.includes(d.id), auto = d.auto && on && !(char.activeEffects ?? []).includes(d.id)
            const off = (char.effectsOff ?? []).includes(d.id)
            const by = blocked.get(d.id)
            return <li key={d.id}><button className={`chip eff ${on ? 'on' : ''} ${off ? 'suppressed' : ''} ${by ? 'blocked' : ''}`} aria-disabled={!!by}
              {...effectTip(reg, d, by ? `Blocked: ${by} rules it out` : auto ? 'On automatically (click to switch off)' : off ? 'Switched off (click to allow it again)' : undefined)}
              onClick={() => { if (!by) toggleEffect(d.id) }}>{d.name}{auto && ' · auto'}{off && '*'}{by && <span className="blocked-by"> · blocked by {by}</span>}</button></li>
          })}
          <li><button className={`chip add-eff ${adding ? 'on' : ''}`} aria-expanded={adding} onClick={() => setAdding(!adding)}>+ Add effect</button></li>
        </ul>
        {adding && <EffectMenu {...{ comp, reg, q, setQ, amounts, setAmounts, blocked }} onToggle={toggleEffect} />}
        {(char.activeEffects ?? []).some((id) => char.effectRounds?.[id] != null || defs.find((d) => d.id === id)?.duration) && (
          <div className="eff-durations">
            <h4>Time left</h4>
            {(char.activeEffects ?? []).map((id) => {
              const d = defs.find((x) => x.id === id), n = char.effectRounds?.[id]
              if (!d || (n == null && !d.duration)) return null
              const set = (v: number | null) => update((c) => { const r = { ...(c.effectRounds ?? {}) }; r[id] = v == null ? -1 : Math.max(1, v); return { ...c, effectRounds: r } })
              return (
                <label key={id} className="eff-dur">
                  <span>{d.name}</span>
                  <input type="number" min={1} value={n != null && n > 0 ? n : ''} placeholder="no limit" onChange={(e) => set(e.target.value === '' ? null : +e.target.value)} />
                  <span className="muted small">rounds{n != null && n >= 10 ? ` (${roundsText(n, 3)})` : ''}{d.duration ? ` · normally ${roundsText(d.duration, 3)}` : ''}</span>
                </label>
              )
            })}
            <p className="muted small">Clear a box for no time limit.</p>
            {(char.activeEffects ?? []).includes('inspired') && (
              <label className="eff-dur"><span>Bardic Inspiration die</span>
                <select value={char.inspirationDie ?? 6} onChange={(e) => update((c) => ({ ...c, inspirationDie: +e.target.value }))}>
                  {[6, 8, 10, 12].map((d) => <option key={d} value={d}>d{d}</option>)}
                </select>
                <span className="muted small">the bard's die (d6 at Bard level 1, d8 at 5, d10 at 10, d12 at 15)</span>
              </label>
            )}
          </div>
        )}
        <p className="muted small">Effects aren't rules conditions, but some change your numbers (Hasted: +2 AC and double Speed) or switch on features (Raging). Add your own in <code>rules.yaml</code> under <code>effects</code>.</p>
      </div>
    </section>
  )
}
