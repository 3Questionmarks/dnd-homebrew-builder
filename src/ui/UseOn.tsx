import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Roller } from '../App'
import type { CastWhat } from '../engine/casts'
import type { Computed } from '../engine/compute'
import { roll } from '../engine/dice'
import { effectDef, pickChoices, withPick } from '../engine/effects'
import type { Character, EffectDef, Registry, TargetUse } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { castOn } from '../online/party'
import { may } from '../online/stash'
import { blockedEffects } from './changeLog'
import { RichDoc } from './RichText'
import { useTask } from './useTask'

export const usesOf = (t?: TargetUse | TargetUse[]) => (t ? (Array.isArray(t) ? t : [t]) : [])

/** The characters something can be used on, or null when there's nobody to ask about. */
export const reachable = (c: Campaign | undefined, reg: Registry, uses: TargetUse[]) => {
  if (!c || !reg.party || !uses.length || !may(c, 'casts')) return null
  const list = c.members.filter((m) => m.character !== reg.party!.character || uses.some((u) => u.self))
  return list.length ? list : null
}

/** The ways of using something that work now: on yourself always, on others only when there's someone to choose. */
export const waysFor = (c: Campaign | undefined, reg: Registry, uses: TargetUse[]) => uses.filter((u) => u.applies || reachable(c, reg, [u]))

/** The skills and tools a character is proficient with. Half proficiency doesn't count. */
export const ownPicks = (reg: Registry, comp: Computed) => pickChoices(reg).filter((x) => ['prof', 'expertise'].includes(comp.profLevel(x.key)))

/** Which skill or tool an effect is about: any of them, or only what the character in `only` is proficient with. */
export function PickSkill({ reg, only, value, onChange, label }: { reg: Registry; only?: Computed; value: string; onChange: (key: string) => void; label: string }) {
  const list = only ? ownPicks(reg, only) : pickChoices(reg)
  return (
    <select aria-label={label} value={value} disabled={!list.length} onChange={(e) => onChange(e.target.value)}>
      <option value="">{list.length ? 'Choose a skill or tool…' : 'No proficiencies'}</option>
      {list.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
    </select>
  )
}

/** Characters to tick. With `limit` 1, picking another one switches to it. */
export function PickTargets({ members, me, to, setTo, limit, everyone }: { members: Campaign['members']; me?: string; to: string[]; setTo: (ids: string[]) => void; limit?: number; everyone?: boolean }) {
  const all = members.every((m) => to.includes(m.character))
  return (
    <span className="cast-kinds">
      {everyone && members.length > 1 && <button type="button" className={`role-chip ${all ? 'on' : ''}`} aria-pressed={all} onClick={() => setTo(all ? [] : members.map((m) => m.character))}>Everyone</button>}
      {members.map((m) => {
        const on = to.includes(m.character)
        return <button type="button" key={m.character} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setTo(on ? to.filter((x) => x !== m.character) : limit === 1 ? [m.character] : [...to, m.character])}>{m.name}{m.character === me && ' (you)'}</button>
      })}
    </span>
  )
}

/** How long it lasts on someone, in words, when it isn't a plain number of rounds. */
export const untilText = (d: EffectDef | undefined, by: string) => (d?.untilCasterTurn ? `until the start of ${by} next turn` : '')

