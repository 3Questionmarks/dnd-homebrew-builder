import type { Units } from '../engine/units'
import { useState } from 'react'
import { itemOf } from '../engine/compute'
import type { Character, ItemDef, StartingOption, StartingWealthRow } from '../engine/types'
import { uid } from '../state'
import type { TabProps } from './common'
import { settingsOf } from '../engine/settings'
import { costCp, formatCp, pay, refund, walletCp } from '../engine/coins'
import { roll } from '../engine/dice'
import { SourceSuffix } from './RichText'

const EQUIPPABLE = new Set(['weapon', 'armor', 'shield', 'wondrous'])

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim()

/** "8 Javelin" / "Book (prayers)" / { item, qty } -> a catalog item (or a plain name) and a count. */
export function resolveStartItem(reg: TabProps['reg'], raw: string | { item: string; qty?: number }) {
  let name = typeof raw === 'string' ? raw : raw.item
  let qty = typeof raw === 'string' ? 1 : raw.qty ?? 1
  const m = typeof raw === 'string' && raw.match(/^(\d+)\s+(.+)$/)
  if (m) { qty = +m[1]; name = m[2] }
  const items = Object.values(reg.items)
  const find = (n: string) => items.find((i) => norm(i.name) === norm(n) || i.id === n)
  const paren = name.match(/^(.*?)\s*\(([^)]*)\)$/)
  const it = find(name) ?? (paren ? find(paren[1]) : undefined) ?? find(name.replace(/e?s$/, ''))
  return { item: it, name, qty, note: it && paren && norm(it.name) !== norm(name) ? paren[2] : undefined }
}

