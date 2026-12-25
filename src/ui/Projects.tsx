import { useMemo, useState } from 'react'
import { coinOf, costCp, CURRENCIES, formatCp, pay, walletCp } from '../engine/coins'
import { compute, itemOf } from '../engine/compute'
import { passTime } from '../engine/clock'
import { profName } from '../engine/describe'
import { bookCraft, bookNeeds, bookTraining, canWork, carried, conditionPct, dayHours, dueCp, hoursOf, isDone, lacking, learn, materialsCp, missing, mySpeed, needs, openProjects, otherDue, required, setProject, speedOf, timeLeft, totalCp, useCarried as takeCarried, workHours, workLeft, workOn } from '../engine/projects'
import type { Character, ItemDef, Project, ProjectMaterial, Registry, Work } from '../engine/types'
import { campaignOf, useCampaigns } from '../online/campaigns'
import { uid } from '../state'
import { ask } from './Ask'
import { Cp } from './Coin'
import { CustomForm } from './CustomItem'
import { addToInventory, ItemCatalog, rarityClass } from './EquipmentTab'
import { SidePanel } from './PartyStash'
import { knownProfs } from './tools'

// Projects: what a character makes, enchants or works on in downtime, and picking how many hours go into them.

type Update = (fn: (c: Character) => Character) => void
const KINDS: [Project['kind'], string][] = [['craft', 'Crafting'], ['enchant', 'Enchanting'], ['train', 'Training'], ['other', 'Other']]
const num = (v: string, max = 1e6) => Math.min(max, Math.max(0, +v || 0))
const pctText = (n: number) => `×${Math.round(n) / 100}`
const days = (n: number) => `${n.toLocaleString()} day${n === 1 ? '' : 's'}`
const hours = (n: number) => `${hoursOf(n)} hour${Math.round(n * 100) === 100 ? '' : 's'}`

/** Why the character can't work on it, if they can't. */
function lackText(char: Character, reg: Registry, p: Project) {
  const l = lacking(char, reg, p)
  return [l.profs.length && `Not proficient: ${l.profs.join(', ')}`, l.tools.length && `No tools: ${l.tools.join(', ')}`].filter(Boolean).join('. ')
}
/** How much work is left at the speed it's going. */
function leftText(char: Character, reg: Registry, p: Project) {
  const h = timeLeft(char, reg, p), a = dayHours(char, reg), lack = lackText(char, reg, p)
  if (h && lack) return lack
  return !h ? 'Done' : !Number.isFinite(h) ? 'Nobody is working on it' : `${hours(h)} of work left${h > a ? `, ${days(Math.ceil(h / a - 1e-6))}` : ''}`
}
function Progress({ p }: { p: Project }) {
  return <span className="proj-bar" role="progressbar" aria-label={`${p.name || 'Project'}: work done`} aria-valuemin={0} aria-valuemax={p.hours} aria-valuenow={p.done}><i style={{ width: `${p.hours ? Math.min(100, (p.done / p.hours) * 100) : 0}%` }} /><span>{hoursOf(p.done)} of {hours(p.hours)}</span></span>
}

const start = (char: Character, reg: Registry): Project => ({ id: `w${uid()}`, name: '', kind: 'craft', hours: dayHours(char, reg), done: 0 })

