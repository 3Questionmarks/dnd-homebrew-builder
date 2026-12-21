import type { Units } from '../engine/units'
import { useState } from 'react'
import { itemOf } from '../engine/compute'
import type { ItemDef } from '../engine/types'
import { uid } from '../state'
import type { TabProps } from './common'
import { settingsOf } from '../engine/settings'

const EQUIPPABLE = new Set(['weapon', 'armor', 'shield', 'wondrous'])

export function EquipmentTab({ char, update, reg, comp }: TabProps) {
  const [q, setQ] = useState('')
  const [type, setType] = useState('')
  const [custom, setCustom] = useState<Partial<ItemDef>>({ type: 'gear' })
  const types = [...new Set(Object.values(reg.items).map((i) => i.type))].sort()
  const results = Object.values(reg.items)
    .filter((i) => (!type || i.type === type) && i.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))

  const add = (itemId?: string, customItem?: ItemDef) => update((c) => {
    const existing = itemId && c.inventory.find((e) => e.itemId === itemId && !EQUIPPABLE.has(reg.items[itemId]?.type))
    if (existing) existing.qty += 1
    else c.inventory.push({ uid: uid(), itemId, custom: customItem, qty: 1 })
    return c
  })
  const patch = (u: string, fn: (e: TabProps['char']['inventory'][number]) => void) => update((c) => {
    const e = c.inventory.find((x) => x.uid === u)
    if (e) fn(e)
    return c
  })
  const toggleEquip = (u: string) => update((c) => {
    const e = c.inventory.find((x) => x.uid === u)!
    const it = itemOf(reg, e)
    const on = !e.equipped
    // only one suit of armor and one shield at a time
    if (on && it && (it.type === 'armor' || it.type === 'shield')) {
      for (const o of c.inventory) if (o !== e && itemOf(reg, o)?.type === it.type) o.equipped = false
    }
    e.equipped = on
    return c
  })

  const st = settingsOf(char, reg)
  const enc = String(st.options.encumbrance ?? 'standard')
  const coins = Object.values(char.currency).reduce((a, b) => a + (b || 0), 0)
  const coinLb = st.options.coinWeight ? coins * comp.evalF(reg.rules.formulas.coinWeight ?? 0.02) : 0
  const weight = char.inventory.reduce((w, e) => w + (itemOf(reg, e)?.weight ?? 0) * e.qty, 0) + coinLb
  const capacity = comp.stat('carryingCapacity')
  let load = ''
  if (enc === 'standard' && weight > capacity) load = 'Over carrying capacity'
  if (enc === 'variant') {
    if (weight > comp.stat('heavilyEncumberedAt')) load = 'Heavily encumbered: −20 ft speed, disadvantage on Str/Dex/Con rolls'
    else if (weight > comp.stat('encumberedAt')) load = 'Encumbered: −10 ft speed'
  }

  return (
    <div className="equipment">
      <section className="card">
        <h2>Inventory
          {enc !== 'none' && <small className="muted">{comp.units.weightValue(weight)} / {comp.units.weight(enc === 'variant' ? comp.stat('heavilyEncumberedAt') : capacity)}{coinLb > 0 ? ` (coins ${comp.units.weight(coinLb)})` : ''}</small>}
        </h2>
        {load && <p className="err">{comp.units.text(load)}</p>}
        {char.inventory.length === 0 && <p className="muted">Empty. Add items from the list below.</p>}
        <table className="inv">
          <tbody>
            {char.inventory.map((e) => {
              const it = itemOf(reg, e)
              return (
                <tr key={e.uid} className={e.equipped ? 'equipped' : ''}>
                  <td>
                    {it && EQUIPPABLE.has(it.type) ? (
                      <button className={`equip ${e.equipped ? 'on' : ''}`} onClick={() => toggleEquip(e.uid)}>
                        {e.equipped ? 'Equipped' : 'Equip'}
                      </button>
                    ) : null}
                  </td>
                  <td>
                    <strong>{it?.name ?? `Missing item (${e.itemId})`}</strong>
                    {e.custom && <small className="tag">custom</small>}
                    <small className="muted block">{describe(it, comp.units)}</small>
                  </td>
                  <td className="qty">
                    <button onClick={() => patch(e.uid, (x) => { x.qty = Math.max(1, x.qty - 1) })}>−</button>
                    <span>{e.qty}</span>
                    <button onClick={() => patch(e.uid, (x) => { x.qty += 1 })}>+</button>
                  </td>
                  <td><button className="danger" onClick={() => update((c) => ({ ...c, inventory: c.inventory.filter((x) => x.uid !== e.uid) }))}>✕</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Currency</h2>
        <div className="row">
          {Object.keys(char.currency).map((k) => (
            <label key={k} className="coin">{k.toUpperCase()}
              <input type="number" value={char.currency[k]} onChange={(e) => update((c) => ({ ...c, currency: { ...c.currency, [k]: +e.target.value } }))} />
            </label>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Add items</h2>
        <div className="row">
          <input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All types</option>
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="catalog">
          {results.map((it) => (
            <div key={it.id} className="catalog-item">
              <div>
                <strong>{it.name}</strong> <small className="muted">{it.type}{it.category ? ` · ${it.category}` : ''}</small>
                <small className="muted block">{describe(it, comp.units)}</small>
              </div>
              <button onClick={() => add(it.id)}>Add</button>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Custom item</h2>
        <p className="muted small">One-off item saved on this character. For reusable items, add a file under content/items/ or use the Homebrew tab.</p>
        <div className="grid3">
          <label>Name<input value={custom.name ?? ''} onChange={(e) => setCustom({ ...custom, name: e.target.value })} /></label>
          <label>Type
            <select value={custom.type} onChange={(e) => setCustom({ ...custom, type: e.target.value })}>
              {['gear', 'weapon', 'armor', 'shield', 'wondrous', 'consumable', 'tool'].map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label>Weight (lb)<input type="number" value={custom.weight ?? ''} onChange={(e) => setCustom({ ...custom, weight: +e.target.value })} /></label>
          {custom.type === 'weapon' && <>
            <label>Damage<input placeholder="1d8" value={custom.damage ?? ''} onChange={(e) => setCustom({ ...custom, damage: e.target.value })} /></label>
            <label>Damage type<input value={custom.damageType ?? ''} onChange={(e) => setCustom({ ...custom, damageType: e.target.value })} /></label>
            <label>Category
              <select value={custom.category ?? 'simple'} onChange={(e) => setCustom({ ...custom, category: e.target.value })}>
                <option>simple</option><option>martial</option>
              </select>
            </label>
            <label>Magic bonus<input type="number" value={custom.bonus ?? 0} onChange={(e) => setCustom({ ...custom, bonus: +e.target.value })} /></label>
            <label className="inline"><input type="checkbox" checked={!!custom.properties?.includes('finesse')}
              onChange={(e) => setCustom({ ...custom, properties: e.target.checked ? ['finesse'] : [] })} /> Finesse</label>
            <label className="inline"><input type="checkbox" checked={!!custom.ranged} onChange={(e) => setCustom({ ...custom, ranged: e.target.checked })} /> Ranged</label>
          </>}
          {(custom.type === 'armor' || custom.type === 'shield') && <>
            <label>AC formula<input placeholder={custom.type === 'shield' ? '2' : '12 + dex'} value={String(custom.ac ?? '')} onChange={(e) => setCustom({ ...custom, ac: e.target.value })} /></label>
            {custom.type === 'armor' && <label>Armor type
              <select value={custom.armorType ?? 'light'} onChange={(e) => setCustom({ ...custom, armorType: e.target.value })}>
                <option>light</option><option>medium</option><option>heavy</option>
              </select>
            </label>}
          </>}
          <label className="span3">Description<input value={custom.description ?? ''} onChange={(e) => setCustom({ ...custom, description: e.target.value })} /></label>
        </div>
        <button disabled={!custom.name} onClick={() => {
          const it: ItemDef = {
            ...custom, id: `custom_${uid()}`, name: custom.name!, type: custom.type ?? 'gear',
            category: custom.type === 'weapon' ? custom.category ?? 'simple' : undefined,
            armorType: custom.type === 'armor' ? custom.armorType ?? 'light' : undefined,
          }
          add(undefined, it)
          setCustom({ type: custom.type })
        }}>Add custom item</button>
      </section>
    </div>
  )
}

function describe(it: ItemDef | undefined, u: Units) {
  if (!it) return ''
  const bits: string[] = []
  if (it.damage) bits.push(`${it.damage}${it.bonus ? ` +${it.bonus}` : ''} ${it.damageType ?? ''}`.trim())
  if (it.ac !== undefined) bits.push(`AC ${it.type === 'shield' ? '+' : ''}${it.ac}`)
  if (it.properties?.length) bits.push(it.properties.join(', '))
  if (it.range) bits.push(u.range(it.range))
  if (it.weight) bits.push(u.weight(it.weight))
  if (it.description) bits.push(u.text(it.description))
  return bits.join(' · ')
}
