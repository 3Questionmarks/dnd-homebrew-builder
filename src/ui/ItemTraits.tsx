import { useState } from 'react'
import { DAMAGE_TYPES } from '../engine/compute'
import { roll } from '../engine/dice'
import { full, kindOfTrait, missing, OWN, PROPERTY_KINDS, propertyOf, rollTrait, RUNES } from '../engine/traits'
import type { ItemDef, ItemProperty, ItemTrait, PropertyKind, Registry } from '../engine/types'

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const TYPES = ['Aberration', 'Beast', 'Celestial', 'Construct', 'Dragon', 'Elemental', 'Fey', 'Fiend', 'Giant', 'Monstrosity', 'Ooze', 'Plant', 'Undead']
const d100 = () => roll('1d100', '').total

function Pick({ reg, p, value, set }: { reg: Registry; p: ItemProperty; value?: string; set: (v?: string) => void }) {
  if (p.pick === 'spell') return <input aria-label="Which spell" placeholder="Which spell" maxLength={60} value={value ?? ''} onChange={(e) => set(e.target.value || undefined)} />
  const list: [string, string][] = p.pick === 'skill' ? reg.rules.skills.map((s) => [s.id, s.name]) : p.pick === 'ability' ? reg.rules.abilities.map((a) => [a.id, a.name]) : (p.pick === 'damage' ? DAMAGE_TYPES : TYPES).map((t) => [t, cap(t)])
  return <select aria-label="Which one" value={value ?? ''} onChange={(e) => set(e.target.value || undefined)}><option value="">Choose…</option>{list.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
}

/** An item's beneficial and detrimental properties: rolled, chosen or written. `any`: it can have some though it says nothing of them. */
export function ItemTraits({ reg, it, traits = [], set, any }: { reg: Registry; it: ItemDef; traits?: ItemTrait[]; set: (t: ItemTrait[] | undefined) => void; any?: boolean }) {
  const [open, setOpen] = useState(false), has = !!it.randomProperties || traits.length > 0
  if (any && !has && !open) return <button type="button" className="small" onClick={() => setOpen(true)}>+ Add a beneficial or detrimental property</button>
  if (!any && !has) return null
  const put = (l: ItemTrait[]) => set(l.length ? l : undefined), change = (i: number, to: Partial<ItemTrait>) => put(traits.map((t, j) => (j === i ? { ...t, ...to } : t)))
  const rolled = (kinds: PropertyKind[]) => kinds.reduce((l, k) => { const t = rollTrait(reg, l, k, d100); return t ? [...l, t] : l }, traits)
  const dice = it.randomProperties?.rune, runes = dice !== undefined, KINDS = runes ? [...RUNES, ...PROPERTY_KINDS.filter(([k]) => it.randomProperties?.[k] || traits.some((t) => kindOfTrait(reg, t) === k))] : PROPERTY_KINDS
  const lacks = KINDS.flatMap(([k]) => Array.from({ length: missing(reg, it, traits, k) }, () => k))
  return (
    <section className="item-traits">
      <div className="row wrap"><b>{runes ? 'Runes beyond the first' : 'Beneficial and detrimental properties'}</b><span className="spacer" />{typeof dice === 'string' && !traits.length && <button type="button" onClick={() => put(rolled(Array.from({ length: roll(dice, '').total }, () => 'rune' as const)))}>Roll {dice} runes</button>}{lacks.length > 1 && <button type="button" onClick={() => put(rolled(lacks))}>Roll all {lacks.length}</button>}</div>
      {KINDS.map(([kind, name]) => {
        const own = traits.flatMap((t, i) => (kindOfTrait(reg, t) === kind ? [{ t, i, p: propertyOf(reg, t.id) }] : [])), of = it.randomProperties?.[kind]
        if (!own.length && !of && !any && it.randomProperties) return null
        return <div key={kind} className="item-trait-kind">
          <div className="row wrap"><span className="lbl">{kind === 'rune' ? own.length || 'None yet' : name}{typeof of === 'number' ? ` (${own.length} of ${of})` : ''}</span><span className="spacer" />
            <button type="button" className="small" onClick={() => put(rolled([kind]))}>Roll</button>
            <select aria-label={kind === 'rune' ? 'Choose a rune' : `Choose a ${name.toLowerCase()} property`} value="" onChange={(e) => put([...traits, e.target.value === OWN ? { id: OWN, kind, text: '' } : { id: e.target.value }])}>
              <option value="">Choose…</option>{(reg.rules.itemProperties ?? []).filter((p) => p.kind === kind && !full(p, traits)).map((p) => <option key={p.id} value={p.id}>{p.text.length > 110 ? `${p.text.slice(0, 107)}…` : p.text}</option>)}<option value={OWN}>Write your own</option></select></div>
          {own.map(({ t, i, p }) => <div key={i} className="item-trait">
            <div>{p ? p.text : t.id === OWN ? <textarea aria-label="What it does" rows={2} maxLength={1000} value={t.text ?? ''} onChange={(e) => change(i, { text: e.target.value })} /> : <span className="muted">This property isn't in your content any more.</span>}
              {p?.pick && <div><Pick reg={reg} p={p} value={t.pick} set={(pick) => change(i, { pick })} /></div>}
              {p?.quest && <div><button type="button" className={t.done ? 'on' : ''} aria-pressed={!!t.done} onClick={() => change(i, { done: t.done ? undefined : true })}>Quest completed</button></div>}</div>
            <button type="button" className="link danger" aria-label="Remove this property" onClick={() => put(traits.filter((_, j) => j !== i))}>✕</button>
          </div>)}
        </div>
      })}
    </section>
  )
}
