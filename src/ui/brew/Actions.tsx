// What using a feature does, and a feat's other features as actions. engine/brew/actions.ts makes them into the content's keys.
import { useMemo } from 'react'
import { SpellGrants } from './SpellGrants'
import { AddMenu } from './AddMenu'
import { REACTION_ONS } from '../../engine/triggers'
import { emptyAction, type ActionForm, type ActionKind, type ActionParts } from '../../engine/brew/actions'
import type { Lasting, Registry, TargetUse } from '../../engine/types'
import { AttackFields } from './Attack'
import { ModTable, Options } from './Mods'
import { Chips, Field, Segments, TextBox } from './parts'
import { ValueBox } from './Values'
import { DAMAGE_TYPES } from '../../engine/dice'

/** What using it takes: 'other' is used without one (Reckless Attack, Cunning Strike), '' is never used, only had */
export const KINDS: [ActionKind | '' | 'with', string][] = [['action', 'An Action'], ['bonus', 'A Bonus Action'], ['reaction', 'A Reaction'], ['other', 'No action (special)'], ['with', 'Adds to another action'], ['', 'Nothing: always on']]
type Part = 'attack' | 'roll' | 'temp' | 'applies' | 'target' | 'takes'
const PARTS: [Part, string][] = [['attack', 'An attack or saving throw'], ['roll', 'A roll, or healing'], ['temp', 'Temporary Hit Points'], ['applies', 'An effect on you'], ['target', 'Something for others'], ['takes', 'Actions it lets you take']]

