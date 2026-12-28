import { useEffect } from 'react'
import { isShield } from '../engine/equipment'
import { itemOf } from '../engine/compute'
import type { TabProps } from './common'
import { Icon } from './Icon'
import { weaponTint } from './iconTint'
import { useGear } from './useGear'
import { weaponIcon } from './weaponIcon'

/** What each hand has, to draw or sheathe with a click. `say`: where to put what it took. */
export function HandToggles({ say, words, ...props }: TabProps & { say?: (text: string) => void; /** buttons that say what they do, instead of icons */ words?: boolean }) {
  const { char, comp, reg } = props, gear = comp.gear, g = useGear(props), { note, setNote } = g
  useEffect(() => { if (note && say) { say(note); setNote('') } }, [note]) // eslint-disable-line react-hooks/exhaustive-deps
  const all = gear ? [...new Set(gear.hands.map((u, i) => u ?? gear.sheathed[i]))].flatMap((u) => { const e = u && char.inventory.find((x) => x.uid === u), it = e && itemOf(reg, e); return it && !isShield(it) ? [{ e, it, out: gear.hands.includes(e.uid) }] : [] }) : []
  if (!all.length) return null
  if (words) return <>{all.map(({ e, it, out }) => <button key={e.uid} className="small" onClick={() => void (out ? g.sheathe(e.uid) : g.hold(e.uid))}>{out ? 'Sheathe' : 'Draw'}{out && all.length < 2 ? '' : ` ${it.name}`}</button>)}{note && <small className="muted" role="status">{note}</small>}</>
  return <span className="hand-toggles">{all.map(({ e, it, out }) => <button key={e.uid} className={out ? 'on' : ''} aria-pressed={out} aria-label={`${it.name} drawn`} title={`${it.name}\n${out ? 'Drawn. Click to sheathe it' : 'Sheathed. Click to draw it'}`}
    onClick={() => void (out ? g.sheathe(e.uid) : g.hold(e.uid))}><Icon name={weaponIcon(reg, e) ?? 'slotHand'} tint={weaponTint(reg, e)} /></button>)}</span>
}
