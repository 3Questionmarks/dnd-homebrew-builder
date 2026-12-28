import { changeBook, levelName, LEVELS, slotName } from '../../engine/spells'
import { statTip } from '../calcTip'
import type { TabProps } from '../common'
import { inBody } from '../InBody'
import { Pips } from '../Pips'
import { useEscape } from './SpellPanel'

/** The spell slots of every level: how many there are, how many are left, and a note on each. */
export function SpellSlots({ char, update, comp, onStat, onClose }: TabProps & { /** where one level's number is worked out */ onStat: (id: string) => void; onClose: () => void }) {
  useEscape(onClose)
  const set = char.statAdjust?.override ?? {}, notes = char.settings?.spells?.slotNotes ?? {}
  const setMax = (l: number, v: string) => update((c) => ({ ...c, statAdjust: { ...c.statAdjust, override: { ...c.statAdjust?.override, [`slots.${l}`]: v === '' ? null : Math.max(0, Math.min(99, Math.floor(+v || 0))) } } }))
  const note = (l: number, v: string) => update((c) => changeBook(c, (b) => { const { [l]: _was, ...rest } = b.slotNotes ?? {}; void _was; return { ...b, slotNotes: v ? { ...rest, [l]: v } : rest } }))
  return inBody(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel sp-slots-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Spell slots">
        <header><h3>Spell slots</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        <table className="sd-calc"><thead><tr><th>Level</th><th>Slots</th><th>Notes</th></tr></thead><tbody>
          {LEVELS.map((l) => { const id = `slots.${l}`, r = comp.resources.find((x) => x.slot === l), base = comp.baseStat(id); return (
            <tr key={l}>
              <td><button className="linkish" onClick={() => onStat(id)} {...statTip(comp, id, slotName(l))}>{levelName(l)}</button></td>
              <td><input type="number" min={0} max={99} aria-label={`Level ${l} slots`} value={set[id] ?? ''} placeholder={String(base)} onChange={(e) => setMax(l, e.target.value)} /></td>
              <td><input className="mod-note" value={notes[l] ?? ''} maxLength={200} aria-label={`Level ${l} notes`} onChange={(e) => note(l, e.target.value)} />{r && <Pips {...{ r, char, update }} />}</td>
            </tr>) })}
        </tbody></table>
        <div className="row">
          <button disabled={!comp.resources.some((r) => r.slot && char.resourcesUsed[r.name])} onClick={() => update((c) => ({ ...c, resourcesUsed: Object.fromEntries(Object.entries(c.resourcesUsed).filter(([k]) => !LEVELS.some((l) => slotName(l) === k))) }))}>Restore all</button>
        </div>
      </aside>
    </div>)
}
