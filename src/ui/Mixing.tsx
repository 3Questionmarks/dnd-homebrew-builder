import { useState } from 'react'
import { itemOf } from '../engine/compute'
import { roll } from '../engine/dice'
import { drinkOf, mixAt, mixRow, picksOne } from '../engine/mixing'
import { marked, marksOf } from '../engine/odd'
import type { Character, InventoryEntry, ItemDef, MixPart, MixStep, Registry } from '../engine/types'
import { refOf } from '../engine/unidentified'
import type { Campaign } from '../online/campaigns'
import { setUnidentified } from '../online/party'
import { dmKnows } from './Identify'
import { useTask } from './useTask'

type Mix = NonNullable<ItemDef['mix']>
const range = (a: number, b: number) => { const f = (n: number) => (n === 100 ? '00' : String(n).padStart(2, '0')); return a === b ? f(a) : `${f(a)}–${f(b)}` }
const short = (s: string) => (s.length > 90 ? `${s.slice(0, 87).trimEnd()}…` : s)
/** Roll on the Potion Miscibility table. */
export function rollStep(reg: Registry): { step: MixStep; n: number } {
  const n = roll('1d100', '').total, row = mixAt(reg, n)
  return { n, step: { row: row?.id ?? 'both', ...(picksOne(row) ? { which: roll('1d2', '').total === 1 ? 'old' : 'new' } : {}) } }
}
const WHICH = { one: 'Loses its effect', double: 'Is doubled', forever: 'Is permanent' } as Record<string, string>

/** One result of mixing: rolled, chosen, or not known yet. */
export function StepPick({ reg, step, set, old, now, unknown }: { reg: Registry; step?: MixStep; set: (s?: MixStep) => void; /** what was there, and what's added */ old: string; now: string; unknown: string }) {
  const row = mixRow(reg, step?.row)
  return (
    <div className="mix-step">
      <div className="row wrap"><button type="button" onClick={() => set(rollStep(reg).step)}>Roll</button>
        <select aria-label="Result" value={step?.row ?? ''} onChange={(e) => set(e.target.value ? { row: e.target.value, ...(picksOne(mixRow(reg, e.target.value)) ? { which: 'old' } : {}) } : undefined)}>
          <option value="">{unknown}</option>{(reg.rules.potionMix ?? []).map((r) => <option key={r.id} value={r.id}>{range(r.from, r.to)} {short(r.text)}</option>)}</select></div>
      {row && <p className="small">{row.text}</p>}
      {step && picksOne(row) && <div className="row wrap"><span>{WHICH[row!.does]}</span><select aria-label={WHICH[row!.does]} value={step.which} onChange={(e) => set({ ...step, which: e.target.value as 'old' })}><option value="old">{old}</option><option value="new">{now}</option></select></div>}
    </div>
  )
}

/** Asked when you drink one potion while another still works. */
export function MixAsk({ reg, old, now, onChange }: { reg: Registry; old: string; now: string; onChange: (s: MixStep | undefined, note: string) => void }) {
  const [step, setStep] = useState<MixStep>(), [note, setNote] = useState('')
  return <>
    <p>{old} still {old.includes(' and ') ? 'work' : 'works'} on you.</p>
    <StepPick reg={reg} step={step} set={(s) => { setStep(s); onChange(s, note) }} old={old} now={now} unknown="Roll when I drink it" />
    <label className="mix-note">Notes<textarea rows={2} maxLength={1000} value={note} onChange={(e) => { setNote(e.target.value); onChange(step, e.target.value) }} /></label>
  </>
}

