import { useState } from 'react'
import { attuneFirst, becomes, busyWith, identify, identifyNow, identifyTime, mysteries, queueOf, stopIdentifying } from '../engine/attunement'
import { marked, marksOf } from '../engine/odd'
import { passTime } from '../engine/clock'
import { itemOf, type Computed } from '../engine/compute'
import { resolveItem } from '../engine/items'
import type { Character, InventoryEntry, ItemDef, Registry } from '../engine/types'
import { isBase, LOOKS, refOf, UNIDENTIFIED, unidentifiedItem, type RealItem } from '../engine/unidentified'
import type { Campaign } from '../online/campaigns'
import { useUndecided } from '../online/identify'
import { addLoot, identifyItem, removeLoot, revealItem, setUnidentified } from '../online/party'
import { useOwnCampaigns } from '../online/view'
import { uid } from '../state'
import { useAccess } from './access'
import { ask } from './Ask'
import { AttuneBar, span } from './Attune'
import type { TabProps } from './common'
import { CustomForm } from './CustomItem'
import { ItemCatalog, rarityClass } from './EquipmentTab'
import { useCampaignView } from './PartyStash'
import { useTask } from './useTask'

export interface Real { item: RealItem; name: string }
/** What the DM's answer for a new one is kept under. */
export const secretOf = (e: InventoryEntry) => e.unid?.id ?? e.odd![0]
/** Whether this is the DM, who can say what unidentified items really are. */
export const dmKnows = (c?: Campaign) => !!c?.is_dm && !!c.things?.unidentified
/** What it really is, for the DM. */
export const realName = (c: Campaign, e: InventoryEntry) => {
  if (!dmKnows(c)) return undefined
  if (e.unid) return c.things!.unidentified![e.unid.id]?.name
  return disguises(c, e).map(({ name, n }) => (e.qty > 1 ? `${n} of ${e.qty}: ${name}` : name)).join(', ') || undefined
}
/** For the DM: the pieces of this that aren't what they look like, by their mark. */
const disguises = (c: Campaign, e: InventoryEntry) => (dmKnows(c) ? marksOf(e).flatMap(([mark, n]) => { const real = c.things!.unidentified![mark]; return real ? [{ mark, n, ...real }] : [] }) : [])
/** The campaign a sheet is in. */
export const useCampaignOf = (reg: Registry) => useOwnCampaigns().campaigns.find((c) => c.id === reg.party?.campaign)

/** What a real item looks like while nobody knows what it is: what it's made from, or its kind and the word for it in its name. */
export function looksLike(it: ItemDef, reg: Registry): { base?: string; kind?: string; look?: string } {
  const base = it.baseId ?? Object.values(reg.items).filter((b) => isBase(b) && new RegExp(`\\b${b.name.replace(/[^\w ]/g, '.')}\\b`, 'i').test(it.name)).sort((a, b) => b.name.length - a.name.length)[0]?.id
  if (base && reg.items[base] && isBase(reg.items[base]) && ['weapon', 'magic weapon', 'armor', 'magic armor', 'shield', 'ammunition'].includes(it.type)) return { base }
  const kind = LOOKS.find(([t]) => t === it.type)?.[0] ?? 'wondrous'
  const word = kind === 'wondrous' ? /\b(cloak|cape|mantle|hat|cap|helm|helmet|headband|circlet|crown|mask|goggles|lenses|amulet|necklace|periapt|medallion|brooch|pendant|talisman|scarab|bracers|gloves|gauntlets|boots|slippers|belt|girdle|robe|bag|rope|carpet|figurine|horn|cube|sphere|orb|gem|ioun stone|deck|book|tome|manual|bottle|flask|decanter|lantern|broom|mirror|dust|chime|instrument|quiver|haversack)\b/i.exec(it.name)?.[0] : undefined
  return { kind, ...(word ? { look: word[0].toUpperCase() + word.slice(1).toLowerCase() } : {}) }
}

/** Pick the item it really is, or make one up. */
export function PickReal({ reg, comp, busy = false, onPick }: { reg: Registry; comp: Computed; busy?: boolean; onPick: (r: Real, it: ItemDef) => Promise<boolean> | void }) {
  const [made, setMade] = useState(false)
  return <div className="unid-pick">
    <div className="seg add-mode"><button type="button" className={made ? '' : 'on'} onClick={() => setMade(false)}>Items</button><button type="button" className={made ? 'on' : ''} onClick={() => setMade(true)}>Custom item</button></div>
    {made ? <CustomForm reg={reg} comp={comp} busy={busy} label="Choose" onSave={async (custom) => await onPick({ item: { custom }, name: custom.name }, custom) ?? true} />
      : <ItemCatalog reg={reg} comp={comp} actions={(_it, pv, { blocked, choose }) => <span className="buy-actions"><button className={blocked ? '' : 'good'} disabled={busy} onClick={() => (blocked ? choose() : void onPick({ item: refOf(pv), name: pv.name }, pv))}>Choose</button></span>} />}
  </div>
}

