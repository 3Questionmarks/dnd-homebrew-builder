import { bodyOf, hpLeft, partsOf, setBodyHp } from '../engine/body'
import { DAMAGE_TYPES } from '../engine/compute'
import type { InventoryEntry, ItemBody, ItemDef } from '../engine/types'
import type { TabProps } from './common'

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const KINDS = [['resist', 'Resistance'], ['immune', 'Immunity'], ['vulnerable', 'Vulnerability']] as const
const typeName = (t: string) => (t === 'all' ? 'all damage' : cap(t))

/** An item's own Armor Class and Hit Points, or those of each of its parts, for those that have them. */
export function BodyRow({ it, e, reg, update }: Pick<TabProps, 'reg' | 'update'> & { it: ItemDef; e: InventoryEntry }) {
  const whole = bodyOf(it)
  if (!whole) return null
  const defences = KINDS.flatMap(([k, name]) => (whole[k]?.length ? [`${name} to ${whole[k]!.map(typeName).join(', ')}`] : []))
  if (whole.threshold) defences.push(`Damage Threshold ${whole.threshold}`)
  if (whole.note) defences.push(whole.note)
  return (
    <div className="item-body" onClick={(ev) => ev.stopPropagation()}>
      {partsOf(whole).map((b) => {
        const hp = hpLeft(b, e), set = (n: number) => update((c) => setBodyHp(c, reg, e.uid, n, b.id)), of = b.id ? `${b.id}: ` : ''
        return <div key={b.id ?? ''} className="charges">
          {b.id && <b>{b.id}</b>}<span className="charges-label">AC {b.ac}</span><span className="charges-label">Hit Points</span>
          <span className="qty">
            <button aria-label={`${of}Lose 1 Hit Point`} onClick={() => set(hp - 1)}>−</button>
            <input type="number" className="qty-in" aria-label={`${of}Its Hit Points`} value={hp} min={0} max={b.hp} onChange={(ev) => { if (ev.target.value !== '') set(+ev.target.value) }} />
            <span className="muted small">/ {b.hp}</span>
            <button aria-label={`${of}Regain 1 Hit Point`} onClick={() => set(hp + 1)}>+</button>
          </span>
          {hp <= 0 && <span className="err">Destroyed</span>}
        </div>
      })}
      {defences.length > 0 && <span className="muted small">{defences.join('. ')}</span>}
    </div>
  )
}

/** Giving an item an Armor Class and Hit Points of its own. */
export function BodyEdit({ it, set, mark }: { it: Pick<ItemDef, 'body'>; set: (b: ItemBody | undefined) => void; mark?: React.ReactNode }) {
  const b = it.body
  if (!b || !b.hp) return <div className="wide"><button type="button" className="small" onClick={() => set({ ac: 15, hp: 10 })}>+ Give it Hit Points</button> {mark}</div>
  const rows = KINDS.flatMap(([k]) => (b[k] ?? []).map((type) => ({ k, type })))
  const put = (next: typeof rows) => set({ ...b, ...Object.fromEntries(KINDS.map(([k]) => { const l = [...new Set(next.filter((r) => r.k === k).map((r) => r.type))]; return [k, l.length ? l : undefined] })) })
  const change = (i: number, to: Partial<(typeof rows)[number]>) => put(rows.map((r, j) => (j === i ? { ...r, ...to } : r)))
  const num = (v: string, least: number) => Math.max(least, Math.floor(+v) || least)
  return <>
    <label>Its Armor Class {mark}<input type="number" min={0} value={b.ac} onChange={(e) => set({ ...b, ac: num(e.target.value, 0) })} /></label>
    <label>Its Hit Points<input type="number" min={1} value={b.hp} onChange={(e) => set({ ...b, hp: num(e.target.value, 1) })} /></label>
    <div className="wide">
      {rows.map((r, i) => <div key={i} className="row tight extra-dmg">
        <select aria-label="Defense" value={r.k} onChange={(e) => change(i, { k: e.target.value as typeof r.k })}>{KINDS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>
        <select aria-label="Damage type" value={r.type} onChange={(e) => change(i, { type: e.target.value })}>{[...new Set(['all', ...DAMAGE_TYPES, r.type])].map((t) => <option key={t} value={t}>{cap(typeName(t))}</option>)}</select>
        <button type="button" className="link danger" aria-label="Remove" onClick={() => put(rows.filter((_, j) => j !== i))}>✕</button></div>)}
      <div className="row tight"><button type="button" className="small" onClick={() => put([...rows, { k: 'resist', type: ['all', ...DAMAGE_TYPES].find((t) => !rows.some((r) => r.type === t)) ?? 'all' }])}>+ Add a defense</button>
        <button type="button" className="linkish small" onClick={() => set(undefined)}>No Hit Points</button></div>
    </div>
  </>
}
