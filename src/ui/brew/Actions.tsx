// What using a feature does, and a feat's other features as actions. engine/brew/actions.ts makes them into the content's keys.
import { SpellGrants } from './SpellGrants'
import { emptyAction, type ActionForm, type ActionKind, type ActionParts } from '../../engine/brew/actions'
import type { Registry, TargetUse } from '../../engine/types'
import { AttackFields } from './Attack'
import { ModTable, Options } from './Mods'
import { Chips, Field, Segments, TextBox } from './parts'
import { ValueBox } from './Values'
import { DAMAGE_TYPES } from '../../engine/dice'

export const KINDS: [ActionKind | '', string][] = [['action', 'Action'], ['bonus', 'Bonus Action'], ['reaction', 'Reaction'], ['other', 'Part of something else'], ['', 'Not an action']]

/** What using it does: its uses, and each thing it can do, shown when it's switched on. */
export function UseFields({ p, set, reg, name }: { p: ActionParts; set: (p: ActionParts) => void; reg: Registry; name: string }) {
  const effects = (reg.rules.effects ?? []).filter((e) => !e.auto).sort((a, b) => a.name.localeCompare(b.name))
  const actions = Object.values(reg.glossary).filter((g) => g.category === 'action').sort((a, b) => a.name.localeCompare(b.name))
  const uses = p.uses ? 'own' : p.spends ? 'other' : 'none'
  const has = { roll: p.roll !== undefined, temp: p.tempHp !== undefined, applies: p.applies !== undefined || !!p.own, takes: p.takes.length > 0, attack: !!p.attack, target: p.target.length > 0 }
  const toggle = (k: keyof typeof has) => {
    const on = !has[k]
    if (k === 'roll') set({ ...p, roll: on ? '1d10' : undefined, heal: on ? p.heal : undefined, label: on ? p.label : undefined })
    if (k === 'temp') set({ ...p, tempHp: on ? 'prof' : undefined })
    if (k === 'applies') set({ ...p, applies: undefined, own: on ? { duration: 10, gives: { mods: [], groups: [] }, kept: {} } : undefined })
    if (k === 'takes') set({ ...p, takes: on ? [actions[0]?.name ?? 'Dash'] : [] })
    if (k === 'attack') set({ ...p, attack: on ? { def: { name, ability: 'str', damage: '1d6', damageType: 'bludgeoning' } } : undefined })
    if (k === 'target') set({ ...p, target: on ? [{ effect: '' }] : [] })
  }
  return <div className="brew-act">
    <Field label="Uses" wide><Segments label="Uses" value={uses} options={[['none', 'Unlimited'], ['own', 'Its own'], ['other', "Another feature's"]]}
      onChange={(v) => set({ ...p, uses: v === 'own' ? p.uses ?? { name, max: 'prof', reset: 'long rest' } : undefined, spends: v === 'other' ? p.spends ?? '' : undefined })} /></Field>
    {p.uses && <div className="brew-row">
      <Field label="How many"><ValueBox value={p.uses.max} reg={reg} onChange={(v) => set({ ...p, uses: { ...p.uses!, max: v } })} /></Field>
      <Field label="Back on"><select value={p.uses.reset ?? ''} onChange={(e) => set({ ...p, uses: { ...p.uses!, reset: e.target.value || undefined } })}>
        {[['long rest', 'Long Rest'], ['short rest', 'Short or Long Rest'], ['dawn', 'Dawn'], ...(p.uses.reset && !['long rest', 'short rest', 'dawn'].includes(p.uses.reset) ? [[p.uses.reset, p.uses.reset]] : []), ['', 'Never']].map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>
      <Field label="Counted as"><input value={p.uses.name} placeholder={name} onChange={(e) => set({ ...p, uses: { ...p.uses!, name: e.target.value } })} /></Field></div>}
    {uses === 'other' && <Field label="Spends a use of"><input value={p.spends ?? ''} placeholder="e.g. Second Wind" onChange={(e) => set({ ...p, spends: e.target.value })} /></Field>}

    <div className="brew-does" role="group" aria-label="Using it">
      <small className="muted">Using it:</small>
      {([['roll', 'Rolls dice, or heals you'], ['temp', 'Gives you Temporary Hit Points'], ['applies', 'Switches on an effect for you'], ['takes', 'Lets you take actions'], ['attack', 'Is an attack, or damage with a save'], ['target', 'Does something to others']] as [keyof typeof has, string][])
        .map(([k, n]) => <button type="button" key={k} aria-pressed={has[k]} className={`chip ${has[k] ? 'on' : ''}`} onClick={() => toggle(k)}>{n}</button>)}
    </div>
    <Field label="Shows" wide><Segments label="Shows" value={p.rider ? 'attack' : 'actions'} options={[['actions', 'With its actions'], ['attack', 'In the attack menu']]}
      onChange={(v) => set({ ...p, rider: v === 'attack' ? { when: 'hit', add: '1d6', to: 'damage' } : undefined, ...(v === 'attack' ? { action: undefined } : {}) })} /></Field>
    {p.rider && <RiderFields r={p.rider} set={(rider) => set({ ...p, rider })} reg={reg} />}
    {has.roll && <div className="brew-row">
      <Field label="Rolls"><input value={p.roll ?? ''} placeholder="1d10 + {level}" onChange={(e) => set({ ...p, roll: e.target.value })} /></Field>
      <label className="brew-check"><input type="checkbox" checked={!!p.heal} onChange={(e) => set({ ...p, heal: e.target.checked || undefined })} /> Heals you by it</label>
      <Field label="Button says"><input value={p.label ?? ''} placeholder={name} onChange={(e) => set({ ...p, label: e.target.value || undefined })} /></Field></div>}
    {has.temp && <Field label="Temporary Hit Points"><input value={p.tempHp ?? ''} title="A number, or a formula: prof, level" onChange={(e) => set({ ...p, tempHp: e.target.value })} /></Field>}
    {has.applies && <div className="brew-own">
      <h5 className="brew-sub">The effect it switches on</h5>
      <Segments label="The effect" value={p.own ? 'own' : 'list'} options={[['own', 'Its own'], ['list', 'One from the effects list']]}
        onChange={(v) => set({ ...p, own: v === 'own' ? { duration: 10, gives: { mods: [], groups: [] }, kept: {} } : undefined, applies: v === 'list' ? effects[0]?.id ?? '' : undefined })} />
      {!p.own ? <Field label="Switches on"><select value={p.applies ?? ''} onChange={(e) => set({ ...p, applies: e.target.value })}>
        {!effects.some((e) => e.id === p.applies) && <option value={p.applies}>{p.applies || 'Choose…'}</option>}
        {effects.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
      : <OwnEffect o={p.own} set={(own) => set({ ...p, own })} reg={reg} name={name} />}
    </div>}
    {has.takes && <Field label="Lets you take" wide><Chips label="Actions" value={p.takes} options={[...new Set([...actions.map((a) => a.name), ...p.takes])].map((n) => [n, n])} onChange={(takes) => set({ ...p, takes })} /></Field>}
    {p.attack && <AttackFields a={p.attack.def} set={(def) => set({ ...p, attack: { ...p.attack, def } })} reg={reg} />}
    {has.target && <div className="brew-targets">
      {p.target.map((t, i) => <TargetFields key={i} t={t} reg={reg} effects={effects.map((e) => [e.id, e.name])}
        set={(x) => set({ ...p, target: p.target.map((y, j) => (j === i ? x : y)) })} remove={() => set({ ...p, target: p.target.filter((_, j) => j !== i) })} />)}
      <button type="button" className="linkish" onClick={() => set({ ...p, target: [...p.target, { effect: '' }] })}>+ Another way to use it on others</button></div>}
  </div>
}


const TIMES: [string, string][] = [['turn', 'Until your next turn'], ['10', '1 minute'], ['100', '10 minutes'], ['600', '1 hour'], ['4800', '8 hours'], ['', 'Until it ends or a Long Rest']]
/** an effect of its own: how long it lasts, and its modifiers */
function OwnEffect({ o, set, reg, name }: { o: NonNullable<ActionParts['own']>; set: (o: NonNullable<ActionParts['own']>) => void; reg: Registry; name: string }) {
  const time = o.untilTurn ? 'turn' : String(o.duration ?? '')
  const known = TIMES.some(([v]) => v === time)
  return <>
    <div className="brew-row">
      <Field label="Called"><input value={o.name ?? ''} placeholder={name} onChange={(e) => set({ ...o, name: e.target.value || undefined })} /></Field>
      <Field label="Lasts"><select value={known ? time : 'rounds'} onChange={(e) => { const v = e.target.value; set({ ...o, untilTurn: v === 'turn' || undefined, duration: v === 'turn' || v === '' ? undefined : v === 'rounds' ? o.duration ?? 1 : +v, rest: v === '' ? 'ends' : undefined }) }}>
        {TIMES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}<option value="rounds">A number of rounds</option></select></Field>
      {!known && <Field label="Rounds"><input type="number" min={1} value={o.duration ?? 1} onChange={(e) => set({ ...o, duration: Math.max(1, +e.target.value || 1) })} /></Field>}
    </div>
    <small className="muted">While it's on</small>
    <ModTable mods={o.gives.mods} onChange={(mods) => set({ ...o, gives: { ...o.gives, mods } })} reg={reg} />
  </>
}

const WEAPONS: [string, string][] = [['melee', 'Melee'], ['ranged', 'Ranged'], ['finesse', 'Finesse'], ['light', 'Light'], ['heavy', 'Heavy'], ['thrown', 'Thrown'], ['two-handed', 'Two-Handed'], ['versatile', 'Versatile']]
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
export function Actions({ list, onChange, reg }: { list: ActionForm[]; onChange: (l: ActionForm[]) => void; reg: Registry }) {
  const set = (i: number, a: ActionForm) => onChange(list.map((x, j) => (j === i ? a : x)))
  return <div className="brew-actions-list">
    {list.map((a, i) => <article key={i} className="brew-action">
      <header className="brew-row"><Field label="Name" wide><input value={a.name} placeholder="e.g. Breath of Fire" onChange={(e) => set(i, { ...a, name: e.target.value })} /></Field>
        <button type="button" className="linkish danger" aria-label="Remove" title="Remove" onClick={() => onChange(list.filter((_, j) => j !== i))}>✕</button></header>
      <Field label="Used as" wide><Segments label="Used as" value={a.action ?? ''} options={KINDS} onChange={(v) => set(i, { ...a, action: (v || undefined) as ActionKind | undefined })} /></Field>
      <TextBox label="What it says" value={a.description} rows={3} onChange={(description) => set(i, { ...a, description })} />
      <details className="brew-more" open={!!a.short}><summary>Shorter text for the sheet</summary>
        <TextBox label="Short text" value={a.short} rows={2} onChange={(short) => set(i, { ...a, short })} /></details>
      <UseFields p={a} set={(p) => set(i, { ...a, ...p })} reg={reg} name={a.name || 'it'} />
      <details className="brew-more" open={a.gives.mods.length + a.gives.groups.length > 0}><summary>Its own modifiers and choices</summary>
        <ModTable mods={a.gives.mods} onChange={(mods) => set(i, { ...a, gives: { ...a.gives, mods } })} reg={reg} />
        <SpellGrants mods={a.gives.mods} onChange={(mods) => set(i, { ...a, gives: { ...a.gives, mods } })} reg={reg} />
        <Options groups={a.gives.groups} onChange={(groups) => set(i, { ...a, gives: { ...a.gives, groups } })} reg={reg} />
      </details>
    </article>)}
    <button type="button" onClick={() => onChange([...list, emptyAction()])}>+ Add an action</button>
  </div>
}

