// An attack, or damage with a save, as the editor shows it.
import { DAMAGE_TYPES } from '../../engine/dice'
import type { AttackDef, Registry } from '../../engine/types'
import { Field, Segments } from './parts'

const up = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

const SAVE_NOTE = /^DC \{(.+?)\} (\w+) saving throw(?:, (.*))?$/
export function AttackFields({ a, set, reg }: { a: AttackDef; set: (a: AttackDef) => void; reg: Registry }) {
  const ab = reg.rules.abilities, save = a.damageOnly ? a.notes?.match(SAVE_NOTE) : null
  const saveAb = save ? ab.find((x) => x.name === save[2])?.id ?? 'dex' : 'dex', dcBy = save?.[1].match(/^8 \+ prof \+ (\w+)$/)?.[1] ?? 'con'
  const setSave = (s: string, by: string, after = save?.[3] ?? '') => set({ ...a, damageOnly: true, notes: `DC {8 + prof + ${by}} ${ab.find((x) => x.id === s)?.name ?? s} saving throw${after ? `, ${after}` : ''}` })
  return <div className="brew-attack">
    <Segments label="Kind" value={a.damageOnly ? 'save' : 'attack'} options={[['attack', 'Attack roll'], ['save', 'Saving throw']]} onChange={(v) => (v === 'save' ? setSave('dex', 'con', 'half damage on a success') : set({ ...a, damageOnly: undefined, notes: undefined }))} />
    <div className="brew-row">
      <Field label="Shown as"><input value={a.name} onChange={(e) => set({ ...a, name: e.target.value })} /></Field>
      {!a.damageOnly && <Field label="With"><select value={a.ability ?? 'str'} onChange={(e) => set({ ...a, ability: e.target.value })}>{ab.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
      <Field label="Damage"><input value={a.damage ?? ''} placeholder="1d6, {prof}d10" onChange={(e) => set({ ...a, damage: e.target.value || undefined })} /></Field>
      <Field label="Type"><select value={a.damageType ?? ''} onChange={(e) => set({ ...a, damageType: e.target.value || undefined })}><option value="">—</option>{DAMAGE_TYPES.map((t) => <option key={t} value={t}>{up(t)}</option>)}</select></Field>
      <Field label="Range"><input value={a.range ?? ''} placeholder="5 ft., 30 ft. cone" onChange={(e) => set({ ...a, range: e.target.value || undefined })} /></Field>
    </div>
    {a.damageOnly ? <div className="brew-row">
      <Field label="Save"><select value={saveAb} onChange={(e) => setSave(e.target.value, dcBy)}>{ab.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <Field label="DC 8 + Proficiency +"><select value={dcBy} onChange={(e) => setSave(saveAb, e.target.value)}>{ab.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <Field label="Then" wide><input value={save ? save[3] ?? '' : a.notes ?? ''} placeholder="half damage on a success" onChange={(e) => (save ? setSave(saveAb, dcBy, e.target.value) : set({ ...a, notes: e.target.value || undefined }))} /></Field>
    </div> : <div className="brew-row">
      <label className="brew-check"><input type="checkbox" checked={a.proficient !== false} onChange={(e) => set({ ...a, proficient: e.target.checked ? undefined : false })} /> Proficient</label>
      <label className="brew-check"><input type="checkbox" checked={!!a.natural} onChange={(e) => set({ ...a, natural: e.target.checked || undefined })} /> A natural weapon (claws, bite…)</label>
      <label className="brew-check"><input type="checkbox" checked={a.addAbilityToDamage !== false} onChange={(e) => set({ ...a, addAbilityToDamage: e.target.checked ? undefined : false })} /> Adds the modifier to damage</label>
      <Field label="Extra to hit"><input value={a.toHit ?? ''} placeholder="0" onChange={(e) => set({ ...a, toHit: e.target.value || undefined })} /></Field>
      <Field label="Notes" wide><input value={a.notes ?? ''} onChange={(e) => set({ ...a, notes: e.target.value || undefined })} /></Field>
    </div>}
  </div>
}
