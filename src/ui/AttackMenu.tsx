import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Computed, ComputedAttack } from '../engine/compute'
import { critExpr, critRoll, critRuleOf, roll, signed, type RollResult } from '../engine/dice'
import { settingsOf } from '../engine/settings'
import type { Character, Registry } from '../engine/types'
import type { Roller } from '../App'
import { d20Test, K } from './rolls'
import { ItemText } from './ItemText'
import { DmgFormula } from './DmgText'

type Rider = Computed['riders'][number]

/**
 * The Attack menu: pick a weapon, tick any extras (maneuvers, Sneak Attack…), and roll the attack and its damage together.
 * Extras you decide on after seeing the roll (on a hit, or a miss for Precision Attack) can be added afterwards.
 */
export function AttackMenu({ char, update, comp, reg, roller, onAct, onClose, twoHanded }: {
  char: Character; update: (fn: (c: Character) => Character) => void; comp: Computed; reg: Registry; roller: Roller
  onAct: (event: string, what: string) => void; onClose: () => void; twoHanded: Set<string>
}) {
  const attacks = comp.attacks.filter((a) => a.toHit !== null)
  const [pick, setPick] = useState(attacks[0]?.name ?? '')
  const a = attacks.find((x) => x.name === pick) ?? attacks[0]
  const [two, setTwo] = useState(() => (a?.itemUid ? twoHanded.has(a.itemUid) : false))
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [res, setRes] = useState<{ a: ComputedAttack; hit: RollResult; dmg: RollResult; crit: boolean; added: { name: string; total: number; to: string }[] } | null>(null)
  const st = settingsOf(char, reg)
  const crit = critRuleOf(st.options)
  const critRange = comp.stat('critRange') || 20

  const used = char.turnUsed ?? {}
  const left = (r: Rider) => {
    if (!r.resource) return Infinity
    const res = comp.resources.find((x) => x.name === r.resource)
    return res ? res.max - (char.resourcesUsed[res.name] ?? 0) : 0
  }
  const fits = (r: Rider, w: ComputedAttack) =>
    (!r.weapons || r.weapons.some((p) => (p === 'ranged' ? w.ranged : w.properties?.includes(p)))) && (!r.ability || w.ability === r.ability)
  const why = (r: Rider, w: ComputedAttack) =>
    !fits(r, w) ? `Needs ${r.ability ? `a ${r.ability.toUpperCase()}-based attack` : (r.weapons ?? []).join(' or ') + ' weapon'}`
      : r.oncePerTurn && used[`rider:${r.name}`] ? 'Already used this turn'
      : left(r) <= 0 ? `No ${r.resource} left` : ''
  const spend = (rs: Rider[]) => update((c) => {
    const ru = { ...c.resourcesUsed }, tu = { ...(c.turnUsed ?? {}) }
    for (const r of rs) {
      if (r.resource) ru[r.resource] = (ru[r.resource] ?? 0) + 1
      if (r.oncePerTurn) tu[`rider:${r.name}`] = 1
    }
    return { ...c, resourcesUsed: ru, turnUsed: tu }
  })
  const mainType = (w: ComputedAttack) => (w.damageType ?? '').split(' + ')[0].trim()
  const damageRoll = (expr: string, label: string, isCrit: boolean) => {
    if (!isCrit) return roll(expr, label)
    const ex = critExpr(expr, crit.rule)
    return ex ? roll(ex, `${label} (Crit)`) : critRoll(expr, `${label} (Crit)`, crit.rule, crit.floor)
  }

  if (!a) return createPortal(
    <div className="sd-backdrop" onClick={onClose}><aside className="sd-panel atk-menu" onClick={(e) => e.stopPropagation()}>
      <header><h3>Attack</h3><button className="linkish" onClick={onClose}>✕</button></header>
      <p className="muted">No attacks yet. Equip a weapon in Build → Equipment.</p>
    </aside></div>, document.body)

  const riders = comp.riders
  const before = riders.filter((r) => r.when === 'before' || (r.when === 'hit' && r.to === 'damage'))
  const go = () => {
    onAct('attack', `your ${a.name} attack roll`)
    const t = d20Test(comp, roller.mode, a.toHit!, K.attack(a.ranged, a.ability))
    const hit = roll(t.expr, `${a.name} attack${t.suffix}`)
    roller.push(hit)
    const isCrit = (hit.natural ?? 0) >= critRange
    const extras = before.filter((r) => chosen.has(r.name) && !why(r, a))
    const base = two && a.altDamage ? a.altDamage : a.damage
    const expr = [base, ...extras.filter((r) => r.add && r.to !== 'attack').map((r) => `${r.add} ${mainType(a)}`)].join(' + ')
    const label = `${a.name} damage${two && a.altDamage ? ' (two-handed)' : ''}${extras.length ? ` + ${extras.map((r) => r.name).join(', ')}` : ''}`
    const dmg = hit.natural === 1 ? null : damageRoll(expr, label, isCrit)
    if (dmg) { roller.push(dmg); if (extras.length) spend(extras) }
    setRes({ a, hit, dmg: dmg ?? { ...hit, total: 0, detail: 'A natural 1 always misses', split: undefined, label }, crit: isCrit, added: extras.map((r) => ({ name: r.name, total: 0, to: 'pre' })) })
    setChosen(new Set())
  }
  const after = (r: Rider) => {
    if (!res || !r.add) return
    const toAttack = r.to === 'attack'
    const out = toAttack ? roll(r.add, `${res.a.name} attack: ${r.name}`) : damageRoll(`${r.add} ${mainType(res.a)}`, `${res.a.name}: ${r.name}`, res.crit)
    roller.push(out)
    spend([r])
    setRes({ ...res, added: [...res.added, { name: r.name, total: out.total, to: toAttack ? 'attack' : 'damage' }] })
  }

  const hitTotal = res ? res.hit.total + res.added.filter((x) => x.to === 'attack').reduce((n, x) => n + x.total, 0) : 0
  const dmgTotal = res ? res.dmg.total + res.added.filter((x) => x.to === 'damage').reduce((n, x) => n + x.total, 0) : 0
  const miss = res?.hit.natural === 1
  const laters = res ? riders.filter((r) => (miss ? false : r.when === 'hit' || r.when === 'miss') && !res.added.some((x) => x.name === r.name)) : []

  return createPortal(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel atk-menu" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Attack">
        <header><h3>Attack</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>

        <div className="atk-weapons">
          {attacks.map((w) => (
            <button key={w.name} className={`atk-w ${w.name === a.name ? 'on' : ''}`} aria-pressed={w.name === a.name}
              onClick={() => { setPick(w.name); setTwo(w.itemUid ? twoHanded.has(w.itemUid) : false); setRes(null) }}>
              <strong><ItemText text={w.name} /></strong>
              <small>{signed(w.toHit!)} to hit · <DmgFormula expr={two && w.name === a.name && w.altDamage ? w.altDamage : w.damage} /></small>
            </button>
          ))}
        </div>
        {a.altDamage && (
          <label className="atk-two"><input type="checkbox" checked={two} onChange={(e) => setTwo(e.target.checked)} /> Two-handed (<DmgFormula expr={a.altDamage} />)</label>
        )}

        {before.length > 0 && (
          <section>
            <h4>Add to this attack</h4>
            {before.map((r) => {
              const no = why(r, a)
              return (
                <label key={r.name} className={`atk-rider ${no ? 'off' : ''}`} title={no || r.note}>
                  <input type="checkbox" disabled={!!no} checked={chosen.has(r.name) && !no}
                    onChange={(e) => setChosen((s) => { const n = new Set(s); if (e.target.checked) n.add(r.name); else n.delete(r.name); return n })} />
                  <span><strong>{r.name}</strong> {r.add && <span className="muted">+{r.add}</span>}
                    <small className="muted block">{no || [r.note, r.resource && `uses 1 of ${r.resource} (${left(r)} left)`, r.oncePerTurn && 'once per turn'].filter(Boolean).join(' · ')}</small></span>
                </label>
              )
            })}
            <small className="muted">Ticked extras are rolled with the damage. You can also add them after you see the roll.</small>
          </section>
        )}

        <button className="primary atk-go" onClick={go}>Roll attack and damage</button>

        {res && (
          <section className="atk-result">
            <div className={`atk-num ${res.crit ? 'crit' : miss ? 'miss' : ''}`}>
              <span className="s2-label">To hit</span><b>{hitTotal}</b>
              <small>{res.crit ? 'Critical hit!' : miss ? 'Natural 1: miss' : `d20 rolled ${res.hit.natural ?? '?'}`}</small>
            </div>
            <div className="atk-num">
              <span className="s2-label">Damage</span><b>{miss ? '—' : dmgTotal}</b>
              <small>{(res.dmg.split ?? []).map((x) => `${x.total} ${x.type}`).join(' + ')}{res.added.filter((x) => x.to === 'damage').map((x) => ` + ${x.total} (${x.name})`).join('')}</small>
            </div>
            {res.added.filter((x) => x.to === 'attack').map((x) => <small key={x.name} className="muted">+{x.total} to hit from {x.name}</small>)}
            {laters.length > 0 && (
              <div className="atk-after">
                <h4>After the roll</h4>
                {laters.map((r) => {
                  const no = why(r, res.a)
                  return (
                    <button key={r.name} disabled={!!no} title={no || r.note} onClick={() => after(r)}>
                      {r.when === 'miss' ? 'Missed? ' : 'Hit? '}Add {r.name} (+{r.add}{r.to === 'attack' ? ' to hit' : ''})
                    </button>
                  )
                })}
              </div>
            )}
            <button onClick={go}>Attack again</button>
          </section>
        )}
      </aside>
    </div>, document.body)
}
