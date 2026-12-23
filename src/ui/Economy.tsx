import { advanceClock } from '../engine/clock'
import { noteEnded } from '../engine/timed'
import { useState } from 'react'
import { SPEED_KINDS, SPEED_NAMES, type Computed } from '../engine/compute'
import type { Character, Registry } from '../engine/types'
import { settingsOf } from '../engine/settings'
import { tickTimed } from '../engine/timed'
import { effectDef, effectName } from '../engine/effects'
import { turnStarted } from '../online/party'

export type Kind = 'action' | 'bonus' | 'reaction'
export const KIND_NAME: Record<Kind, string> = { action: 'Action', bonus: 'Bonus Action', reaction: 'Reaction' }

/** Why you can't take this kind right now (Incapacitated…), or '' */
export const blockedKind = (comp: Computed, kind: string) => (comp.economyBlocked[kind as Kind] ?? []).join(', ')

/** Spend one slot of this kind: the normal one first, then an extra (Haste, Action Surge). */
export function spendSlot(c: Character, comp: Computed, kind: Kind): Character {
  if (blockedKind(comp, kind) || !c.turnBased) return c // out of turn-based mode nothing is counted
  const used = c.turnUsed ?? {}
  const slot = comp.economy.find((s) => s.kind === kind && !used[s.id])
  return slot ? { ...c, turnUsed: { ...used, [slot.id]: 1 } } : c
}

/** Whether there's one of these left to spend. Out of turn-based mode there always is. */
export const slotLeft = (c: Character, comp: Computed, kind: Kind) => !blockedKind(comp, kind) && (!c.turnBased || comp.economy.some((s) => s.kind === kind && !c.turnUsed?.[s.id]))
/** Take an action by name (Search, a feature): spends its slot, and remembers it was taken this turn. */
export function takeAction(c: Character, comp: Computed, kind: Kind, name: string): Character {
  const next = spendSlot(c, comp, kind)
  return next === c ? c : { ...next, turnUsed: { ...next.turnUsed, [`did:${name}`]: 1 } }
}
export const tookIt = (c: Character, name: string) => !!c.turnUsed?.[`did:${name}`]

/**
 * Make one attack: the first attack of an Attack action spends an action (and gives you the rest of
 * your Extra Attack attacks); later ones use those up. ok = false when there's no action left.
 */
export function takeAttack(c: Character, comp: Computed, kind: Kind | 'free' = 'action'): { char: Character; ok: boolean; note: string } {
  const used = c.turnUsed ?? {}
  if (kind === 'free') return { char: c, ok: true, note: 'made without using an action' }
  if (!c.turnBased) {
    const why = blockedKind(comp, kind)
    return why ? { char: c, ok: false, note: `can't take ${KIND_NAME[kind]}s: ${why}` } : { char: c, ok: true, note: '' }
  }
  if (kind !== 'action') {
    // a Bonus Action attack (e.g. from a feature) or a Reaction (Opportunity Attack): one attack, one slot
    const why = blockedKind(comp, kind)
    if (why) return { char: c, ok: false, note: `can't take ${KIND_NAME[kind]}s: ${why}` }
    const slot = comp.economy.find((s) => s.kind === kind && !used[s.id])
    if (!slot) return { char: c, ok: false, note: `no ${KIND_NAME[kind]}s left this turn` }
    return { char: { ...c, turnUsed: { ...used, [slot.id]: 1 } }, ok: true, note: `your ${KIND_NAME[kind]}` }
  }
  const left = used.attacksLeft ?? 0
  if (left > 0) {
    const total = used.attacksTotal ?? comp.attacksPerAction
    return { char: { ...c, turnUsed: { ...used, attacksLeft: left - 1 } }, ok: true, note: `attack ${total - left + 1} of ${total}` }
  }
  const why = blockedKind(comp, 'action')
  if (why) return { char: c, ok: false, note: `can't take actions: ${why}` }
  const slot = comp.economy.find((s) => s.kind === 'action' && !used[s.id])
  if (!slot) return { char: c, ok: false, note: 'no actions left this turn' }
  const total = slot.attacks ?? comp.attacksPerAction
  return { char: { ...c, turnUsed: { ...used, [slot.id]: 1, attacksLeft: total - 1, attacksTotal: total } }, ok: true, note: total > 1 ? `attack 1 of ${total}` : '' }
}

