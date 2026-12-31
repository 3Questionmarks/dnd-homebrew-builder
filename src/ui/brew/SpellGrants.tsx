// The spells something gives: some given outright, or a pick from spells that fit filters; and how they're cast.
import { useState } from 'react'
import { newGroup, type Mod } from '../../engine/brew/mods'
import { DAMAGE_TYPES } from '../../engine/dice'
import { facetsOf, passes, SPELL_TAGS, type SpellFilter } from '../../engine/spellFilter'
import type { Registry } from '../../engine/types'
import { AddMenu } from './AddMenu'
import { Picks } from './Mods'
import { Chips, Field, Segments } from './parts'
import { SPELL_TYPES, spellMenu } from './spellMenu'
import { ValueBox } from './Values'

type Opt = [string, string]
const up = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
const FREE: Opt[] = [['long', 'Long Rest'], ['short', 'Short or Long Rest'], ['dawn', 'Dawn'], ['never', 'Never']]
const TIMES: Opt[] = [['', 'Its own'], ['1 action', 'An Action'], ['1 bonus action', 'A Bonus Action'], ['1 reaction', 'A Reaction'], ['1 minute', '1 minute']]

const given = (): Mod => ({ type: 'spell', sub: '', value: '', ids: [], obj: {}, g: newGroup() })
const picked = (): Mod => ({ type: 'chooseSpell', sub: '', value: '', obj: {}, levels: [], schools: [], from: [], count: 1, g: newGroup() })

/** Every spells entry among a feature's modifiers, each with its own card */
export function SpellGrants({ mods, onChange, reg }: { mods: Mod[]; onChange: (m: Mod[]) => void; reg: Registry }) {
  const set = (i: number, m: Mod) => onChange(mods.map((x, j) => (j === i ? m : x)))
  return <div className="brew-spells">
    {mods.map((m, i) => SPELL_TYPES.includes(m.type) && <SpellCard key={i} m={m} reg={reg} set={(x) => set(i, x)} remove={() => onChange(mods.filter((_, j) => j !== i))} />)}
    <div className="brew-row">
      <button type="button" onClick={() => onChange([...mods, given()])}>+ Give spells</button>
      <button type="button" onClick={() => onChange([...mods, picked()])}>+ A choice of spells</button>
    </div>
  </div>
}

function SpellCard({ m, set, remove, reg }: { m: Mod; set: (m: Mod) => void; remove: () => void; reg: Registry }) {
  const pick = m.type === 'chooseSpell', ids = m.ids ?? (m.sub ? [m.sub] : [])
  const swap = (to: 'given' | 'pick') => to === (pick ? 'pick' : 'given') ? undefined : set(to === 'pick' ? { ...picked(), ids: ids.length ? ids : undefined, obj: m.obj, g: m.g } : { ...given(), ids, sub: ids[0] ?? '', obj: m.obj, g: m.g })
  return <div className="brew-choice brew-spell">
    <div className="brew-row">
      <Segments label="The spells are" value={pick ? 'pick' : 'given'} options={[['given', 'Given'], ['pick', 'The player picks']]} onChange={swap} />
      <span className="spacer" /><button type="button" className="linkish danger" aria-label="Remove" onClick={remove}>✕</button>
    </div>
    <div className="brew-row"><small className="muted">{pick ? `Out of these${ids.length ? '' : ' (none: any that fit)'}:` : 'Spells:'}</small>
      <Chips label="Spells" value={ids} options={ids.map((id): Opt => [id, reg.spells[id]?.name ?? id])} onChange={(v) => set({ ...m, ids: v.length || !pick ? v : undefined, sub: v[0] ?? '' })} />
      <AddMenu label="+ Add a spell" title="Add a spell" items={spellMenu(reg, ids)} onPick={(id) => set({ ...m, ids: [...ids, id], sub: ids[0] ?? id })} /></div>
    {pick && <Filters m={m} set={set} reg={reg} />}
    <h5 className="brew-sub">How they're cast</h5>
    <CastFields o={m.obj ?? {}} set={(obj) => set({ ...m, obj })} reg={reg} given={!pick} />
  </div>
}