/** A new unidentified item. `dm`: what it really is can be picked too. */
export function UnidentifiedForm({ reg, comp, dm, busy, label, onAdd }: { reg: Registry; comp: Computed; dm: boolean; busy: boolean; label: string; onAdd: (e: InventoryEntry, real?: Real) => Promise<boolean> }) {
  const [as, setAs] = useState('kind:wondrous'), [look, setLook] = useState(''), [qty, setQty] = useState(1), [real, setReal] = useState<Real>(), [picking, setPicking] = useState(false), [like, setLike] = useState<{ on: boolean; to?: Real }>({ on: false })
  const bases = Object.values(reg.items).filter((i) => isBase(i) && !i.switchedOff).sort((a, b) => a.name.localeCompare(b.name))
  const [how, id] = [as.slice(0, 4), as.slice(5)], unid = { ...(how === 'base' ? { base: id } : { kind: id }), ...(look.trim() ? { look: look.trim() } : {}) }
  const pick = (r: Real, it: ItemDef) => { const l = looksLike(it, reg); setReal(r); setPicking(false); setAs(l.base ? `base:${l.base}` : `kind:${l.kind}`); setLook(l.look ?? '') }
  const other = dm && like.on
  const add = () => void onAdd(other ? marked({ uid: uid(), ...like.to!.item, qty }).entry : { uid: uid(), itemId: UNIDENTIFIED, qty, unid: { id: crypto.randomUUID(), ...unid } }, real).then((ok) => { if (ok) { setReal(undefined); setLike({ on: like.on }); setLook(''); setQty(1) } })
  const many = <label>How many<input type="number" min={1} max={other ? 100 : 1000} value={qty} onChange={(e) => setQty(Math.min(other ? 100 : 1000, Math.max(1, Math.floor(+e.target.value || 1))))} /></label>
  return (
    <section className="unid-form">
      {dm && <div className="row wrap"><span className="lbl">What it is</span><b>{real?.name ?? 'Not decided'}</b><span className="spacer" />
        <button aria-expanded={picking} onClick={() => setPicking(!picking)}>{picking ? 'Cancel' : real ? 'Change' : 'Choose'}</button>{real && !picking && <button onClick={() => setReal(undefined)}>Clear</button>}</div>}
      {picking ? <PickReal reg={reg} comp={comp} onPick={pick} /> : <>
        {dm && <div className="row wrap"><span className="lbl">Looks like</span><div className="seg"><button type="button" className={other ? '' : 'on'} onClick={() => setLike({ ...like, on: false })}>Unidentified</button><button type="button" className={other ? 'on' : ''} onClick={() => { setLike({ ...like, on: true }); setQty(Math.min(100, qty)) }}>Another item</button></div></div>}
        {other ? like.to ? <>
          <div className="row wrap"><b>{like.to.name}</b><span className="spacer" /><button onClick={() => setLike({ on: true })}>Change</button></div>
          <div className="sinv-edit">{many}</div>
          <div className="row wrap">{!real && <span className="muted small">Choose what it is first.</span>}<span className="spacer" /><button className="good" disabled={busy || !real} onClick={add}>{label}</button></div>
        </> : <PickReal reg={reg} comp={comp} onPick={(r) => setLike({ on: true, to: r })} /> : <>
        <div className="sinv-edit">
          <label>Looks like<select value={as} onChange={(e) => setAs(e.target.value)}>
            <optgroup label="Kind of item">{LOOKS.map(([k, name]) => <option key={k} value={`kind:${k}`}>{name}</option>)}</optgroup>
            {[['Weapons', ['weapon']], ['Armor', ['armor', 'shield']], ['Ammunition', ['ammunition']]].map(([name, types]) => <optgroup key={name as string} label={name as string}>{bases.filter((b) => types.includes(b.type)).map((b) => <option key={b.id} value={`base:${b.id}`}>{b.name}</option>)}</optgroup>)}
          </select></label>
          <label>Called<input maxLength={40} placeholder={(how === 'base' ? reg.items[id]?.name : LOOKS.find(([k]) => k === id)?.[1]) ?? ''} value={look} onChange={(e) => setLook(e.target.value)} /></label>
          {many}
        </div>
        <div className="row wrap"><span>{unidentifiedItem({ id: '', ...unid }, (x) => resolveItem(reg, x)).name}</span><span className="spacer" /><button className="good" disabled={busy} onClick={add}>{label}</button></div>
        </>}
      </>}
    </section>
  )
}