/** Start a new turn: everything is available again, effects that last a turn end, and durations count down. */
export function newTurn(c: Character, reg: Registry): Character {
  const turnly = new Set((c.activeEffects ?? []).filter((e) => effectDef(reg, e)?.untilTurn))
  const rounds = { ...(c.effectRounds ?? {}) }, ended = new Set<string>()
  for (const [id, n] of Object.entries(rounds)) {
    if (!(c.activeEffects ?? []).includes(id)) { delete rounds[id]; continue }
    if (n < 0) continue // no time limit
    if (n - 1 <= 0) { ended.add(id); delete rounds[id] } else rounds[id] = n - 1
  }
  noteEnded([...ended], 'ended: its duration ran out')
  noteEnded((c.activeEffects ?? []).filter((e) => turnly.has(e)), 'ended at the start of your turn')
  // hand-set modifiers with a duration count down a round too
  const ticked = tickTimed(c, { rounds: 1 }).char
  // party time is everyone's, so one player's turn doesn't move it. What the turn counted down isn't counted again when it does move.
  const next = !reg.campaign?.time ? advanceClock(ticked, 6, settingsOf(c, reg).options)
    : c.partyTime ? { ...ticked, partyTime: { ...c.partyTime, ahead: (c.partyTime.ahead ?? 0) + 6 } } : ticked
  return { ...next, turnUsed: {}, effectRounds: rounds, activeEffects: (c.activeEffects ?? []).filter((e) => !turnly.has(e) && !ended.has(e)) }
}