function Filters({ m, set, reg }: { m: Mod; set: (m: Mod) => void; reg: Registry }) {
  const spells = Object.values(reg.spells), f = m.facets ?? {}, ids = m.ids ?? []
  const [more, setMore] = useState(() => Object.values(f).some((v) => v?.length))
  const chips = (k: string, label: string, options: Opt[]) => <div className="brew-group"><small className="muted">{label}{f[k]?.length ? '' : ' (any)'}</small>
    <Chips label={label} value={f[k] ?? []} options={options} onChange={(v) => set({ ...m, facets: { ...f, [k]: v } })} /></div>
  const schools = [...new Set(spells.map((x) => x.school ?? '').filter(Boolean))].sort().map((x): Opt => [x, up(x)])
  const lists = [...new Set(spells.flatMap((x) => x.classes ?? []))].sort().map((x): Opt => [x, reg.classes[x]?.name ?? up(x)])
  const facets: SpellFilter = Object.fromEntries(Object.entries(f).filter(([, v]) => v?.length))
  const fits = spells.filter((x) => (!ids.length || ids.includes(x.id)) && (!m.levels?.length || m.levels.includes(x.level)) && (!m.schools?.length || m.schools.includes(x.school ?? ''))
    && (!m.from?.length || m.from.some((c) => x.classes?.includes(c))) && passes({ def: x }, facets))
  const conds = [...new Set(spells.flatMap((x) => facetsOf({ def: x }).condition))].sort().map((x): Opt => [x, up(x)])
  return <>
    <div className="brew-group"><small className="muted">Levels{m.levels?.length ? '' : ' (any)'}</small>
      <Chips label="Levels" value={(m.levels ?? []).map(String)} options={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l): Opt => [String(l), l ? String(l) : 'Cantrips'])} onChange={(v) => set({ ...m, levels: v.map(Number).sort((a, b) => a - b) })} /></div>
    <Field label="No higher than level (a formula, blank: any)"><ValueBox value={m.maxLevel ?? ''} reg={reg} onChange={(v) => set({ ...m, maxLevel: v || undefined })} /></Field>
    <div className="brew-group"><small className="muted">From the spell lists of{m.from?.length ? '' : ' (any)'}</small>
      <Chips label="Spell lists" value={m.from ?? []} options={lists} onChange={(v) => set({ ...m, from: v })} /></div>
    <div className="brew-group"><small className="muted">Schools{m.schools?.length ? '' : ' (any)'}</small>
      <Chips label="Schools" value={m.schools ?? []} options={schools} onChange={(v) => set({ ...m, schools: v })} /></div>
    <details className="brew-more" open={more} onToggle={(e) => setMore(e.currentTarget.open)}><summary>More filters{Object.keys(facets).length ? ` (${Object.keys(facets).length})` : ''}</summary>
    {chips('tag', 'Tags', SPELL_TAGS.map((t): Opt => [t, up(t)]))}
    {chips('type', 'Damage types', DAMAGE_TYPES.map((t): Opt => [t, up(t)]))}
    {chips('attack', 'Attack', [['melee', 'Melee spell attack'], ['ranged', 'Ranged spell attack']])}
    {chips('save', 'Saving throw', reg.rules.abilities.map((a): Opt => [a.id, a.name]))}
    {chips('time', 'Casting time', [['action', 'Action'], ['bonus', 'Bonus Action'], ['reaction', 'Reaction'], ['minute', 'Minutes'], ['hour', 'Hours']])}
    {chips('keep', 'Only', [['ritual', 'Ritual'], ['concentration', 'Concentration']])}
    {chips('condition', 'Gives the condition', conds)}
    </details>
    <small className="muted">{fits.length} spell{fits.length === 1 ? '' : 's'} fit{fits.length === 1 ? 's' : ''}{fits.length === 1 ? ': it is given, as there is no choice' : ''}</small>
    <Picks count={m.count ?? 1} unlock={m.unlock} unlockBy={m.unlockBy} any set={(v) => set({ ...m, ...v })} />
    <Field label="A pick can be swapped"><select value={m.swap ?? ''} onChange={(e) => set({ ...m, swap: (e.target.value || undefined) as Mod['swap'] })}>
      <option value="">Any time</option><option value="long">After each Long Rest</option><option value="level">When gaining a level</option></select></Field>
    <Field label="Called"><input value={m.cname ?? ''} placeholder="Spell" onChange={(e) => set({ ...m, cname: e.target.value || undefined })} /></Field>
  </>
}

