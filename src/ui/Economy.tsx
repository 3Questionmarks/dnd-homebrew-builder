import { useState } from 'react'
import type { Computed } from '../engine/compute'
import type { Character, Registry } from '../engine/types'

type Kind = 'action' | 'bonus' | 'reaction'
const KIND_NAME: Record<Kind, string> = { action: 'Action', bonus: 'Bonus Action', reaction: 'Reaction' }

/** Spend one slot of this kind: the normal one first, then an extra (Haste, Action Surge). */
export function spendSlot(c: Character, comp: Computed, kind: Kind): Character {
  const used = c.turnUsed ?? {}
  const slot = comp.economy.find((s) => s.kind === kind && !used[s.id])
  return slot ? { ...c, turnUsed: { ...used, [slot.id]: 1 } } : c
}

/** Start a new turn: everything is available again, and effects that last a turn end. */
export function newTurn(c: Character, reg: Registry): Character {
  const turnly = new Set((reg.rules.effects ?? []).filter((d) => d.untilTurn).map((d) => d.id))
  return { ...c, turnUsed: {}, activeEffects: (c.activeEffects ?? []).filter((e) => !turnly.has(e)) }
}

/** BG3-style action economy: a green circle per action, an orange triangle per Bonus Action, a purple diamond for the Reaction. */
export function Economy({ char, comp, reg, update }: { char: Character; comp: Computed; reg: Registry; update: (fn: (c: Character) => Character) => void }) {
  const used = char.turnUsed ?? {}
  const toggle = (id: string) => update((c) => ({ ...c, turnUsed: { ...(c.turnUsed ?? {}), [id]: (c.turnUsed ?? {})[id] ? 0 : 1 } }))
  const turnly = (reg.rules.effects ?? []).filter((d) => d.untilTurn && comp.activeEffects.includes(d.id)).map((d) => d.name)
  const resets = [
    ...comp.economy.filter((x) => used[x.id]).map((x) => `${x.source ? `Extra ${KIND_NAME[x.kind]} (${x.source.replace(/^(Effect|Condition): /, '')})` : KIND_NAME[x.kind]} back`),
    ...turnly.map((n) => `${n} ends`),
  ]
  const [shown, setShown] = useState<string[] | null>(null)
  const turn = () => {
    setShown(resets.length ? resets : ['Nothing to reset'])
    window.setTimeout(() => setShown(null), 3500)
    update((c) => newTurn(c, reg))
  }
  return (
    <div className="econ">
      {(['action', 'bonus', 'reaction'] as Kind[]).map((k) => (
        <div key={k} className="econ-group">
          {comp.economy.filter((s) => s.kind === k).map((s) => {
            const spent = !!used[s.id]
            const tip = s.source
              ? `Extra ${KIND_NAME[k]} from ${s.source.replace(/^(Effect|Condition): /, "")}${s.note ? `\n${s.note}` : ''}\n\n${spent ? 'Used. Click to get it back.' : 'Click to mark it used.'}`
              : `${KIND_NAME[k]}\n\n${spent ? 'Used. Click to get it back.' : 'Click to mark it used.'}`
            return (
              <button key={s.id} className={`econ-pip econ-${k} ${s.source ? 'special' : ''} ${spent ? 'spent' : ''}`} title={tip} aria-pressed={spent} onClick={() => toggle(s.id)}>
                <span className="econ-shape" />{s.source && <span className="econ-mark">★</span>}
              </button>
            )
          })}
          <small>{KIND_NAME[k]}{comp.economy.filter((s) => s.kind === k).length > 1 ? 's' : ''}</small>
        </div>
      ))}
      <div className="econ-turn-wrap">
        <button className="econ-turn" title={['Starts a new turn:', ...(resets.length ? resets : ['Nothing used yet'])].join('\n• ').replace(':\n• ', ':\n• ')} onClick={turn}>New turn</button>
        {shown && <ul className="econ-reset" onClick={() => setShown(null)}><li className="muted">New turn</li>{shown.map((x) => <li key={x}>{x}</li>)}</ul>}
      </div>
    </div>
  )
}