/** BG3-style action economy: a green circle per action, an orange triangle per Bonus Action, a purple diamond for the Reaction. */
export function Economy({ char, comp, reg, update }: { char: Character; comp: Computed; reg: Registry; update: (fn: (c: Character) => Character) => void }) {
  const used = char.turnUsed ?? {}
  const toggle = (id: string) => update((c) => ({ ...c, turnUsed: { ...(c.turnUsed ?? {}), [id]: (c.turnUsed ?? {})[id] ? 0 : 1 } }))
  const turnly = comp.activeEffects.map((id) => effectDef(reg, id)).filter((d) => d?.untilTurn).map((d) => d!.name)
  const resets = [
    ...comp.economy.filter((x) => used[x.id]).map((x) => `${x.source ? `Extra ${KIND_NAME[x.kind]} (${x.source.replace(/^(Effect|Condition): /, '')})` : KIND_NAME[x.kind]} back`),
    ...((used.moved ?? 0) > 0 ? ['Movement back'] : []),
    ...turnly.map((n) => `${n} ends`),
    ...Object.entries(char.effectRounds ?? {}).filter(([id, n]) => n > 0 && comp.activeEffects.includes(id)).map(([id, n]) => {
      const nm = effectName(reg, id)
      return n <= 1 ? `${nm} ends (duration over)` : `${nm}: ${n - 1} rounds left`
    }),
  ]
  const [shown, setShown] = useState<string[] | null>(null)
  const [editing, setEditing] = useState(false)
  const turn = () => {
    setShown(resets.length ? resets : ['Nothing to reset'])
    window.setTimeout(() => setShown(null), 3500)
    update((c) => newTurn(c, reg))
    void turnStarted(char.id, reg)
  }
  const tbm = !!char.turnBased
  // several speeds: pick which you're using; distance already moved this turn comes off any of them
  const kinds = [{ k: 'walk', v: comp.stat('speed') }, ...SPEED_KINDS.map((k) => ({ k, v: comp.stat(`speed.${k}`) })).filter((x) => x.v > 0)]
  const kind = kinds.some((x) => x.k === char.moveKind) ? char.moveKind! : 'walk'
  const speed = kinds.find((x) => x.k === kind)!.v, moved = Math.max(0, used.moved ?? 0)
  const perFt = comp.units.system === 'metric' ? 0.3 : comp.units.system === 'squares' ? 0.2 : 1
  const unit = comp.units.system === 'metric' ? 'm' : comp.units.system === 'squares' ? 'sq' : 'ft'
  const left = Math.round(Math.max(0, speed - moved) * perFt * 10) / 10
  const move = (ft: number) => update((c) => ({ ...c, turnUsed: { ...(c.turnUsed ?? {}), moved: Math.max(0, Math.min(speed, ft)) } }))
  const bar = settingsOf(char, reg).actionBar
  if (bar === 'hidden') return null
  const fold = (on: boolean) => update((c) => ({ ...c, econCollapsed: on || undefined }))
  if (char.econCollapsed) {
    const left = (k: Kind) => comp.economy.filter((x) => x.kind === k && !used[x.id]).length
    return (
      <button className={`econ econ-mini ${bar === 'pinned' ? 'pinned' : ''} ${tbm ? '' : 'econ-off'}`} onClick={() => fold(false)} title="Show the action tracker">
        {tbm ? <>
          <span className="econ-action"><i className="econ-shape" /> {left('action')}</span>
          <span className="econ-bonus"><i className="econ-shape" /> {left('bonus')}</span>
          <span className="econ-reaction"><i className="econ-shape" /> {left('reaction')}</span>
          <span>{comp.units.distance(Math.max(0, speed - moved))} left</span>
        </> : <span className="muted">Not in turn-based mode</span>}
        <span className="econ-fold">▾</span>
      </button>
    )
  }
  return (
    <div className={`econ ${bar === 'pinned' ? 'pinned' : ''} ${tbm ? '' : 'econ-off'}`}>
      <div className="econ-main">
      {!tbm && <span className="econ-off-note">Not in turn-based mode: actions and movement aren't counted</span>}
      <div className="econ-body" inert={!tbm || undefined}>
      {(['action', 'bonus', 'reaction'] as Kind[]).map((k) => (
        <div key={k} className={`econ-group ${blockedKind(comp, k) ? 'blocked' : ''}`} title={blockedKind(comp, k) ? `No ${KIND_NAME[k]}s: ${blockedKind(comp, k)}` : undefined}>
          {(() => {
            const slots = comp.economy.filter((s) => s.kind === k)
            // up to 4: a 2x2 grid like BG3; 5 or more: one pip with how many are left
            if (slots.length >= 5) {
              const free = slots.filter((s) => !used[s.id]), next = free[0], last = slots.filter((s) => used[s.id]).pop()
              const specials = slots.filter((s) => s.source)
              return (
                <button disabled={!!blockedKind(comp, k)} className={`econ-pip econ-${k} ${free.length ? '' : 'spent'} ${specials.length ? 'special' : ''}`} aria-label={`${free.length} of ${slots.length} ${KIND_NAME[k]}s left`}
                  title={`${free.length} of ${slots.length} ${KIND_NAME[k]}s left${specials.length ? `\nExtras: ${specials.map((s) => `${s.source!.replace(/^(Effect|Condition): /, '')}${s.note ? ` (${s.note})` : ''}`).join('; ')}` : ''}\n\nClick to use one; right-click to get one back.`}
                  onClick={() => next && toggle(next.id)} onContextMenu={(e) => { e.preventDefault(); if (last) toggle(last.id) }}>
                  <span className="econ-shape" /><span className="econ-count">{free.length}</span>
                </button>
              )
            }
            return (
              <div className={`econ-stack n${slots.length}`}>
                {slots.map((s) => {
                  const spent = !!used[s.id]
                  const tip = s.source
                    ? `Extra ${KIND_NAME[k]} from ${s.source.replace(/^(Effect|Condition): /, "")}${s.note ? `\n${s.note}` : ''}\n\n${spent ? 'Used. Click to get it back.' : 'Click to mark it used.'}`
                    : `${KIND_NAME[k]}\n\n${spent ? 'Used. Click to get it back.' : 'Click to mark it used.'}`
                  return (
                    <button key={s.id} disabled={!!blockedKind(comp, k)} className={`econ-pip econ-${k} ${s.source ? 'special' : ''} ${spent ? 'spent' : ''}`} title={tip} aria-pressed={spent} onClick={() => toggle(s.id)}>
                      <span className="econ-shape" />{s.source && <span className="econ-mark">★</span>}
                    </button>
                  )
                })}
              </div>
            )
          })()}
          <small className={char.economyBase?.[k] != null ? 'ovr' : ''}>{KIND_NAME[k]}{comp.economy.filter((s) => s.kind === k).length > 1 ? 's' : ''}{char.economyBase?.[k] != null ? '*' : ''}</small>
        </div>
      ))}
      <div className="econ-move" title={`Movement this turn: ${comp.units.distance(moved)} moved. Switching to another speed takes off what you've already moved.`}>
        <div className="econ-move-bar"><div style={{ width: `${speed ? Math.min(100, (moved / speed) * 100) : 0}%` }} /></div>
        <div className="econ-move-ctl">
          <button onClick={() => move(moved - 5)} disabled={moved <= 0} aria-label="Get 5 ft of movement back" title="Get 5 ft back">+</button>
          <span className="econ-move-num">
            <input type="number" min={0} step={perFt === 1 ? 5 : perFt * 5} value={left} aria-label="Movement left"
              onChange={(e) => { if (e.target.value === '') return; move(speed - Math.round(+e.target.value / perFt)) }} />
            <small className="muted">{unit} left</small>
          </span>
          <button onClick={() => move(moved + 5)} disabled={moved >= speed} aria-label="Use 5 ft of movement" title="Use 5 ft">−</button>
        </div>
        {kinds.length > 1
          ? <select className="econ-move-kind" value={kind} aria-label="Movement type" onChange={(e) => update((c) => ({ ...c, moveKind: e.target.value }))}>
              {kinds.map((k) => <option key={k.k} value={k.k}>{SPEED_NAMES[k.k]} {comp.units.distance(k.v)}</option>)}
            </select>
          : <small>Movement</small>}
      </div>
      </div></div>
      <div className="econ-set-wrap">
        <button className="linkish econ-fold" title="Fold the tracker down" aria-label="Fold the tracker down" onClick={() => fold(true)}>▴</button>
        <button className="linkish econ-set" title="Set how many you get each turn" aria-label="Set how many you get each turn" onClick={() => setEditing(!editing)}>✎</button>
        {editing && (
          <div className="econ-edit">
            <strong>Each turn you get</strong>
            {(['action', 'bonus', 'reaction'] as Kind[]).map((k) => {
              const v = char.economyBase?.[k]
              return (
                <label key={k}>
                  <span>{KIND_NAME[k]}s</span>
                  <input type="number" min={0} max={9} value={v ?? ''} placeholder={String(comp.economy.filter((s) => s.kind === k && !s.source).length)}
                    className={v != null ? 'ovr-num' : ''}
                    onChange={(e) => update((c) => { const b = { ...(c.economyBase ?? {}) }; if (e.target.value === '') delete b[k]; else b[k] = Math.max(0, Math.min(9, +e.target.value)); return { ...c, economyBase: b } })} />
                </label>
              )
            })}
            <small className="muted">Blank uses the rules (Build → Rules or homebrew can change them). Extras from Haste or Action Surge come on top.</small>
          </div>
        )}
      </div>
      <div className="econ-turn-wrap">
        {!tbm ? <button className="econ-turn" onClick={() => update((c) => ({ ...c, turnUsed: {}, turnBased: true }))}>Start turn-based mode</button> : <>
        <button className="econ-turn" title={['Starts a new turn:', ...(resets.length ? resets : ['Nothing used yet'])].join('\n• ').replace(':\n• ', ':\n• ')} onClick={turn}>New turn</button>
        {shown && <ul className="econ-reset" onClick={() => setShown(null)}><li className="muted">New turn</li>{shown.map((x) => <li key={x}>{x}</li>)}</ul>}
        <button className="econ-end" onClick={() => update((c) => ({ ...c, turnBased: undefined, turnUsed: {} }))}>End turn-based mode</button></>}
      </div>
    </div>
  )
}
