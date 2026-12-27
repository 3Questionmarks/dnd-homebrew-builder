import { roll } from '../engine/dice'
import { fillContents, kindsOf, randomIn, setCount, shuffle } from '../engine/contents'
import { chargesLeft, setGone, unitsOf } from '../engine/powers'
import type { InventoryEntry, ItemDef } from '../engine/types'

export const die = (n: number) => roll(`1d${n}`, '').total
export const diceTotal = (expr: string) => roll(expr, '').total
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

function Step({ n, set, label }: { n: number; set: (n: number) => void; label: string }) {
  return <span className="qty"><button type="button" aria-label={`One less: ${label}`} disabled={!n} onClick={() => set(n - 1)}>−</button><b>{n}</b><button type="button" aria-label={`One more: ${label}`} onClick={() => set(n + 1)}>+</button></span>
}

/** Which beans, cards or patches an item holds: set exactly, rolled, or left to chance. `dm`: what's set stays hidden from a player who couldn't tell. */
export function ItemContents({ it, e, set, dm }: { it: ItemDef; e: InventoryEntry; set: (e: InventoryEntry) => void; dm?: boolean }) {
  if (!it.inside) return null
  const units = unitsOf(it), left = chargesLeft(it, e)
  if (e.holdsHidden && !dm) return <section className="item-traits"><b>{cap(units)}</b> <span className="muted small">{left} left. The DM decided which.</span></section>
  const kinds = kindsOf(it), has = kinds.filter((k) => e.holds?.[k.id]), random = randomIn(it, e)
  const put = (next: InventoryEntry) => set({ ...next, holdsHidden: (dm && it.inside!.hidden && Object.keys(next.holds ?? {}).length > 0) || undefined })
  const change = (id: string | undefined, n: number) => put(setCount(it, e, id, n))
  return (
    <section className="item-traits">
      <div className="row wrap"><b>{cap(units)}</b><span className="muted small">{left ?? 0} left</span>{dm && e.holdsHidden && <small className="tag">DM only</small>}<span className="spacer" />
        {it.inside.each && !!left && <button type="button" onClick={() => put(shuffle(it, e, die))}>{e.order ? 'Shuffle again' : 'Shuffle'}</button>}
        <button type="button" title={left ? `Decide all ${left} by chance` : undefined} onClick={() => put(fillContents(it, left ? e : { ...e, holds: undefined, chargesMax: undefined, chargesUsed: undefined }, die, diceTotal))}>{left ? 'Roll which' : `Roll its ${units}`}</button></div>
      {has.map((k) => <div key={k.id} className="item-trait"><div title={k.text}>{k.name}</div><Step n={e.holds![k.id]} set={(n) => change(k.id, n)} label={k.name} /></div>)}
      <div className="item-trait"><div className="muted">Random, rolled when it comes out</div><Step n={random} set={(n) => change(undefined, n)} label="random" /></div>
      <select aria-label={`Add a ${unitsOf(it, 1)}`} value="" onChange={(ev) => change(ev.target.value, (e.holds?.[ev.target.value] ?? 0) + 1)}>
        <option value="">Add a {unitsOf(it, 1)}…</option>{kinds.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
    </section>
  )
}

/** Gems and the like: how many there are of each, where that's rolled. */
export function PoolSizes({ it, e, set }: { it: ItemDef; e: InventoryEntry; set: (e: InventoryEntry) => void }) {
  const own = it.pools?.filter((p) => p.dice) ?? []
  if (!own.length) return null
  const put = (poolMax: Record<string, number>) => set({ ...own.reduce((x, p) => setGone(it, x, 0, p.id), e), poolMax })
  return (
    <section className="item-traits">
      <div className="row wrap"><b>How many it has</b><span className="spacer" /><button type="button" onClick={() => put(Object.fromEntries(own.map((p) => [p.id, diceTotal(p.dice!)])))}>Roll its {unitsOf(it)}</button></div>
      <div className="sinv-edit">{own.map((p) => <label key={p.id}>{p.name} <small className="muted">{p.dice}</small><input type="number" min={0} value={e.poolMax?.[p.id] ?? ''} onChange={(ev) => put({ ...e.poolMax, [p.id]: Math.max(0, Math.floor(+ev.target.value || 0)) })} /></label>)}</div>
    </section>
  )
}

/** What a Talking Doll says, and when. */
export function Phrases({ it, e, set }: { it: ItemDef; e: InventoryEntry; set: (e: InventoryEntry) => void }) {
  if (!it.phrases) return null
  const { most, words } = it.phrases, list = e.phrases ?? [], put = (l: typeof list) => set({ ...e, phrases: l.length ? l : undefined })
  const change = (i: number, to: Partial<(typeof list)[number]>) => put(list.map((p, j) => (j === i ? { ...p, ...to } : p)))
  const count = (s: string) => s.trim().split(/\s+/).filter(Boolean).length
  return (
    <section className="item-traits">
      <div className="row wrap"><b>Phrases</b><span className="muted small">{list.length} of {most}</span></div>
      {list.map((p, i) => <div key={i} className="item-trait"><div className="phrase">
        <input aria-label="What it says" placeholder="I want a piece of candy." maxLength={120} value={p.say} onChange={(ev) => change(i, { say: ev.target.value })} />
        <input aria-label="When it says it" placeholder="When someone picks it up" maxLength={200} value={p.when} onChange={(ev) => change(i, { when: ev.target.value })} />
        {count(p.say) > words && <small className="err">{count(p.say)} words, {words} at most</small>}</div>
        <button type="button" className="link danger" aria-label="Remove this phrase" onClick={() => put(list.filter((_, j) => j !== i))}>✕</button></div>)}
      {list.length < most && <button type="button" className="small" onClick={() => put([...list, { say: '', when: '' }])}>+ Add a phrase</button>}
    </section>
  )
}
