import { useEffect, useState } from 'react'
import type { Computed } from '../engine/compute'
import type { ItemDef, Registry } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { editCustom, listCustoms, type CustomKept } from '../online/party'
import { may } from '../online/stash'
import { uid } from '../state'
import { ItemCatalog, rarityClass } from './EquipmentTab'
import { BodyEdit } from './ItemBody'
import { ItemActions } from './ItemActions'
import { ItemSlot } from './ItemSlot'
import { SidePanel, useCampaignView } from './PartyStash'
import { useTask } from './useTask'

const TYPES = ['gear', 'weapon', 'armor', 'shield', 'wondrous', 'potion', 'scroll', 'ring', 'rod', 'staff', 'wand', 'consumable', 'food', 'tool']
const RARITIES = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact']
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

/** A made-up item: only the name is needed. */
export function CustomForm({ reg, start, comp, busy, label, onSave, onCancel }: { reg: Registry; start?: ItemDef; comp: Computed; busy: boolean; label: string; onSave: (it: ItemDef) => Promise<boolean>; onCancel?: () => void }) {
  const empty: ItemDef = { id: '', name: '', type: 'gear' }, [it, setIt] = useState<ItemDef>(start ?? empty)
  const put = (p: Partial<ItemDef>) => setIt({ ...it, ...p }), types = TYPES.includes(it.type) ? TYPES : [it.type, ...TYPES]
  return (
    <form className="custom-item sinv-edit" onSubmit={(e) => { e.preventDefault(); void onSave({ ...it, id: start?.id ?? `custom_${uid()}`, name: it.name.trim(), cost: it.cost?.trim() || undefined, description: it.description?.trim() || undefined }).then((ok) => { if (ok && !start) setIt(empty) }) }}>
      <label className="wide">Name<input required maxLength={80} value={it.name} onChange={(e) => put({ name: e.target.value })} /></label>
      <label>Type<select value={it.type} onChange={(e) => put({ type: e.target.value })}>{types.map((t) => <option key={t} value={t}>{cap(t)}</option>)}</select></label>
      <label>Rarity<select value={it.rarity ?? ''} onChange={(e) => put({ rarity: e.target.value || undefined })}><option value="">None</option>{RARITIES.map((r) => <option key={r} value={r}>{cap(r)}</option>)}</select></label>
      <label>Weight ({comp.units.weightUnit})<input type="number" min={0} step="any" value={it.weight === undefined ? '' : Math.round(comp.units.weightValue(it.weight) * 100) / 100} onChange={(e) => put({ weight: e.target.value === '' ? undefined : Math.max(0, +e.target.value) / (comp.units.weightValue(1) || 1) })} /></label>
      <label>Value<input placeholder="15 gp" maxLength={40} value={it.cost ?? ''} onChange={(e) => put({ cost: e.target.value })} /></label>
      <ItemSlot it={it} reg={reg} comp={comp} set={(k, v) => put({ [k]: v })} />
      <label>Crafting time (hours)<input type="number" min={0} step="any" placeholder="By the rules" title="Used where the rule for items' own crafting times is on" value={it.craftHours ?? ''} onChange={(e) => put({ craftHours: e.target.value === '' ? undefined : Math.max(0, +e.target.value || 0) })} /></label>
      <BodyEdit it={it} set={(body) => put({ body })} />
      <ItemActions abilities={reg.rules.abilities} it={it} set={put} />
      <div className="wide row"><button className="good" disabled={busy || !it.name.trim()}>{label}</button>{onCancel && <button type="button" onClick={onCancel}>Cancel</button>}</div>
    </form>
  )
}

/** In a custom item's panel: change it, or (the DM) swap it for a proper item wherever it is. */
export function CustomTools({ campaign: c, item, onDone }: { campaign: Campaign; item: ItemDef; onDone?: () => void }) {
  const { reg, comp } = useCampaignView(c), [mode, setMode] = useState<'edit' | 'swap' | null>(null), t = useTask()
  if (!may(c, 'custom_edit')) return null
  const go = async (to: Parameters<typeof editCustom>[2]) => { const ok = await t.run(() => editCustom(c.id, item.id, to)); if (ok) { setMode(null); onDone?.() } return ok }
  return (
    <section className="custom-tools">
      <div className="row"><button className={mode === 'edit' ? 'on' : ''} aria-pressed={mode === 'edit'} onClick={() => setMode(mode === 'edit' ? null : 'edit')}>Edit</button>
        {c.is_dm && <button className={mode === 'swap' ? 'on' : ''} aria-pressed={mode === 'swap'} onClick={() => setMode(mode === 'swap' ? null : 'swap')}>Swap for a proper item</button>}</div>
      {t.error && <p className="err" role="alert">{t.error}</p>}
      {mode === 'edit' && <CustomForm reg={reg} start={item} comp={comp} busy={t.busy} label="Save" onSave={(custom) => go({ custom })} />}
      {mode === 'swap' && <ItemCatalog reg={reg} comp={comp} actions={(_it, pv, { blocked, choose }) => <span className="buy-actions">{blocked ? <button onClick={choose}>Choose</button>
        : <button className="good" disabled={t.busy} onClick={() => void go(pv.familyId ? { itemId: pv.familyId, ...(pv.variantId && { variant: pv.variantId }), ...(pv.baseId && { baseId: pv.baseId }) } : { itemId: pv.id })}>Swap</button>}</span>} />}
    </section>
  )
}

/** Every custom item in the campaign, for the DM. */
export function CustomsPanel({ campaign: c, onClose }: { campaign: Campaign; onClose: () => void }) {
  const [list, setList] = useState<CustomKept[]>(), [open, setOpen] = useState<string>(), { run, error } = useTask(), id = c.id
  const load = () => void run(async () => setList(await listCustoms(id)))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [id])
  return (
    <SidePanel title="Custom items" onClose={onClose}>
      {error && <p className="err" role="alert">{error}</p>}
      {list?.length === 0 && <p className="muted">There aren't any.</p>}
      {list?.map(({ custom: it, places }) => <div key={it.id} className="custom-row">
        <button className="linkish" aria-expanded={open === it.id} onClick={() => setOpen(open === it.id ? undefined : it.id)}><b className={`sinv-name ${rarityClass(it.rarity)}`}>{it.name}</b></button> <span className="muted small">{places.join(', ')}</span>
        {open === it.id && <>{it.description && <p>{it.description}</p>}<CustomTools campaign={c} item={it} onDone={() => { setOpen(undefined); load() }} /></>}
      </div>)}
    </SidePanel>
  )
}