export function EquipmentTab({ char, update, reg, comp }: TabProps) {
  const [q, setQ] = useState('')
  const [cats, setCats] = useState<Set<string>>(new Set())
  const [flags, setFlags] = useState<Set<string>>(new Set())
  const [books, setBooks] = useState<Set<string>>(new Set())
  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, v: string) => {
    const n = new Set(set)
    if (n.has(v)) n.delete(v)
    else n.add(v)
    setter(n)
  }
  const [custom, setCustom] = useState<Partial<ItemDef>>({ type: 'gear' })
  const allItems = Object.values(reg.items)
  const itemBooks = [...new Set(allItems.map((i) => i.book ?? 'Core Rules'))].sort()
  const proficient = (it: ItemDef) => {
    const p = comp.proficiencies
    if (it.type === 'weapon') return p.has(`weapon.${it.category}`) || p.has(`weapon.${it.id}`)
    if (it.type === 'armor') return p.has(`armor.${it.armorType}`)
    if (it.type === 'shield') return p.has('armor.shield')
    if (it.type === 'tool') return p.has(`tool.${it.id}`)
    return true
  }
  const passFlag = (it: ItemDef, f: string) =>
    f === 'proficient' ? proficient(it)
      : f === 'common' ? !isMagic(it) || it.rarity?.toLowerCase() === 'common'
        : f === 'magical' ? isMagic(it)
          : f === 'container' ? !!it.tags?.includes('container')
            : true
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const results = allItems
    .filter((i) => {
      const hay = `${i.name} ${i.type} ${i.category ?? ''} ${i.rarity ?? ''} ${(i.tags ?? []).join(' ')} ${(i.properties ?? []).join(' ')}`.toLowerCase()
      return words.every((w) => hay.includes(w))
        && (cats.size === 0 || cats.has(catOf(i)))
        && [...flags].every((f) => passFlag(i, f))
        && (books.size === 0 || books.has(i.book ?? 'Core Rules'))
    })
    .sort((a, b) => a.name.localeCompare(b.name))
  const filtersOn = !!q || cats.size + flags.size + books.size > 0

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

  const sources = [
    { key: 'class', label: 'Class', entry: char.classId ? reg.classes[char.classId] : undefined },
    { key: 'background', label: 'Background', entry: char.backgroundId ? reg.backgrounds[char.backgroundId] : undefined },
  ].filter((x) => x.entry?.startingEquipment?.length)
  const applyStart = (key: string, opt: StartingOption) => update((c) => {
    const uids: string[] = []
    for (const raw of opt.items ?? []) {
      const r = resolveStartItem(reg, raw)
      const u = uid()
      uids.push(u)
      c.inventory.push(r.item
        ? { uid: u, itemId: r.item.id, qty: r.qty, notes: r.note }
        : { uid: u, custom: { id: `custom_${u}`, name: r.name, type: 'gear' }, qty: r.qty })
    }
    c.currency = { ...c.currency, gp: (c.currency.gp ?? 0) + (opt.gold ?? 0) }
    c.startingApplied = { ...(c.startingApplied ?? {}), [key]: { option: opt.label, uids, gold: opt.gold ?? 0 } }
    return c
  })
  const undoStart = (key: string) => update((c) => {
    const a = c.startingApplied?.[key]
    if (!a) return c
    c.inventory = c.inventory.filter((e) => !a.uids.includes(e.uid))
    c.currency = { ...c.currency, gp: Math.max(0, (c.currency.gp ?? 0) - a.gold) }
    const rest = { ...(c.startingApplied ?? {}) }
    delete rest[key]
    c.startingApplied = rest
    return c
  })
  const startLevel = st.startingLevel ?? 1
  const wealthRow = startLevel > 1 ? reg.rules.startingWealth?.find((w) => startLevel >= w.minLevel && startLevel <= w.maxLevel) : undefined
  const lw = char.levelWealth
  const rollWealth = () => {
    if (!wealthRow) return
    const r = wealthRow.dice ? roll(wealthRow.dice) : undefined
    const gold = (wealthRow.gold ?? 0) + (r ? r.total * (wealthRow.multiplier ?? 1) : 0)
    update((c) => ({ ...c, currency: { ...c.currency, gp: (c.currency.gp ?? 0) + gold }, levelWealth: { level: startLevel, rolls: r ? [r.total] : [], gold } }))
  }
  const undoWealth = () => update((c) => {
    if (!c.levelWealth) return c
    const { levelWealth, ...rest } = c
    return { ...rest, currency: { ...c.currency, gp: Math.max(0, (c.currency.gp ?? 0) - levelWealth.gold) } }
  })
  const picks = char.inventory.filter((e) => e.allowance)
  const magicOf = (r: string) => allItems.filter((i) => i.rarity?.toLowerCase() === r).sort((a, b) => a.name.localeCompare(b.name))
  const pickMagic = (r: string, itemId: string) => update((c) => {
    c.inventory.push({ uid: uid(), itemId, qty: 1, allowance: r })
    return c
  })
  const unpick = (u: string) => update((c) => ({ ...c, inventory: c.inventory.filter((x) => x.uid !== u) }))

  const purse = walletCp(char.currency)
  const goldOption = sources.map(({ key, entry }) => {
    const a = char.startingApplied?.[key]
    const opt = a && entry!.startingEquipment!.find((o) => o.label === a.option)
    return opt && !opt.items?.length ? `${entry!.name} option ${opt.label}` : undefined
  }).filter(Boolean)
  const buy = (it: ItemDef) => update((c) => {
    const price = costCp(it.cost)
    if (price === undefined) return c
    const next = pay(c.currency, price)
    if (!next) return c
    c.currency = next
    const existing = c.inventory.find((e) => e.itemId === it.id && !EQUIPPABLE.has(it.type))
    if (existing) { existing.qty += 1; existing.bought = (existing.bought ?? 0) + 1; existing.paidCp = (existing.paidCp ?? 0) + price }
    else c.inventory.push({ uid: uid(), itemId: it.id, qty: 1, bought: 1, paidCp: price })
    return c
  })
  const refundOne = (u: string) => update((c) => {
    const e = c.inventory.find((x) => x.uid === u)
    if (!e?.bought || !e.paidCp) return c
    const each = Math.round(e.paidCp / e.bought)
    c.currency = refund(c.currency, each)
    e.bought -= 1; e.paidCp -= each
    if (e.qty <= 1) c.inventory = c.inventory.filter((x) => x.uid !== u)
    else e.qty -= 1
    return c
  })

  const possessions = char.possessions ?? []
  const setPossessions = (list: NonNullable<TabProps['char']['possessions']>) => update((c) => ({ ...c, possessions: list }))
  const COINS = [['cp', 'Copper', 0.01], ['sp', 'Silver', 0.1], ['ep', 'Electrum', 0.5], ['gp', 'Gold', 1], ['pp', 'Platinum', 10]] as const
  const worth = COINS.reduce((n, [k, , v]) => n + (char.currency[k] ?? 0) * v, 0)

  return (
    <div className="equipment">
      {sources.length > 0 && (
        <section className="card">
          <h2>Starting equipment</h2>
          {sources.map(({ key, label, entry }) => {
            const applied = char.startingApplied?.[key]
            return (
              <div key={key} className="start-src">
                <h3>{label}: {entry!.name}</h3>
                <div className="opt-grid">
                  {entry!.startingEquipment!.map((opt) => {
                    const on = applied?.option === opt.label
                    const lines = (opt.items ?? []).map((raw) => resolveStartItem(reg, raw))
                    const goldOnly = !opt.items?.length && !!opt.gold
                    return (
                      <div key={opt.label} className={`opt-card start-opt ${on ? 'on' : ''}`}>
                        <span className="opt-head"><strong>Option {opt.label}{goldOnly ? ' · Buy your own gear' : ''}</strong><span className="opt-tick" /></span>
                        <span className="opt-desc">
                          {lines.map((l, i) => <span key={i} className="start-item">{l.qty > 1 ? `${l.qty} × ` : ''}{l.item?.name ?? l.name}{l.note ? ` (${l.note})` : ''}</span>)}
                          {opt.gold ? <span className="start-item gold">{opt.gold} GP</span> : null}
                          {goldOnly && <span className="start-note">Take {opt.gold} GP instead of equipment, then buy what you want under <em>Buy equipment</em> below.</span>}
                          {opt.description && <span className="muted">{opt.description}</span>}
                        </span>
                        <span className="start-actions">
                          {on ? <button onClick={() => undoStart(key)}>{goldOnly ? 'Give the gold back' : 'Remove from inventory'}</button>
                            : <button className="good" disabled={!!applied} onClick={() => applyStart(key, opt)}>{goldOnly ? `Take ${opt.gold} GP` : 'Add to inventory'}</button>}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
          {wealthRow && <HigherLevel row={wealthRow} level={startLevel} lw={lw} onRoll={rollWealth} onUndo={undoWealth}
            picks={picks.map((e) => ({ uid: e.uid, rarity: e.allowance!, name: itemOf(reg, e)?.name ?? '?' }))}
            options={magicOf} onPick={pickMagic} onUnpick={unpick} />}
        </section>
      )}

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
                    <strong>{it?.name ?? `Missing item (${e.itemId})`}</strong>{e.notes && <span className="muted"> ({e.notes})</span>}
                    {e.custom && <small className="tag">custom</small>}
                    {e.bought ? <small className="tag">bought ×{e.bought}</small> : null}
                    {e.allowance ? <small className="tag">starting {e.allowance} item</small> : null}
                    <small className="muted block">{describe(it, comp.units)}</small>
                  </td>
                  <td className="qty">
                    <button onClick={() => patch(e.uid, (x) => { x.qty = Math.max(1, x.qty - 1) })}>−</button>
                    <span>{e.qty}</span>
                    <button onClick={() => patch(e.uid, (x) => { x.qty += 1 })}>+</button>
                  </td>
                  <td className="row-actions">
                    {e.bought ? <button title={`Sell back one for ${formatCp(Math.round(e.paidCp! / e.bought))}`} onClick={() => refundOne(e.uid)}>Refund</button> : null}
                    <button className="danger" onClick={() => update((c) => ({ ...c, inventory: c.inventory.filter((x) => x.uid !== e.uid) }))}>✕</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Buy equipment <small className="muted">you have {formatCp(purse)}</small></h2>
        {goldOption.length > 0 && <p className="buy-banner">You took the gold from {goldOption.join(' and ')}. Use <strong>Buy</strong> to spend it on gear; <strong>Add</strong> gives an item for free.</p>}
        <div className="item-filters">
          <input className="item-search" type="search" placeholder="Weapon, Longsword, Potion of Healing, finesse…" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="lbl">Type</span>
          <div className="filter-chips">
            {ITEM_CATS.map((c) => {
              const n = allItems.filter((i) => catOf(i) === c).length
              return <button key={c} className={`chip ${cats.has(c) ? 'on' : ''}`} disabled={n === 0} onClick={() => toggle(cats, setCats, c)}>{c}{n ? <small> {n}</small> : null}</button>
            })}
          </div>
          <div className="filter-flags">
            {FLAGS.map(([id, label, tip]) => (
              <button key={id} title={tip} className={`flag ${flags.has(id) ? 'on' : ''}`} onClick={() => toggle(flags, setFlags, id)}>
                <span className="box" />{label}
              </button>
            ))}
          </div>
          {itemBooks.length > 1 && <>
            <span className="lbl">Source</span>
            <div className="filter-chips src">
              {itemBooks.map((b) => (
                <button key={b} title={b} className={`chip ${books.has(b) ? 'on' : ''}`} onClick={() => toggle(books, setBooks, b)}>
                  {reg.rules.books?.find((x) => x.name === b)?.name ?? b}
                </button>
              ))}
            </div>
          </>}
          <div className="filter-foot">
            <span className="muted small">{results.length} of {allItems.length} items</span>
            {filtersOn && <button className="linkish" onClick={() => { setQ(''); setCats(new Set()); setFlags(new Set()); setBooks(new Set()) }}>Clear filters</button>}
          </div>
        </div>
        {results.length === 0 && <p className="muted">No items match these filters.</p>}
        <div className="catalog">
          {results.map((it) => (
            <div key={it.id} className="catalog-item">
              <div>
                <strong>{it.name}</strong> <small className="muted">{it.type}{it.category ? ` · ${it.category}` : ''}{it.rarity ? ` · ${it.rarity}` : ''}</small>
                <small className="muted block">{describe(it, comp.units)}</small>
              </div>
              <span className="buy-actions">
                {costCp(it.cost) !== undefined && <span className="price">{it.cost}</span>}
                {costCp(it.cost) !== undefined && <button className="good" disabled={costCp(it.cost)! > purse} title={costCp(it.cost)! > purse ? `Costs ${it.cost}; you have ${formatCp(purse)}` : `Pay ${it.cost}`} onClick={() => buy(it)}>Buy</button>}
                <button onClick={() => add(it.id)}>Add</button>
              </span>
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
      <section className="card">
        <h2>Other possessions</h2>
        {possessions.length > 0 && (
          <table className="inv">
            <tbody>
              {possessions.map((p, i) => (
                <tr key={p.uid}>
                  <td><input className="grow-input" placeholder="Name, e.g. Letter from my sister" value={p.name} onChange={(e) => setPossessions(possessions.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></td>
                  <td><input className="grow-input" placeholder="Notes" value={p.note ?? ''} onChange={(e) => setPossessions(possessions.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} /></td>
                  <td className="qty">
                    <button onClick={() => setPossessions(possessions.map((x, j) => (j === i ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))}>−</button>
                    <span>{p.qty}</span>
                    <button onClick={() => setPossessions(possessions.map((x, j) => (j === i ? { ...x, qty: x.qty + 1 } : x)))}>+</button>
                  </td>
                  <td><button className="danger" onClick={() => setPossessions(possessions.filter((_, j) => j !== i))}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <button onClick={() => setPossessions([...possessions, { uid: uid(), name: '', qty: 1 }])}>+ Add possession</button>
      </section>

      <section className="card">
        <h2>Currency <small className="muted">worth {Math.round(worth * 100) / 100} GP</small></h2>
        <div className="coins">
          {COINS.map(([k, name]) => (
            <label key={k} className={`coin coin-${k}`}><span>{name} <small>({k.toUpperCase()})</small></span>
              <input type="number" min={0} value={char.currency[k] ?? 0} onChange={(e) => update((c) => ({ ...c, currency: { ...c.currency, [k]: Math.max(0, +e.target.value) } }))} />
            </label>
          ))}
        </div>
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

const RARITY_ORDER = ['common', 'uncommon', 'rare', 'very rare', 'legendary']

function HigherLevel({ row, level, lw, onRoll, onUndo, picks, options, onPick, onUnpick }: {
  row: StartingWealthRow; level: number; lw: Character['levelWealth']
  onRoll: () => void; onUndo: () => void
  picks: { uid: string; rarity: string; name: string }[]
  options: (rarity: string) => ItemDef[]
  onPick: (rarity: string, itemId: string) => void
  onUnpick: (uid: string) => void
}) {
  const magic = Object.entries(row.magicItems ?? {}).sort((a, b) => RARITY_ORDER.indexOf(a[0]) - RARITY_ORDER.indexOf(b[0]))
  const goldText = row.gold || row.dice
    ? [row.gold ? `${row.gold.toLocaleString()} GP` : '', row.dice ? `${row.dice} × ${row.multiplier ?? 1} GP` : ''].filter(Boolean).join(' + ')
    : ''
  return (
    <div className="start-src higher">
      <h3>Starting at level {level} <small className="muted">levels {row.minLevel}–{row.maxLevel}</small> <SourceSuffix book="Player's Handbook (2024)" page={75} link="creating-a-character#StartingatHigherLevels" /></h3>
      <div className="higher-grid">
        <div>
          <span className="lbl">Extra money</span>
          {!goldText ? <p className="muted small">None at this level; normal starting equipment only.</p> : lw ? (
            <p><strong>{lw.gold.toLocaleString()} GP</strong> added{lw.rolls.length ? <span className="muted"> ({row.gold?.toLocaleString()} + rolled {lw.rolls.join(', ')} × {row.multiplier})</span> : null}
              {lw.level !== level && <span className="err"> · rolled for level {lw.level}</span>}
              {' '}<button onClick={onUndo}>Remove</button></p>
          ) : (
            <p>{goldText} <button className="good" onClick={onRoll}>{row.dice ? `Roll ${row.dice} and add` : 'Add gold'}</button></p>
          )}
        </div>
        {magic.length > 0 && <div>
          <span className="lbl">Magic items allowed</span>
          <div className="magic-slots">
            {magic.flatMap(([r, n]) => {
              const mine = picks.filter((p) => p.rarity === r)
              const opts = options(r)
              return Array.from({ length: Math.max(n, mine.length) }, (_, i) => {
                const p = mine[i]
                return (
                  <div key={`${r}${i}`} className={`magic-slot ${p ? 'done' : ''} ${i >= n ? 'over' : ''}`}>
                    <span className="cap rarity">{r}</span>
                    {p ? <><strong>{p.name}</strong><button onClick={() => onUnpick(p.uid)}>Change</button></>
                      : opts.length === 0 ? <span className="muted small">No {r} items in your content yet</span>
                        : (
                          <select value="" onChange={(e) => e.target.value && onPick(r, e.target.value)}>
                            <option value="">Choose {/^[aeiou]/.test(r) ? "an" : "a"} {r} item…</option>
                            {opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                          </select>
                        )}
                  </div>
                )
              })
            })}
          </div>
        </div>}
      </div>
    </div>
  )
}

const ITEM_CATS = ['Armor', 'Potion', 'Ring', 'Rod', 'Scroll', 'Staff', 'Wand', 'Weapon', 'Wondrous', 'Other gear']
const FLAGS: [string, string, string][] = [
  ['proficient', 'Proficient', 'Hide weapons, armor and tools you are not proficient with'],
  ['common', 'Common', 'Mundane items and Common magic items'],
  ['magical', 'Magical', 'Magic items only'],
  ['container', 'Container', 'Things that hold other things: backpacks, pouches, quivers…'],
]
const isMagic = (it: ItemDef) => !!it.rarity || !!it.tags?.includes('magic') || !!it.bonus

/** D&D Beyond-style item category. An item's `type` wins; otherwise the name decides ("Potion of…", "Ring of…"). */
export function catOf(it: ItemDef) {
  const t = it.type.toLowerCase(), n = it.name.toLowerCase()
  if (t === 'armor' || t === 'shield') return 'Armor'
  if (t === 'weapon') return 'Weapon'
  for (const c of ['potion', 'ring', 'rod', 'scroll', 'staff', 'wand']) {
    if (t === c || n.startsWith(`${c} `)) return c[0].toUpperCase() + c.slice(1)
  }
  if (t === 'wondrous') return 'Wondrous'
  return 'Other gear'
}
