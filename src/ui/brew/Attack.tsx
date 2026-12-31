// An attack, or damage with a save, as the editor shows it: a weapon's, a spell's or neither.
import { DAMAGE_TYPES } from '../../engine/dice'
import type { AttackDef, Registry } from '../../engine/types'
import { Chips, Field, Segments } from './parts'
import { ValueBox } from './Values'

const up = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
const AREAS = ['cone', 'cube', 'cylinder', 'emanation', 'line', 'sphere']

export function AttackFields({ a, set, reg, name }: { a: AttackDef; set: (a: AttackDef) => void; reg: Registry; /** what it's called when left empty: the action's name */ name?: string }) {
  const ab = reg.rules.abilities, kind = a.kind ?? 'weapon', roll = a.save ? 'save' : a.damageOnly ? 'none' : 'attack'
  const conditions = Object.values(reg.glossary).filter((g) => g.category === 'condition').sort((x, y) => x.name.localeCompare(y.name))
  const put = (o: Partial<AttackDef>) => set(Object.fromEntries(Object.entries({ ...a, ...o }).filter(([, v]) => v !== undefined)) as unknown as AttackDef)
  const setRoll = (v: string) => put(v === 'save' ? { save: { ability: 'dex', ...(a.save ?? {}) }, damageOnly: undefined, onHit: undefined, onMiss: undefined }
    : v === 'none' ? { save: undefined, damageOnly: true, onFail: undefined, onSave: undefined } : { save: undefined, damageOnly: undefined, onFail: undefined, onSave: undefined })
  const setMore = (i: number, m: NonNullable<AttackDef['more']>[number]) => put({ more: (a.more ?? []).map((x, j) => (j === i ? m : x)) })
  const putAfter = (o: Partial<NonNullable<AttackDef['after']>>) => put({ after: Object.fromEntries(Object.entries({ ...a.after!, ...o }).filter(([, v]) => v !== undefined)) as NonNullable<AttackDef['after']> })
  const effects = (reg.rules.effects ?? []).filter((e) => !e.auto).sort((x, y) => x.name.localeCompare(y.name))
  const typeSelect = (v: string | undefined, on: (t: string | undefined) => void) => <select aria-label="Damage type" value={v ?? ''} onChange={(e) => on(e.target.value || undefined)}><option value="">—</option>{DAMAGE_TYPES.map((t) => <option key={t} value={t}>{up(t)}</option>)}</select>
  const abilitySelect = (label: string, def = 'str') => <Field label={label}><select value={a.ability ?? def} onChange={(e) => put({ ability: e.target.value })}>{ab.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
  return <div className="brew-attack">
    <div className="brew-row">
      <Segments label="Type" value={kind} options={[['general', 'General'], ['spell', 'Spell'], ['weapon', 'Weapon']]} onChange={(v) => put({ kind: v === 'weapon' ? undefined : v, ...(v !== 'weapon' ? { natural: undefined, martialArts: undefined } : {}), ...(v === 'spell' ? { ability: undefined } : {}) })} />
      <Segments label="Roll" value={roll} options={[['attack', 'Attack roll'], ['save', 'Saving throw'], ['none', 'Hits automatically']]} onChange={setRoll} />
    </div>
    <div className="brew-row">
      <Field label="Name in the attack list"><input value={a.name} placeholder={name || "The action's name"} onChange={(e) => put({ name: e.target.value })} /></Field>
      {kind !== 'spell' && roll === 'attack' && abilitySelect('With')}
      {roll === 'attack' && kind !== 'spell' && <label className="brew-check"><input type="checkbox" checked={a.proficient !== false} onChange={(e) => put({ proficient: e.target.checked ? undefined : false })} /> Proficient</label>}
      {roll === 'attack' && <Field label="Extra to hit"><ValueBox value={String(a.toHit ?? '')} reg={reg} onChange={(v) => put({ toHit: v || undefined })} /></Field>}
    </div>
    {a.save && <div className="brew-row">
      <Field label="Saving throw"><select value={a.save.ability} onChange={(e) => put({ save: { ...a.save!, ability: e.target.value } })}>{ab.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <Field label={kind === 'spell' ? 'DC (blank: spell save DC)' : 'DC (blank: 8 + Proficiency + the ability below)'}><ValueBox value={String(a.save.dc ?? '')} reg={reg} onChange={(v) => put({ save: { ...a.save!, dc: v || undefined } })} /></Field>
      {kind !== 'spell' && !a.save.dc && abilitySelect('Ability for the DC', 'con')}
      <label className="brew-check"><input type="checkbox" checked={!!a.save.half} onChange={(e) => put({ save: { ...a.save!, half: e.target.checked || undefined } })} /> Half damage on a success</label>
    </div>}
    <div className="brew-row">
      <Field label="Damage"><ValueBox value={a.damage ?? ''} reg={reg} onChange={(v) => put({ damage: v || undefined })} /></Field>
      <Field label="Damage type">{typeSelect(a.damageType, (damageType) => put({ damageType }))}</Field>
    </div>
    {(a.more ?? []).map((m, i) => <div key={i} className="brew-row">
      <Segments label="Joined by" value={m.or ? 'or' : 'and'} options={[['and', 'And'], ['or', 'Or']]} onChange={(v) => setMore(i, { ...m, or: v === 'or' || undefined })} />
      <Field label="Damage"><ValueBox value={m.damage} reg={reg} onChange={(damage) => setMore(i, { ...m, damage })} /></Field>
      <Field label="Damage type">{typeSelect(m.damageType, (damageType) => setMore(i, { ...m, damageType }))}</Field>
      <button type="button" className="linkish danger" aria-label="Remove this damage" title="Remove" onClick={() => put({ more: (a.more ?? []).filter((_, j) => j !== i).length ? (a.more ?? []).filter((_, j) => j !== i) : undefined })}>✕</button>
    </div>)}
    <div className="brew-row">
      <button type="button" onClick={() => put({ more: [...(a.more ?? []), { damage: '1d6', damageType: 'fire' }] })}>+ More damage</button>
      {roll === 'attack' && <label className="brew-check"><input type="checkbox" checked={a.addAbilityToDamage ?? kind !== 'spell'} onChange={(e) => put({ addAbilityToDamage: e.target.checked === (kind !== 'spell') ? undefined : e.target.checked })} /> Adds the modifier to damage</label>}
    </div>
    <div className="brew-row">
      <Field label="Range"><input value={a.range ?? ''} placeholder="5 ft., 60 ft., Self" onChange={(e) => put({ range: e.target.value || undefined })} /></Field>
      {roll === 'attack' && <Field label="Long range"><input value={a.longRange ?? ''} placeholder="120 ft." onChange={(e) => put({ longRange: e.target.value || undefined })} /></Field>}
      <Field label="Area"><select value={a.area?.shape ?? ''} onChange={(e) => put({ area: e.target.value ? { shape: e.target.value, size: a.area?.size ?? 15 } : undefined })}><option value="">None</option>{AREAS.map((s) => <option key={s} value={s}>{up(s)}</option>)}</select></Field>
      {a.area && <Field label="Feet"><input type="number" min={5} step={5} value={a.area.size} onChange={(e) => put({ area: { ...a.area!, size: Math.max(0, +e.target.value || 0) } })} /></Field>}
    </div>
    {kind === 'weapon' && <div className="brew-row">
      <label className="brew-check"><input type="checkbox" checked={!!a.natural} onChange={(e) => put({ natural: e.target.checked || undefined })} /> A natural weapon (claws, bite…)</label>
      <label className="brew-check"><input type="checkbox" checked={!!a.martialArts} onChange={(e) => put({ martialArts: e.target.checked || undefined })} /> Uses Martial Arts</label>
      {a.kind !== 'spell' && <label className="brew-check"><input type="checkbox" checked={!!a.magical} onChange={(e) => put({ magical: e.target.checked || undefined })} /> Its damage is magical</label>}
    </div>}
    <div className="brew-group"><small className="muted">{a.save ? 'A failed save gives' : roll === 'none' ? 'It gives' : 'A hit gives'}</small>
      <Chips label="Conditions" value={a.conditions ?? []} options={conditions.map((c): [string, string] => [c.id.replace(/^condition:/, ''), c.name])} onChange={(v) => put({ conditions: v.length ? v : undefined })} /></div>
    {roll !== 'none' && <div className="brew-row">
      <Field label={a.save ? 'On a failure' : 'On a hit'} wide><input value={(a.save ? a.onFail : a.onHit) ?? ''} placeholder="pushed 10 feet away" onChange={(e) => put(a.save ? { onFail: e.target.value || undefined } : { onHit: e.target.value || undefined })} /></Field>
      <Field label={a.save ? 'On a success' : 'On a miss'} wide><input value={(a.save ? a.onSave : a.onMiss) ?? ''} placeholder={a.save ? 'not pushed' : 'half damage'} onChange={(e) => put(a.save ? { onSave: e.target.value || undefined } : { onMiss: e.target.value || undefined })} /></Field>
    </div>}
    {!a.save && <label className="brew-check"><input type="checkbox" checked={!!a.after} onChange={(e) => put({ after: e.target.checked ? { save: { ability: 'con' } } : undefined })} /> {roll === 'none' ? 'Then' : 'A hit then needs'} a saving throw</label>}
    {a.after && <div className="brew-group">
      <div className="brew-row">
        <Field label="Saving throw"><select value={a.after.save.ability} onChange={(e) => putAfter({ save: { ...a.after!.save, ability: e.target.value } })}>{ab.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label={kind === 'spell' ? 'DC (blank: spell save DC)' : 'DC (blank: 8 + Proficiency + its ability)'}><ValueBox value={String(a.after.save.dc ?? '')} reg={reg} onChange={(v) => putAfter({ save: { ...a.after!.save, dc: v || undefined } })} /></Field>
        <Field label="A failure puts on"><select value={a.after.applies ?? ''} onChange={(e) => putAfter({ applies: e.target.value || undefined })}><option value="">No effect</option>{effects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      </div>
      <small className="muted">A failure gives</small>
      <Chips label="Conditions after a failed save" value={a.after.conditions ?? []} options={conditions.map((c): [string, string] => [c.id.replace(/^condition:/, ''), c.name])} onChange={(v) => putAfter({ conditions: v.length ? v : undefined })} />
      <Field label="On a failure" wide><input value={a.after.onFail ?? ''} placeholder="pushed 10 feet away" onChange={(e) => putAfter({ onFail: e.target.value || undefined })} /></Field>
    </div>}
    <Field label="Notes" wide><input value={a.notes ?? ''} onChange={(e) => put({ notes: e.target.value || undefined })} /></Field>
  </div>
}