export interface Instead { name: string; use?: TargetUse; done?: (on: string) => void }
/** Using an action or feature on others: which way, on whom, or on nobody. `onUse` spends what it takes, and puts `self` on the user. */
export function UseOn({ campaign, reg, char, comp, roller, name, uses, spends, before, onUse, onClose }: {
  campaign?: Campaign; reg: Registry; char: Character; comp: Computed; roller: Roller
  name: string; uses: TargetUse[]; /** what it takes, such as "action" */ spends?: string; /** asked before it's used on others: what's used instead, when it wasn't what it looked like. Without a `use`, that's done with already */ before?: (on: string) => Promise<Instead | null>; onUse: (on?: string, self?: string) => void; onClose: () => void
}) {
  const [way, setWay] = useState(0), [skill, setSkill] = useState(''), [to, setTo] = useState<string[]>([]), [rolled, setRolled] = useState<Record<string, number>>({}), instead = useRef<Instead | null>(null)
  const [id] = useState(() => crypto.randomUUID()), t = useTask()
  const u = uses[way], def = u.effect || u.applies ? effectDef(reg, (u.effect ?? u.applies)!) : undefined
  const members = (campaign?.members ?? []).filter((m) => u.self || m.character !== reg.party?.character)
  const limit = Math.max(1, Math.floor(u.targets === undefined ? 1 : comp.evalF(u.targets)))
  const blocked = u.concentration ? blockedEffects(comp, reg).get('concentrating') : undefined, now = u.concentration ? char.concentratingOn?.name : undefined
  const picked = to.filter((x) => members.some((m) => m.character === x)), ready = !!u.applies || (picked.length > 0 && picked.length <= limit && !blocked && (!def?.pick || !!skill))
  const amount = (k: 'heal' | 'temp', u: TargetUse, name: string) => {
    const f = u[k]
    if (f === undefined) return undefined
    const key = `${way}:${name}:${k}`
    if (rolled[key] !== undefined) return rolled[key] // trying again doesn't roll again
    const r = roll(comp.interp(String(f)), `${name}: ${k === 'heal' ? 'healing' : 'temporary hit points'}`)
    roller.push(r)
    const n = Math.max(0, Math.floor(r.total))
    setRolled((x) => ({ ...x, [key]: n }))
    return n
  }
  const names = members.filter((m) => picked.includes(m.character)).map((m) => m.name).join(', '), chosen = u, called = name
  const lasts = untilText(def, 'your')
  const send = () => u.applies ? (onUse(undefined, u.applies), onClose()) : t.run(async () => {
    // trying again doesn't ask again
    instead.current ??= await before?.(names) ?? null
    if (instead.current && !instead.current.use) return
    const u = instead.current?.use ?? chosen, name = instead.current?.name ?? called, def = u.effect || u.applies ? effectDef(reg, (u.effect ?? u.applies)!) : undefined
    const heal = amount('heal', u, name), temp = amount('temp', u, name), rounds = u.rounds === undefined ? def?.duration : Math.floor(comp.evalF(u.rounds))
    const what: CastWhat = { name: name.slice(0, 80), ...(u.effect ? { effect: withPick(u.effect, def?.pick && skill) } : {}), ...(u.condition ? { condition: u.condition } : {}),
      ...(u.effect && rounds ? { rounds } : {}), ...(heal ? { heal } : {}), ...(temp ? { temp } : {}), ...(u.die !== undefined ? { die: Math.floor(comp.evalF(u.die)) } : {}) }
    if (!what.effect && !what.condition && !what.heal && !what.temp) throw new Error('That comes to nothing.')
    await castOn(campaign!.id, char.id, picked, what, !!u.concentration, id)
  }).then((ok) => { if (ok) { if (!instead.current) onUse(names); else instead.current.done?.(names); onClose() } })

  return createPortal(
    <div className="trig-back" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className="trig-card cast-card" role="dialog" aria-label={name} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void send() }}>
        <h3>{name}</h3>
        {uses.length === 1 && u.label && <b className="small">{u.label}</b>}
        {uses.length > 1 && <div className="cast-kinds">{uses.map((x, i) => <button type="button" key={i} className={`role-chip ${way === i ? 'on' : ''}`} aria-pressed={way === i} onClick={() => { setWay(i); setSkill('') }}>{x.label ?? effectDef(reg, x.effect ?? x.applies ?? '')?.name ?? `Option ${i + 1}`}</button>)}</div>}
        {def?.description && <div className="muted small"><b>Effect</b><RichDoc text={def.description.replaceAll('{pickName}', 'the chosen skill or tool')} /></div>}
        {def?.pick && <label className="cast-line"><span>Skill or tool</span><PickSkill reg={reg} only={u.proficient ? comp : undefined} value={skill} onChange={setSkill} label="Skill or tool" /></label>}
        {!u.applies && <div className="cast-line"><span>On</span><PickTargets members={members} me={reg.party?.character} to={picked} setTo={setTo} limit={limit} /></div>}
        {!u.applies && picked.length > limit && <p className="err small">It reaches up to {limit} creatures.</p>}
        {blocked && <p className="err small">You can't concentrate now: {blocked}.</p>}
        {now && !blocked && <p className="small">This ends your concentration on {now}.</p>}
        {lasts && <p className="muted small">It lasts {lasts}, or until it's used.</p>}
        {(u.condition || def?.cast?.harmful) && <p className="muted small">They have to accept it before it goes on their sheet.</p>}
        {t.error && <p className="err small" role="alert">{t.error}</p>}
        <div className="row"><button className="on" disabled={!ready || t.busy}>{t.busy ? 'Using…' : `Use ${name}`}</button>
          <button type="button" disabled={t.busy} title="It's used up, and no effect goes on anyone's sheet" onClick={() => { onUse(); onClose() }}>Just use {spends ? `your ${spends}` : 'it'}</button>
          <button type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </div>, document.body)
}