/** Notes → Projects: the list, and the one that's open. */
export function ProjectsTab({ char, update, reg }: { char: Character; update: Update; reg: Registry }) {
  const [openId, setOpen] = useState<string>(), [old, setOld] = useState(false), all = char.projects ?? [], list = all.filter((p) => !!p.finished === old), open = all.find((p) => p.id === openId)
  const add = () => { const p = start(char, reg); update((c) => ({ ...c, projects: [p, ...(c.projects ?? [])] })); setOld(false); setOpen(p.id) }
  return (
    <div className="quests projects">
      <div className="q-list">
        <div className="row" style={{ alignItems: 'center' }}>
          <span className="seg">{([[false, 'Under way'], [true, 'Finished']] as const).map(([v, l]) => <button key={l} className={old === v ? 'on' : ''} aria-pressed={old === v} onClick={() => setOld(v)}>{l} ({all.filter((p) => !!p.finished === v).length})</button>)}</span>
          <button className="primary" onClick={add}>+ Project</button>
        </div>
        {!list.length && <p className="muted small">{old ? 'No finished projects.' : 'No projects under way.'}</p>}
        {list.map((p) => <button key={p.id} className={`q-item ${p.id === openId ? 'on' : ''}`} onClick={() => setOpen(p.id)}>
          <b>{p.name || 'Untitled project'}</b><small className="muted">{KINDS.find(([k]) => k === p.kind)?.[1]}{!p.finished && ` · ${leftText(char, reg, p)}`}</small>
          {!p.finished && <Progress p={p} />}
          {!p.finished && needs(p).length > 0 && <small className="warn-text">Still needed: {needs(p).join(', ')}</small>}
        </button>)}
      </div>
      {open && <ProjectEditor key={open.id} {...{ char, update, reg }} project={open} onGone={() => setOpen(undefined)} />}
    </div>
  )
}

