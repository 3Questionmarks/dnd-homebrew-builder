import { useState } from 'react'
import { CURRENCIES } from '../engine/coins'
import { itemOf } from '../engine/compute'
import { markMagic } from '../engine/odd'
import { typeLine } from '../engine/items'
import { badDice, bookTables, LEVELS, levelsAt, LOOT_RARITIES, raritiesAt, rollAgain, rollLoot, THEMES, type Found, type Loot, type LootTable, type LootThing, type Theme } from '../engine/loot'
import type { InventoryEntry } from '../engine/types'
import { UNIDENTIFIED } from '../engine/unidentified'
import type { Campaign } from '../online/campaigns'
import { addLoot, saveLoot, setUnidentified } from '../online/party'
import { uid, useStored } from '../state'
import { ask } from './Ask'
import { addToInventory, ItemDetails, rarityClass } from './EquipmentTab'
import { dmKnows, looksLike, PickReal } from './Identify'
import { CoinInputs, SidePanel, thing, useCampaignView } from './PartyStash'
import { useTask } from './useTask'

const MOST = 100, NEW = 'new'
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
/** Rolls up treasure from a table, for the DM to change and put in a loot list. */
export function LootGenerator({ campaign: c, onClose }: { campaign: Campaign; onClose: () => void }) {
  const { reg, st } = useCampaignView(c), t = useTask(), [own, setOwn] = useStored<LootTable[]>('lootTables', []), books = bookTables(), lists = c.things?.loot ?? []
  const all = c.members.flatMap((m) => m.card?.level ?? []), party = levelsAt(all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : 1)
  const [id, setId] = useState(`hoard:${['0-4', '5-10', '11-16', '17+'][party]}`), [levels, setLevels] = useState(party), [theme, setTheme] = useState<Theme>(), [creatures, setCreatures] = useState(1)
  const [loot, setLoot] = useState<Loot>(), [hidden, setHidden] = useState<ReadonlySet<string>>(new Set()), [open, setOpen] = useState<string>()
  const [to, setTo] = useState(NEW), [name, setName] = useState(''), [editing, setEditing] = useState<LootTable>()
  const table = [...own, ...books].find((x) => x.id === id) ?? books[0], mine = own.some((x) => x.id === table.id), themed = !!table.magic?.trim() || !!table.valuables
  const canHide = dmKnows(c) && st.options.unidentified !== false, list = lists.some((l) => l.id === to) ? to : NEW
  const put = (f: (l: Loot) => Loot) => setLoot((l) => l && f(l)), change = (key: string, f: (x: Found) => Found[]) => put((l) => ({ ...l, found: l.found.flatMap((x) => (x.key === key ? f(x) : [x])) }))
  const generate = () => { setLoot(rollLoot(table, reg, { levels, theme, creatures })); setHidden(new Set()); setOpen(undefined) }

  const entriesOf = (f: Found): InventoryEntry[] => {
    const it = itemOf(reg, f.item)
    if (f.item.custom || !it) return [{ uid: uid(), ...f.item, qty: f.qty }]
    if (hidden.has(f.key)) return [{ uid: uid(), itemId: UNIDENTIFIED, qty: f.qty, unid: { id: crypto.randomUUID(), ...looksLike(it, reg) } }]
    const out: InventoryEntry[] = []
    addToInventory(reg, out, it, f.qty)
    return out
  }
  const add = () => t.run(async () => {
    let at = list
    if (at === NEW) { at = crypto.randomUUID(); await saveLoot(c.id, at, name.trim(), false); setTo(at) }
    // what's in already is taken off here, so trying again after a failure doesn't add it twice
    if (Object.keys(loot!.coins).length) { await addLoot(at, null, loot!.coins); put((l) => ({ ...l, coins: {} })) }
    for (const f of loot!.found) for (const e of entriesOf(f)) {
      if (e.unid) await setUnidentified(c.id, e.unid.id, f.item, itemOf(reg, f.item)!.name)
      await addLoot(at, [dmKnows(c) ? markMagic(e, itemOf(reg, e)) : e], null, thing(reg, [e]).stack)
      change(f.key, (x) => (x.qty > e.qty ? [{ ...x, qty: x.qty - e.qty }] : []))
    }
    onClose()
  })

  const save = (x: LootTable) => { setOwn((l) => (l.some((o) => o.id === x.id) ? l.map((o) => (o.id === x.id ? x : o)) : [...l, x])); setId(x.id); setEditing(undefined); setLoot(undefined) }
  const remove = async () => {
    if (!await ask({ title: `Delete ${table.name}?`, yes: 'Delete table', danger: true, body: <p>This can't be undone.</p> })) return
    setOwn((l) => l.filter((x) => x.id !== table.id)); setLoot(undefined)
  }
  if (editing) return <SidePanel title={own.some((x) => x.id === editing.id) ? 'Edit table' : 'New table'} onClose={onClose}><TableForm campaign={c} start={editing} taken={own.filter((x) => x.id !== editing.id).map((x) => x.name)} onSave={save} onCancel={() => setEditing(undefined)} /></SidePanel>

  const empty = loot && !loot.found.length && !Object.keys(loot.coins).length
  return (
    <SidePanel title="Generate loot" onClose={onClose}>
      <div className="sinv-edit">
        <label className="wide">Table<select value={table.id} onChange={(e) => { setId(e.target.value); setLoot(undefined) }}>
          {own.length > 0 && <optgroup label="Your tables">{own.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>}
          <optgroup label="Hoards">{books.filter((x) => !x.each).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>
          <optgroup label="Carried by creatures">{books.filter((x) => x.each).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>
        </select></label>
        {table.each && <label>How many creatures<input type="number" min={1} max={100} value={creatures} onChange={(e) => setCreatures(Math.min(100, Math.max(1, Math.floor(+e.target.value || 1))))} /></label>}
        {themed && <label>Theme<select value={theme ?? ''} onChange={(e) => setTheme((e.target.value || undefined) as Theme | undefined)}><option value="">Any</option>{THEMES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>}
        {!!table.magic?.trim() && !table.rarities && <label>Magic items for levels<select value={levels} onChange={(e) => setLevels(+e.target.value)}>{LEVELS().map((l, i) => <option key={l} value={i}>{l.replace('-', '–')}</option>)}</select></label>}
      </div>
      <div className="row wrap loot-go"><button className="primary" disabled={t.busy} onClick={generate}>{loot ? 'Roll again' : 'Generate'}</button><span className="spacer" />
        {mine ? <><button onClick={() => setEditing(table)}>Edit table</button><button className="danger" onClick={() => void remove()}>Delete</button></>
          : <button disabled={own.length >= MOST} title={own.length >= MOST ? `You can have ${MOST} tables` : undefined} onClick={() => setEditing({ ...table, id: uid(), name: '', rarities: table.magic ? raritiesAt(levels) : undefined })}>Copy and edit</button>}</div>
      {loot && <section className="loot-made">
        {empty && <p className="muted">Nothing this time.</p>}
        {!empty && <CoinInputs value={loot.coins} onChange={(coins) => put((l) => ({ ...l, coins }))} />}
        {loot.found.map((f) => {
          const it = itemOf(reg, f.item), hide = hidden.has(f.key)
          return <div key={f.key} className="loot-row">
            <div className="row wrap"><button className="linkish" aria-expanded={open === f.key} onClick={() => setOpen(open === f.key ? undefined : f.key)}><b className={`sinv-name ${rarityClass(it?.rarity)}`}>{it?.name ?? f.item.itemId}</b>{f.qty > 1 && ` × ${f.qty.toLocaleString()}`}</button>
              <span className="spacer" />
              {canHide && it?.rarity && !f.item.custom && <button aria-pressed={hide} className={hide ? 'on' : ''} onClick={() => setHidden((h) => { const n = new Set(h); if (!n.delete(f.key)) n.add(f.key); return n })}>Unidentified</button>}
              {f.kind !== 'thing' && <button aria-label={`Reroll ${it?.name}`} onClick={() => change(f.key, (x) => [rollAgain(x, reg)])}>Reroll</button>}
              <button aria-label={`Take out ${it?.name}`} onClick={() => change(f.key, () => [])}>✕</button></div>
            {it && <small className="muted">{[typeLine(it), it.rarity, it.cost].filter(Boolean).join(' · ')}</small>}
            {open === f.key && it && <ItemDetails item={it} />}
          </div>
        })}
        {!empty && <form className="party-act" onSubmit={(e) => { e.preventDefault(); void add() }}>
          <label className="stored-in">Goes to<select value={list} onChange={(e) => setTo(e.target.value)}><option value={NEW}>A new hidden list</option>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          {list === NEW && <input aria-label="Name of the new list" placeholder="Goblin cave" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}
          <button className="good" disabled={t.busy || (list === NEW && !name.trim())}>Add to loot</button>
        </form>}
      </section>}
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </SidePanel>
  )
}

/** A table of the DM's own. */
function TableForm({ campaign: c, start, taken, onSave, onCancel }: { campaign: Campaign; start: LootTable; taken: string[]; onSave: (t: LootTable) => void; onCancel: () => void }) {
  const { reg, comp } = useCampaignView(c), [x, setX] = useState(start), [picking, setPicking] = useState(false)
  const put = (p: Partial<LootTable>) => setX({ ...x, ...p }), things = x.things ?? [], name = x.name.trim(), chances = x.rarities ?? {}, sum = Object.values(chances).reduce((a, b) => a + b, 0)
  const setThing = (i: number, p: Partial<LootThing>) => put({ things: things.map((g, n) => (n === i ? { ...g, ...p } : g)) })
  const wrong = [...Object.values(x.coins), x.magic ?? '', ...things.map((g) => g.qty)].map(badDice).find(Boolean), same = taken.some((n) => n.toLowerCase() === name.toLowerCase()), noChance = !!x.magic?.trim() && !sum
  const dice = (label: string, value: string, set: (v: string) => void, placeholder = '0') => { const bad = badDice(value); return <label key={label}>{label}<input value={value} maxLength={80} placeholder={placeholder} aria-invalid={!!bad} title={bad} onChange={(e) => set(e.target.value)} /></label> }
  const percent = (v: string) => Math.min(100, Math.max(0, +v || 0))
  return <>
    <form id="loot-table" className="loot-table" onSubmit={(e) => { e.preventDefault(); onSave({ ...x, name, saved: Date.now(), coins: Object.fromEntries(Object.entries(x.coins).filter(([, d]) => d.trim())) }) }}>
      <div className="sinv-edit">
        <label className="wide">Name<input required autoFocus maxLength={60} placeholder="Goblin raiders" value={x.name} onChange={(e) => put({ name: e.target.value })} /></label>
        <div className="wide"><span className="lbl">For</span><div className="seg"><button type="button" className={x.each ? '' : 'on'} onClick={() => put({ each: undefined })}>A whole hoard</button><button type="button" className={x.each ? 'on' : ''} onClick={() => put({ each: true })}>Each creature</button></div></div>
      </div>
      <h4>Coins</h4>
      <div className="sinv-edit">
        {CURRENCIES.map((k) => dice(k.name, x.coins[k.id] ?? '', (v) => put({ coins: { ...x.coins, [k.id]: v } }), '2d6 * 10'))}
        <label className="wide">Worth given as gems, art objects and trade bars instead (%)<input type="number" min={0} max={100} value={x.valuables ?? 0} onChange={(e) => put({ valuables: percent(e.target.value) })} /></label>
      </div>
      <h4>Random magic items</h4>
      <div className="sinv-edit">{dice('How many', x.magic ?? '', (v) => put({ magic: v, rarities: x.rarities ?? raritiesAt(0) }), '1d4 - 1')}</div>
      {!!x.magic?.trim() && <div className="sinv-edit loot-chances">{LOOT_RARITIES.map((r) => <label key={r}><span className={rarityClass(r)}>{cap(r)}</span><input type="number" min={0} step="any" value={chances[r] ?? ''} placeholder="0" onChange={(e) => put({ rarities: { ...chances, [r]: Math.max(0, +e.target.value || 0) } })} />{sum !== 100 && !!chances[r] && <small className="muted">{Math.round((chances[r] / sum) * 1000) / 10}%</small>}</label>)}</div>}
      <h4>Particular items</h4>
      {things.map((g, i) => <div key={i} className="loot-row"><div className="row"><b className={`sinv-name ${rarityClass(itemOf(reg, g.item)?.rarity)}`}>{g.name}</b><span className="spacer" /><button type="button" aria-label={`Take out ${g.name}`} onClick={() => put({ things: things.filter((_, n) => n !== i) })}>✕</button></div>
        <div className="sinv-edit"><label>Chance (%)<input type="number" min={1} max={100} value={g.chance} onChange={(e) => setThing(i, { chance: percent(e.target.value) })} /></label>{dice('How many', g.qty, (qty) => setThing(i, { qty }), '1')}</div></div>)}
      <button type="button" aria-expanded={picking} disabled={things.length >= MOST} onClick={() => setPicking(!picking)}>{picking ? 'Cancel' : 'Add an item'}</button>
    </form>
    {picking && <PickReal reg={reg} comp={comp} onPick={(r) => { put({ things: [...things, { ...r, chance: 100, qty: '1' }] }); setPicking(false) }} />}
    <div className="row wrap loot-go"><button form="loot-table" className="good" disabled={!name || same || !!wrong || noChance}>Save table</button><button type="button" onClick={onCancel}>Back</button>
        {(wrong || same || noChance) && <span className="err small">{wrong ?? (same ? 'Another table has this name.' : 'Give at least one rarity a chance.')}</span>}</div>
  </>
}
