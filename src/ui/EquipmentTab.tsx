import { alertSound } from '../sound'
import { BodyEdit, BodyRow } from './ItemBody'
import { ItemActions } from './ItemActions'
import { focusNames } from '../engine/components'
import { ItemSlot } from './ItemSlot'
import { ask } from './Ask'
import { offered } from '../engine/sources'
import { OffTag } from './OffTag'
import { die } from '../engine/random'
import { Cost, Cp } from './Coin'
import { useMemo, Fragment, useContext, useState, type ReactNode } from 'react'
import { itemOf } from '../engine/compute'
import type { Character, ItemDef, Registry, StartingOption, StartingWealthRow } from '../engine/types'
import { uid } from '../state'
import type { TabProps } from './common'
import { chargedFor } from '../engine/barter'
import { loadAt } from '../engine/load'
import { settingsOf } from '../engine/settings'
import { costCp, CURRENCIES, formatCp, pay, walletCp } from '../engine/coins'
import { roll } from '../engine/dice'
import { useGear } from './useGear'
import { Offered } from './MoveItem'
import { anchorOf, RichCtx, RichDoc, RichText, SourceSuffix } from './RichText'
import { chargesGone, chargesLeft, maxCharges, setGone, unitsOf } from '../engine/powers'
import { catOf, chargesOf, EQUIPPABLE, hasVersions, ITEM_CATS, isConfigurable, needsBase, raritiesOf, rarityRange, resolveItem, versionsOf, weaponIds, type ItemConfig } from '../engine/items'

/** Only real equipment can be equipped: weapons, armor, worn and wielded magic items, containers you carry, foci. Not food, potions or rope. */
export const canEquip = (it?: ItemDef) => !!it && (it.equippable ?? (
  (EQUIPPABLE.has(it.type) && !(it.tags ?? []).includes('consumable')) || !!it.slot || !!it.focus || !!it.tags?.some((t) => t === 'container' || t === 'focus')))

/** Equip or unequip. `why`: what stops it. */
export const EquipButton = ({ e, why, side, onClick }: { e: { equipped?: boolean }; why: string; side?: boolean; onClick: () => void }) =>
  <span title={why || undefined}><button className={`equip ${e.equipped ? 'on' : ''}`} disabled={!!why} onClick={onClick}>{e.equipped ? side ? 'Side arm' : 'Equipped' : 'Equip'}</button></span>

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim()

/** "8 Javelin" / "Book (prayers)" / { item, qty } -> a catalog item (or a plain name) and a count. */
export function resolveStartItem(reg: TabProps['reg'], raw: string | { item: string; qty?: number }) {
  let name = typeof raw === 'string' ? raw : raw.item
  let qty = typeof raw === 'string' ? 1 : raw.qty ?? 1
  const m = typeof raw === 'string' && raw.match(/^(\d+)\s+(.+)$/)
  if (m) { qty = +m[1]; name = m[2] }
  const items = allVersions(reg)
  const find = (n: string) => items.find((i) => norm(i.name) === norm(n) || i.id === n)
  const paren = name.match(/^(.*?)\s*\(([^)]*)\)$/)
  // plurals: "Candles" -> Candle, "Torches" -> Torch, "Daggers" -> Dagger, "Berries" -> Berry
  const singulars = (n: string) => [n.replace(/s$/, ''), n.replace(/es$/, ''), n.replace(/ies$/, 'y')].filter((x) => x !== n)
  const it = find(name) ?? (paren ? find(paren[1]) : undefined) ?? singulars(name).map(find).find(Boolean)
    ?? (paren ? singulars(paren[1]).map(find).find(Boolean) : undefined)
    ?? items.find((i) => norm(i.name).startsWith(`${norm(name)} (`))
    // a family by its own name ("Gaming Set"): its versions are named differently ("Dice Set")
    ?? items.find((i) => i.familyId && norm(reg.items[i.familyId]?.name ?? '') === norm(name))
  return { item: it, name, qty, note: it && paren && norm(it.name) !== norm(name) ? paren[2] : undefined }
}

const versionCache = new WeakMap<Registry, ItemDef[]>()
/** Every item with each version spelled out ("Arcane Focus (Crystal)"), for looking items up by name. */
function allVersions(reg: Registry): ItemDef[] {
  let v = versionCache.get(reg)
  if (!v) versionCache.set(reg, (v = Object.values(reg.items).flatMap((i) => versionsOf(reg, i))))
  return v
}

type Inv = TabProps['char']['inventory']
/** Weight of one piece (ammunition weight is per bundle). */
/** Asking before something unfinished is thrown away. */
export const dropProject = (name = 'this') => ({ title: `Remove ${name}?`, yes: 'Remove', danger: true, body: <p>Its project and the work done on it go too.</p> })
export const pieceWeight = (it?: ItemDef) => (it?.weight ?? 0) / (it?.bundle || 1)

/**
 * Put `qty` of an item into an inventory, unpacking packs into their contents and stacking
 * things that aren't equipped individually. Returns what was added, for undo.
 */
export function addToInventory(reg: TabProps['reg'], inv: Inv, it: ItemDef, qty: number, note?: string, depth = 0): { uid: string; qty: number }[] {
  if (it.type === 'pack' && it.contents?.length && depth < 4) {
    const out: { uid: string; qty: number }[] = []
    for (let n = 0; n < qty; n++) {
      for (const raw of it.contents) {
        const r = resolveStartItem(reg, raw)
        if (r.item) out.push(...addToInventory(reg, inv, r.item, r.qty, r.note, depth + 1))
        else { const u = uid(); inv.push({ uid: u, custom: { id: `custom_${u}`, name: r.name, type: 'gear' }, qty: r.qty }); out.push({ uid: u, qty: r.qty }) }
      }
    }
    return out
  }
  // a resolved version is stored as entry + choices
  const ref = it.familyId ? { itemId: it.familyId, variant: it.variantId, baseId: it.baseId } : { itemId: it.id }
  if (EQUIPPABLE.has(it.type)) {
    return Array.from({ length: qty }, () => { const u = uid(); inv.push({ uid: u, ...ref, qty: 1, notes: note }); return { uid: u, qty: 1 } })
  }
  const stack = inv.find((e) => e.itemId === ref.itemId && e.variant === ref.variant && e.baseId === ref.baseId && (e.notes ?? '') === (note ?? ''))
  if (stack) { stack.qty += qty; return [{ uid: stack.uid, qty }] }
  const u = uid()
  inv.push({ uid: u, ...ref, qty, notes: note })
  return [{ uid: u, qty }]
}

