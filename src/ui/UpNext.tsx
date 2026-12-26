import { useState } from 'react'
import { byOf, nameOf, newSongId, timeOf } from '../music/links'
import { putNext, upNext } from '../music/order'
import type { Shelf } from '../music/shelf'
import { useSort } from './useSort'
import { useTask } from './useTask'

const SHOWN = 30
/** What plays after this song: the queue, then the rest of the playlist. Changing it leaves the playlist itself as it is. */
export function UpNext({ s }: { s: Shelf }) {
  const t = useTask(), [all, setAll] = useState(false), now = s.now, list = s.lists?.find((l) => l.id === now?.list), edits = s.may.queue && s.full
  const next = upNext(now?.up ?? [], now?.coming ?? [], list?.songs ?? [])
  const put = (ids: string[]) => t.run(() => { const { up, had, coming } = putNext(next, ids, newSongId); return s.queue({ up, had, ...(now?.coming ? { coming } : {}) }) })
  const sort = useSort(next.map((x) => x.id), put), order = sort.ids.flatMap((id) => next.find((x) => x.id === id) ?? []), queued = order.findLastIndex((x) => x.queued) + 1
  const shown = all ? order : order.slice(0, Math.max(SHOWN, queued)), stays = now?.song?.loop ? 'It loops' : now?.repeat === 'one' ? 'It repeats' : ''
  return (
    <div className="upnext"><strong>Up next</strong>
      {!!stays && now?.song && <p className="muted small">{stays} until it's skipped.</p>}
      {!order.length && <p className="muted small">{!now?.song ? 'Nothing yet.' : list && now.repeat === 'list' ? `${list.name}, from the ${now.shuffle ? 'start, in another order' : 'start'}.` : 'Nothing more.'}</p>}
      <ol data-sorts>{shown.map((x, i) => (
        <li key={x.id} {...sort.item(x.id)}>
          {i === queued && list && <small className="un-from">From {list.name}</small>}
          <span className="un-row">{edits && sort.grip(x.id, nameOf(x.song))}
            <span className="un-name" title={[nameOf(x.song), byOf(x.song)].filter(Boolean).join(' · ')}>{nameOf(x.song)}{x.song.artist && <small className="muted"> {x.song.artist}</small>}</span>
            {x.song.secs ? <small className="muted">{timeOf(x.song.secs)}</small> : null}
            {edits && <button className="small danger" aria-label={`Take ${nameOf(x.song)} out of what's next`} title="Remove" disabled={t.busy} onClick={() => void put(sort.ids.filter((id) => id !== x.id))}>×</button>}</span></li>))}</ol>
      {order.length > shown.length && <button className="small" onClick={() => setAll(true)}>Show {order.length - shown.length} more</button>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </div>
  )
}
