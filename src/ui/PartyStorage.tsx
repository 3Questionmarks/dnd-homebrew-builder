import { useState } from 'react'
import type { Campaign } from '../online/campaigns'
import { deleteBase, saveBase } from '../online/party'
import { storageData, STORAGE, type Base, type StorageData, type StorageKind } from '../online/stash'
import { ask } from './Ask'
import { SheetFields, sheetToSave } from './StorageSheet'
import { SidePanel, useCampaignView } from './PartyStash'
import { useTask } from './useTask'

const KINDS = Object.entries(STORAGE) as [StorageKind, (typeof STORAGE)[StorageKind]][]
const REACH: [StorageData['reach'], string][] = [['with', 'Travels with the party'], ['anywhere', 'Reachable from anywhere'], ['there', 'Only when marked within reach']]

/** Add storage, or change what's there. */
export function StoragePanel({ campaign: c, base, onClose }: { campaign: Campaign; base?: Base; onClose: () => void }) {
  const { comp } = useCampaignView(c), t = useTask(), [name, setName] = useState(base?.name ?? '')
  const [d, setD] = useState<StorageData>(base ? storageData(base) : { kind: 'place', reach: 'there' }), put = (p: Partial<StorageData>) => setD({ ...d, ...p })
  const [was] = useState(d.sheet)
  const save = () => void t.run(async () => {
    const { label, limit, block, text, pic: _pic, sheet, ...rest } = d
    void _pic
    // damage it took while this was open stays, unless its Hit Points were changed here
    const hp = base && storageData(base).sheet?.hp, own = sheet && sheet.hp === was?.hp && hp !== undefined ? { ...sheet, hp } : sheet, extra = await sheetToSave(c, { ...d, sheet: own }, base)
    await saveBase(c.id, base?.id ?? null, name.trim(), base?.reachable ?? true, { ...rest, ...extra, ...(d.kind === 'other' && label?.trim() && { label: label.trim() }), ...(limit !== undefined && { limit, ...(block && { block }) }), ...(text?.trim() && { text: text.trim() }) })
  }).then((ok) => { if (ok) onClose() })
  const remove = async () => {
    if (await ask({ title: `Remove ${base!.name}?`, yes: 'Remove', danger: true, body: <p>What's there stays in the party inventory, with nobody.</p> })) void t.run(() => deleteBase(c.id, base!.id)).then((ok) => { if (ok) onClose() })
  }
  return (
    <SidePanel title={base?.name ?? 'Add storage'} onClose={onClose}>
      <form id="storage-form" className="sinv-edit" onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="wide"><span className="lbl">Type</span><div className="filter-chips">{KINDS.map(([id, k]) => <button key={id} type="button" aria-pressed={d.kind === id} className={`chip ${d.kind === id ? 'on' : ''}`} onClick={() => put({ kind: id, reach: k.reach })}>{k.name}</button>)}</div></div>
        <label className={d.kind === 'other' ? '' : 'wide'}>Name<input required autoFocus={!base} maxLength={60} placeholder={STORAGE[d.kind].eg} value={name} onChange={(e) => setName(e.target.value)} /></label>
        {d.kind === 'other' && <label>Your own type<input maxLength={40} value={d.label ?? ''} onChange={(e) => put({ label: e.target.value })} /></label>}
        <label>Weight limit ({comp.units.weightUnit})<input type="number" min={0} step="any" placeholder="None" value={d.limit === undefined ? '' : Math.round(comp.units.weightValue(d.limit) * 100) / 100}
          onChange={(e) => put({ limit: e.target.value === '' ? undefined : Math.max(0, +e.target.value) / (comp.units.weightValue(1) || 1) })} /></label>
        {d.limit !== undefined && <label>Over the limit<select value={d.block ? 'block' : 'warn'} onChange={(e) => put({ block: e.target.value === 'block' })}><option value="warn">Warn</option><option value="block">Don't allow</option></select></label>}
        <label className="wide">Reach<select value={d.reach} onChange={(e) => put({ reach: e.target.value as StorageData['reach'] })}>{REACH.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="wide">Description<textarea rows={3} maxLength={4000} value={d.text ?? ''} onChange={(e) => put({ text: e.target.value })} /></label>
      </form>
      {'notes' in c && <SheetFields campaign={c} data={d} put={(p) => setD((x) => ({ ...x, ...p }))} />}
      <div className="row mt"><button form="storage-form" className="good" disabled={t.busy || !name.trim()}>{base ? 'Save' : 'Add'}</button>{base && <button className="danger" disabled={t.busy} onClick={() => void remove()}>Remove</button>}</div>
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </SidePanel>
  )
}
