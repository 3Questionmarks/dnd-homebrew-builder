import { useMemo, useState } from 'react'
import { coinOf, costCp, CURRENCIES, formatCp, pay, walletCp } from '../engine/coins'
import { queueOf } from '../engine/attunement'
import { askWork, dropTask, workOf } from '../engine/busy'
import { compute, itemOf } from '../engine/compute'
import { passTime } from '../engine/clock'
import { profName } from '../engine/describe'
import { bookNeeds, bookTraining, canTrainExpertise, canWork, carried, conditionPct, craftPlan, dayHours, dayShare, dueCp, expertiseIn, expertiseKey, fades, helperLimit, helping, hoursOf, isDone, isMaterial, lacking, learn, linkMaterial, makeItem, materialsCp, missing, mySpeed, needs, openProjects, otherDue, projectsOf, reach, removeProject, required, setProject, spareItems, speedOf, starved, supply, timeLeft, totalCp, TRAINERS, unlinkMaterial, unused, withStock, workHours, workLeft, workOn, roomFor, type WorkRoom } from '../engine/projects'
import { studied, studyStop } from '../engine/study'
import { timeKey } from '../engine/craftTimes'
import { settingsOf } from '../engine/settings'
import { usedUp } from '../engine/unfinished'
import { getStandard, setStandardKind } from '../engine/standard'
import type { Character, InventoryEntry, ItemDef, Project, ProjectMaterial, Registry, Work } from '../engine/types'
import { campaignOf, useCampaigns } from '../online/campaigns'
import { takeItem } from '../online/party'
import { inReach, isMine, isOurs, may, stashOf, whereText, type PartyItem } from '../online/stash'
import { useOwnCampaigns } from '../online/view'
import { useAccess } from './access'
import { uid } from '../state'
import { ask } from './Ask'
import { AttuneBar } from './Attune'
import { Cp } from './Coin'
import { CustomForm } from './CustomItem'
import { addToInventory, ItemCatalog, rarityClass } from './EquipmentTab'
import { SidePanel, thing } from './PartyStash'
import { knownProfs } from './tools'
import { useTask } from './useTask'

// Projects: what a character makes, enchants or works on in downtime, and picking how many hours go into them.

type Update = (fn: (c: Character) => Character) => void
const KINDS: [Project['kind'], string][] = [['craft', 'Crafting'], ['enchant', 'Enchanting'], ['train', 'Training'], ['study', 'Studying'], ['other', 'Other']]
const num = (v: string, max = 1e6) => Math.min(max, Math.max(0, +v || 0))
const pctText = (n: number) => `×${Math.round(n) / 100}`
const days = (n: number) => `${n.toLocaleString()} day${n === 1 ? '' : 's'}`
const hours = (n: number) => `${hoursOf(n)} hour${Math.round(n * 100) === 100 ? '' : 's'}`

/** What a pinned project shows. */
export function ProjectCard({ char, reg, project }: { char: Character; reg: Registry; project: Project }) {
  const p = withStock(char, reg, project)
  return <><Progress p={p} /><span className="small muted">{leftText(char, reg, p)}</span>{needs(p).length > 0 && <span className="small warn-text">Still needed: {needs(p).join(', ')}</span>}{wrongNow(p).map((x) => <span key={x.id} className="small warn-text">{x.text}</span>)}</>
}
/** Why the character can't work on it, if they can't. */
function lackText(char: Character, reg: Registry, p: Project) {
  if (p.kind === 'study') return studyStop(char, reg, p)
  const l = lacking(char, reg, p)
  return [l.profs.length && `Not proficient: ${l.profs.join(', ')}`, l.tools.length && `No tools: ${l.tools.join(', ')}`].filter(Boolean).join('. ')
}
/** How much work is left at the speed it's going. */
function leftText(char: Character, reg: Registry, p: Project) {
  const h = timeLeft(char, reg, p), a = dayHours(char, reg), lack = lackText(char, reg, p)
  if (h && lack) return lack
  return !h ? 'Done' : !Number.isFinite(h) ? 'Nobody is working on it' : `${hours(h)} of work left${h > a ? `, ${days(Math.ceil(h / a - 1e-6))}` : ''}`
}
export function Progress({ p }: { p: Project }) {
  return <span className="proj-bar" role="progressbar" aria-label={`${p.name || 'Project'}: work done`} aria-valuemin={0} aria-valuemax={p.hours} aria-valuenow={p.done}><i style={{ width: `${p.hours ? Math.min(100, (p.done / p.hours) * 100) : 0}%` }} /><span>{hoursOf(p.done)} of {hours(p.hours)}{p.hours > 0 && ` · ${Math.floor(Math.min(1, p.done / p.hours) * 100)}%`}</span></span>
}

const start = (char: Character, reg: Registry): Project => ({ id: `w${uid()}`, name: '', kind: 'craft', hours: dayHours(char, reg), done: 0 })

