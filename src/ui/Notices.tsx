import { useEffect, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { dismiss, grouped, hold, useNotices, type Notice, type Tray } from '../notices'
import { NEWS } from '../online/party'
import { Icon, type IconName } from './Icon'
import { RollNews } from './RollNews'

/** Each kind's icon and colour. Party news takes its colour from Settings → Party history colours. */
const LOOK: Record<string, { icon: IconName; color: string; name: string }> = {
  ...Object.fromEntries(NEWS.map((n) => [n.id, { icon: ({ hp: 'hp', cond: 'effect', items: 'bag', time: 'time', quest: 'quests', dm: 'dm', party: 'party', roll: 'dice' } as Record<string, IconName>)[n.id], color: `var(--c-party-${n.id})`, name: n.name }])),
  ask: { icon: 'dice', color: 'var(--accent)', name: 'Rolls' },
  gift: { icon: 'gift', color: 'var(--accent2)', name: 'Gifts' },
  on: { icon: 'effect', color: 'var(--good)', name: 'On your sheet' },
  deck: { icon: 'deckDraw', color: 'color-mix(in srgb, #b57bff 80%, var(--text))', name: 'Cards' },
  off: { icon: 'effect', color: 'var(--bad)', name: 'On your sheet' },
}
/** Kinds that draw their own line instead of the text and result. Who it's about is already above it or before it. */
const LINES: Partial<Record<string, ComponentType<{ notice: Notice }>>> = { roll: ({ notice }) => <RollNews event={notice.event!} /> }

/** The frame of one notice. */
export function NoticeCard({ kind, head, count, onOpen, onClose, className = '', children }: {
  kind: string; head: ReactNode; /** how many it stands for */ count?: number; /** the whole card is a button */ onOpen?: () => void; /** without it, it stays until it's dealt with */ onClose?: () => void; className?: string; children: ReactNode
}) {
  const look = LOOK[kind] ?? LOOK.party, inner = <>
    <span className="notice-icon"><Icon name={look.icon} />{!!count && count > 1 && <b className="notice-count">{count}</b>}</span>
    <span className="notice-body"><span className="notice-head">{head}</span>{children}</span></>
  return (
    <div className={`notice ${count && count > 1 ? 'many' : ''} ${className}`} style={{ '--hc': look.color } as CSSProperties}>
      {onOpen ? <button className="notice-main" onClick={onOpen}>{inner}</button> : <div className="notice-main">{inner}</div>}
      {onClose && <button className="notice-x" aria-label="Dismiss" onClick={onClose}>✕</button>}
    </div>
  )
}

const SHOWN = 3
function Group({ list }: { list: Notice[] }) {
  const [all, setAll] = useState(false), n = list[0], same = !!n.who && list.every((x) => x.who === n.who), Line = LINES[n.kind]
  const more = list.length - SHOWN
  return (
    <NoticeCard kind={n.kind} head={same ? n.who : LOOK[n.kind]?.name} count={list.length} onClose={() => dismiss(list.map((x) => x.id))}>
      <span className="notice-lines">{(all ? list : list.slice(0, SHOWN)).map((x) => (
        <span key={x.id} className="notice-line">{!same && x.who && <b>{x.who} </b>}{Line ? <Line notice={x} /> : <><span className="notice-text">{x.text}</span>{x.result !== undefined && <b className="notice-result">{x.result}</b>}</>}{x.act && <button className="small" title={x.act.title} onClick={() => { dismiss([x.id]); x.act!.run() }}>{x.act.name}</button>}</span>
      ))}</span>
      {more > 0 && <button className="linkish small" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `${more} more`}</button>}
    </NoticeCard>
  )
}

/** A corner of the screen with notices in it. `children`: cards that stay until they're dealt with, nearest the corner. */
export function NoticeTray({ tray, children }: { tray: Tray; children?: ReactNode }) {
  const list = useNotices(tray), cards = grouped(list), empty = !list.length
  // what's under the pointer can go without the pointer leaving
  useEffect(() => { if (empty) hold(tray, false) }, [empty, tray])
  useEffect(() => () => hold(tray, false), [tray])
  return createPortal(
    <div className={`notices ${tray}`} aria-live="polite" onPointerEnter={(e) => { if (e.pointerType === 'mouse') hold(tray, true) }} onPointerLeave={() => hold(tray, false)}
      onFocus={() => hold(tray, true)} onBlur={() => hold(tray, false)}>
      {cards.map((g) => <Group key={g[0].group} list={g} />)}
      {children}
    </div>, document.body)
}