/** The form on a sheet. */
export function AddUnidentified({ reg, comp, update }: Pick<TabProps, 'reg' | 'comp' | 'update'>) {
  const c = useCampaignOf(reg), t = useTask()
  return <><UnidentifiedForm reg={reg} comp={comp} dm={dmKnows(c)} busy={t.busy} label="Add" onAdd={(e, real) => t.run(async () => {
    if (real) await setUnidentified(c!.id, secretOf(e), real.item, real.name)
    update((x) => ({ ...x, inventory: [...x.inventory, e] }))
  })} />{t.error && <p className="err" role="alert">{t.error}</p>}</>
}

/** For the DM: what it really is, wherever it's kept. `character`: whose sheet it's on, by its online id. */
export function DmIdentify({ campaign: c, e, character = null, reg, comp }: { campaign: Campaign; e: InventoryEntry; character?: string | null; reg?: Registry; comp?: Computed }) {
  const v = useCampaignView(c), r = reg ?? v.reg, t = useTask(), [picking, setPicking] = useState(false), id = e.unid!.id, real = c.things?.unidentified?.[id]
  if (!dmKnows(c)) return null
  const reveal = () => identifyItem(c.id, character, e.uid, itemOf(r, e)?.name ?? '')
  const pick = async (x: Real) => {
    // its player already knows what it does, so there's nothing to keep back
    const ok = await t.run(async () => { await setUnidentified(c.id, id, x.item, x.name); if (e.unid!.done) await reveal() })
    if (ok) setPicking(false)
    return ok
  }
  const rarity = real && itemOf(r, real.item)?.rarity
  return (
    <section className="unid-dm">
      <div className="row wrap"><span className="lbl">What it is</span><b className={rarityClass(rarity)}>{real?.name ?? 'Not decided'}</b><small className="tag">DM only</small><span className="spacer" />
        {real && !picking && <button className="good" disabled={t.busy} onClick={() => void t.run(reveal)}>Identify now</button>}
        <button disabled={t.busy} aria-expanded={picking} onClick={() => setPicking(!picking)}>{picking ? 'Cancel' : real ? 'Change' : 'Choose'}</button></div>
      {picking && <PickReal reg={r} comp={comp ?? v.comp} busy={t.busy} onPick={pick} />}
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </section>
  )
}

/** For the DM: which pieces of this aren't what they look like, and what they are. In a loot `list`, it can be made to look like something else. */
export function DmDisguise({ campaign: c, e, character = null, list, reg, comp }: { campaign: Campaign; e: InventoryEntry; character?: string | null; list?: string; reg?: Registry; comp?: Computed }) {
  const v = useCampaignView(c), r = reg ?? v.reg, t = useTask(), [picking, setPicking] = useState<string>(), all = disguises(c, e), name = itemOf(r, e)?.name ?? ''
  if (!dmKnows(c) || e.unid || e.project) return null
  const done = (ok: boolean) => { if (ok) setPicking(undefined); return ok }
  const change = (mark: string) => (x: Real) => t.run(() => setUnidentified(c.id, mark, x.item, x.name)).then(done)
  // what it is goes first and the old one last, so nothing is lost if the connection is
  const disguise = (x: Real) => t.run(async () => {
    const { entry, mark } = marked({ ...e, custom: undefined, variant: undefined, baseId: undefined, itemId: undefined, edits: undefined, chargesUsed: undefined, chargesMax: undefined, ...x.item })
    await setUnidentified(c.id, mark, e.custom ? { custom: e.custom } : { itemId: e.itemId, ...(e.variant && { variant: e.variant }), ...(e.baseId && { baseId: e.baseId }) }, name)
    await addLoot(list!, [entry], null, false)
    await removeLoot(list!, e.uid, null, null)
  }).then(done)
  const like = itemOf(r, e)?.looksLike, to = like ? resolveItem(r, r.itemAlias[like]?.itemId ?? like, { variant: r.itemAlias[like]?.variant }) : undefined
  const plain = !!list && !all.length && Number.isInteger(e.qty) && e.qty <= 100 && v.st.options.unidentified !== false
  if (!all.length && !plain) return null
  return (
    <section className="unid-dm">
      {all.map(({ mark, n, name: is, item }) => <div key={mark}>
        <div className="row wrap"><span className="lbl">{e.qty > 1 ? `${n} of ${e.qty} is really` : 'Really'}</span><b className={rarityClass(itemOf(r, item)?.rarity)}>{is}</b><small className="tag">DM only</small><span className="spacer" />
          {picking !== mark && <button className="good" disabled={t.busy} onClick={() => void t.run(() => revealItem(c.id, character, e.uid, mark, false, name))}>Reveal now</button>}
          <button disabled={t.busy} aria-expanded={picking === mark} onClick={() => setPicking(picking === mark ? undefined : mark)}>{picking === mark ? 'Cancel' : 'Change'}</button></div>
        {picking === mark && <PickReal reg={r} comp={comp ?? v.comp} busy={t.busy} onPick={change(mark)} />}
      </div>)}
      {plain && <><div className="row wrap">{to && !picking && <button className="good" disabled={t.busy} onClick={() => void disguise({ item: refOf(to), name: to.name })}>Make it look like a {to.name}</button>}<button disabled={t.busy} aria-expanded={!!picking} onClick={() => setPicking(picking ? undefined : 'new')}>{picking ? 'Cancel' : 'Make it look like another item'}</button></div>
        {picking && <PickReal reg={r} comp={comp ?? v.comp} busy={t.busy} onPick={disguise} />}</>}
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </section>
  )
}
/** The same on a player's sheet, opened by the DM. */
export function SheetDisguise({ reg, comp, e }: Pick<TabProps, 'reg' | 'comp'> & { e: InventoryEntry }) {
  const c = useCampaignOf(reg)
  return c && dmKnows(c) ? <DmDisguise campaign={c} e={e} character={reg.party!.character} reg={reg} comp={comp} /> : null
}