/** Notes → Projects: the list, and the one that's open. */
export function ProjectsTab({ char, update, reg, openId, setOpen }: { char: Character; update: Update; reg: Registry; openId?: string; setOpen: (id?: string) => void }) {
  const [old, setOld] = useState(false), all = projectsOf(char).map((p) => withStock(char, reg, p)), list = all.filter((p) => !!p.finished === old), open = all.find((p) => p.id === openId)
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
          <b>{p.pinned ? '📌 ' : ''}{p.name || 'Untitled project'}</b><small className="muted">{KINDS.find(([k]) => k === p.kind)?.[1]}{!p.finished && ` · ${leftText(char, reg, p)}`}</small>
          {!p.finished && <Progress p={p} />}
          {!p.finished && needs(p).length > 0 && <small className="warn-text">Still needed: {needs(p).join(', ')}</small>}
          {wrongNow(p).map((x) => <small key={x.id} className="warn-text">Complication: {x.text}</small>)}
        </button>)}
      </div>
      {open && <ProjectEditor key={open.id} {...{ char, update, reg }} project={projectsOf(char).find((p) => p.id === open.id)!} onGone={() => setOpen(undefined)} />}
    </div>
  )
}

const wrongNow = (p: Project) => (p.finished ? [] : (p.complications ?? []).filter((x) => !x.settled && x.text))
/** What the player may take out of the party's things right now. Nothing on someone else's sheet. */
function usePartyItems(reg: Registry) {
  const { campaigns } = useOwnCampaigns(), someoneElses = useAccess(), c = someoneElses ? undefined : campaigns.find((x) => x.id === reg.party?.campaign)
  return { campaign: c, items: c ? stashOf(c).items.filter((i) => i.items.length === 1 && inReach(c, i) && (isOurs(c, i.carrier) || isMine(c, i.carrier) || may(c, 'items_take'))) : [] }
}
type PartyItems = ReturnType<typeof usePartyItems>
/** Pick something the character or the party has, for a material or as a new one. Their own is linked where it is; the party's comes out of the party inventory first. */
function HavePicker({ char, reg, party, material: m, use, onClose }: { char: Character; reg: Registry; party: PartyItems; material?: ProjectMaterial; use: (from: InventoryEntry | PartyItem, n: number, m?: ProjectMaterial) => Promise<void>; onClose: () => void }) {
  const [q, setQ] = useState(''), [many, setMany] = useState<Record<string, number>>({}), t = useTask()
  const rows = [...spareItems(char).map((e) => ({ key: e.uid, e, from: e as InventoryEntry | PartyItem, where: '' })), ...party.items.map((i) => ({ key: i.id, e: i.items[0], from: i as InventoryEntry | PartyItem, where: `Party · ${whereText(party.campaign!, i)}` }))]
    .map((r) => ({ ...r, name: itemOf(reg, r.e)?.name ?? '' })).filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <SidePanel title={m ? `Use as ${m.name || 'the material'}` : 'Add a material'} onClose={onClose}>
      <input type="search" aria-label="Search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      {!rows.length && <p className="muted small">Nothing here.</p>}
      {rows.map((r) => { const own = r.from === r.e, max = m && !own ? Math.min(r.e.qty, missing(m)) : r.e.qty, n = Math.min(max, many[r.key] ?? max); return <div key={r.key} className="work-row have-row">
        <span className="work-name"><b className={rarityClass(itemOf(reg, r.e)?.rarity)}>{r.name}</b>{r.where && <small className="muted">{r.where}</small>}</span>
        {own && m ? <span className="muted small">×{r.e.qty}</span> : <label className="row tight"><input type="number" aria-label={`How many ${r.name}`} min={1} max={max} value={n} onChange={(e) => setMany({ ...many, [r.key]: Math.max(1, Math.floor(num(e.target.value))) })} /> of {r.e.qty}</label>}
        <button className="good" disabled={t.busy || max < 1} onClick={() => void t.run(() => use(r.from, n, m))}>{own ? 'Link' : 'Take and link'}</button></div> })}
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </SidePanel>
  )
}