export function EquipmentTab({ char, update, reg, comp }: TabProps) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggleOpen = (k: string) => setOpen((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const [custom, setCustom] = useState<Partial<ItemDef>>({ type: 'gear' })
  const add = (it?: ItemDef, customItem?: ItemDef) => update((c) => {
    if (it) addToInventory(reg, c.inventory, it, it.bundle || 1)
    else c.inventory.push({ uid: uid(), custom: customItem, qty: 1 })
    return c
  })
  const patch = (u: string, fn: (e: TabProps['char']['inventory'][number]) => void) => update((c) => {
    const e = c.inventory.find((x) => x.uid === u)
    if (e) fn(e)
    return c
  })
  const { toggleEquip, blocked } = useGear({ char, update, reg, comp })

  const st = settingsOf(char, reg)
  const enc = String(st.options.encumbrance ?? 'standard')
  const coins = Object.values(char.currency).reduce((a, b) => a + (b || 0), 0)
  const coinLb = st.options.coinWeight ? coins * comp.evalF(reg.rules.formulas.coinWeight ?? 0.02) : 0
  const weight = comp.stat('carried')
  const capacity = comp.stat('carryingCapacity')
  let load = ''
  if (enc === 'standard' && weight > capacity) load = 'Over carrying capacity'
  if (enc === 'variant') {
    if (weight > comp.stat('heavilyEncumberedAt')) load = 'Heavily encumbered: −20 ft speed, disadvantage on Str/Dex/Con rolls'
    else if (weight > comp.stat('encumberedAt')) load = 'Encumbered: −10 ft speed'
  }
  const graded = enc === 'graded' ? loadAt(comp) : null

  const sources = [
    { key: 'class', label: 'Class', entry: char.classId ? reg.classes[char.classId] : undefined },
    { key: 'background', label: 'Background', entry: char.backgroundId ? reg.backgrounds[char.backgroundId] : undefined },
  ].filter((x) => x.entry?.startingEquipment?.length)
  const applyStart = (key: string, opt: StartingOption) => update((c) => {
    const added: { uid: string; qty: number }[] = []
    for (const raw of opt.items ?? []) {
      const r = resolveStartItem(reg, raw)
      if (r.item) added.push(...addToInventory(reg, c.inventory, r.item, r.qty, r.note))
      else { const u = uid(); c.inventory.push({ uid: u, custom: { id: `custom_${u}`, name: r.name, type: 'gear' }, qty: r.qty }); added.push({ uid: u, qty: r.qty }) }
    }
    c.currency = { ...c.currency, gp: (c.currency.gp ?? 0) + (opt.gold ?? 0) }
    c.startingApplied = { ...(c.startingApplied ?? {}), [key]: { option: opt.label, uids: [], added, gold: opt.gold ?? 0 } }
    return c
  })
  const undoStart = (key: string) => update((c) => {
    const a = c.startingApplied?.[key]
    if (!a) return c
    c.inventory = c.inventory.filter((e) => !a.uids.includes(e.uid))
    for (const x of a.added ?? []) {
      const e = c.inventory.find((y) => y.uid === x.uid)
      if (e) e.qty -= x.qty
    }
    c.inventory = c.inventory.filter((e) => e.qty > 0)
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
  const picks = char.magicPicks ?? []
  const magicOf = (r: string) => allVersions(reg).filter((i) => i.rarity?.toLowerCase() === r).sort((a, b) => a.name.localeCompare(b.name))
  const pickMagic = (r: string, key: string) => update((c) => {
    const [itemId, variant] = key.split('|')
    const it = resolveItem(reg, itemId, { variant: variant || undefined })
    const added = it ? addToInventory(reg, c.inventory, it, 1) : []
    c.magicPicks = [...(c.magicPicks ?? []), { rarity: r, itemId, variant: variant || undefined, uid: added[0]?.uid }]
    return c
  })
  /** Change a pick: the slot opens again; the old item leaves the inventory only if it's still there untouched. */
  const unpick = (index: number) => update((c) => {
    const p = (c.magicPicks ?? [])[index]
    if (!p) return c
    const e = p.uid ? c.inventory.find((x) => x.uid === p.uid && x.itemId === p.itemId) : undefined
    if (e) { e.qty -= 1; if (e.qty <= 0) c.inventory = c.inventory.filter((x) => x !== e) }
    c.magicPicks = (c.magicPicks ?? []).filter((_, i) => i !== index)
    return c
  })

  const purse = walletCp(char.currency)
  const goldOption = sources.map(({ key, entry }) => {
    const a = char.startingApplied?.[key]
    const opt = a && entry!.startingEquipment!.find((o) => o.label === a.option)
    return opt && !opt.items?.length ? `${entry!.name} option ${opt.label}` : undefined
  }).filter(Boolean)
  const shop = useCart({ char, update, reg })
  const { inCart, addToCart } = shop

  const worthCp = walletCp(char.currency)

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
                          {goldOnly && <span className="start-note">Take {opt.gold} GP instead of equipment, then put what you want in the cart under <em>Buy equipment</em> below.</span>}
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
            picks={picks.map((p, i) => {
              const e = p.uid ? char.inventory.find((x) => x.uid === p.uid) : undefined
              return { index: i, rarity: p.rarity, item: e ? itemOf(reg, e) : resolveItem(reg, p.itemId, { variant: p.variant }) }
            })}
            options={magicOf} onPick={pickMagic} onUnpick={unpick}
            onBase={(i, baseId) => update((c) => {
              const p = (c.magicPicks ?? [])[i]
              const e = p?.uid ? c.inventory.find((x) => x.uid === p.uid) : undefined
              if (e) e.baseId = baseId
              return c
            })} />}
        </section>
      )}

      <section className="card">
        <h2>Inventory
          {enc !== 'none' && <small className="muted">{comp.units.weightValue(weight)} / {comp.units.weight(enc === 'variant' ? comp.stat('heavilyEncumberedAt') : capacity)}{coinLb > 0 ? ` (coins ${comp.units.weight(coinLb)})` : ''}</small>}
        </h2>
        {load && <p className="err">{comp.units.text(load)}</p>}
        {graded && <p className={graded.rank > 1 ? 'err' : 'muted'}>{graded.name}</p>}
        {char.inventory.length === 0 && <p className="muted">Empty. Add items from the list below.</p>}
        <table className="inv inv-table">
          {char.inventory.length > 0 && <thead><tr><th /><th>Item</th><th className="num">Weight</th><th>Quantity</th><th /></tr></thead>}
          <tbody>
            {char.inventory.map((e) => {
              const it = itemOf(reg, e)
              return (
                <Fragment key={e.uid}>
                <tr className={`${e.equipped ? 'equipped' : ''} ${it && open.has(e.uid) ? 'expanded' : ''}`}>
                  <td>
                    {it && canEquip(it) && e.in && !e.equipped ? (
                      <span title="In a container. Take it out to equip it"><button className="equip" disabled>Equip</button></span>
                    ) : it && canEquip(it) ? (
                      <EquipButton e={e} why={blocked(e.uid)} side={comp.gear?.side.includes(e.uid)} onClick={() => toggleEquip(e.uid)} />
                    ) : null}
                  </td>
                  <td>
                    {it ? <><ItemName item={it} open={open.has(e.uid)} onToggle={() => toggleOpen(e.uid)} /> <ItemMeta it={it} /></> : <strong>Missing item ({e.itemId})</strong>}
                    {it?.familyId && needsBase(reg.items[it.familyId]) && !it.baseId && <button className="linkish choose-base" onClick={() => setOpen((o) => new Set(o).add(e.uid))}>choose {baseWord(reg, reg.items[it.familyId]).toLowerCase()}</button>}{e.notes && <span className="muted"> ({e.notes})</span>}
                    {e.custom && <small className="tag">custom</small>}
                    {it && <Charges it={it} e={e} patch={(fn) => patch(e.uid, fn)} />}
                    {it && <BodyRow {...{ it, e, reg, update }} />}

                  </td>
                  <td className="num muted">{pieceWeight(it) ? comp.units.weight(Math.round(pieceWeight(it) * e.qty * 100) / 100) : '—'}</td>
                  <td className="qty">
                    {e.project ? e.qty : <><button onClick={() => patch(e.uid, (x) => { x.qty = Math.max(1, x.qty - 1) })}>−</button>
                    <input type="number" min={1} className="qty-in" value={e.qty}
                      onChange={(ev) => { const v = Math.max(1, Math.floor(+ev.target.value || 1)); patch(e.uid, (x) => { x.qty = v }) }} />
                    <button onClick={() => patch(e.uid, (x) => { x.qty += 1 })}>+</button></>}
                    <Offered item={e.uid} reg={reg} />
                  </td>
                  <td className="row-actions">
                    <button className="danger" onClick={async () => { if (!e.project || await ask(dropProject(it?.name))) update((c) => ({ ...c, inventory: c.inventory.filter((x) => x.uid !== e.uid) })) }}>✕</button>
                  </td>
                </tr>
                {it && open.has(e.uid) && <tr className="details-row"><td colSpan={5}><ItemDetails item={it}>
                  {it.familyId && isConfigurable(reg.items[it.familyId]) && <Configurator reg={reg} fam={reg.items[it.familyId]} value={{ variant: it.variantId, baseId: e.baseId }}
                    onChange={(cfg) => patch(e.uid, (x) => { x.itemId = it.familyId; x.variant = cfg.variant; x.baseId = cfg.baseId })} />}
                </ItemDetails></td></tr>}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </section>

      <CartView update={update} shop={shop} />

      <section className="card">
        <h2>Buy equipment <small className="muted">you have {formatCp(purse)}</small></h2>
        {goldOption.length > 0 && <p className="buy-banner">You took the gold from {goldOption.join(' and ')}. <strong>Add</strong> gives an item for free.</p>}
        <ItemCatalog reg={reg} comp={comp} actions={
                (it, pv, { blocked, choose }) => (
                  <span className="buy-actions">
                    {pv.cost && <span className="price"><Cost cost={pv.cost} /></span>}
                    {<button className="good" title={pv.cost ? `Put in the cart (${pv.cost})` : 'Put in the cart (you set the price)'} onClick={() => (blocked ? choose() : addToCart(pv))}>Add to cart{inCart(pv) ? ` (${inCart(pv)!.qty})` : ''}</button>}
                    {blocked ? <button onClick={choose} title={`Pick the ${baseWord(reg, it).toLowerCase()} first`}>Choose</button>
                      : <button onClick={() => add(pv)} title={pv.bundle ? `Adds ${pv.bundle} ${pv.name} (sold in bundles of ${pv.bundle})` : isConfigurable(it) ? `Add ${pv.name}` : undefined}>Add{pv.bundle ? ` ${pv.bundle}` : ''}</button>}
                  </span>
                )
        } />
      </section>

      <section className="card">
        <h2>Custom item</h2>
        <p className="muted small">Saved on this character only.</p>
        <div className="grid3">
          <label>Name<input value={custom.name ?? ''} onChange={(e) => setCustom({ ...custom, name: e.target.value })} /></label>
          <label>Type
            <select value={custom.type} onChange={(e) => setCustom({ ...custom, type: e.target.value })}>
              {['gear', 'weapon', 'armor', 'shield', 'wondrous', 'consumable', 'food', 'tool'].map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label>Weight (lb)<input type="number" value={custom.weight ?? ''} onChange={(e) => setCustom({ ...custom, weight: +e.target.value })} /></label>
          <ItemSlot it={{ id: '', name: '', type: 'gear', ...custom }} reg={reg} comp={comp} set={(k, v) => setCustom({ ...custom, [k]: v })} />
          <label>Crafting time (hours)<input type="number" min={0} step="any" placeholder="By the rules" value={custom.craftHours ?? ''} onChange={(e) => setCustom({ ...custom, craftHours: e.target.value === '' ? undefined : Math.max(0, +e.target.value) })} /></label>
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
          <BodyEdit it={custom} set={(body) => setCustom({ ...custom, body })} />
          <ItemActions abilities={reg.rules.abilities} it={custom} set={(p) => setCustom({ ...custom, ...p })} />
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
        <PossessionsEditor char={char} update={update} />
      </section>

      <section className="card">
        <h2>Currency <small className="muted">worth <Cp cp={worthCp} /></small></h2>
        <div className="coins">
          {[...CURRENCIES].reverse().map(({ id: k, name, short, color }) => (
            <label key={k} className="coin"><span style={{ color }}>{name} <small>({short})</small></span>
              <input type="number" min={0} value={char.currency[k] ?? 0} onChange={(e) => update((c) => ({ ...c, currency: { ...c.currency, [k]: Math.max(0, +e.target.value) } }))} />
              <Offered coin={k} reg={reg} />
            </label>
          ))}
        </div>
      </section>

    </div>
  )
}

/** The collapsed row: type and rarity only; everything else is in the expanded panel. */
export function ItemMeta({ it }: { it: ItemDef }) {
  const rs = raritiesOf(it)
  const type = it.type === 'weapon' || it.type === 'armor' ? [it.category ?? it.armorType, it.type].filter(Boolean).join(' ') : it.type
  return (
    <>
      <small className="muted">{type}</small>{' '}
      {rarityRange(it) && <small className={`rar-tag ${rarityClass(rs.length === 1 ? rs[0] : undefined)}`}>{rarityRange(it)}</small>}
      {it.switchedOff && <OffTag />}
    </>
  )
}

const RARITY_ORDER = ['common', 'uncommon', 'rare', 'very rare', 'legendary']

function HigherLevel({ row, level, lw, onRoll, onUndo, picks, options, onPick, onUnpick, onBase }: {
  row: StartingWealthRow; level: number; lw: Character['levelWealth']
  onRoll: () => void; onUndo: () => void
  picks: { index: number; rarity: string; item?: ItemDef }[]
  options: (rarity: string) => ItemDef[]
  onPick: (rarity: string, itemId: string) => void
  onUnpick: (index: number) => void
  onBase: (index: number, baseId?: string) => void
}) {
  const reg = useContext(RichCtx)!.reg
  const [openSlot, setOpenSlot] = useState<number | null>(null)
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
                    {p ? <>
                      <ItemName item={p.item} open={openSlot === p.index} onToggle={() => setOpenSlot(openSlot === p.index ? null : p.index)} />
                      {p.item?.familyId && needsBase(reg.items[p.item.familyId]) && !p.item.baseId && openSlot !== p.index &&
                        <button className="linkish choose-base" onClick={() => setOpenSlot(p.index)}>choose {baseWord(reg, reg.items[p.item.familyId]).toLowerCase()}</button>}
                      <button className="slot-change" onClick={() => onUnpick(p.index)}>Change</button>
                      {openSlot === p.index && p.item && <div className="slot-details"><ItemDetails item={p.item}>
                        {p.item.familyId && needsBase(reg.items[p.item.familyId]) &&
                          <Configurator reg={reg} fam={{ ...reg.items[p.item.familyId], variants: undefined }} value={{ baseId: p.item.baseId }}
                            onChange={(cfg) => onBase(p.index, cfg.baseId)} />}
                      </ItemDetails></div>}
                    </>
                      : opts.length === 0 ? <span className="muted small">No {r} items in your content yet</span>
                        : (
                          <select value="" onChange={(e) => e.target.value && onPick(r, e.target.value)}>
                            <option value="">Choose {/^[aeiou]/.test(r) ? "an" : "a"} {r} item…</option>
                            {opts.map((o) => { const k = `${o.familyId ?? o.id}|${o.variantId ?? ''}`; return <option key={k} value={k}>{o.name}</option> })}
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

export const RARITIES = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact']
/** A real list price, else the DMG guideline value for magic items. */
const priceCp = (it?: ItemDef) => costCp(it?.cost)

const FLAGS: [string, string, string][] = [
  ['proficient', 'Proficient', 'Hide weapons, armor and tools you are not proficient with'],
  ['nonmagical', 'Non-magical', 'Hide magic items'],
  ['magical', 'Magical', 'Magic items only'],
  ['container', 'Container', 'Things that hold other things: backpacks, pouches, quivers…'],
]
const isMagic = (it: ItemDef) => !!it.rarity || !!it.tags?.includes('magic') || !!it.bonus


/** An item's name with a hover card: stats, cost and full description. */
export const rarityClass = (r?: string) => (r ? `rar rar-${r.toLowerCase().replace(/\s+/g, '-')}` : '')

/** Item name that expands its details on click (D&D Beyond style). Pass open/onToggle to render the
 *  details elsewhere (e.g. a full-width table row); without them it expands inline below the name. */
export function ItemName({ item, open, onToggle }: { item?: ItemDef; open?: boolean; onToggle?: () => void }) {
  const [own, setOwn] = useState(false)
  if (!item) return <strong>?</strong>
  const controlled = onToggle !== undefined
  const isOpen = controlled ? !!open : own
  return (
    <>
      <button type="button" className={`item-name ${isOpen ? 'open' : ''}`} aria-expanded={isOpen}
        onClick={() => (controlled ? onToggle!() : setOwn(!own))}>
        <span className="caret">{isOpen ? '▾' : '▸'}</span><strong className={rarityClass(item.rarity)}>{item.name}</strong>
      </button>
      {!controlled && isOpen && <ItemDetails item={item} />}
    </>
  )
}

export function ItemDetails({ item, title, children }: { item: ItemDef; title?: string; children?: ReactNode }) {
  const ctx = useContext(RichCtx)
  const u = ctx?.comp?.units
  const stats: [string, ReactNode][] = []
  // magic items show no price (the DMG only gives guideline values); real list prices do show
  if (item.cost) stats.push(['Cost', <><Cost cost={item.cost} />{item.bundle ? ` per ${item.bundle}` : ''}</>])
  // 0 shows too: only an item with no weight set leaves it out
  if (item.weight !== undefined) stats.push(['Weight', `${u ? u.weight(item.weight) : `${item.weight} lb`}${item.bundle ? ` per ${item.bundle}` : ''}`])
  if (item.damage) stats.push(['Damage', `${item.damage}${item.bonus ? ` +${item.bonus}` : ''} ${item.damageType ?? ''}${item.versatile ? ` (${item.versatile} two-handed)` : ''}`])
  if (item.ac !== undefined) stats.push(['AC', `${item.type === 'shield' ? '+' : ''}${item.ac}`])
  if (item.range) stats.push(['Range', u ? u.range(item.range) : item.range])
  // each hovers with what it does, where the glossary has it: "two-handed (unless mounted)" by its first words
  const term = (t: string) => { const m = t.match(/^([a-z-]+)(.*)$/i), known = m && Object.values(ctx?.reg.glossary ?? {}).some((g) => g.category === 'rule' && g.name.toLowerCase() === m[1].toLowerCase()); return known ? `[r]${m[1]}[/r]${m[2]}` : t }
  if (item.properties?.length) stats.push(['Properties', <RichText text={item.properties.map(term).join(', ')} />])
  if (item.mastery) stats.push(['Mastery', <RichText text={term(item.mastery)} />])
  if (item.ability) stats.push(['Ability', ctx?.reg.rules.abilities.find((a) => a.id === item.ability)?.name ?? item.ability])
  if (item.utilize) stats.push(['Utilize', item.utilize])
  if (item.craft) stats.push(['Craft', item.craft])
  if (item.food) stats.push(['Food value', `${item.food}${item.bundle ? ` per ${item.bundle}` : ' each'}`])
  const head = [item.category, item.type, item.base].filter(Boolean).join(' · ')
  const magic = item.book === "Dungeon Master's Guide (2024)" && item.link === 'magic-items-a-z'
  const tags = [...new Set([...(item.food ? ['food'] : []), ...(item.tags ?? []).filter((t) => t !== 'focus'), ...(ctx ? focusNames(item, ctx.reg) : [])])]
  return (
    <div className="item-details" onClick={(e) => e.stopPropagation()}>
      {children}
      {title && <strong className={`item-details-title ${rarityClass(item.rarity)}`}>{title}</strong>}
      <div className="item-details-head">
        <span className="tip-cat">{head}</span>
        {item.rarity && <span className={`tip-rarity ${rarityClass(item.rarity)}`}>{item.rarity}{item.attunement ? ` · ${item.attunement}` : ''}</span>}
      </div>
      {stats.length > 0 && <div className="item-stats">{stats.map(([k, v]) => <span key={k}><b>{k}</b> {v}</span>)}</div>}
      {item.contents?.length ? <p className="tip-body">Unpacks into: {item.contents.join(', ')}.</p> : null}
      {item.description && <div className="tip-body pre"><RichDoc text={item.description} /></div>}
      <div className="item-details-foot">
        {tags.length > 0 && <span className="item-tags">{tags.map((t) => <small key={t} className={`tag ${t === 'food' ? 'food-tag' : ''}`}>{t}</small>)}</span>}
        <span className="tip-src"><SourceSuffix book={item.book} page={item.page} link={magic ? `${item.link}#${anchorOf(item.name)}` : item.link} /></span>
      </div>
    </div>
  )
}

/** "Weapon" / "Armor" / "Ammunition": what a base-choice entry is made from. */
export function baseWord(reg: Registry, fam: ItemDef) {
  const b = fam.baseOptions?.length ? reg.items[fam.baseOptions[0]] : undefined
  return b?.type === 'armor' ? 'Armor' : b?.type === 'ammunition' ? 'Ammunition' : b?.type === 'shield' ? 'Shield' : 'Weapon'
}

/** Version and base pickers for an entry with versions / a choice of base item. */
export function Configurator({ reg, fam, value, onChange }: { reg: Registry; fam: ItemDef; value: ItemConfig; onChange: (c: ItemConfig) => void }) {
  const variant = value.variant ?? fam.variants?.[0]?.id
  const bases = (fam.baseOptions ?? []).map((id) => reg.items[id]).filter((b) => b && (!b.switchedOff || b.id === value.baseId))
  const groups = [...new Set(bases.map((b) => b.category ?? b.armorType ?? ''))]
  const word = baseWord(reg, fam)
  return (
    <div className="item-config">
      {hasVersions(fam) && <label>Version
        <select value={variant} onChange={(e) => onChange({ ...value, variant: e.target.value })}>
          {fam.variants!.map((v) => <option key={v.id} value={v.id}>{v.label}{v.rarity ? ` · ${v.rarity}` : ''}{v.cost ? ` · ${v.cost}` : ''}</option>)}
        </select>
      </label>}
      {needsBase(fam) && <label>{word}
        <select value={value.baseId ?? ''} className={value.baseId ? '' : 'unset'} onChange={(e) => onChange({ ...value, baseId: e.target.value || undefined })}>
          <option value="">Choose {/^[AEIOU]/.test(word) ? 'an' : 'a'} {word.toLowerCase()}…</option>
          {groups.map((g) => {
            const opts = bases.filter((b) => (b.category ?? b.armorType ?? '') === g).sort((a, b) => a.name.localeCompare(b.name))
            const list = opts.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)
            return g && groups.length > 1 ? <optgroup key={g} label={g[0].toUpperCase() + g.slice(1)}>{list}</optgroup> : list
          })}
        </select>
      </label>}
    </div>
  )
}

/** Charge tracker: one box per charge (filled = available), or a counter for big pools. */
export function Charges({ it, e, patch }: {
  it: ItemDef
  e: TabProps['char']['inventory'][number]
  patch: (fn: (x: TabProps['char']['inventory'][number]) => void) => void
}) {
  const [restoreN, setRestoreN] = useState('')
  const [lastRoll, setLastRoll] = useState('')
  if (it.pools) return <>{it.pools.map((p) => { const left = chargesLeft(it, e, p.id), max = maxCharges(it, e, p.id)
    if (left === undefined || !max) return null
    return <div key={p.id} className="charges" onClick={(ev) => ev.stopPropagation()}><span className="charges-label">{p.name}</span>
      <span className="pips">{Array.from({ length: max }, (_, i) => <button key={i} className={`pip ${i < left ? 'on' : ''}`} aria-label={`${p.name}: charge ${i + 1}`} title={i < left ? 'Click to spend' : 'Click to restore'}
        onClick={() => patch((x) => { x.spent = setGone(it, x, max - (i < left ? i : i + 1), p.id).spent })} />)}</span>
      {p.regain && <span className="muted small charges-regain">Regains {p.regain} charges daily at dawn</span>}</div> })}</>
  const ch = chargesOf(it)
  if (!ch) return null
  const max = ch.max ?? e.chargesMax
  const used = Math.min(chargesGone(it, e), max ?? Infinity)
  const setUsed = (n: number) => patch((x) => { x.chargesUsed = Math.max(0, Math.min(max ?? n, n)) })
  const restore = () => { const n = Math.floor(+restoreN); if (n > 0) { setUsed(used - n); setRestoreN(''); setLastRoll('') } }
  const regainDice = ch.regain?.match(/\d+d\d+(?: ?[+-] ?\d+)?/)?.[0]
  return (
    <div className="charges" onClick={(ev) => ev.stopPropagation()}>
      <span className="charges-label">{unitsOf(it).replace(/^./, (c) => c.toUpperCase())}</span>
      {max === undefined ? (
        <label className="muted small">Rolled {ch.dice}:
          <input type="number" min={1} className="qty-in" placeholder="max"
            onChange={(ev) => { const v = Math.floor(+ev.target.value); patch((x) => { x.chargesMax = v > 0 ? v : undefined }) }} />
        </label>
      ) : max <= 20 ? (
        <span className="pips">
          {Array.from({ length: max }, (_, i) => {
            const avail = i < max - used
            return <button key={i} className={`pip ${avail ? 'on' : ''}`} aria-label={`Charge ${i + 1}`}
              title={avail ? 'Click to spend' : 'Click to restore'}
              onClick={() => setUsed(avail ? max - i : max - i - 1)} />
          })}
        </span>
      ) : (
        <span className="qty">
          <button onClick={() => setUsed(used + 1)}>−</button>
          <input type="number" className="qty-in" value={max - used} min={0} max={max}
            onChange={(ev) => setUsed(max - Math.floor(+ev.target.value || 0))} />
          <span className="muted small">/ {max}</span>
          <button onClick={() => setUsed(used - 1)}>+</button>
        </span>
      )}
      {ch.dice && e.chargesMax !== undefined && <button className="linkish small" onClick={() => patch((x) => { x.chargesMax = undefined; x.chargesUsed = 0 })}>re-roll max</button>}
      {/* always rendered (hidden when full) so spending a charge never changes the row's size */}
      <span className="charges-restore" style={{ visibility: used > 0 ? 'visible' : 'hidden' }}>
        <input type="number" min={1} max={used || 1} className="qty-in" placeholder="#" value={restoreN}
          onChange={(ev) => setRestoreN(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter') restore() }} />
        <button className="small" onClick={restore} disabled={!(+restoreN > 0)}>Restore</button>
        {regainDice && <button className="small" onClick={() => {
          const n = rollDice(regainDice); setUsed(used - n)
          setLastRoll(used - n > 0 ? `Rolled ${regainDice}: ${n}` : '')
        }} title={ch.regain}>Roll {regainDice}</button>}
        <button className="linkish small" onClick={() => { setUsed(0); setLastRoll('') }}>Restore all</button>
        {/* the last roll only shows while charges are spent; it clears once the item is full again */}
        {lastRoll && used > 0 && <span className="muted small">{lastRoll}</span>}
      </span>
      {ch.regain && <span className="muted small charges-regain">{ch.regain}</span>}
    </div>
  )
}

/** Roll a simple "NdM + K" expression. */
function rollDice(expr: string) {
  const m = expr.replace(/\s/g, '').match(/^(\d+)d(\d+)([+-]\d+)?$/)
  if (!m) return 0
  let t = +(m[3] ?? 0)
  for (let i = 0; i < +m[1]; i++) t += die(+m[2])
  return Math.max(0, t)
}

/** The searchable, filterable item list (Build → Equipment and the Sheet's Add items). `actions` renders each row's buttons. */
/** What to look for to begin with. */
export interface ItemStart { text?: string; type?: string; rarity?: string }
/** The item list's search and filters (type, flags, rarity, source), over any list of items: the catalog or your own inventory. */
export function useItemFilters(reg: Registry, comp: TabProps['comp'] | undefined, allItems: ItemDef[], placeholder = 'Weapon, Longsword, Potion of Healing, finesse…', start: ItemStart = {}) {
  const [q, setQ] = useState(start.text ?? '')
  const [cats, setCats] = useState<Set<string>>(new Set(start.type ? [start.type] : []))
  const [flags, setFlags] = useState<Set<string>>(new Set())
  const [books, setBooks] = useState<Set<string>>(new Set())
  const [rarities, setRarities] = useState<Set<string>>(new Set(start.rarity ? [start.rarity] : []))
  // a price range in GP: empty, no limit; with one set, items without a price aren't shown
  const [minGp, setMinGp] = useState(''), [maxGp, setMaxGp] = useState('')
  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, v: string) => {
    const n = new Set(set)
    if (n.has(v)) n.delete(v)
    else n.add(v)
    setter(n)
  }
  const itemBooks = [...new Set(allItems.map((i) => i.book ?? 'Core Rules'))].sort()
  const proficient = (it: ItemDef) => {
    if (!comp) return true
    const p = comp.proficiencies
    if (it.type === 'weapon') return p.has(`weapon.${it.category}`) || weaponIds(it).some((id) => p.has(`weapon.${id}`))
    if (it.type === 'armor') return !!it.proficient || p.has(`armor.${it.armorType}`)
    if (it.type === 'shield') return p.has('armor.shield')
    if (it.type === 'tool') return p.has(`tool.${it.id}`)
    return true
  }
  const passFlag = (it: ItemDef, f: string) =>
    f === 'proficient' ? proficient(it)
      : f === 'nonmagical' ? !isMagic(it)
        : f === 'magical' ? isMagic(it)
          : f === 'container' ? !!it.tags?.includes('container')
            : true
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const lo = minGp.trim() === '' ? undefined : +minGp * 100, hi = maxGp.trim() === '' ? undefined : +maxGp * 100
  const inPrice = (i: ItemDef) => {
    if (lo === undefined && hi === undefined) return true
    const cp = priceCp(i)
    return cp !== undefined && (lo === undefined || cp >= lo) && (hi === undefined || cp <= hi)
  }
  const pass = (i: ItemDef) => {
    const hay = `${i.name} ${i.type} ${i.category ?? ''} ${raritiesOf(i).join(' ')} ${(i.tags ?? []).join(' ')} ${(i.properties ?? []).join(' ')} ${(i.variants ?? []).map((v) => v.name).join(' ')} ${(i.baseOptions ?? []).map((b) => reg.items[b]?.name).join(' ')}`.toLowerCase()
    return words.every((w) => hay.includes(w))
      && (cats.size === 0 || cats.has(catOf(i)))
      && [...flags].every((f) => passFlag(i, f))
      && (books.size === 0 || books.has(i.book ?? 'Core Rules'))
      && (rarities.size === 0 || raritiesOf(i).some((x) => rarities.has(x)))
      && inPrice(i)
  }
  const shown = allItems.filter(pass).length
  const filtersOn = !!q || !!minGp || !!maxGp || cats.size + flags.size + books.size + rarities.size > 0
  const ui = (
        <div className="item-filters">
          <input className="item-search" type="search" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="lbl">Type</span>
          <div className="filter-chips">
            {ITEM_CATS.map((c) => {
              const n = allItems.filter((i) => catOf(i) === c).length
              return <button key={c} className={`chip ${cats.has(c) ? 'on' : ''}`} disabled={n === 0} onClick={() => toggle(cats, setCats, c)}>{c}{n ? <small> {n}</small> : null}</button>
            })}
          </div>
          <div className="filter-flags">
            {FLAGS.filter(([id]) => comp || id !== 'proficient').map(([id, label, tip]) => (
              <button key={id} title={tip} className={`flag ${flags.has(id) ? 'on' : ''}`} onClick={() => toggle(flags, setFlags, id)}>
                <span className="box" />{label}
              </button>
            ))}
          </div>
          <span className="lbl">Rarity</span>
          <div className="filter-chips">
            {RARITIES.map((r) => {
              const n = allItems.filter((i) => i.rarity?.toLowerCase() === r).length
              return <button key={r} className={`chip rar-chip ${rarityClass(r)} ${rarities.has(r) ? 'on' : ''}`} disabled={n === 0} onClick={() => toggle(rarities, setRarities, r)}>{r}{n ? <small> {n}</small> : null}</button>
            })}
          </div>
          <span className="lbl">Price</span>
          <div className="filter-price">
            <input type="number" min={0} aria-label="Lowest price in GP" placeholder="Any" value={minGp} onChange={(e) => setMinGp(e.target.value)} />
            <span>to</span>
            <input type="number" min={0} aria-label="Highest price in GP" placeholder="Any" value={maxGp} onChange={(e) => setMaxGp(e.target.value)} />
            <span>GP</span>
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
            <span className="muted small">{shown} of {allItems.length} items</span>
            {filtersOn && <button className="linkish" onClick={() => { setQ(''); setCats(new Set()); setFlags(new Set()); setBooks(new Set()); setRarities(new Set()); setMinGp(''); setMaxGp('') }}>Clear filters</button>}
          </div>
        </div>
  )
  return { ui, pass }
}

export function ItemCatalog({ reg, comp, actions, start }: {
  start?: ItemStart
  /** none: no character, so nothing goes by what they're proficient with */
  reg: Registry; comp?: TabProps['comp']
  actions: (it: ItemDef, pv: ItemDef, ctx: { blocked: boolean; choose: () => void }) => ReactNode
}) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggleOpen = (k: string) => setOpen((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const allItems = useMemo(() => offered(reg.items), [reg])
  // choices made in the item list's version / base pickers, per entry
  const [drafts, setDrafts] = useState<Record<string, ItemConfig>>({})
  const preview = (it: ItemDef) => (isConfigurable(it) ? resolveItem(reg, it.id, drafts[it.id]) ?? it : it)
  const [limit, setLimit] = useState(150)
  const f = useItemFilters(reg, comp, allItems, undefined, start)
  const results = allItems.filter(f.pass).sort((a, b) => a.name.localeCompare(b.name))

  return (
    <>
        {f.ui}
        {results.length === 0 && <p className="muted">No items match these filters.</p>}
        <div className="catalog">
          {results.slice(0, limit).map((it) => (
            <div key={it.id} className={`catalog-item ${open.has(it.id) ? 'expanded' : ''}`}>
              <div>
                <ItemName item={it} open={open.has(it.id)} onToggle={() => toggleOpen(it.id)} /> <ItemMeta it={it} />
              </div>
              {actions(it, preview(it), { blocked: needsBase(it) && !drafts[it.id]?.baseId, choose: () => setOpen((o) => new Set(o).add(it.id)) })}
              {open.has(it.id) && <ItemDetails item={preview(it)} title={isConfigurable(it) ? preview(it).name : undefined}>
                {isConfigurable(it) && <Configurator reg={reg} fam={it} value={drafts[it.id] ?? {}} onChange={(cfg) => setDrafts((d) => ({ ...d, [it.id]: cfg }))} />}
              </ItemDetails>}
            </div>
          ))}
          {results.length > limit && <button className="show-more" onClick={() => setLimit(limit + 300)}>Show more ({results.length - limit} more)</button>}
        </div>
    </>
  )
}

/** The shopping cart: add items, override prices, discount or markup, then pay from your coins in one go. `pct`: what the vendor charges, as % of the listed price. */
export function useCart({ char, update, reg, pct = 100 }: Pick<TabProps, 'char' | 'update' | 'reg'> & { pct?: number }) {
  const cart = char.cart ?? []
  const refOf = (it: ItemDef) => (it.familyId ? { itemId: it.familyId, variant: it.variantId, baseId: it.baseId } : { itemId: it.id })
  const sameRef = (a: { itemId: string; variant?: string; baseId?: string }, b: { itemId: string; variant?: string; baseId?: string }) =>
    a.itemId === b.itemId && a.variant === b.variant && a.baseId === b.baseId
  const inCart = (it: ItemDef) => cart.find((l) => sameRef(l, refOf(it)))
  const addToCart = (it: ItemDef) => update((c) => {
    const list = [...(c.cart ?? [])]
    const ref = refOf(it)
    const i = list.findIndex((x) => sameRef(x, ref))
    if (i >= 0) list[i] = { ...list[i], qty: list[i].qty + 1 }
    else list.push({ uid: uid(), ...ref, qty: 1 })
    return { ...c, cart: list }
  })
  const setCart = (fn: (l: NonNullable<TabProps['char']['cart']>) => NonNullable<TabProps['char']['cart']>) =>
    update((c) => ({ ...c, cart: fn(c.cart ?? []) }))
  const lineItem = (l: { itemId: string; variant?: string; baseId?: string }) => resolveItem(reg, l.itemId, l)
  const vendorCp = (it?: ItemDef) => { const cp = priceCp(it); return cp === undefined ? undefined : chargedFor(cp, pct) }
  /** a line's price before anything typed over it */
  const listCp = (l: { itemId: string; variant?: string; baseId?: string }) => vendorCp(lineItem(l)) ?? 0
  const unitCp = (l: { itemId: string; variant?: string; baseId?: string; priceCp?: number }) => l.priceCp ?? listCp(l)
  const subtotal = cart.reduce((n, l) => n + unitCp(l) * l.qty, 0)
  const adjust = char.cartAdjust ?? 0
  const cartTotal = Math.max(0, Math.round(subtotal * (1 + adjust / 100)))
  const checkout = () => { if (pay(char.currency, cartTotal)) alertSound('coins'); update((c) => {
    const next = pay(c.currency, cartTotal)
    if (!next) return c
    c.currency = next
    for (const l of c.cart ?? []) {
      const it = lineItem(l)
      if (it) addToInventory(reg, c.inventory, it, l.qty * (it.bundle || 1))
    }
    c.cart = []
    c.cartAdjust = 0
    return c
  }) }
  const purse = walletCp(char.currency)
  // lines with no list price and no price set yet
  const unpriced = cart.filter((l) => l.priceCp === undefined && priceCp(lineItem(l)) === undefined)
  return { cart, pct, vendorCp, unpriced, inCart, addToCart, setCart, lineItem, listCp, unitCp, subtotal, adjust, cartTotal, checkout, purse }
}
export type CartApi = ReturnType<typeof useCart>

export function CartView({ update, shop }: Pick<TabProps, 'update'> & { shop: CartApi }) {
  const { cart, pct, unpriced, setCart, lineItem, listCp, unitCp, subtotal, adjust, cartTotal, checkout, purse } = shop
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggleOpen = (k: string) => setOpen((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n })
  if (!cart.length) return <section className="card cart cart-empty"><h2>Cart</h2><p className="muted">Nothing in the cart yet.</p></section>
  return (
        <section className="card cart">
          <h2>Cart <small className="muted">{((n) => `${n} item${n === 1 ? "" : "s"}`)(cart.reduce((n, l) => n + l.qty, 0))}</small></h2>
          <table className="inv cart-table">
            <thead><tr><th>Item</th><th>Qty</th><th>Price each (GP, per bundle for ammunition)</th><th className="num">Line</th><th /></tr></thead>
            <tbody>
              {cart.map((l) => {
                const it = lineItem(l)
                const overridden = l.priceCp !== undefined && l.priceCp !== listCp(l)
                return (
                  <Fragment key={l.uid}>
                  <tr className={it && open.has(l.uid) ? 'expanded' : ''}>
                    <td>{it ? <><ItemName item={it} open={open.has(l.uid)} onToggle={() => toggleOpen(l.uid)} /> <ItemMeta it={it} /></> : <strong>{l.itemId}</strong>}</td>
                    <td className="qty">
                      <button title={l.qty <= 1 ? 'Take out of the cart' : undefined} onClick={() => setCart((xs) => (l.qty <= 1 ? xs.filter((x) => x.uid !== l.uid) : xs.map((x) => (x.uid === l.uid ? { ...x, qty: x.qty - 1 } : x))))}>−</button>
                      <span title={it?.bundle ? `${l.qty} bundle${l.qty === 1 ? '' : 's'} of ${it.bundle}` : undefined}>{it?.bundle ? `${l.qty * it.bundle}` : l.qty}</span>
                      <button onClick={() => setCart((xs) => xs.map((x) => (x.uid === l.uid ? { ...x, qty: x.qty + 1 } : x)))}>+</button>
                    </td>
                    <td>
                      <input type="number" min={0} step={0.01} className={`price-in ${overridden ? 'changed' : ''} ${unpriced.includes(l) ? 'needs-price' : ''}`}
                        value={unpriced.includes(l) ? '' : unitCp(l) / 100} placeholder={unpriced.includes(l) ? 'Price?' : undefined} autoFocus={unpriced.includes(l)}
                        onChange={(e) => { if (e.target.value === '') return; const v = Math.max(0, Math.round(+e.target.value * 100)); setCart((xs) => xs.map((x) => (x.uid === l.uid ? { ...x, priceCp: v } : x))) }} />
                      {overridden && <button className="linkish" onClick={() => setCart((xs) => xs.map((x) => (x.uid === l.uid ? { ...x, priceCp: undefined } : x)))}>reset</button>}
                    </td>
                    <td className="num">{unpriced.includes(l) ? <span className="muted">—</span> : <Cp cp={unitCp(l) * l.qty} />}</td>
                    <td><button className="danger" title="Take out of the cart" onClick={() => setCart((xs) => xs.filter((x) => x.uid !== l.uid))}>✕</button></td>
                  </tr>
                  {it && open.has(l.uid) && <tr className="details-row"><td colSpan={5}><ItemDetails item={it} /></td></tr>}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
          <div className="cart-foot">
            <label className="cart-adjust">Discount / markup
              <span className="row">
                <input type="number" step={5} value={adjust} onChange={(e) => update((c) => ({ ...c, cartAdjust: +e.target.value || 0 }))} />%
              </span>
              <small className="muted">{adjust < 0 ? `${-adjust}% off` : adjust > 0 ? `${adjust}% markup` : 'Negative for a discount, positive for a markup'}</small>
            </label>
            <div className="cart-sum">
              <div><span className="muted">Subtotal{pct !== 100 && !cart.some((l) => l.priceCp !== undefined) ? ` at ${pct}%` : ''}</span> <Cp cp={subtotal} /></div>
              {adjust !== 0 && <div><span className="muted">{adjust < 0 ? 'Discount' : 'Markup'}</span> {adjust < 0 ? '−' : '+'}<Cp cp={Math.abs(cartTotal - subtotal)} /></div>}
              <div className="cart-total"><span className="muted">Total</span> <Cp cp={cartTotal} /></div>
              <div className="muted small">You have {formatCp(purse)}{cartTotal > purse ? ` · ${formatCp(cartTotal - purse)} short` : ''}</div>
              {unpriced.length > 0 && <div className="small bad-text">Set a price for {unpriced.length === 1 ? 'the item' : `${unpriced.length} items`} with no price first</div>}
              <span className="row">
                <button onClick={() => update((c) => ({ ...c, cart: [], cartAdjust: 0 }))}>Empty cart</button>
                <button className="good" disabled={cartTotal > purse || unpriced.length > 0} onClick={checkout}>Buy for {formatCp(cartTotal)}</button>
              </span>
            </div>
          </div>
        </section>
  )
}

/** Free-text things you carry that aren't items ("Letter from my sister"): name, notes, quantity. */
export function PossessionsEditor({ char, update }: Pick<TabProps, 'char' | 'update'>) {
  const possessions = char.possessions ?? []
  const setPossessions = (list: NonNullable<TabProps['char']['possessions']>) => update((c) => ({ ...c, possessions: list }))
  return (
    <>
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
    </>
  )
}
