import { hoursOf } from '../engine/projects'
import { hasStudied, study, studying } from '../engine/study'
import type { InventoryEntry, ItemDef } from '../engine/types'
import { findOut } from '../online/party'
import { uid } from '../state'
import { tell } from './Ask'
import type { TabProps } from './common'
import { Progress } from './Projects'
import { useTask } from './useTask'

/** In a book's panel: start reading it, or how far along that is. */
export function StudyRow({ it, e, char, reg, update, onProject }: TabProps & { it: ItemDef; e: InventoryEntry; onProject?: (id: string) => void }) {
  const t = useTask(), on = studying(char, e.uid), s = it.study!
  if (hasStudied(char, it, e)) return <p className="muted small">{s.spent ? 'Its magic has been used up.' : "You've studied it."}</p>
  const begin = () => t.run(async () => {
    // what the DM handed out may not be what it looks like
    const real = e.odd?.length ? await findOut(reg, e) : null
    if (real) { tell(`${it.name} isn't what it seems`, <p>Look at it again in your inventory.</p>); return }
    const id = `w${uid()}`
    update((c) => study(c, reg, e.uid, id))
    onProject?.(id)
  })
  if (on) return <div className="attune-row"><Progress p={on} />{onProject && <button onClick={() => onProject(on.id)}>Open the project</button>}</div>
  return <div className="attune-row"><button className="good" disabled={t.busy} onClick={() => void begin()}>Study</button><span className="muted small">{hoursOf(s.hours)} hours{s.within ? ` within ${s.within} days` : ''}</span>{t.error && <span className="err" role="alert">{t.error}</span>}</div>
}