/** Everything about one project. */
export function ProjectEditor({ char, update, reg, project: p, onGone }: { char: Character; update: Update; reg: Registry; project: Project; onGone: () => void }) {
  const day = dayHours(char, reg), [unit, setUnit] = useState<'days' | 'hours'>(p.hours % day ? 'hours' : 'days'), per = unit === 'days' ? day : 1
  const [pick, setPick] = useState<'item' | 'material' | { use?: string } | null>(null), [work, setWork] = useState(day), list = useCampaigns(), campaign = campaignOf(char.id, list)
  const [up, setUp] = useState('str'), [down, setDown] = useState('dex'), abilityPick = (label: string, v: string, choose: (a: string) => void) => <select aria-label={label} value={v} onChange={(e) => choose(e.target.value)}>{reg.rules.abilities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
  const set = (x: Partial<Project>) => update((c) => setProject(c, p.id, (y) => ({ ...y, ...x }), reg))
  const gold = coinOf('gp') ?? CURRENCIES[0], purse = walletCp(char.currency), makes = p.makes && itemOf(reg, p.makes)
  const helpers = p.helpers ?? [], setHelper = (id: string, x: Partial<(typeof helpers)[number]>) => set({ helpers: helpers.map((h) => (h.id === id ? { ...h, ...x } : h)) })
  const lack = lacking(char, reg, p), training = p.kind === 'train', reading = p.kind === 'study', plan = training && p.learns && (!expertiseIn(p.learns.key) || canTrainExpertise(char, reg)) && bookTraining(char, reg, p.learns.key, p), asPlan = !!plan && p.hours === plan.hours && totalCp(p) === plan.cp, rules = settingsOf(char, reg).options, stuck = starved(char, reg, p)
  const counted = helping(char, reg, p), comp = useMemo(() => compute(char, reg), [char, reg]), party = usePartyItems(reg), t = useTask(), looking = !!useAccess()
  const materials = p.materials ?? [], setMat = (id: string, x: Partial<ProjectMaterial>) => set({ materials: materials.map((m) => (m.id === id ? { ...m, ...x } : m)) })
  const book = makes && craftPlan(char, reg, makes, p.makes!.qty), asBook = book && p.hours === book.hours && (book.cp === undefined || totalCp(p) === book.cp)
  /** with what's linked in the inventory counted */
  const full = withStock(char, reg, p)
  const buy = (cp: number, fn: (c: Character) => Character) => update((c) => { const left = pay(c.currency, cp); return left ? fn({ ...c, currency: left }) : c })
  const all = (c: Character) => (full.materials ?? []).filter((m) => m.cost && missing(m)).reduce((x, m) => supply(x, p.id, m.id, missing(m), reg), setProject(c, p.id, (x) => ({ ...x, paid: (x.paid ?? 0) + otherDue(x) }), reg))
  const cant = (cp: number) => (purse < cp ? `You have ${formatCp(purse)}` : undefined)
  const choose = (it: ItemDef, qty: number, custom?: boolean) => {
    const made: Character['inventory'] = []
    if (custom) made.push({ uid: uid(), custom: it, qty: 1 }); else addToInventory(reg, made, it, 1)
    const rule = craftPlan(char, reg, it, qty), takes = bookNeeds(it, reg, rules), fresh = !p.done && !p.makes && !materials.length && p.cost === undefined
    set({ makes: { ...made[0], qty }, name: p.name || it.name, ...(takes.length ? { requires: takes } : {}), ...(fresh && it.rarity ? { kind: 'enchant' } : {}), ...(rule && fresh ? { hours: rule.hours, cost: rule.cp } : {}) })
    if (rule && fresh) setUnit(rule.hours % day ? 'hours' : 'days')
    setPick(null)
  }
  const addMat = (it: ItemDef, own?: boolean) => {
    const cp = priceOf(it), made: InventoryEntry[] = []
    if (!own) addToInventory(reg, made, it, 1)
    set({ materials: [...materials, { id: uid(), name: it.name, qty: 1, ...(cp !== undefined ? { cost: cp } : {}), ...(own ? { item: { uid: uid(), custom: it, qty: 1 } } : made.length === 1 ? { item: made[0] } : {}) }] })
    setPick(null)
  }
  const weight = (m: ProjectMaterial) => { const it = m.item && itemOf(reg, m.item); return it?.weight ? it.weight / (it.bundle || 1) : 0 }
  const helpNote = (h: (typeof helpers)[number]) => {
    const adds = counted.find((x) => x.id === h.id)?.adds, able = !h.away && (h.skilled || !required(char, reg, p).length)
    return adds === undefined ? able && <small className="warn-text">Over the limit of {helperLimit(char, reg)}</small> : adds !== h.speed && <small className="muted">adds ×{hoursOf(adds)}</small>
  }
  /** Link a material to something the character has. Without a material, it becomes a new one. */
  const link = (e: InventoryEntry, n: number, m?: ProjectMaterial, id = m?.id ?? uid()) => update((c) =>
    linkMaterial(m ? c : setProject(c, p.id, (x) => ({ ...x, materials: [...(x.materials ?? []).filter((y) => y.id !== id), { id, name: itemOf(reg, e)?.name ?? '', qty: n }] }), reg), p.id, id, e, reg))
  /** From the party: into the character's own inventory first, as when they take it, then linked. */
  const fromParty = async (i: PartyItem, n: number, m?: ProjectMaterial) => {
    await takeItem(i.id, reg.party!.character, n >= i.items[0].qty ? null : n, thing(reg, i.items))
    link(i.items[0], n, m)
  }
  const assign = async (from: InventoryEntry | PartyItem, n: number, m?: ProjectMaterial) => {
    if ('items' in from) await fromParty(from, n, m); else link(from, n, m)
    setPick(null)
  }
  /** The time it takes here becomes the rule for this item. */
  const remember = () => {
    const per = +((p.hours * (makes!.bundle || 1)) / p.makes!.qty).toFixed(2), add = (t?: Record<string, number>) => ({ ...t, [timeKey(makes!)]: per })
    if (char.ownRules) update((c) => ({ ...c, settings: { ...c.settings, craftTimes: add(c.settings?.craftTimes) } }))
    else setStandardKind('rules', { ...getStandard(), craftTimes: add(getStandard()?.craftTimes) })
  }
  const finish = async () => {
    const lack = needs(full), due = dueCp(full)
    if ((lack.length || due) && !await ask({ title: 'Finish it anyway?', yes: 'Finish', body: <>{lack.length > 0 && <p>Still needed: {lack.join(', ')}.</p>}{due > 0 && <p>Still to pay: {formatCp(due)}.</p>}</> })) return
    update((c) => {
      const x = projectsOf(c).find((y) => y.id === p.id)
      if (!x || x.finished) return c
      // what's made goes where the unfinished one was
      const box = c.inventory.find((e) => e.project?.id === p.id)?.in, before = new Set(c.inventory.map((e) => e.uid)), inventory = structuredClone(c.inventory), it = x.kind !== 'train' && x.makes && itemOf(reg, x.makes)
      if (it && x.makes?.custom) inventory.push({ ...x.makes, uid: uid() })
      else if (it) addToInventory(reg, inventory, it, x.makes!.qty)
      if (box) for (const e of inventory) if (!before.has(e.uid)) e.in = box
      const next = setProject({ ...c, inventory }, p.id, (y) => ({ ...y, finished: true, pinned: undefined }), reg)
      return x.kind === 'train' && x.learns ? learn(next, reg, x.learns) : x.kind === 'study' ? studied(next, reg, x, up, down) : next
    })
  }
  const remove = async () => {
    if ((p.done || p.materials?.length || p.name) && !await ask({ title: `Delete ${p.name || 'this project'}?`, yes: 'Delete', danger: true, body: <p>{projectsOf(char).some((x) => x.id === p.id) && char.inventory.some((e) => e.project?.id === p.id) ? 'The unfinished item goes too. ' : ''}The materials it has used and what you've paid aren't given back.</p> })) return
    update((c) => removeProject(c, p.id)); onGone()
  }
  const asked = workOf(char, p.id), opens = !!p.study?.choose
  if (p.finished) return (
    <div className="q-edit">
      <b className="proj-title">{p.name || 'Untitled project'}</b>
      <p className="muted small">{hours(p.hours)}{totalCp(p) > 0 && <> · <Cp cp={totalCp(p)} /></>}{training ? p.learns && ` · ${p.learns.name}` : makes && ` · ${p.makes!.qty > 1 ? `${p.makes!.qty} × ` : ''}${makes.name}`}</p>
      {p.notes && <p className="proj-notes">{p.notes}</p>}
      <div className="row">{!reading && <button onClick={() => set({ finished: undefined })}>Reopen</button>}<button className="danger" onClick={() => void remove()}>Delete</button></div>
    </div>
  )
  return (
    <div className="q-edit">
      <div className="row"><input className="q-name" placeholder="Project name" aria-label="Project name" maxLength={80} value={p.name} onChange={(e) => set({ name: e.target.value })} />
        {!reading && <span className="seg">{KINDS.filter(([k]) => k !== 'study').map(([k, l]) => <button key={k} className={p.kind === k ? 'on' : ''} aria-pressed={p.kind === k} onClick={() => set({ kind: k })}>{l}</button>)}</span>}</div>
      {training ? <div className="row wrap proj-makes"><span className="field-label">Learns</span>
        <ProfSelect {...{ char, reg }} label="What it teaches" value={p.learns?.key ?? ''} unknown name={p.learns?.name} set={(key, name) => {
          const by = key ? bookTraining(char, reg, key, p) : undefined, fresh = !p.done && ((!p.learns && p.cost === undefined) || asPlan)
          set({ learns: key ? { key, name } : undefined, ...(key && (!p.name || p.name === p.learns?.name) ? { name } : {}), ...(by && fresh ? { hours: by.hours, cost: by.cp || undefined } : {}) })
          if (by && fresh) setUnit(by.hours % day ? 'hours' : 'days')
        }} />
        <input aria-label="Trainer" placeholder="Trainer" className="proj-trainer" maxLength={80} value={p.trainer ?? ''} onChange={(e) => set({ trainer: e.target.value || undefined })} />
        {rules.trainerSkill && <span className="seg">{TRAINERS.map(([k, l]) => <button key={l} className={p.trainerSkill === k ? 'on' : ''} aria-pressed={p.trainerSkill === k} onClick={() => {
          const by = p.learns && bookTraining(char, reg, p.learns.key, { trainerSkill: k })
          set({ trainerSkill: k, ...(by && asPlan && !p.paid ? { cost: by.cp || undefined } : {}) })
        }}>{l}</button>)}</span>}
        {plan && !asPlan && <button onClick={() => { set({ hours: plan.hours, cost: plan.cp || undefined }); setUnit(plan.hours % day ? 'hours' : 'days') }}>By the rules: {plan.hours % day ? hours(plan.hours) : days(plan.hours / day)}{plan.cp > 0 && `, ${formatCp(plan.cp)}`}</button>}</div>
      : !reading && <div className="row wrap proj-makes"><span className="field-label">Makes</span>
        {makes && <><input type="number" aria-label="How many it makes" min={1} max={9999} value={p.makes!.qty} onChange={(e) => set({ makes: { ...p.makes!, qty: Math.max(1, Math.floor(num(e.target.value, 9999))) } })} /><b className={rarityClass(makes.rarity)}>{makes.name}</b></>}
        <button onClick={() => setPick('item')}>{makes ? 'Change' : 'Choose an item'}</button>{makes && <button onClick={() => set({ makes: undefined })}>Remove</button>}
        {book && !asBook && <button onClick={() => { set({ hours: book.hours, ...(book.cp !== undefined ? { cost: book.cp } : {}) }); setUnit(book.hours % day ? 'hours' : 'days') }}>By the rules: {book.hours % day ? hours(book.hours) : days(book.hours / day)}{book.cp !== undefined && `, ${formatCp(book.cp)}`}</button>}
        {makes && !p.makes!.custom && p.hours > 0 && p.hours !== book?.hours && !looking && rules.itemTimes && !reg.campaign?.required.includes('itemTimes') && <button title={`Saved in your ${char.ownRules ? "character's" : 'general'} rules, under Downtime`} onClick={remember}>Always take this long</button>}</div>}
      {!training && !reading && <Requires {...{ char, reg }} groups={p.requires ?? []} set={(requires) => set({ requires: requires.length ? requires : undefined })} />}
      {(lack.profs.length > 0 || lack.tools.length > 0 || (reading && lackText(char, reg, p))) && <p className="warn-text small">{lackText(char, reg, p)}.</p>}
      {(lack.tools.length > 0 || p.tools) && !training && <div className="row"><button className={p.tools ? 'on' : ''} aria-pressed={!!p.tools} onClick={() => set({ tools: p.tools ? undefined : true })}>Borrowing the tools</button></div>}

      <h4>Time</h4>
      <Progress p={p} />
      <div className="proj-fields">
        <label>Base time<span className="row tight"><input type="number" min={0} step="any" value={+(p.hours / per).toFixed(2)} onChange={(e) => set({ hours: num(e.target.value) * per })} />
          <select aria-label="Unit" title={`A day is ${hoursOf(day)} hours of work`} value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)}><option value="days">days</option><option value="hours">hours</option></select></span></label>
        <label>Hours done<input type="number" min={0} max={p.hours} step="any" value={+p.done.toFixed(2)} onChange={(e) => set({ done: num(e.target.value, p.hours) })} /></label>
      </div>
      <div className="row wrap">{rules.workConditions !== false && !reading && <><span className="field-label">Conditions</span><span className="seg">{([['poor', 'Poor'], [undefined, 'Normal'], ['optimal', 'Optimal']] as const).map(([k, l]) => <button key={l} className={p.conditions === k ? 'on' : ''} aria-pressed={p.conditions === k} onClick={() => set({ conditions: k })}>{l}{k && ` ${pctText(conditionPct(char, reg, { ...p, conditions: k }))}`}</button>)}</span></>}
        <input aria-label="Where it's worked on" placeholder={training || reading ? 'Where, e.g. a library' : 'Where, e.g. a workshop'} maxLength={80} value={p.place ?? ''} onChange={(e) => set({ place: e.target.value || undefined })} /></div>
      <div className="proj-people">
        <div className="proj-person"><span>You</span><SpeedInput value={mySpeed(char, reg, p)} set={(n) => set({ speed: n === mySpeed(char, reg, { ...p, speed: undefined }) ? undefined : n })} /></div>
        {!training && !reading && helpers.map((h) => <div key={h.id} className={`proj-person ${h.away ? 'away' : ''}`}><input aria-label="Helper's name" placeholder="Helper" maxLength={60} list={`help-${p.id}`} value={h.name} onChange={(e) => setHelper(h.id, { name: e.target.value })} />
          <SpeedInput value={h.speed} set={(speed) => setHelper(h.id, { speed })} />{helpNote(h)}
          <button className={h.away ? '' : 'on'} aria-pressed={!h.away} onClick={() => setHelper(h.id, { away: h.away ? undefined : true })}>Helping</button>
          {required(char, reg, p).length > 0 && <button className={h.skilled ? 'on' : ''} aria-pressed={!!h.skilled} title="Without it their help doesn't count" onClick={() => setHelper(h.id, { skilled: h.skilled ? undefined : true })}>Proficient</button>}
          <button className="linkish" aria-label={`Remove ${h.name || 'helper'}`} onClick={() => set({ helpers: helpers.filter((x) => x.id !== h.id) })}>✕</button></div>)}
        <datalist id={`help-${p.id}`}>{campaign?.members.filter((m) => m.character !== list.ids[char.id]).map((m) => <option key={m.character} value={m.name} />)}</datalist>
        {!training && !reading && <button onClick={() => set({ helpers: [...helpers, { id: uid(), name: '', speed: 1 }] })}>+ Helper</button>}
        {!training && fades(char, reg) && helpers.length > 1 && <button className={p.fullHelp ? '' : 'on'} aria-pressed={!p.fullHelp} onClick={() => set({ fullHelp: p.fullHelp ? undefined : true })}>Diminishing returns</button>}
      </div>
      {canWork(char, reg, p) && <p className="small"><b>{hours(speedOf(char, reg, p))}</b> done for each hour worked. {leftText(char, reg, p)}.</p>}

      {!reading && <>
      <h4>Cost</h4>
      <div className="proj-fields"><label>Total ({gold.short})<input type="number" min={0} step="any" placeholder={`${materialsCp(p) / gold.cp}`} value={p.cost === undefined ? '' : +(p.cost / gold.cp).toFixed(2)} onChange={(e) => set({ cost: e.target.value === '' ? undefined : Math.round(num(e.target.value, 1e8) * gold.cp) })} /></label>
        <div><span className="field-label">Still to pay</span><span className="row wrap"><Cp cp={dueCp(full)} />{dueCp(full) > 0 && <button disabled={!!cant(dueCp(full))} title={cant(dueCp(full))} onClick={() => buy(dueCp(full), all)}>Pay it all</button>}
          {dayShare(char, reg, p) > 0 && dayShare(char, reg, p) < otherDue(p) && <button disabled={!!cant(dayShare(char, reg, p))} title={cant(dayShare(char, reg, p))} onClick={() => { const cp = dayShare(char, reg, p); buy(cp, (c) => setProject(c, p.id, (x) => ({ ...x, paid: (x.paid ?? 0) + cp }), reg)) }}>Pay for the next day: {formatCp(dayShare(char, reg, p))}</button>}</span></div></div>
      {(stuck || p.noMaterials) && rules.materialRule !== 'off' && <div className="row wrap">{stuck && <span className="warn-text small">The work can't go on without {[...needs(full), ...(otherDue(p) ? ['more money'] : [])].join(', ')}.</span>}
        <button className={p.noMaterials ? 'on' : ''} aria-pressed={!!p.noMaterials} onClick={() => set({ noMaterials: p.noMaterials ? undefined : true })}>Work without them</button></div>}
      {p.cost !== undefined && materialsCp(p) > p.cost && <p className="warn-text small">The materials alone come to {formatCp(materialsCp(p))}.</p>}
      {materials.length > 0 && <div className="proj-mats">{materials.map((m, i) => {
        const all = full.materials![i], lack = missing(all), cost = lack * (m.cost ?? 0), used = usedUp(p, m), same = carried(char, reg, m), bag = same.reduce((n, e) => n + e.qty, 0), near = lack && !bag ? party.items.find((i) => isMaterial(reg, m, i.items[0])) : undefined
        return <div key={m.id} className={`proj-mat ${lack ? '' : 'got'}`}>
          <div className="row wrap"><input className="proj-mat-name" aria-label="Material" placeholder="Material" maxLength={80} value={m.name} onChange={(e) => setMat(m.id, { name: e.target.value, ...(m.item?.custom && !m.link ? { item: { ...m.item, custom: { ...m.item.custom, name: e.target.value } } } : {}) })} />
            <button className={m.special ? 'on' : ''} aria-pressed={!!m.special} title="It has to be found" onClick={() => setMat(m.id, m.special ? { special: undefined } : { special: true, without: m.without ?? 50 })}>Special</button>
            <button className="linkish" aria-label={`Remove ${m.name || 'material'}`} onClick={() => set({ materials: materials.filter((y) => y.id !== m.id) })}>✕</button></div>
          <div className="row wrap">
            {m.link ? <span className="small"><b>{bag}</b> in your inventory</span> : <label>Have<input type="number" min={used} value={m.have ?? 0} onChange={(e) => setMat(m.id, { have: Math.floor(num(e.target.value)) || undefined })} /></label>}
            <label>{m.link ? 'needs' : 'of'}<input type="number" min={1} value={m.qty} onChange={(e) => setMat(m.id, { qty: Math.max(1, Math.floor(num(e.target.value))) })} /></label>
            <label>{gold.short} each<input type="number" min={0} step="any" value={m.cost === undefined ? '' : +(m.cost / gold.cp).toFixed(2)} onChange={(e) => setMat(m.id, { cost: e.target.value === '' ? undefined : Math.round(num(e.target.value, 1e8) * gold.cp) })} /></label>
            {p.done > 0 && <span className="small"><b>{used}</b> of {m.qty} used</span>}
            {m.link || (m.item && !m.item.custom) ? weight(m) > 0 && <span className="muted small">{comp.units.weight(weight(m))} each</span>
              : <label>{comp.units.weightUnit} each<input type="number" min={0} step="any" value={m.item?.custom?.weight === undefined ? '' : Math.round(comp.units.weightValue(m.item.custom.weight) * 100) / 100} onChange={(e) => setMat(m.id, { item: e.target.value === '' && !m.item?.custom?.description ? undefined : { uid: m.id, qty: 1, custom: { type: 'gear', ...m.item?.custom, id: m.item?.custom?.id ?? `custom_${m.id}`, name: m.name, weight: e.target.value === '' ? undefined : num(e.target.value) / (comp.units.weightValue(1) || 1) } } })} /></label>}
            {near && <button disabled={t.busy} onClick={() => void t.run(() => fromParty(near, Math.min(near.items[0].qty, lack), m))}>Take {Math.min(near.items[0].qty, lack)} from the party ({whereText(party.campaign!, near)})</button>}
            {!m.link && bag > 0 && <button onClick={() => link(same[0], bag, m)}>Link to the {bag} in your inventory</button>}
            {!m.link && !bag && <button onClick={() => setPick({ use: m.id })}>Link to an item</button>}
            {unused(p, m) > 0 && <button title="It gets its weight, and the work uses it from there" onClick={() => update((c) => makeItem(c, p.id, m.id, reg))}>Put {unused(p, m)} in your inventory as an item</button>}
            {m.link && <button onClick={() => update((c) => unlinkMaterial(c, p.id, m.id, reg))}>Unlink</button>}
            {cost > 0 && <button disabled={!!cant(cost)} title={cant(cost)} onClick={() => buy(cost, (c) => supply(c, p.id, m.id, lack, reg))}>Buy for {formatCp(cost)}</button>}</div>
          {m.special && <div className="row wrap"><input className="proj-mat-name" aria-label="Where to find it" placeholder="Where to find it" maxLength={300} value={m.where ?? ''} onChange={(e) => setMat(m.id, { where: e.target.value || undefined })} />
            {rules.materialRule !== 'off' && !p.noMaterials && <label title="How much of the project can be done before you have it">Work possible without it<input type="number" min={0} max={100} value={m.without ?? 0} onChange={(e) => setMat(m.id, { without: num(e.target.value, 100) })} />%</label>}</div>}
        </div>
      })}</div>}
      <div className="row wrap"><button onClick={() => set({ materials: [...materials, { id: uid(), name: '', qty: 1 }] })}>+ Material</button>
        <button onClick={() => set({ materials: [...materials, { id: uid(), name: '', qty: 1, special: true, without: 50 }] })}>+ Special material</button><button onClick={() => setPick('material')}>+ From the item list</button><button onClick={() => setPick({})}>+ From what you have</button></div>
      {t.error && <p className="err" role="alert">{t.error}</p>}

      {(rules.complications || !!p.complications?.length) && <><h4>Complications</h4>
        {p.complications?.map((x) => { const setIt = (y: Partial<typeof x>) => set({ complications: p.complications!.map((z) => (z.id === x.id ? { ...z, ...y } : z)) }); return <div key={x.id} className="row">
          <input className="proj-mat-name" aria-label="What went wrong" maxLength={300} value={x.text} onChange={(e) => setIt({ text: e.target.value })} />
          <button className={x.settled ? 'on' : ''} aria-pressed={!!x.settled} onClick={() => setIt({ settled: x.settled ? undefined : true })}>Settled</button>
          <button className="linkish" aria-label="Remove complication" onClick={() => set({ complications: p.complications!.filter((z) => z.id !== x.id) })}>✕</button></div> })}
        <div className="row"><button onClick={() => set({ complications: [...(p.complications ?? []), { id: uid(), text: '' }] })}>+ Complication</button></div></>}
      </>}

      <h4>Notes</h4>
      <textarea aria-label="Notes" rows={3} maxLength={5000} value={p.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} />
      <div className="row wrap proj-acts">
        {isDone(p) && opens && <><label className="row tight">+{p.study!.choose!.raises} to {abilityPick('Score that goes up', up, setUp)}</label><label className="row tight">−{p.study!.choose!.lowers} to {abilityPick('Score that goes down', down, setDown)}</label></>}
        {isDone(p) ? <button className="on" disabled={opens && up === down} onClick={() => void finish()}>{training && p.learns ? `Finish and learn ${p.learns.name}` : makes && !training ? 'Finish and add to inventory' : 'Finish'}</button>
          : <><label className="row tight"><input type="number" aria-label="Hours to work" min={1} max={24} value={work} onChange={(e) => setWork(Math.max(1, Math.floor(num(e.target.value, 24))))} /></label>
            {reg.campaign?.time ? <><button className="on" disabled={!canWork(char, reg, p)} onClick={() => update((c) => askWork(c, p.id, p.name, work))}>Ask for {hours(work)}</button>
              <button disabled={!canWork(char, reg, p)} title="Party time doesn't move" onClick={() => update((c) => workOn(c, [{ id: p.id, hours: work }], reg))}>Work {hours(work)} now</button>
              {asked && <span className="attune-going"><AttuneBar a={asked} waits={queueOf(char)[0]?.uid !== asked.uid} /><button onClick={() => update((c) => dropTask(c, asked.uid, reg))}>Stop</button></span>}</>
              : <button className="on" disabled={!canWork(char, reg, p)} onClick={() => update((c) => workOn(passTime(c, work * 3600, reg), [{ id: p.id, hours: work }], reg))}>Work {hours(work)}</button>}</>}
        <span className="spacer" /><button className={p.pinned ? 'on' : ''} aria-pressed={!!p.pinned} title="Show it down the left side" onClick={() => set({ pinned: p.pinned ? undefined : true })}>📌 {p.pinned ? 'Pinned' : 'Pin'}</button><button className="danger" onClick={() => void remove()}>Delete</button></div>
      {pick === 'item' && <ItemPicker {...{ char, reg }} title="What does it make?" custom={(it) => choose(it, 1, true)} choose={(it) => choose(it, it.bundle || 1)} onClose={() => setPick(null)} />}
      {pick === 'material' && <ItemPicker {...{ char, reg }} title="Add a material" choose={(it) => addMat(it)} custom={(it) => addMat(it, true)} onClose={() => setPick(null)} />}
      {pick && typeof pick === 'object' && <HavePicker {...{ char, reg, party }} material={materials.find((m) => m.id === pick.use)} use={assign} onClose={() => setPick(null)} />}
    </div>
  )
}
/** The price of one, in copper. */
const priceOf = (it: ItemDef) => { const cp = costCp(it.cost); return cp === undefined ? undefined : Math.ceil(cp / (it.bundle || 1)) }