/** Everything about one project. */
export function ProjectEditor({ char, update, reg, project: p, onGone }: { char: Character; update: Update; reg: Registry; project: Project; onGone: () => void }) {
  const day = dayHours(char, reg), [unit, setUnit] = useState<'days' | 'hours'>(p.hours % day ? 'hours' : 'days'), per = unit === 'days' ? day : 1
  const [pick, setPick] = useState<'item' | 'material' | null>(null), [work, setWork] = useState(day), list = useCampaigns(), campaign = campaignOf(char.id, list)
  const set = (x: Partial<Project>) => update((c) => setProject(c, p.id, (y) => ({ ...y, ...x })))
  const gold = coinOf('gp') ?? CURRENCIES[0], purse = walletCp(char.currency), makes = p.makes && itemOf(reg, p.makes)
  const helpers = p.helpers ?? [], setHelper = (id: string, x: Partial<(typeof helpers)[number]>) => set({ helpers: helpers.map((h) => (h.id === id ? { ...h, ...x } : h)) })
  const lack = lacking(char, reg, p), training = p.kind === 'train', plans = training && p.learns ? bookTraining(p.learns.key, char, reg) : []
  const materials = p.materials ?? [], setMat = (id: string, x: Partial<ProjectMaterial>) => set({ materials: materials.map((m) => (m.id === id ? { ...m, ...x } : m)) })
  const book = makes && bookCraft(makes, p.makes!.qty), asBook = book && p.hours === book.days * day && totalCp(p) === book.cp
  const buy = (cp: number, fn: (x: Project) => Project) => update((c) => { const left = pay(c.currency, cp); return left ? setProject({ ...c, currency: left }, p.id, fn) : c })
  const all = (x: Project): Project => ({ ...x, paid: (x.paid ?? 0) + otherDue(x), materials: x.materials?.map((m) => (m.cost ? { ...m, have: Math.max(m.qty, m.have ?? 0) } : m)) })
  const cant = (cp: number) => (purse < cp ? `You have ${formatCp(purse)}` : undefined)
  const choose = (it: ItemDef, qty: number) => {
    const made: Character['inventory'] = []
    addToInventory(reg, made, it, 1)
    const rule = bookCraft(it, qty), takes = bookNeeds(it, reg), fresh = !p.done && !p.makes && !materials.length && p.cost === undefined
    set({ makes: { ...made[0], qty }, name: p.name || it.name, ...(takes.length ? { requires: takes } : {}), ...(fresh && it.rarity ? { kind: 'enchant' } : {}), ...(rule && fresh ? { hours: rule.days * day, cost: rule.cp } : {}) })
    if (rule && fresh) setUnit('days')
    setPick(null)
  }
  const finish = async () => {
    const lack = needs(p), due = dueCp(p)
    if ((lack.length || due) && !await ask({ title: 'Finish it anyway?', yes: 'Finish', body: <>{lack.length > 0 && <p>Still needed: {lack.join(', ')}.</p>}{due > 0 && <p>Still to pay: {formatCp(due)}.</p>}</> })) return
    update((c) => {
      const x = c.projects?.find((y) => y.id === p.id)
      if (!x || x.finished) return c
      const inventory = structuredClone(c.inventory), it = x.kind !== 'train' && x.makes && itemOf(reg, x.makes)
      if (it && x.makes?.custom) inventory.push({ ...x.makes, uid: uid() })
      else if (it) addToInventory(reg, inventory, it, x.makes!.qty)
      const next = setProject({ ...c, inventory }, p.id, (y) => ({ ...y, finished: true }))
      return x.kind === 'train' && x.learns ? learn(next, reg, x.learns) : next
    })
  }
  const remove = async () => {
    if ((p.done || p.materials?.length || p.name) && !await ask({ title: `Delete ${p.name || 'this project'}?`, yes: 'Delete', danger: true, body: <p>What you've paid and used for it isn't given back.</p> })) return
    update((c) => { const left = (c.projects ?? []).filter((x) => x.id !== p.id); return { ...c, projects: left.length ? left : undefined } }); onGone()
  }
  if (p.finished) return (
    <div className="q-edit">
      <b className="proj-title">{p.name || 'Untitled project'}</b>
      <p className="muted small">{hours(p.hours)}{totalCp(p) > 0 && <> · <Cp cp={totalCp(p)} /></>}{training ? p.learns && ` · ${p.learns.name}` : makes && ` · ${p.makes!.qty > 1 ? `${p.makes!.qty} × ` : ''}${makes.name}`}</p>
      {p.notes && <p className="proj-notes">{p.notes}</p>}
      <div className="row"><button onClick={() => set({ finished: undefined })}>Reopen</button><button className="danger" onClick={() => void remove()}>Delete</button></div>
    </div>
  )
  return (
    <div className="q-edit">
      <div className="row"><input className="q-name" placeholder="Project name" aria-label="Project name" maxLength={80} value={p.name} onChange={(e) => set({ name: e.target.value })} />
        <span className="seg">{KINDS.map(([k, l]) => <button key={k} className={p.kind === k ? 'on' : ''} aria-pressed={p.kind === k} onClick={() => set({ kind: k })}>{l}</button>)}</span></div>
      {training ? <div className="row wrap proj-makes"><span className="field-label">Learns</span>
        <ProfSelect {...{ char, reg }} label="What it teaches" value={p.learns?.key ?? ''} unknown name={p.learns?.name} set={(key, name) => {
          const plan = bookTraining(key, char, reg)[0], fresh = !p.done && !p.learns && p.cost === undefined
          set({ learns: key ? { key, name } : undefined, ...(key && (!p.name || p.name === p.learns?.name) ? { name } : {}), ...(key && fresh ? { hours: plan.days * day } : {}) })
          if (key && fresh) setUnit('days')
        }} />
        <input aria-label="Trainer" placeholder="Trainer" className="proj-trainer" maxLength={80} value={p.trainer ?? ''} onChange={(e) => set({ trainer: e.target.value || undefined })} />
        {plans.filter((b) => p.hours !== b.days * day || totalCp(p) !== b.cp).map((b) => <button key={b.from} onClick={() => { set({ hours: b.days * day, cost: b.cp || undefined }); setUnit('days') }}>As in {b.from}: {days(b.days)}{b.cp > 0 && `, ${formatCp(b.cp)}`}</button>)}</div>
      : <div className="row wrap proj-makes"><span className="field-label">Makes</span>
        {makes && <><input type="number" aria-label="How many it makes" min={1} max={9999} value={p.makes!.qty} onChange={(e) => set({ makes: { ...p.makes!, qty: Math.max(1, Math.floor(num(e.target.value, 9999))) } })} /><b className={rarityClass(makes.rarity)}>{makes.name}</b></>}
        <button onClick={() => setPick('item')}>{makes ? 'Change' : 'Choose an item'}</button>{makes && <button onClick={() => set({ makes: undefined })}>Remove</button>}
        {book && !asBook && <button onClick={() => { set({ hours: book.days * day, cost: book.cp }); setUnit('days') }}>As in D&D 2024: {days(book.days)}, {formatCp(book.cp)}</button>}</div>}
      {!training && <Requires {...{ char, reg }} groups={p.requires ?? []} set={(requires) => set({ requires: requires.length ? requires : undefined })} />}
      {(lack.profs.length > 0 || lack.tools.length > 0) && <p className="warn-text small">{lackText(char, reg, p)}.</p>}
      {(lack.tools.length > 0 || p.tools) && !training && <div className="row"><button className={p.tools ? 'on' : ''} aria-pressed={!!p.tools} onClick={() => set({ tools: p.tools ? undefined : true })}>Borrowing the tools</button></div>}

      <h4>Time</h4>
      <Progress p={p} />
      <div className="proj-fields">
        <label>Base time<span className="row tight"><input type="number" min={0} step="any" value={+(p.hours / per).toFixed(2)} onChange={(e) => set({ hours: num(e.target.value) * per })} />
          <select aria-label="Unit" title={`A day is ${hoursOf(day)} hours of work`} value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)}><option value="days">days</option><option value="hours">hours</option></select></span></label>
        <label>Hours done<input type="number" min={0} max={p.hours} step="any" value={+p.done.toFixed(2)} onChange={(e) => set({ done: num(e.target.value, p.hours) })} /></label>
      </div>
      <div className="row wrap"><span className="field-label">Conditions</span><span className="seg">{([['poor', 'Poor'], [undefined, 'Normal'], ['optimal', 'Optimal']] as const).map(([k, l]) => <button key={l} className={p.conditions === k ? 'on' : ''} aria-pressed={p.conditions === k} onClick={() => set({ conditions: k })}>{l}{k && ` ${pctText(conditionPct(char, reg, { ...p, conditions: k }))}`}</button>)}</span>
        <input aria-label="Where it's worked on" placeholder={training ? 'Where, e.g. a library' : 'Where, e.g. a workshop'} maxLength={80} value={p.place ?? ''} onChange={(e) => set({ place: e.target.value || undefined })} /></div>
      <div className="proj-people">
        <div className="proj-person"><span>You</span><SpeedInput value={mySpeed(char, reg, p)} set={(n) => set({ speed: n === mySpeed(char, reg, { ...p, speed: undefined }) ? undefined : n })} /></div>
        {!training && helpers.map((h) => <div key={h.id} className={`proj-person ${h.away ? 'away' : ''}`}><input aria-label="Helper's name" placeholder="Helper" maxLength={60} list={`help-${p.id}`} value={h.name} onChange={(e) => setHelper(h.id, { name: e.target.value })} />
          <SpeedInput value={h.speed} set={(speed) => setHelper(h.id, { speed })} />
          <button className={h.away ? '' : 'on'} aria-pressed={!h.away} onClick={() => setHelper(h.id, { away: h.away ? undefined : true })}>Helping</button>
          {required(char, reg, p).length > 0 && <button className={h.skilled ? 'on' : ''} aria-pressed={!!h.skilled} title="Without it their help doesn't count" onClick={() => setHelper(h.id, { skilled: h.skilled ? undefined : true })}>Proficient</button>}
          <button className="linkish" aria-label={`Remove ${h.name || 'helper'}`} onClick={() => set({ helpers: helpers.filter((x) => x.id !== h.id) })}>✕</button></div>)}
        <datalist id={`help-${p.id}`}>{campaign?.members.filter((m) => m.character !== list.ids[char.id]).map((m) => <option key={m.character} value={m.name} />)}</datalist>
        {!training && <button onClick={() => set({ helpers: [...helpers, { id: uid(), name: '', speed: 1 }] })}>+ Helper</button>}
      </div>
      {canWork(char, reg, p) && <p className="small"><b>{hours(speedOf(char, reg, p))}</b> done for each hour worked. {leftText(char, reg, p)}.</p>}

      <h4>Cost</h4>
      <div className="proj-fields"><label>Total ({gold.short})<input type="number" min={0} step="any" placeholder={`${materialsCp(p) / gold.cp}`} value={p.cost === undefined ? '' : +(p.cost / gold.cp).toFixed(2)} onChange={(e) => set({ cost: e.target.value === '' ? undefined : Math.round(num(e.target.value, 1e8) * gold.cp) })} /></label>
        <div><span className="field-label">Still to pay</span><span className="row"><Cp cp={dueCp(p)} />{dueCp(p) > 0 && <button disabled={!!cant(dueCp(p))} title={cant(dueCp(p))} onClick={() => buy(dueCp(p), all)}>Pay it all</button>}</span></div></div>
      {p.cost !== undefined && materialsCp(p) > p.cost && <p className="warn-text small">The materials alone come to {formatCp(materialsCp(p))}.</p>}
      {materials.length > 0 && <div className="proj-mats">{materials.map((m) => {
        const lack = missing(m), cost = lack * (m.cost ?? 0), bag = lack ? carried(char, reg, m).reduce((n, e) => n + e.qty, 0) : 0
        return <div key={m.id} className={`proj-mat ${lack ? '' : 'got'}`}>
          <div className="row wrap"><input className="proj-mat-name" aria-label="Material" placeholder="Material" maxLength={80} value={m.name} onChange={(e) => setMat(m.id, { name: e.target.value })} />
            <button className={m.special ? 'on' : ''} aria-pressed={!!m.special} title="It has to be found" onClick={() => setMat(m.id, { special: m.special ? undefined : true })}>Special</button>
            <button className="linkish" aria-label={`Remove ${m.name || 'material'}`} onClick={() => set({ materials: materials.filter((x) => x.id !== m.id) })}>✕</button></div>
          <div className="row wrap">
            <label>Have<input type="number" min={0} value={m.have ?? 0} onChange={(e) => setMat(m.id, { have: Math.floor(num(e.target.value)) || undefined })} /></label>
            <label>of<input type="number" min={1} value={m.qty} onChange={(e) => setMat(m.id, { qty: Math.max(1, Math.floor(num(e.target.value))) })} /></label>
            <label>{gold.short} each<input type="number" min={0} step="any" value={m.cost === undefined ? '' : +(m.cost / gold.cp).toFixed(2)} onChange={(e) => setMat(m.id, { cost: e.target.value === '' ? undefined : Math.round(num(e.target.value, 1e8) * gold.cp) })} /></label>
            {bag > 0 && <button onClick={() => update((c) => takeCarried(c, p.id, m.id, reg))}>Use {Math.min(bag, lack)} from your inventory</button>}
            {cost > 0 && <button disabled={!!cant(cost)} title={cant(cost)} onClick={() => buy(cost, (x) => ({ ...x, materials: x.materials!.map((y) => (y.id === m.id ? { ...y, have: y.qty } : y)) }))}>Buy for {formatCp(cost)}</button>}</div>
          {m.special && <input aria-label="Where to find it" placeholder="Where to find it" maxLength={300} value={m.where ?? ''} onChange={(e) => setMat(m.id, { where: e.target.value || undefined })} />}
        </div>
      })}</div>}
      <div className="row wrap"><button onClick={() => set({ materials: [...materials, { id: uid(), name: '', qty: 1 }] })}>+ Material</button>
        <button onClick={() => set({ materials: [...materials, { id: uid(), name: '', qty: 1, special: true }] })}>+ Special material</button><button onClick={() => setPick('material')}>+ From the item list</button></div>

      <h4>Notes</h4>
      <textarea aria-label="Notes" rows={3} maxLength={5000} value={p.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} />
      <div className="row wrap proj-acts">
        {isDone(p) ? <button className="on" onClick={() => void finish()}>{training && p.learns ? `Finish and learn ${p.learns.name}` : makes && !training ? 'Finish and add to inventory' : 'Finish'}</button>
          : <><label className="row tight"><input type="number" aria-label="Hours to work" min={1} max={24} value={work} onChange={(e) => setWork(Math.max(1, Math.floor(num(e.target.value, 24))))} /></label>
            <button className="on" disabled={!speedOf(char, reg, p)} onClick={() => update((c) => workOn(reg.campaign?.time ? c : passTime(c, work * 3600, reg), [{ id: p.id, hours: work }], reg))}>Work {hours(work)}</button>
            {reg.campaign?.time && <span className="muted small">Party time doesn't move.</span>}</>}
        <span className="spacer" /><button className="danger" onClick={() => void remove()}>Delete</button></div>
      {pick === 'item' && <ItemPicker {...{ char, reg }} title="What does it make?" custom={(it) => { set({ makes: { uid: uid(), custom: it, qty: 1 }, name: p.name || it.name }); setPick(null) }} choose={(it) => choose(it, it.bundle || 1)} onClose={() => setPick(null)} />}
      {pick === 'material' && <ItemPicker {...{ char, reg }} title="Add a material" choose={(it) => { const cp = priceOf(it); set({ materials: [...materials, { id: uid(), name: it.name, qty: 1, ...(cp !== undefined ? { cost: cp } : {}) }] }); setPick(null) }} onClose={() => setPick(null)} />}
    </div>
  )
}
/** The price of one, in copper. */
const priceOf = (it: ItemDef) => { const cp = costCp(it.cost); return cp === undefined ? undefined : Math.ceil(cp / (it.bundle || 1)) }