/** Whether what it is has yet to come from the campaign, or is the player's to pick. */
function useOpen(e: InventoryEntry, reg: Registry): 'ask' | 'pick' {
  const undecided = useUndecided(e), c = useCampaignOf(reg)
  return c?.things && !undecided ? 'ask' : 'pick'
}

/** In an unidentified item's panel: find out what it is. */
export function Identify({ char, reg, comp, update, e }: Pick<TabProps, 'char' | 'reg' | 'comp' | 'update'> & { e: InventoryEntry }) {
  const c = useCampaignOf(reg), theirs = useAccess(), open = useOpen(e, reg), [picking, setPicking] = useState(false)
  const list = busyWith(char), at = list.find((a) => a.identify && a.uid === e.uid), dm = dmKnows(c), study = mysteries(char, reg)
  const go = (fn: (x: Character) => Character) => () => update(fn)
  const now = async () => {
    if (c && !dm && !await ask({ title: 'Identify it now?', yes: 'Identify', body: <p>This can't be undone, and the party's history shows it.</p> })) return
    update((x) => identifyNow(x, e.uid))
  }
  return <>
    {dm && c && <DmIdentify campaign={c} e={e} character={reg.party!.character} reg={reg} comp={comp} />}
    {!e.unid!.done ? <div className="attune-row"><span className="attune-going">
      {at ? <><AttuneBar a={at} waits={queueOf(char)[0]?.uid !== at.uid} />
        {!reg.campaign?.time && <button onClick={go((x) => passTime(attuneFirst(x, e.uid), at.need - at.done, reg))}>Pass {span(at.need - at.done)}</button>}
        <button onClick={go((x) => stopIdentifying(x, e.uid))}>Cancel</button></>
        : study && <button onClick={go((x) => identify(x, reg, e.uid))}>Identify <small>{span(identifyTime(char, reg))}</small></button>}
      {!(dm && c!.things!.unidentified![e.unid!.id]) && <button onClick={() => void now()}>Identify now</button>}</span></div>
      : dm ? null : open === 'ask' || theirs ? <p className="muted small">{theirs ? 'Identified. Its player can choose what it is.' : "Identified. What it is shows once you're online."}</p>
        : <><button className="good" aria-expanded={picking} onClick={() => setPicking(!picking)}>{picking ? 'Cancel' : 'Choose what it is'}</button>
          {picking && <PickReal reg={reg} comp={comp} onPick={(r) => { update((x) => becomes(x, reg, e.uid, r.item)) }} />}</>}
  </>
}

/** In the inventory list: how far along it is. */
export function IdentifyTag({ e, char }: { e: InventoryEntry; char: Character }) {
  const list = busyWith(char), at = list.find((a) => a.identify && a.uid === e.uid)
  return at ? <AttuneBar a={at} waits={queueOf(char)[0]?.uid !== at.uid} /> : e.unid?.done ? <small className="block choose-base">identified: choose what it is</small> : null
}