/** Used as, its uses, and each thing using it does, as a card of its own. */
export function UseFields({ p, set, reg, name }: { p: ActionParts; set: (p: ActionParts) => void; reg: Registry; name: string }) {
  const effects = (reg.rules.effects ?? []).filter((e) => !e.auto).sort((a, b) => a.name.localeCompare(b.name))
  const actions = Object.values(reg.glossary).filter((g) => g.category === 'action').sort((a, b) => a.name.localeCompare(b.name))
  const uses = p.uses ? 'own' : p.spends !== undefined ? 'other' : 'none'
  const has: Record<Part, boolean> = { roll: p.roll !== undefined, temp: p.tempHp !== undefined, applies: p.applies !== undefined || !!p.own, takes: p.takes.length > 0, attack: !!p.attack, target: p.target.length > 0 }
  const toggle = (k: Part, on: boolean) => {
    if (k === 'roll') set({ ...p, roll: on ? '1d10' : undefined, heal: on ? p.heal : undefined, label: on ? p.label : undefined })
    if (k === 'temp') set({ ...p, tempHp: on ? 'prof' : undefined })
    if (k === 'applies') set({ ...p, applies: undefined, own: on ? { duration: 10, gives: { mods: [], groups: [] }, kept: {} } : undefined })
    if (k === 'takes') set({ ...p, takes: on ? [actions[0]?.name ?? 'Dash'] : [] })
    if (k === 'attack') set({ ...p, attack: on ? { def: { name: '', damage: '1d6', damageType: 'bludgeoning' } } : undefined })
    if (k === 'target') set({ ...p, target: on ? [{ effect: '' }] : [] })
  }
  const usedAs = p.with !== undefined ? 'with' : p.action ?? (p.rider ? 'other' : '')
  const setUsedAs = (v: string) => set({ ...p, action: (v && v !== 'with' ? v : undefined) as ActionKind | undefined, rider: v && v !== 'with' ? p.rider : undefined, with: v === 'with' ? p.with ?? '' : undefined, ...(v === 'reaction' ? {} : { trigger: undefined, less: undefined }) })
  const spendable = useMemo(() => usesIn(reg), [reg]), addable = useMemo(() => actionsIn(reg), [reg])
  const card = (k: Part, title: string, body: React.ReactNode) => has[k] && <article className="brew-part" key={k}>
    <header className="brew-row"><h5>{title}</h5><span className="spacer" /><button type="button" className="linkish danger" aria-label={`Remove ${title}`} title="Remove" onClick={() => toggle(k, false)}>✕</button></header>{body}</article>
  const adding = PARTS.filter(([k]) => !has[k])
  return <div className="brew-act">
    <Field label="Using it takes" wide><Segments label="Using it takes" value={usedAs} options={KINDS} onChange={setUsedAs} /></Field>
    {usedAs === 'reaction' && <TriggerFields p={p} set={set} reg={reg} />}
    {usedAs === 'with' && <Field label="Adds to"><select value={p.with ?? ''} onChange={(e) => set({ ...p, with: e.target.value })}>
      {!addable.some(([n]) => n === p.with) && <option value={p.with ?? ''}>{p.with || 'Choose…'}</option>}
      {[...new Set(addable.map(([, g]) => g))].map((g) => <optgroup key={g} label={g}>{addable.filter(([, x]) => x === g).map(([n]) => <option key={n} value={n}>{n}</option>)}</optgroup>)}</select></Field>}
    {usedAs && usedAs !== 'with' && <label className="brew-check"><input type="checkbox" checked={!!p.rider} onChange={(e) => set({ ...p, rider: e.target.checked ? { when: 'hit', add: '1d6', to: 'damage' } : undefined, ...(e.target.checked && !p.action ? { action: 'other' as ActionKind } : {}) })} /> Used from the attack menu, while making an attack</label>}
    {p.rider && <RiderFields r={p.rider} set={(rider) => set({ ...p, rider })} reg={reg} />}
    <div className="brew-row">
      <Field label="Uses"><Segments label="Uses" value={uses} options={[['none', 'Unlimited'], ['own', 'Limited'], ['other', "Another feature's"]]}
        onChange={(v) => set({ ...p, uses: v === 'own' ? p.uses ?? { name: name || 'Uses', max: 'prof', reset: 'long rest' } : undefined, spends: v === 'other' ? p.spends ?? '' : undefined })} /></Field>
      {p.uses && <>
        <Field label="How many"><ValueBox value={p.uses.max} reg={reg} onChange={(v) => set({ ...p, uses: { ...p.uses!, max: v } })} /></Field>
        <Field label="Back on"><select value={p.uses.reset ?? ''} onChange={(e) => set({ ...p, uses: { ...p.uses!, reset: e.target.value || undefined } })}>
          {[['long rest', 'Long Rest'], ['short rest', 'Short or Long Rest'], ['dawn', 'Dawn'], ...(p.uses.reset && !['long rest', 'short rest', 'dawn'].includes(p.uses.reset) ? [[p.uses.reset, p.uses.reset]] : []), ['', 'Never']].map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>
        <Field label="Counted as"><input value={p.uses.name} placeholder={name} onChange={(e) => set({ ...p, uses: { ...p.uses!, name: e.target.value } })} /></Field></>}
      {uses === 'other' && <Field label="Spends one of"><select value={p.spends ?? ''} onChange={(e) => set({ ...p, spends: e.target.value })}>
        {!spendable.some(([n]) => n === p.spends) && <option value={p.spends ?? ''}>{p.spends || 'Choose…'}</option>}
        {[...new Set(spendable.map(([, g]) => g))].map((g) => <optgroup key={g} label={g}>{spendable.filter(([, x]) => x === g).map(([n]) => <option key={n} value={n}>{n}</option>)}</optgroup>)}</select></Field>}
    </div>

    {card('attack', 'Attack or saving throw', p.attack && <AttackFields a={p.attack.def} set={(def) => set({ ...p, attack: { ...p.attack, def } })} reg={reg} name={name} />)}
    {card('roll', 'Roll', <div className="brew-row">
      <Field label="Rolls"><ValueBox value={p.roll ?? ''} reg={reg} onChange={(v) => set({ ...p, roll: v })} /></Field>
      <label className="brew-check"><input type="checkbox" checked={!!p.heal} onChange={(e) => set({ ...p, heal: e.target.checked || undefined })} /> Heals you by it</label>
      <Field label="Button says"><input value={p.label ?? ''} placeholder={name} onChange={(e) => set({ ...p, label: e.target.value || undefined })} /></Field></div>)}
    {card('temp', 'Temporary Hit Points', <Field label="How many"><ValueBox value={p.tempHp ?? ''} reg={reg} onChange={(v) => set({ ...p, tempHp: v })} /></Field>)}
    {card('applies', 'An effect on you', <>
      <Segments label="The effect" value={p.own ? 'own' : 'list'} options={[['own', 'Its own'], ['list', 'One from the effects list']]}
        onChange={(v) => set({ ...p, own: v === 'own' ? { duration: 10, gives: { mods: [], groups: [] }, kept: {} } : undefined, applies: v === 'list' ? effects[0]?.id ?? '' : undefined })} />
      {!p.own ? <Field label="Switches on"><select value={p.applies ?? ''} onChange={(e) => set({ ...p, applies: e.target.value })}>
        {!effects.some((e) => e.id === p.applies) && <option value={p.applies}>{p.applies || 'Choose…'}</option>}
        {effects.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
      : <OwnEffect o={p.own} set={(own) => set({ ...p, own })} reg={reg} name={name} />}</>)}
    {card('target', 'Something for others', <div className="brew-targets">
      {p.target.map((t, i) => <TargetFields key={i} t={t} reg={reg} effects={effects.map((e) => [e.id, e.name])}
        set={(x) => set({ ...p, target: p.target.map((y, j) => (j === i ? x : y)) })} remove={() => set({ ...p, target: p.target.filter((_, j) => j !== i) })} />)}
      <button type="button" className="linkish" onClick={() => set({ ...p, target: [...p.target, { effect: '' }] })}>+ Another way to use it on others</button></div>)}
    {card('takes', 'Actions it lets you take', <Chips label="Actions" value={p.takes} options={[...new Set([...actions.map((a) => a.name), ...p.takes])].map((n) => [n, n])} onChange={(takes) => set({ ...p, takes })} />)}
    {adding.length > 0 && <AddMenu label="+ Effects" title="Effects" items={adding.map(([id, n]) => ({ id, name: n, group: '' }))} onPick={(k) => toggle(k as Part, true)} />}
  </div>
}

/** units with a number in front, and in rounds where they are rounds */
const COUNTED: [string, string, number?][] = [['round', 'Rounds', 1], ['minute', 'Minutes', 10], ['hour', 'Hours', 600], ['day', 'Days'], ['month', 'Months'], ['year', 'Years']]
const ENDLESS: [string, string][] = [['turn', 'Until your next turn'], ['rest', 'Until a Long Rest'], ['dispelled', 'Until dispelled or triggered'], ['permanent', 'Permanent']]
/** an effect of its own: how long it lasts */
type Lasts = { duration?: number; untilTurn?: boolean; rest?: 'ends' | 'outlasts'; lasts?: Lasting }
const unitOf = (t: Lasts): [string, number] => {
  if (t.untilTurn) return ['turn', 1]
  if (t.lasts) return [t.lasts.per, 'n' in t.lasts ? t.lasts.n : 1]
  if (t.duration) { const size = t.duration % 600 === 0 ? 600 : t.duration % 10 === 0 ? 10 : 1; return [COUNTED.find(([, , r]) => r === size)![0], t.duration / size] }
  return [t.rest === 'ends' ? 'rest' : 'dispelled', 1]
}
/** How long an effect lasts: a number of rounds, minutes, hours, days, months or years, or until something ends it */
export function LastsField({ t, set }: { t: Lasts; set: (t: Lasts) => void }) {
  const [unit, n] = unitOf(t), counted = COUNTED.some(([u]) => u === unit)
  const put = (u: string, k: number) => {
    const c = COUNTED.find(([x]) => x === u)
    set(c ? (c[2] ? { duration: k * c[2] } : { lasts: { n: k, per: u as 'day' } }) : u === 'turn' ? { untilTurn: true } : u === 'rest' ? { rest: 'ends' } : { lasts: { per: u as 'dispelled' } })
  }
  return <Field label="Lasts"><div className="brew-row">
    {counted && <input type="number" aria-label="How many" min={1} value={n} style={{ width: '5rem' }} onChange={(e) => put(unit, Math.max(1, Math.floor(+e.target.value || 1)))} />}
    <select aria-label="Lasts" value={unit} onChange={(e) => put(e.target.value, counted ? n : 1)}>
      {COUNTED.map(([v, w]) => <option key={v} value={v}>{w}</option>)}
      {ENDLESS.map(([v, w]) => <option key={v} value={v}>{w}</option>)}</select></div></Field>
}

function OwnEffect({ o, set, reg, name }: { o: NonNullable<ActionParts['own']>; set: (o: NonNullable<ActionParts['own']>) => void; reg: Registry; name: string }) {
  return <>
    <div className="brew-row">
      <Field label="Called"><input value={o.name ?? ''} placeholder={name} onChange={(e) => set({ ...o, name: e.target.value || undefined })} /></Field>
      <LastsField t={o} set={(t) => set({ ...o, duration: t.duration, untilTurn: t.untilTurn, rest: t.rest, lasts: t.lasts })} />
    </div>
    <small className="muted">While it's on</small>
    <ModTable mods={o.gives.mods} onChange={(mods) => set({ ...o, gives: { ...o.gives, mods } })} reg={reg} />
  </>
}

const WEAPONS: [string, string][] = [['melee', 'Melee'], ['ranged', 'Ranged'], ['ammunition', 'Ammunition'], ['finesse', 'Finesse'], ['heavy', 'Heavy'], ['light', 'Light'], ['loading', 'Loading'], ['reach', 'Reach'], ['thrown', 'Thrown'], ['two-handed', 'Two-Handed'], ['versatile', 'Versatile']]

/** When a Reaction is offered, and for damage you take, what it does to it */
function TriggerFields({ p, set, reg }: { p: ActionParts; set: (p: ActionParts) => void; reg: Registry }) {
  const t = p.trigger, put = (x: Partial<NonNullable<ActionParts['trigger']>>) => set({ ...p, trigger: { ...t!, ...x } })
  const less = !p.less ? '' : p.less.halve ? 'halve' : 'reduce'
  return <div className="brew-rider">
    <div className="brew-row">
      <Field label="Offered when"><select value={t?.on ?? ''} onChange={(e) => set({ ...p, trigger: e.target.value ? { on: e.target.value as NonNullable<ActionParts['trigger']>['on'] } : undefined, less: undefined })}>
        <option value="">The player decides</option>{REACTION_ONS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
      {(t?.on === 'damaged' || t?.on === 'dealt') && <Field label="Damage"><select value={t.magic ?? ''} onChange={(e) => put({ magic: (e.target.value || undefined) as 'magical' | 'nonmagical' | undefined })}>
        <option value="">Magical or not</option><option value="nonmagical">Non-magical only</option><option value="magical">Magical only</option></select></Field>}
      {t?.on === 'damaged' && <Field label="What it does to the damage"><select value={less} onChange={(e) => set({ ...p, less: e.target.value === 'halve' ? { halve: true } : e.target.value === 'reduce' ? { reduce: '1d10' } : undefined })}>
        <option value="">Nothing</option><option value="halve">Halves it</option><option value="reduce">Reduces it by…</option></select></Field>}
      {p.less && !p.less.halve && <Field label="By"><ValueBox value={p.less.reduce ?? ''} reg={reg} onChange={(v) => set({ ...p, less: { ...p.less, reduce: v } })} /></Field>}
      {t?.on === 'drop-to-0' && <Field label="Instead, drop to"><input type="number" min={1} value={t.setHp ?? ''} placeholder="—" onChange={(e) => put({ setHp: e.target.value ? Math.max(1, +e.target.value) : undefined })} /></Field>}
    </div>
    {(t?.on === 'damaged' || t?.on === 'dealt') && <div className="brew-group"><small className="muted">Only {t.types?.length ? '' : '(any type)'}</small>
      <Chips label="Damage types" value={t.types ?? []} options={DAMAGE_TYPES.map((x) => [x, x[0].toUpperCase() + x.slice(1)])} onChange={(v) => put({ types: v.length ? v : undefined })} /></div>}
  </div>
}

/** the features with an action of some kind, which another can add to */
function actionsIn(reg: Registry): [string, string][] {
  const out = new Map<string, string>()
  const walk = (x: unknown, group: string): void => {
    if (Array.isArray(x)) { for (const y of x) walk(y, group); return }
    if (!x || typeof x !== 'object') return
    const f = x as { name?: unknown; action?: unknown }
    if (typeof f.name === 'string' && typeof f.action === 'string' && !out.has(f.name)) out.set(f.name, group)
    for (const v of Object.values(x)) walk(v, group)
  }
  for (const [k, g] of [['classes', 'Classes'], ['subclasses', 'Subclasses'], ['species', 'Species'], ['backgrounds', 'Backgrounds'], ['feats', 'Feats'], ['options', 'Options']] as const)
    for (const d of Object.values(reg[k])) walk(d, g)
  return [...out].sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]))
}