/** how the spells it gives are cast */
function CastFields({ o, set, reg, given }: { o: Record<string, unknown>; set: (o: Record<string, unknown>) => void; reg: Registry; given: boolean }) {
  const put = (k: string, v: unknown) => set({ ...o, [k]: v === '' || v === false || v === undefined ? undefined : v })
  const free = o.free as { by: string; n?: number | string; per: string } | undefined
  const many = !free ? '' : free.by === 'number' ? String(free.n ?? 1) : free.by === 'prof' ? 'prof' : `max(1, ${free.by})`
  const range = o.range as { set?: number; times?: number; add?: number } | undefined, how = range?.set !== undefined ? 'set' : range?.times !== undefined ? 'times' : range?.add !== undefined ? 'add' : ''
  const amount = range ? range.set ?? range.times ?? range.add ?? '' : ''
  return <div className="brew-obj brew-cast">
    <Field label="Cast with"><select value={String(o.ability ?? '')} onChange={(e) => put('ability', e.target.value)}><option value="">Their class's spellcasting ability, else they choose</option><option value="choose">They choose: Int, Wis or Cha</option>{reg.rules.abilities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
    <Field label="Counts as a spell of"><select value={String(o.cls ?? '')} onChange={(e) => put('cls', e.target.value)}><option value="">No class</option><option value="choose">One of their classes, they choose</option>{Object.values(reg.classes).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
    <Field label="Free casts (a formula, blank: none)"><ValueBox value={many} reg={reg} onChange={(v) => put('free', v.trim() ? { by: 'number', n: /^\d+$/.test(v.trim()) ? +v : v, per: free?.per ?? 'long' } : undefined)} /></Field>
    {free && <Field label="Back on"><select value={free.per} onChange={(e) => put('free', { ...free, per: e.target.value })}>{FREE.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>}
    {free && <Field label="Free casts are at level"><select value={String(o.castAt ?? '')} onChange={(e) => put('castAt', e.target.value ? +e.target.value : undefined)}><option value="">Its own</option>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => <option key={l} value={l}>{l}</option>)}</select></Field>}
    <Field label="Casting time"><select value={String(o.time ?? '')} onChange={(e) => put('time', e.target.value)}>{TIMES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>
    <Field label="Range"><select value={how} onChange={(e) => put('range', e.target.value ? { [e.target.value]: e.target.value === 'times' ? 2 : e.target.value === 'set' ? 60 : 30 } : undefined)}>
      <option value="">Its own</option><option value="set">Set to, in feet</option><option value="times">Multiplied by</option><option value="add">More feet</option></select></Field>
    {how && <Field label={how === 'times' ? 'Times' : 'Feet'}><input type="number" value={amount} onChange={(e) => put('range', { [how]: e.target.value === '' ? 0 : +e.target.value })} /></Field>}
    <Field label="Components"><select value={o.components === undefined ? 'own' : String(o.components)} onChange={(e) => set({ ...o, components: e.target.value === 'own' ? undefined : e.target.value })}>
      <option value="own">Its own</option><option value="VS">No Material</option><option value="V">Verbal only</option><option value="none">None</option></select></Field>
    <Field label="Concentration"><select value={o.concentration === undefined ? '' : o.concentration ? 'yes' : 'no'} onChange={(e) => set({ ...o, concentration: e.target.value ? e.target.value === 'yes' : undefined })}>
      <option value="">As the spell says</option><option value="no">Never needed</option><option value="yes">Always needed</option></select></Field>
    {given && <Field label="Given from level"><input type="number" min={1} max={20} placeholder="1" value={String(o.atLevel ?? '')} onChange={(e) => put('atLevel', +e.target.value > 1 ? Math.min(20, +e.target.value) : undefined)} /></Field>}
    <label className="brew-check"><input type="checkbox" checked={!o.noSlot} onChange={(e) => put('noSlot', !e.target.checked)} /> Can be cast with spell slots</label>
  </div>
}
