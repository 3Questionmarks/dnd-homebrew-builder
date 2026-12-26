import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { Computed } from '../engine/compute'
import type { Character, Registry } from '../engine/types'
import { cantAdd, classesOf, levelOrder, mostClasses, toLevel } from '../engine/classes'
import { levelsWaiting, settingsOf } from '../engine/settings'
import { offered } from '../engine/sources'
import { alertSound } from '../sound'

/** Take one level, in a class picked here. With XP it goes on until every level that's been earned is taken. */
export function LevelUp({ char, update, reg, comp, onClose }: {
  char: Character; update: (fn: (c: Character) => Character) => void; reg: Registry; comp: Computed; onClose: () => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = box.current!
    d.showModal()
    return () => d.close()
  }, [])
  const st = settingsOf(char, reg), waiting = levelsWaiting(char, st, reg), level = char.level + 1
  const taken = classesOf(char).filter((k) => reg.classes[k.id]), last = levelOrder(char).at(-1)
  const fresh = !taken.length || st.options.multiclass === false || taken.length >= mostClasses(st) ? []
    : offered(reg.classes).filter((c) => !taken.some((k) => k.id === c.id)).sort((a, b) => a.name.localeCompare(b.name))
  const take = (id?: string) => {
    // a second click before the page has caught up doesn't take another level
    update((c) => (c.level === char.level ? toLevel(c, level, reg, id) : c))
    alertSound('level')
    if (waiting <= 1) onClose()
  }
  return createPortal(
    <dialog ref={box} className="ask level-up-ask" aria-labelledby="level-up-title" onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => e.stopPropagation()}>
      <h3 id="level-up-title">Level {level}{waiting > 1 && <small className="muted"> · {waiting} levels to take</small>}</h3>
      <div className="level-up-list" key={level}>
        {taken.map((k) => (
          <button key={k.id} autoFocus={k.id === last} onClick={() => take(k.id)}><strong>{reg.classes[k.id].name}</strong><span>{k.level} → {k.level + 1}</span></button>
        ))}
        {!taken.length && <button autoFocus onClick={() => take()}><strong>Level up</strong></button>}
        {fresh.map((c) => {
          const why = cantAdd(char, c.id, st, reg, (a) => comp.stat(`score.${a}`))
          return <button key={c.id} disabled={!!why} onClick={() => take(c.id)}><strong>{c.name}</strong>{why ? <small className="err">{why}</small> : <span>New class</span>}</button>
        })}
      </div>
      <div className="ask-acts"><button onClick={onClose}>Later</button></div>
    </dialog>, document.body)
}

/** Shown while there are levels the XP has earned that haven't been taken. */
export function LevelUpButton({ waiting, onClick }: { waiting: number; onClick: () => void }) {
  return waiting > 0 ? <button className="level-up" onClick={onClick}>Level up{waiting > 1 && ` (${waiting})`}</button> : null
}