/** the limited uses a feature can spend: spell slots, and every one the app's and the homebrew's features have */
function usesIn(reg: Registry): [string, string][] {
  const out = new Map<string, string>()
  for (let l = 1; l <= 9; l++) out.set(`Level ${l} Spell Slots`, 'Spell slots')
  const walk = (x: unknown, group: string): void => {
    if (Array.isArray(x)) { for (const y of x) walk(y, group); return }
    if (!x || typeof x !== 'object') return
    const r = (x as { resource?: { name?: unknown } }).resource
    if (r && typeof r === 'object' && typeof r.name === 'string' && !out.has(r.name)) out.set(r.name, group)
    for (const v of Object.values(x)) walk(v, group)
  }
  for (const [k, g] of [['classes', 'Classes'], ['subclasses', 'Subclasses'], ['species', 'Species'], ['backgrounds', 'Backgrounds'], ['feats', 'Feats'], ['options', 'Options'], ['items', 'Items']] as const)
    for (const d of Object.values(reg[k])) walk(d, g)
  const rank = (g: string) => (g === 'Spell slots' ? '' : g)
  return [...out].sort((a, b) => rank(a[1]).localeCompare(rank(b[1])) || a[0].localeCompare(b[0], undefined, { numeric: true }))
}
/** offered in the attack menu: when, and what it adds */
function RiderFields({ r, set, reg }: { r: NonNullable<ActionParts['rider']>; set: (r: NonNullable<ActionParts['rider']>) => void; reg: Registry }) {
  return <div className="brew-rider">
    <div className="brew-row">
      <Field label="Offered"><select value={r.when} onChange={(e) => set({ ...r, when: e.target.value as 'before' | 'hit' | 'miss', to: e.target.value === 'miss' ? 'attack' : r.to })}>
        <option value="before">Before the attack roll</option><option value="hit">After a hit</option><option value="miss">After a miss</option></select></Field>
      <Field label="Adds"><ValueBox value={r.add ?? ''} reg={reg} onChange={(v) => set({ ...r, add: v || undefined })} /></Field>
      {r.to !== 'attack' && <Field label="Damage type"><select value={r.type ?? ''} onChange={(e) => set({ ...r, type: e.target.value || undefined })}><option value="">The attack's</option>{DAMAGE_TYPES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</select></Field>}
      <Field label="To"><select value={r.to ?? 'damage'} onChange={(e) => set({ ...r, to: e.target.value as 'damage' | 'attack' })}><option value="damage">The damage</option><option value="attack">The attack roll</option></select></Field>
      <label className="brew-check"><input type="checkbox" checked={!!r.oncePerTurn} onChange={(e) => set({ ...r, oncePerTurn: e.target.checked || undefined })} /> Once per turn</label>
    </div>
    <div className="brew-group"><small className="muted">Only with{r.weapons?.length ? '' : ' (any attack)'}</small>
      <Chips label="Only with" value={r.weapons ?? []} options={WEAPONS} onChange={(v) => set({ ...r, weapons: v.length ? v : undefined })} /></div>
  </div>
}

function TargetFields({ t, set, remove, reg, effects }: { t: TargetUse; set: (t: TargetUse) => void; remove: () => void; reg: Registry; effects: [string, string][] }) {
  const conditions = Object.values(reg.glossary).filter((g) => g.category === 'condition').sort((a, b) => a.name.localeCompare(b.name))
  const what = t.condition !== undefined ? 'condition' : t.heal !== undefined ? 'heal' : t.temp !== undefined ? 'temp' : 'effect'
  const setWhat = (w: string) => { const { effect: _e, condition: _c, heal: _h, temp: _t, ...rest } = t; set({ ...rest, ...(w === 'condition' ? { condition: conditions[0]?.id ?? '' } : w === 'heal' ? { heal: '1d8' } : w === 'temp' ? { temp: 'prof' } : { effect: '' }) }) }
  return <article className="brew-target">
    <div className="brew-row"><Segments label="It" value={what} options={[['effect', 'Gives an effect'], ['condition', 'Gives a condition'], ['heal', 'Heals'], ['temp', 'Gives Temporary HP']]} onChange={setWhat} />
      <span className="spacer" /><button type="button" className="linkish danger" aria-label="Remove" title="Remove" onClick={remove}>✕</button></div>
    <div className="brew-row">
      {what === 'effect' && <Field label="Effect"><select value={t.effect ?? ''} onChange={(e) => set({ ...t, effect: e.target.value })}><option value="">Choose…</option>
        {!effects.some(([v]) => v === t.effect) && t.effect && <option value={t.effect}>{t.effect}</option>}{effects.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>}
      {what === 'condition' && <Field label="Condition"><select value={t.condition ?? ''} onChange={(e) => set({ ...t, condition: e.target.value })}>{conditions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
      {what === 'heal' && <Field label="Heals"><input value={String(t.heal ?? '')} placeholder="1d8 + {wis}" onChange={(e) => set({ ...t, heal: e.target.value })} /></Field>}
      {what === 'temp' && <Field label="Temporary HP"><input value={String(t.temp ?? '')} onChange={(e) => set({ ...t, temp: e.target.value })} /></Field>}
      <Field label="How many"><input value={String(t.targets ?? '')} placeholder="1" onChange={(e) => set({ ...t, targets: e.target.value || undefined })} /></Field>
      {(what === 'effect' || what === 'condition') && <Field label="For rounds"><input value={String(t.rounds ?? '')} placeholder="As it says" onChange={(e) => set({ ...t, rounds: e.target.value || undefined })} /></Field>}
      <Field label="Called"><input value={t.label ?? ''} placeholder="Only if there's more than one" onChange={(e) => set({ ...t, label: e.target.value || undefined })} /></Field>
    </div>
    <div className="brew-row">
      <label className="brew-check"><input type="checkbox" checked={!!t.self} onChange={(e) => set({ ...t, self: e.target.checked || undefined })} /> You can be one of them</label>
      {(what === 'effect' || what === 'condition') && <label className="brew-check"><input type="checkbox" checked={!!t.concentration} onChange={(e) => set({ ...t, concentration: e.target.checked || undefined })} /> Needs Concentration</label>}
    </div>
  </article>
}

/** A feat's other features, each an action or not. */
export function Actions({ list, onChange, reg, feat }: { list: ActionForm[]; onChange: (l: ActionForm[]) => void; reg: Registry; /** the feat's name, for an action with none */ feat?: string }) {
  const set = (i: number, a: ActionForm) => onChange(list.map((x, j) => (j === i ? a : x)))
  return <div className="brew-actions-list">
    {list.map((a, i) => <article key={i} className="brew-action">
      <header className="brew-row"><Field label="Name" wide><input value={a.name} placeholder="e.g. Breath of Fire" onChange={(e) => set(i, { ...a, name: e.target.value })} /></Field>
        <button type="button" className="linkish danger" aria-label="Remove" title="Remove" onClick={() => onChange(list.filter((_, j) => j !== i))}>✕</button></header>
      <UseFields p={a} set={(p) => set(i, { ...a, ...p })} reg={reg} name={a.name.trim() || feat?.trim() || ''} />
      <TextBox label="What it says" value={a.description} rows={3} onChange={(description) => set(i, { ...a, description })} />
      <details className="brew-more" open={!!a.short}><summary>Shorter text for the sheet</summary>
        <TextBox label="Short text" value={a.short} rows={2} onChange={(short) => set(i, { ...a, short })} /></details>
      {/* what an action gives all the time is the feat's own, or an effect it puts on you: kept only where it's used already */}
      {a.gives.mods.length + a.gives.groups.length > 0 && <details className="brew-more" open><summary>While you have it: modifiers, spells and choices</summary>
        <ModTable mods={a.gives.mods} onChange={(mods) => set(i, { ...a, gives: { ...a.gives, mods } })} reg={reg} />
        <SpellGrants mods={a.gives.mods} onChange={(mods) => set(i, { ...a, gives: { ...a.gives, mods } })} reg={reg} />
        <Options groups={a.gives.groups} onChange={(groups) => set(i, { ...a, gives: { ...a.gives, groups } })} reg={reg} />
      </details>}
    </article>)}
    <button type="button" onClick={() => onChange([...list, emptyAction()])}>+ Add an action</button>
  </div>
}
