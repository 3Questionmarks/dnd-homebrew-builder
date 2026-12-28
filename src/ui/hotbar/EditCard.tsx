import { useState } from 'react'
import { keyName, type Cell } from '../../engine/hotbar'
import { ColorInput } from '../ColorInput'
import { Icon, type IconName } from '../Icon'
import { ICON_CREDITS } from '../iconCredits'

/** Changing a square: the key that presses it, its icon, or taking it off. */
export function EditCard({ cell, name, setKey, pick, colour, own, remove, close }: { cell: Cell; name: string; setKey: (key?: string) => void; pick: (icon?: string) => void; colour: (c?: string) => void; /** the colour it has by itself */ own: string; remove: () => void; close: () => void }) {
  const [find, setFind] = useState(''), [waits, setWaits] = useState(false), [no, setNo] = useState(false)
  const q = find.trim().toLowerCase(), all = (Object.keys(ICON_CREDITS) as IconName[]).filter((n) => !q || ICON_CREDITS[n].title.toLowerCase().includes(q))
  return (
    <div className="hot-card" role="dialog" aria-label={`Change ${name}`}>
      <header><strong>{name}</strong><button className="linkish" aria-label="Close" onClick={close}>✕</button></header>
      <div className="hot-line"><span>Hotkey</span><span className="row tight">
        <button data-keycap className={`small ${waits ? 'on' : ''}`} aria-label={cell.key ? `Hotkey: ${cell.key}` : 'No hotkey'} onClick={() => { setWaits(!waits); setNo(false) }} onBlur={() => setWaits(false)}
          onKeyDown={(e) => {
            if (!waits || ['Shift', 'Alt', 'Control', 'Meta', 'Tab'].includes(e.key)) return
            e.preventDefault(); e.stopPropagation()
            const key = keyName(e.nativeEvent)
            if (key) { setKey(key); setWaits(false) }
            setNo(!key)
          }}>{waits ? 'Press a key…' : cell.key ?? 'None'}</button>
        {cell.key && <button className="small" onClick={() => setKey()}>Clear</button>}</span></div>
      {no && <small className="hot-why">That key can't be used.</small>}
      <div className="hot-line"><span>Colour</span><span className="row tight">{cell.color && <button className="small" onClick={() => colour()}>Back to its own</button>}<ColorInput value={cell.color ?? own} onChange={colour} aria-label="Icon colour" /></span></div>
      <div className="hot-line"><span>Icon</span>{cell.icon && <button className="small" onClick={() => pick()}>Back to its own</button>}</div>
      <input type="search" value={find} placeholder="Search icons" aria-label="Search icons" onChange={(e) => setFind(e.target.value)} />
      <div className="die-icons hot-icons">{all.map((n) => <button key={n} className={n === cell.icon ? 'on' : ''} aria-pressed={n === cell.icon} aria-label={ICON_CREDITS[n].title} title={ICON_CREDITS[n].title} onClick={() => pick(n)}><Icon name={n} /></button>)}</div>
      <button className="small" onClick={remove}>Take it off the bar</button>
    </div>
  )
}