function SpeedInput({ value, set }: { value: number; set: (n: number) => void }) {
  return <label className="row tight">Speed ×<input type="number" min={0} max={100} step={0.5} value={value} onChange={(e) => set(num(e.target.value, 100))} /></label>
}

/** Skills, tools and (to learn) languages. `unknown`: only what the character isn't proficient in yet. */
function ProfSelect({ char, reg, label, value, name, unknown, set }: { char: Character; reg: Registry; label: string; value: string; name?: string; unknown?: boolean; set: (key: string, name: string) => void }) {
  const comp = useMemo(() => compute(char, reg), [char, reg])
  const groups: [string, { key: string; name: string }[]][] = [['Skills', comp.skills.map((s) => ({ key: `skill.${s.id}`, name: s.name }))], ['Tools', knownProfs('tool', reg)], ...(unknown ? [['Languages', knownProfs('language', reg)] as [string, { key: string; name: string }[]]] : [])]
  const shown = groups.map(([g, l]) => [g, l.filter((x) => x.key === value || !unknown || !['prof', 'expertise'].includes(comp.profLevel(x.key)))] as const), all = shown.flatMap(([, l]) => l)
  return (
    <select aria-label={label} value={value} onChange={(e) => set(e.target.value, all.find((x) => x.key === e.target.value)?.name ?? '')}>
      <option value="">{unknown ? 'Choose' : 'None'}</option>
      {value && !all.some((x) => x.key === value) && <option value={value}>{name ?? profName(value, reg)}</option>}
      {shown.map(([g, l]) => l.length > 0 && <optgroup key={g} label={g}>{l.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</optgroup>)}
    </select>
  )
}
/** The proficiencies a project takes: rows that are all needed, each with one or more that will do. */
function Requires({ char, reg, groups, set }: { char: Character; reg: Registry; groups: string[][]; set: (g: string[][]) => void }) {
  const put = (i: number, g: string[]) => set(g.length ? groups.map((x, j) => (j === i ? g : x)) : groups.filter((_, j) => j !== i))
  return (
    <div className="proj-needs"><span className="field-label">Proficiency needed</span>
      {groups.map((g, i) => <div key={i} className="row wrap">
        {g.map((k, j) => <span key={j} className="row tight">{j > 0 && <span className="muted small">or</span>}
          <ProfSelect {...{ char, reg }} label="Proficiency needed" value={k} set={(key) => put(i, key ? g.map((x, n) => (n === j ? key : x)) : g.filter((_, n) => n !== j))} /></span>)}
        <button className="linkish" onClick={() => put(i, [...g, spare(g)])}>+ or</button></div>)}
      <button onClick={() => set([...groups, [spare(groups.flat())]])}>+ Proficiency</button>
    </div>
  )
}
/** Something to start a new pick from that isn't there yet. */
const spare = (g: string[]) => ['skill.arcana', 'skill.nature', 'tool.smiths_tools', 'tool.tinkers_tools'].find((k) => !g.includes(k)) ?? 'skill.arcana'

function ItemPicker({ char, reg, title, choose, custom, onClose }: { char: Character; reg: Registry; title: string; choose: (it: ItemDef) => void; custom?: (it: ItemDef) => void; onClose: () => void }) {
  const comp = useMemo(() => compute(char, reg), [char, reg]), [own, setOwn] = useState(false)
  return (
    <SidePanel title={title} onClose={onClose}>
      {custom && <div className="seg add-mode"><button className={own ? '' : 'on'} onClick={() => setOwn(false)}>Items</button><button className={own ? 'on' : ''} onClick={() => setOwn(true)}>Custom item</button></div>}
      {own ? <CustomForm comp={comp} busy={false} label="Choose" onSave={async (it) => { custom!(it); return true }} />
        : <ItemCatalog reg={reg} comp={comp} actions={(_it, pv, { blocked, choose: version }) => <span className="buy-actions"><button className="good" onClick={() => (blocked ? version() : choose(pv))}>Choose</button></span>} />}
    </SidePanel>
  )
}

/**
 * How many hours go into which projects, up to `max` together. `days`: each day, for so many days; without it, in one rest.
 * With `update`, projects can be added and opened from here.
 */
export function WorkPicker({ char, reg, update, work, set, max, days: n }: { char: Character; reg: Registry; update?: Update; work: Work[]; set: (w: Work[]) => void; max: number; days?: number }) {
  const [openId, setOpen] = useState<string>(), list = openProjects(char), open = char.projects?.find((p) => p.id === openId), of = (id: string) => work.find((w) => w.id === id)?.hours ?? 0
  const total = workHours(work.filter((w) => list.some((p) => p.id === w.id && canWork(char, reg, p))))
  const put = (id: string, h: number) => set([...work.filter((w) => w.id !== id && w.hours > 0 && list.some((p) => p.id === w.id)), ...(h > 0 ? [{ id, hours: h }] : [])])
  const add = () => { const p = start(char, reg); update!((c) => ({ ...c, projects: [p, ...(c.projects ?? [])] })); setOpen(p.id) }
  return (
    <div className="work-pick">
      {list.map((p) => {
        const h = of(p.id), free = canWork(char, reg, p) ? Math.max(0, max - total + h) : 0, speed = speedOf(char, reg, p), got = h * speed * (n ?? 1), end = Math.min(p.hours, p.done + got), day = n && got >= workLeft(p) - 0.01 ? Math.ceil(workLeft(p) / (h * speed) - 1e-3) : 0
        return <div key={p.id} className="work-row">
          <span className="work-name">{update ? <button type="button" onClick={() => setOpen(p.id)}>{p.name || 'Untitled project'}</button> : <b>{p.name || 'Untitled project'}</b>}
            <small className="muted">{h > 0 ? `${hoursOf(p.done)} → ${hoursOf(end)} of ${hours(p.hours)}${day ? `, done on day ${day}` : ''}` : leftText(char, reg, p)}</small>
            {needs(p).length > 0 && <small className="warn-text">Still needed: {needs(p).join(', ')}</small>}</span>
          <label className="row tight"><input type="number" aria-label={`Hours on ${p.name || 'project'}${n ? ' each day' : ''}`} min={0} max={free} value={h} onChange={(e) => put(p.id, Math.min(free, num(e.target.value, 24)))} /> h{n ? ' a day' : ''}</label>
          <button type="button" disabled={h >= free} onClick={() => put(p.id, free)}>Max</button>
        </div>
      })}
      <div className="row wrap">{list.length > 0 && <span className={`small ${total > max ? 'warn-text' : 'muted'}`}>{hoursOf(total)} of {hours(max)}{n ? ' a day' : ''}</span>}
        {update && <button type="button" onClick={add}>+ Project</button>}</div>
      {update && open && <SidePanel title="Project" onClose={() => setOpen(undefined)}><ProjectEditor {...{ char, update, reg }} project={open} onGone={() => setOpen(undefined)} /></SidePanel>}
    </div>
  )
}
/** The picked hours that still can be worked: for projects that are there, and no more than `max` together. */
export function fitWork(char: Character, reg: Registry, work: Work[] | undefined, max: number): Work[] | undefined {
  let left = max
  const out = (work ?? []).filter((w) => openProjects(char).some((p) => p.id === w.id && canWork(char, reg, p))).map((w) => { const h = Math.min(w.hours, left); left -= h; return { id: w.id, hours: h } }).filter((w) => w.hours > 0)
  return out.length ? out : undefined
}
