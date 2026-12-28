import { useState, type CSSProperties } from 'react'
import { fitsKind } from '../../engine/itemSpells'
import { countOf, pickTarget, setOthers, type Targets } from '../../engine/spellTargets'
import type { SpellDef } from '../../engine/types'
import type { Member } from '../../online/campaigns'
import { useTask } from '../useTask'

export type PartyMember = Pick<Member, 'character' | 'name' | 'card'>
const hpOf = (m: PartyMember) => (m.card?.dying ? m.card.dying : m.card?.hp !== undefined && m.card.max !== undefined ? `${m.card.hp}/${m.card.max}` : '')

/** Click who the spell goes on: yourself, the others in the party, and anyone without a sheet here. */
export function TargetPick({ value: t, set, limit, party, own, range, notMe, wont }: { /** your own Hit Points */ own: { hp: number; max: number }; /** it can't go on yourself */ notMe?: boolean; /** why it does nothing for this one */ wont?: (m: PartyMember) => string | undefined; value: Targets; set: (t: Targets) => void; limit: number; party: PartyMember[]; range?: string }) {
  const full = limit > 1 && countOf(t) >= limit
  const chip = (key: string, on: boolean, name: string, who: Parameters<typeof pickTarget>[1], hp = '', why?: string, full01?: number) =>
    <button type="button" key={key} className={on ? 'on' : ''} style={full01 === undefined ? undefined : { '--hp': `${Math.round(Math.min(1, Math.max(0, full01)) * 100)}%` } as CSSProperties} aria-pressed={on} disabled={(full && !on) || !!why} title={why} onClick={() => set(pickTarget(t, who, limit))}><span>{name}</span>{hp && <small>{hp}</small>}</button>
  return (
    <div className="cast-line sp-targets"><span>{limit > 1 ? 'Targets' : 'Target'}<small className="muted block">{[range, limit > 1 && `${countOf(t)} of ${limit}`].filter(Boolean).join(' · ')}</small></span>
      <span className="who-tiles">{!notMe && chip('me', t.me, 'You', 'me', `${own.hp}/${own.max}`, undefined, own.hp / own.max)}{party.map((m) => chip(m.character, t.party.includes(m.character), m.name, { party: m.character }, hpOf(m), wont?.(m), m.card?.hp !== undefined && m.card.max ? m.card.hp / m.card.max : undefined))}
        {chip('others', t.others > 0, limit > 1 ? 'Other targets' : 'Other target', 'others')}
        {limit > 1 && t.others > 0 && <input type="number" min={1} max={limit} aria-label="How many other targets" value={t.others} onChange={(e) => set(setOthers(t, +e.target.value, limit))} />}</span></div>)
}

/** A weapon to put a spell on: one of yours, one a party member carries, or someone else's. `uid` "?" is whatever they hold. */
export interface OnWeapon { who: 'me' | 'other' | { party: string }; uid: string; name: string }
export function WeaponPick({ def, own, party, value, set, range }: { def: SpellDef; own: { uid: string; name: string }[]; party: PartyMember[]; value?: OnWeapon; set: (w: OnWeapon) => void; range?: string }) {
  const key = (w: OnWeapon) => `${typeof w.who === 'string' ? w.who : w.who.party}:${w.uid}`
  const row = (id: string, name: string, list: OnWeapon[]) => <div key={id} className="cast-line sp-targets"><span>{name}</span><span className="cast-kinds">{list.map((w) => { const on = !!value && key(value) === key(w); return <button type="button" key={key(w)} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set(w)}>{w.name}</button> })}
    {!list.length && <small className="muted">{def.onWeapon?.held ? 'Nothing in your hands it works on' : 'No weapon it works on'}</small>}</span></div>
  return <>
    {range && <div className="cast-line"><span>Range</span><span>{range}</span></div>}
    {row('me', 'Your weapons', own.map((w) => ({ who: 'me', ...w })))}
    {!def.onWeapon?.held && <>{party.map((m) => row(m.character, m.name, m.card?.weapons ? m.card.weapons.filter((w) => fitsKind(def, w)).map((w) => ({ who: { party: m.character }, uid: w.uid, name: w.name })) : [{ who: { party: m.character }, uid: '?', name: 'Weapon in hand' }]))}
      {row('other', 'Other', [{ who: 'other', uid: '', name: "Someone else's weapon" }])}</>}
  </>
}

/** Shares out what a spell heals between those picked. */
export function ShareHeal({ value: t, party, pool, amounts, set }: { value: Targets; party: PartyMember[]; pool: number; amounts: Record<string, number>; set: (a: Record<string, number>) => void }) {
  const rows = [...(t.me ? [['me', 'You']] : []), ...party.filter((m) => t.party.includes(m.character)).map((m) => [m.character, m.name]), ...(t.others ? [['others', 'Other targets']] : [])]
  const left = pool - rows.reduce((n, [k]) => n + (amounts[k] ?? 0), 0)
  return <div className="cast-line"><span>Hit Points<small className={`block ${left < 0 ? 'err' : 'muted'}`}>{left} left</small></span>
    <span className="cast-kinds sp-adds">{rows.map(([k, name]) => <label key={k}>{name}<input type="number" min={0} max={pool} value={amounts[k] ?? 0} onChange={(e) => set({ ...amounts, [k]: Math.max(0, Math.floor(+e.target.value) || 0) })} /></label>)}</span></div>
}

/** After an area was rolled for: heal whoever is in it. */
export function HealArea({ amount, party, onHeal }: { amount: number; party: PartyMember[]; onHeal: (t: Targets) => Promise<void> }) {
  const [t, set] = useState<Targets>({ me: false, party: [], others: 0 }), [done, setDone] = useState(''), task = useTask()
  const names = [...(t.me ? ['you'] : []), ...party.filter((m) => t.party.includes(m.character)).map((m) => m.name)].join(', ')
  const chip = (key: string, on: boolean, name: string, who: Parameters<typeof pickTarget>[1]) => <button type="button" key={key} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} disabled={!!done} onClick={() => set(pickTarget(t, who, 99))}>{name}</button>
  return (
    <div className="sp-heal-area"><span className="cast-kinds">{chip('me', t.me, 'You', 'me')}{party.map((m) => chip(m.character, t.party.includes(m.character), m.name, { party: m.character }))}
      <button type="button" className="on" disabled={!names || task.busy || !!done} onClick={() => void task.run(() => onHeal(t)).then((ok) => { if (ok) setDone(names) })}>Heal {amount}</button></span>
      {done && <small className="muted">Healed {done}</small>}{task.error && <small className="err" role="alert">{task.error}</small>}</div>)
}