function SpeedInput({ value, set }: { value: number; set: (n: number) => void }) {
  return <label className="row tight">Speed ×<input type="number" min={0} max={100} step={0.5} value={value} onChange={(e) => set(num(e.target.value, 100))} /></label>
}

/** Skills, tools and (to learn) languages, weapons and armor. `unknown`: only what the character isn't proficient in yet. */
function ProfSelect({ char, reg, label, value, name, unknown, set }: { char: Character; reg: Registry; label: string; value: string; name?: string; unknown?: boolean; set: (key: string, name: string) => void }) {
  const comp = useMemo(() => compute(char, reg), [char, reg])
  const groups: [string, { key: string; name: string }[]][] = [['Skills', comp.skills.map((s) => ({ key: `skill.${s.id}`, name: s.name }))], ['Tools', knownProfs('tool', reg)], ...(unknown ? ([['Languages', 'language'], ['Weapons', 'weapon'], ['Armor', 'armor']] as const).map(([g, k]): [string, { key: string; name: string }[]] => [g, knownProfs(k, reg)]) : [])]
  // knowing all simple or martial weapons is knowing each of them
  const known = (key: string) => [key, ...(key.startsWith('weapon.') ? [`weapon.${reg.items[key.slice(7)]?.category}`] : [])].some((k) => ['prof', 'expertise'].includes(comp.profLevel(k)))
  const expert = unknown && canTrainExpertise(char, reg) ? groups.slice(0, 2).flatMap(([, l]) => l).filter((x) => comp.profLevel(x.key) === 'prof').map((x) => ({ key: expertiseKey(x.key), name: `Expertise in ${x.name}` })) : []
  const shown = [...groups.map(([g, l]) => [g, l.filter((x) => x.key === value || !unknown || !known(x.key))] as const), ['Expertise', expert] as const], all = shown.flatMap(([, l]) => l)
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

export function ItemPicker({ char, reg, title, choose, custom, onClose }: { char: Character; reg: Registry; title: string; choose: (it: ItemDef) => void; custom?: (it: ItemDef) => void; onClose: () => void }) {
  const comp = useMemo(() => compute(char, reg), [char, reg]), [own, setOwn] = useState(false)
  return (
    <SidePanel title={title} onClose={onClose}>
      {custom && <div className="seg add-mode"><button className={own ? '' : 'on'} onClick={() => setOwn(false)}>Items</button><button className={own ? 'on' : ''} onClick={() => setOwn(true)}>Custom item</button></div>}
      {own ? <CustomForm reg={reg} comp={comp} busy={false} label="Choose" onSave={async (it) => { custom!(it); return true }} />
        : <ItemCatalog reg={reg} comp={comp} actions={(_it, pv, { blocked, choose: version }) => <span className="buy-actions"><button className="good" onClick={() => (blocked ? version() : choose(pv))}>Choose</button></span>} />}
    </SidePanel>
  )
}

/**
 * How many hours go into which projects, up to what there's `room` for together. `days`: each day, for so many days; without it, in one rest.
 * With `update`, projects can be added and opened from here.
 */
export function WorkPicker({ char, reg, update, work, set, room, days: n }: { char: Character; reg: Registry; update?: Update; work: Work[]; set: (w: Work[]) => void; room: WorkRoom; days?: number }) {
  const [openId, setOpen] = useState<string>(), list = openProjects(char), open = projectsOf(char).find((p) => p.id === openId), of = (id: string) => work.find((w) => w.id === id)?.hours ?? 0
  const live = work.filter((w) => list.some((p) => p.id === w.id && canWork(char, reg, p))), total = workHours(live)
  const put = (id: string, h: number) => set([...work.filter((w) => w.id !== id && w.hours > 0 && list.some((p) => p.id === w.id)), ...(h > 0 ? [{ id, hours: h }] : [])])
  const add = () => { const p = start(char, reg); update!((c) => ({ ...c, projects: [p, ...(c.projects ?? [])] })); setOpen(p.id) }
  return (
    <div className="work-pick">
      {list.map((p) => {
        const h = of(p.id), free = canWork(char, reg, p) ? roomFor(char, room, p.id, live) : 0, speed = speedOf(char, reg, p), got = h * speed * (n ?? 1), end = Math.min(Math.max(p.done, reach(char, reg, p)), p.done + got), day = n && end >= p.hours - 0.01 ? Math.ceil(workLeft(p) / (h * speed) - 1e-3) : 0
        return <div key={p.id} className="work-row">
          <span className="work-name">{update ? <button type="button" onClick={() => setOpen(p.id)}>{p.name || 'Untitled project'}</button> : <b>{p.name || 'Untitled project'}</b>}
            <small className="muted">{h > 0 ? `${hoursOf(p.done)} → ${hoursOf(end)} of ${hours(p.hours)}${day ? `, done on day ${day}` : ''}` : leftText(char, reg, p)}</small>
            {needs(withStock(char, reg, p)).length > 0 && <small className="warn-text">Still needed: {needs(withStock(char, reg, p)).join(', ')}</small>}</span>
          <label className="row tight"><input type="number" aria-label={`Hours on ${p.name || 'project'}${n ? ' each day' : ''}`} min={0} max={free} value={h} onChange={(e) => put(p.id, Math.min(free, num(e.target.value, 24)))} /> h{n ? ' a day' : ''}</label>
          <button type="button" disabled={h >= free} onClick={() => put(p.id, free)}>Max</button>
        </div>
      })}
      <div className="row wrap">{list.length > 0 && <span className={`small ${total > room.all ? 'warn-text' : 'muted'}`}>{hoursOf(total)} of {hours(list.some((p) => p.kind === 'study') ? room.all : room.other)}{n ? ' a day' : ''}</span>}
        {update && <button type="button" onClick={add}>+ Project</button>}</div>
      {update && open && <SidePanel title="Project" onClose={() => setOpen(undefined)}><ProjectEditor {...{ char, update, reg }} project={open} onGone={() => setOpen(undefined)} /></SidePanel>}
    </div>
  )
}
/** The picked hours that still can be worked: for projects that are there, and no more than there's `room` for. */
export function fitWork(char: Character, reg: Registry, work: Work[] | undefined, room: WorkRoom): Work[] | undefined {
  const out = (work ?? []).filter((w) => openProjects(char).some((p) => p.id === w.id && canWork(char, reg, p))).reduce<Work[]>((done, w) => { const h = Math.min(w.hours, roomFor(char, room, w.id, done)); return h > 0 ? [...done, { id: w.id, hours: h }] : done }, [])
  return out.length ? out : undefined
}