const partFrom = (it: ItemDef): MixPart => ({ ...refOf(it), name: it.name })
/** What's in a Mixed Potion and what came of it. */
function MixEdit({ reg, mix, set, char, take }: { reg: Registry; mix: Mix; set: (m: Mix) => void; /** whose potions can go in */ char?: Character; take?: (uid: string) => void }) {
  const { parts, steps } = mix
  const own = char?.inventory.flatMap((e) => { const it = e.unid ? undefined : itemOf(reg, e); return it?.type === 'potion' && !it.mix && drinkOf(it) ? [{ e, it }] : [] }) ?? []
  const all = Object.values(reg.items).filter((i) => i.type === 'potion' && !i.mix && !i.switchedOff).flatMap((i) => (i.variants?.length ? i.variants.map((v) => ({ ref: v.id, name: v.name ?? i.name })) : [{ ref: i.id, name: i.name }])).sort((a, b) => a.name.localeCompare(b.name))
  // with another in it, what came before still stands, and the new one's result is open
  const add = (p: MixPart) => set({ ...mix, parts: [...parts, p], steps: steps && parts.length ? undefined : steps })
  const step = (i: number, s?: MixStep) => { const next = [...(steps ?? [])]; if (s) next[i] = s; else next.length = i; set({ ...mix, steps: next.some(Boolean) ? next : undefined }) }
  return <>
    {parts.map((p, i) => <div key={i}>
      <div className="row wrap"><b>{p.name}</b><span className="spacer" /><button type="button" className="link danger" aria-label={`Take out ${p.name}`} onClick={() => set({ ...mix, parts: parts.filter((_, j) => j !== i), steps: undefined })}>✕</button></div>
      {i > 0 && (i === 1 || steps?.[i - 2]) && <StepPick reg={reg} step={steps?.[i - 1]} set={(s) => step(i - 1, s)} old={parts.slice(0, i).map((x) => x.name).join(' and ')} now={p.name} unknown="Unknown: rolled when it's drunk" />}
    </div>)}
    <div className="row wrap">
      {own.length > 0 && <select aria-label="Pour in one of your potions" value="" onChange={(ev) => { const x = own.find((o) => o.e.uid === ev.target.value)!; take?.(x.e.uid); add({ ...partFrom(x.it), ...(x.e.custom || x.e.edits ? { itemId: undefined, variant: undefined, custom: x.it } : {}) }) }}><option value="">Pour in one of yours…</option>{own.map((o) => <option key={o.e.uid} value={o.e.uid}>{o.it.name}</option>)}</select>}
      <select aria-label="Add any potion" value="" onChange={(ev) => { const a = all.find((x) => x.ref === ev.target.value)!, to = reg.itemAlias[a.ref] ?? { itemId: a.ref }; add({ itemId: to.itemId, ...(to.variant ? { variant: to.variant } : {}), name: a.name }) }}><option value="">Add any potion…</option>{all.map((a) => <option key={a.ref} value={a.ref}>{a.name}</option>)}</select></div>
    <label className="mix-note">Notes<textarea rows={2} maxLength={1000} placeholder="Which poison, or what's permanent" value={mix.note ?? ''} onChange={(e) => set({ ...mix, note: e.target.value || undefined })} /></label>
  </>
}
const complete = (m: Mix) => m.parts.length < 2 || m.steps?.length === m.parts.length - 1
const open = (m: Mix): Mix => ({ parts: m.parts })

/** In a Mixed Potion's panel. A DM can keep what came of it to themselves until it's drunk or they reveal it. */
export function MixRow({ reg, it, e, set, char, take, campaign: c }: { reg: Registry; it: ItemDef; e: InventoryEntry; set: (e: InventoryEntry) => void | Promise<unknown>; char?: Character; take?: (uid: string) => void; campaign?: Campaign }) {
  const dm = dmKnows(c), mark = dm ? marksOf(e).find(([m]) => c!.things!.unidentified![m]?.item.custom?.mix)?.[0] : undefined, kept = mark ? c!.things!.unidentified![mark]!.item.custom!.mix : undefined
  const [draft, setDraft] = useState<Mix>(), [secret, setSecret] = useState(true), t = useTask()
  if (!it.mix) return null
  const now = kept ?? it.mix, mix = draft ?? now, hides = dm && (!!kept || (secret && (!!mix.steps || !!mix.note)))
  const plain = (m: Mix): InventoryEntry => ({ ...e, edits: { ...e.edits, mix: m } })
  const save = () => t.run(async () => {
    if (hides) {
      const own = marksOf(e), at = own.length ? { entry: e, marks: own.map(([m]) => m) } : (({ entry, mark: m }) => ({ entry, marks: [m] }))(marked(e))
      for (const m of at.marks) await setUnidentified(c!.id, m, { custom: { ...it, mix } }, it.name)
      await set({ ...plain(open(mix)), odd: at.entry.odd })
    } else await set(plain(mix))
  }).then((ok) => { if (ok) setDraft(undefined) })
  // a player's own changes at once; the DM's when saved, since they may not be for everyone
  const change = (m: Mix) => (dm ? setDraft(m) : void set(plain(m)))
  return (
    <section className="item-traits mix">
      <div className="row wrap"><b>What's in it</b>{kept && <small className="tag">DM only</small>}</div>
      <MixEdit {...{ reg, mix, char }} set={change} take={take} />
      {!complete(mix) && !!mix.steps && <p className="muted small">The rest is rolled when it's drunk.</p>}
      {dm && draft && <div className="row wrap">{!kept && (!!draft.steps || !!draft.note) && <button type="button" className={secret ? 'on' : ''} aria-pressed={secret} onClick={() => setSecret(!secret)}>Hide the result from players</button>}<span className="spacer" />
        <button type="button" className="good" disabled={t.busy} onClick={() => void save()}>Save</button><button type="button" disabled={t.busy} onClick={() => setDraft(undefined)}>Undo</button></div>}
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </section>
  )
}
