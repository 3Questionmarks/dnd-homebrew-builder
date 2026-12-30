import { because } from '../engine/why'
import { brews } from '../engine/brew'
import { effectDef } from '../engine/effects'
import { exhRestLevels } from '../engine/exhaustion'
import { clockOf, nowOf, passTime, putClock } from '../engine/clock'
import { dayOf } from '../engine/calendar'
import { useEffect, useRef, useState } from 'react'
import type { Computed } from '../engine/compute'
import { changeDice, dicePools, giveBack, withDice, type DicePool } from '../engine/classes'
import { roll, signed } from '../engine/dice'
import { settingsOf } from '../engine/settings'
import { autoPickFood, foodsOf } from '../engine/foods'
import type { Character, Registry, Work } from '../engine/types'
import type { Roller } from '../App'
import { DiceDetail } from './DiceDetail'
import { HourButtons } from './HourButtons'
import { roundsText } from './SheetTab'
import { SourceSuffix } from './RichText'
import { dayOpts, foodNeed, ownRestHours, shortRestFood, type RestKind } from '../engine/needs'
import { partOf, restWith, type PartyStep } from '../engine/partyTime'
import { dropMods, longRestLeft, restRegain, startRest, takeRest, type RestPlan } from '../engine/restPlan'
import { restLength, durLeft, type Dur } from '../engine/timed'
import { allotted, moveItem, restHours, resumeRest, stopRest, totalPoints, type RestItem } from '../engine/restProgress'
import { busyWith, pickOf } from '../engine/attunement'
import { openProjects, projectsOf, restWorkHours, workAfter } from '../engine/projects'
import { AttunePicker } from './Attune'
import { ClockInput } from './ClockInput'
import { fitWork, WorkPicker } from './Projects'
import type { SentPlan } from '../online/campaigns'
import { inBody } from './InBody'
import { skipGivenRest } from '../engine/restore'

export type { RestKind }
type Kind = RestKind

/** Effects a rest outlasts: a Short Rest is an hour (600 rounds), a Long Rest ends every timed effect. */
function effectsEnding(char: Character, reg: Registry, kind: Kind, restRounds = 600) {
  return (char.activeEffects ?? []).filter((id) => {
    const d = effectDef(reg, id)
    if (d?.untilTurn) return true
    if (d?.rest === 'ends') return kind !== 'short'
    const n = char.effectRounds?.[id]
    if (d?.rest === 'outlasts') return n != null && n > 0 && n <= restRounds
    // what takes days (a shrub growing in its pot) goes on
    if (id.startsWith('item:') && n != null && n > 14400) return n <= restRounds
    return n != null && n > 0 && (kind !== 'short' || n <= restRounds)
  })
}

const TEXT: Record<Kind, { title: string; page?: number; body: string[] }> = {
  full: {
    title: 'Full Rest',
    body: ['Homebrew: a Full Rest is a period of about 2 days spent resting, with only small interruptions. It gives the benefits of a Long Rest and fully restores your Hit Points and Hit Point Dice, and you can take Long Rests again.'],
  },
  short: {
    title: 'Short Rest', page: 643,
    body: ['A Short Rest is a 1-hour period of downtime, during which a creature does nothing more strenuous than reading, talking, eating, or standing watch. To start a Short Rest, you must have at least 1 Hit Point.',
      'Spend Hit Point Dice. You can spend one or more of your Hit Point Dice to regain Hit Points. For each Hit Point Die you spend in this way, roll the die and add your Constitution modifier to it. You regain Hit Points equal to the total (minimum of 1 Hit Point). You can decide to spend an additional Hit Point Die after each roll.'],
  },
  long: {
    title: 'Long Rest', page: 637,
    body: ['A Long Rest is a period of extended downtime—at least 8 hours—available to any creature. During a Long Rest, you sleep for at least 6 hours and perform no more than 2 hours of light activity, such as reading, talking, eating, or standing watch.',
      'During sleep, you have the Unconscious condition. After you finish a Long Rest, you must wait at least 16 hours before starting another one. To start a Long Rest, you must have at least 1 Hit Point.'],
  },
}

/** A readable name for a stat key: 'hp' → Hit Point maximum, 'skill.stealth' → Stealth, 'speed.fly' → Fly speed. */
function statName(key: string, reg: Registry) {
  const ab = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)
  const [head, rest] = [key.split('.')[0], key.split('.').slice(1).join('.')]
  if (!rest) return ab(key) ?? ({ hp: 'Hit Point maximum', ac: 'Armor Class', initiative: 'Initiative', prof: 'Proficiency Bonus', speed: 'Walking speed', attunementSlots: 'Attunement slots' } as Record<string, string>)[key] ?? cap(key)
  if (head === 'skill') return reg.rules.skills.find((x) => x.id === rest)?.name ?? cap(rest)
  if (head === 'save') return `${ab(rest) ?? cap(rest)} save`
  if (head === 'speed') return `${cap(rest)} speed`
  if (head === 'passive') return `Passive ${reg.rules.skills.find((x) => x.id === rest)?.name ?? cap(rest)}`
  return cap(rest)
}

/** Modifiers set by hand on the sheet (+2 AC from a spell…), each one removable on a rest. */
function handMods(char: Character, reg: Registry) {
  const out: { k: string; label: string; dur?: Dur; reduction?: boolean }[] = []
  const sa = char.statAdjust ?? {}, aa = char.abilityAdjust ?? {}
  const sg = (n: number) => (n >= 0 ? `+${n}` : `${n}`)
  const named = (base: string, note?: string) => (note ? `${base} (${note})` : base)
  for (const [key, list] of Object.entries(sa.others ?? {})) list.forEach((m, i) => out.push({ k: `mod:s:${key}:${i}`, label: named(`${statName(key, reg)} ${sg(m.amount)}`, m.note), dur: m.dur, reduction: key === 'hp' && m.amount < 0 }))
  for (const [key, v] of Object.entries(sa.override ?? {})) if (v != null) out.push({ k: `mod:so:${key}`, label: `${statName(key, reg)} set to ${v}`, dur: sa.overrideDur?.[key] })
  for (const [key, list] of Object.entries(aa.others ?? {})) list.forEach((m, i) => out.push({ k: `mod:a:${key}:${i}`, label: named(`${statName(key, reg)} score ${sg(m.amount)}`, m.note), dur: m.dur, reduction: m.amount < 0 }))
  for (const [key, list] of Object.entries(aa.maxOthers ?? {})) list.forEach((m, i) => out.push({ k: `mod:am:${key}:${i}`, label: named(`${statName(key, reg)} maximum ${sg(m.amount)}`, m.note), dur: m.dur }))
  for (const [key, v] of Object.entries(aa.override ?? {})) if (v != null) out.push({ k: `mod:ao:${key}`, label: `${statName(key, reg)} score set to ${v}`, dur: aa.overrideDur?.[key] })
  for (const [key, v] of Object.entries(aa.maxOverride ?? {})) if (v != null) out.push({ k: `mod:amo:${key}`, label: `${statName(key, reg)} maximum set to ${v}`, dur: aa.maxOverrideDur?.[key] })
  return out
}

const fmtLead = (s: number) => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min' }


interface DieRoll { id: number; total: number; detail: string; /** its size, with dice of several sizes */ die?: number }
/** How many of these rolls used this size of die. */
const rolled = (rolls: DieRoll[], p: DicePool, pools: DicePool[]) => rolls.filter((r) => (r.die ?? pools[0].die) === p.die).length

/** Hit Point Dice: boxes (spent / about to be spent), a roll button and what each roll healed. */
function HitDiceBlock({ pools, con, pending, rolls, autoHeal, setAutoHeal, onRoll, canRoll, note, onBox }: {
  pools: DicePool[]; con: number; rolls: DieRoll[]; /** the rolls are for a rest that's still to be taken */ pending?: boolean
  autoHeal: boolean; setAutoHeal: (v: boolean) => void; onRoll: (die: number) => void; canRoll: boolean; note?: React.ReactNode; onBox?: (die: number, i: number) => void
}) {
  return (
    <div className="rest-hd">
      <h4>Hit Point Dice {pools.length === 1 && <small className="muted">d{pools[0].die}{con ? signed(con) : ''} each</small>}</h4>
      {pools.map((p) => {
        const soon = pending ? rolled(rolls, p, pools) : 0
        return (
          <div key={p.die} className="hd-pool">
            {pools.length > 1 && <small className="muted">d{p.die}{con ? signed(con) : ''}</small>}
            <div className="hd-boxes">{Array.from({ length: p.max }, (_, i) => {
              const cls = `hd-box ${i < p.spent ? 'used' : i < p.spent + soon ? 'pending' : ''}`
              return onBox ? <button key={i} className={cls} title={i < p.spent ? 'Spent: click to recover it' : 'Click to mark it spent'} onClick={() => onBox(p.die, i)} /> : <span key={i} className={cls} />
            })}</div>
          </div>
        )
      })}
      <div className="row">
        {pools.map((p) => <button key={p.die} className="primary" disabled={!canRoll || p.spent + (pending ? rolled(rolls, p, pools) : 0) >= p.max} onClick={() => onRoll(p.die)}>Roll {pools.length > 1 ? `a d${p.die}` : 'Hit Point Die'}</button>)}
        <div className="rest-row inline"><button type="button" className={`act-box ${autoHeal ? 'on' : ''}`} aria-pressed={autoHeal} onClick={() => setAutoHeal(!autoHeal)} /><span onClick={() => setAutoHeal(!autoHeal)}>Heal by the result</span></div>
      </div>
      {rolls.map((r) => <div key={r.id} className="small">{autoHeal ? '+' : ''}{r.total}{autoHeal ? ' HP' : ''} <span className="muted"><DiceDetail text={r.detail.split('\n').pop() ?? ''} /></span></div>)}
      {note && <div className="small muted">{note}</div>}
    </div>
  )
}

/** Rest uses (limited Short Rests per Long Rest, Long Rests per Full Rest) as boxes: click to mark used or get one back. */
export function RestUses({ char, update, reg }: { char: Character; update: (fn: (c: Character) => Character) => void; reg: Registry }) {
  const o = settingsOf(char, reg).options
  const n = (k: string, d: number) => (typeof o[k] === 'number' ? (o[k] as number) : d)
  const rows = [
    o.shortRestLimit === true && { k: 'shortRestsTaken' as const, name: 'Short Rests', reset: 'reset on a Long Rest', max: n('shortRestsPerLong', 2) },
    o.fullRests === true && { k: 'longRestsTaken' as const, name: 'Long Rests', reset: 'reset on a Full Rest', max: n('longRestsPerFull', 5) },
  ].filter(Boolean) as { k: 'shortRestsTaken' | 'longRestsTaken'; name: string; reset: string; max: number }[]
  if (!rows.length) return null
  return (
    <div className="rest-uses">
      {rows.map((x) => {
        const used = Math.min(x.max, char[x.k] ?? 0)
        const set = (v: number) => update((c) => ({ ...c, [x.k]: Math.max(0, Math.min(x.max, v)) || undefined }))
        return (
          <div key={x.k} className="rest-use-row">
            <span className="small"><b>{x.name}</b> <span className="muted">· {x.reset}</span></span>
            <div className="hd-boxes">{Array.from({ length: x.max }, (_, i) => (
              <button key={i} className={`hd-box ${i < used ? 'used' : ''}`} title={i < used ? 'Used: click to get it back' : 'Click to mark it used'} onClick={() => set(i < used ? i : i + 1)} />
            ))}</div>
          </div>
        )
      })}
    </div>
  )
}

const hdRoll = (hd: number, con: number, { maxHitDice, doubleHitDice }: Computed) => {
  const r = roll(`${maxHitDice ? hd : `1d${hd}`}${con ? `${con > 0 ? '+' : ''}${con}` : ''}`, `Hit Point Die (d${hd})`)
  return doubleHitDice ? { ...r, total: Math.max(1, r.total) * 2, detail: `(${r.detail}) × 2` } : r
}

/** The Hit Dice button on the sheet: see them, spend one to heal now, or mark them spent / recovered by hand. */
export function HitDicePanel({ char, update, comp, reg, roller, onClose }: { char: Character; update: (fn: (c: Character) => Character) => void; comp: Computed; reg: Registry; roller: Roller; onClose: () => void }) {
  const maxHp = comp.stat('hp'), cur = char.hp.current ?? maxHp
  const con = comp.stat('con'), pools = dicePools(char, reg)
  const spent = pools.reduce((n, p) => n + p.spent, 0)
  const [autoHeal, setAutoHeal] = useState(true)
  const [rolls, setRolls] = useState<DieRoll[]>([])
  const setSpent = (die: number, n: number) => update((c) => withDice(c, dicePools(c, reg).map((p) => (p.die === die ? { ...p, spent: Math.max(0, Math.min(p.max, n)) } : p))))
  return inBody(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel rest-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Hit Point Dice">
        <header><h3>Hit Point Dice</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        <HitDiceBlock pools={pools} con={con} rolls={rolls} autoHeal={autoHeal} setAutoHeal={setAutoHeal}
          canRoll onBox={(die, i) => setSpent(die, i < pools.find((p) => p.die === die)!.spent ? i : i + 1)}
          onRoll={(hd) => {
            const r = hdRoll(hd, con, comp), heal = Math.max(1, r.total)
            roller.push(r); setRolls((x) => [...x, { id: r.id, total: heal, detail: r.detail }])
            update((c) => {
              const now = c.hp.current ?? maxHp, hp = Math.min(maxHp, now + (autoHeal ? heal : 0))
              return because(c, { ...changeDice(c, reg, 0, 1, { [hd]: 1 }), hp: { ...c.hp, current: hp >= maxHp ? null : hp } }, `Hit Point Die (d${hd})`, { max: maxHp })
            })
          }}
          note={<>Hit Points: {cur} / {maxHp}</>} />
        <div className="row mt">
          <button disabled={spent === 0} onClick={() => update((c) => withDice(c, giveBack(dicePools(c, reg), 1)))}>Recover one</button>
          <button disabled={spent === 0} onClick={() => update((c) => withDice(c, giveBack(dicePools(c, reg), Infinity)))}>Recover all</button>
        </div>
        {(settingsOf(char, reg).options.shortRestLimit === true || settingsOf(char, reg).options.fullRests === true) && <><h4>Rests</h4><RestUses char={char} update={update} reg={reg} /></>}
      </aside>
    </div>)
}

const fmtPts = (n: number) => (n % 1 ? `${Math.floor(n) || ''}½` : `${n}`)

/** Food of the party's that can be eaten on a rest. `key` is for the panel; `item` and `uid` say where it is. */
export interface PartyFood { key: string; item: string; uid: string; name: string; food: number; qty: number; where: string }
/** Getting ready for a rest that's taken together: it happens once everyone is. */
export interface Together { id: string; hours: number; hourly: boolean; fed: boolean; foods: PartyFood[]; plan?: SentPlan | null; ready: (p: SentPlan, food: PartyFood[], n: Record<string, number>) => Promise<void> }
interface RestProps {
  kind: Kind; char: Character; update: (fn: (c: Character) => Character) => void; comp: Computed; reg: Registry; roller: Roller; onClose: () => void
  /** the party rest this answers: its hours pass, and the character is past it. With party time on and no party rest,
   * resting is the character's own business and moves no time. */
  party?: PartyStep
  together?: Together
  /** the rest under way is one the party takes together, and who moves it on */
  led?: string
  /** what gives this Short Rest (Prayer of Healing): it takes no time and isn't one of the limited rests */
  given?: string
}
export function RestPanel(p: RestProps) {
  if (p.char.restProgress && !p.party && !p.together && !p.given) return <RestProgressPanel char={p.char} update={p.update} reg={p.reg} onClose={p.onClose} led={p.led} />
  return <RestSetup {...p} />
}

/** What was picked for a rest taken together, so closing the panel, or changing it once ready, keeps it (and the dice rolled). */
interface Form { eat: Record<string, number>; picks: Record<string, number>; skip: string[]; rolls: DieRoll[]; autoHeal: boolean; counts: boolean; fed: boolean; work?: Work[]; awake?: boolean; attune?: string[] }
const drafts = new Map<string, Form>()

function RestSetup({ kind, char, update, comp, reg, roller, onClose, party, together, given }: RestProps) {
  const st = settingsOf(char, reg)
  const opts = st.options
  const withParty = !!party || !!together
  const still = (!!reg.campaign?.time && !withParty) || !!given
  // someone who needs fewer hours finishes early. On their own they can still rest as long as the others would
  const length = together?.hours ?? party?.rest?.hours ?? restLength(kind, opts), ownLen = ownRestHours(char, reg, kind, length)
  const [quick, setQuick] = useState(true), len = given ? 0 : quick || withParty ? ownLen : length
  const draft = `${together?.id} ${char.id}`, [had] = useState(() => (together ? drafts.get(draft) ?? (together.plan?.form as Form | undefined) : undefined))
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const num = (k: string, d: number) => (typeof opts[k] === 'number' ? (opts[k] as number) : d)
  const fullOn = opts.fullRests === true
  const long = kind !== 'short'
  const start = useRef(char) // for Reset: the sheet as it was when the panel opened
  // when the rest started: players rarely keep the clock exact, so they can say "it's actually 10 PM"
  const clockSec = clockOf(char).sec, dayLen = dayOf(char)
  const [startSec, setStartSec] = useState(() => clockSec - (clockSec % 60))
  const [earlierIs, setEarlierIs] = useState<'today' | 'tomorrow'>('today')
  const sameMinute = Math.floor(startSec / 60) === Math.floor(clockSec / 60)
  const earlier = !withParty && !still && !sameMinute && startSec < clockSec
  const lead = sameMinute || withParty || still ? 0 : earlier ? (earlierIs === 'tomorrow' ? startSec + dayLen - clockSec : 0) : startSec - clockSec
  /** Put the clock at the rest's start: later times let the time pass (durations count down); an earlier time today just corrects the clock. */
  const begin = (c: Character): Character => {
    if (sameMinute || withParty || still) return c
    if (lead > 0) return passTime(c, lead, reg)
    return putClock(c, clockOf(c).day * dayOf(c) + startSec)
  }
  const maxHp = comp.stat('hp')
  const cur = char.hp.current ?? maxHp
  const dice = dicePools(char, reg)
  const hdMax = char.level
  const hdSpent = Math.min(hdMax, char.hitDiceUsed ?? 0)
  const con = comp.stat('con')

  // what a Long / Full Rest gives back: everything, or a share when Full Rests are on
  const hpPct = kind === 'full' ? num('fullRestHpPct', 100) : fullOn ? num('longRestHpPct', 50) : 100
  const hdPct = kind === 'full' ? num('fullRestHdPct', 100) : fullOn ? num('longRestHdPct', 50) : null
  const recoverHalf = !fullOn && opts.hitDiceRecovery === 'half'
  const hdBack = hdPct !== null
    ? Math.min(hdSpent, hdPct > 0 ? Math.max(1, Math.floor((hdMax * hdPct) / 100)) : 0)
    : recoverHalf ? Math.min(hdSpent, Math.max(1, Math.floor(hdMax / 2))) : hdSpent
  const hpGain = Math.ceil((maxHp * hpPct) / 100)
  const exhBack = Math.min(char.exhaustion ?? 0, exhRestLevels(opts, kind))

  // limits
  const shortLeft = opts.shortRestLimit === true ? num('shortRestsPerLong', 2) - (char.shortRestsTaken ?? 0) : Infinity
  const longLeft = fullOn ? num('longRestsPerFull', 5) - (char.longRestsTaken ?? 0) : Infinity

  // food: a meter you fill with food you carry (or tick "provided")
  const snack = shortRestFood(char, reg)
  const need = long ? foodNeed(char, reg) * (kind === 'full' ? 2 : 1) : snack.need
  const foodOn = opts.foodRule === true && need > 0 && !given
  const mine = foodsOf(char, reg), theirs = foodOn ? together?.foods ?? [] : []
  const foods = [...mine.map((f) => ({ ...f, where: '' })), ...theirs.map((f) => ({ uid: f.key, name: f.name, food: f.food, qty: f.qty, excluded: false, where: f.where }))]
  const [fed, setFed] = useState(had?.fed ?? together?.fed ?? party?.rest?.fed ?? false)
  // food already eaten since the last rest (eaten by hand on the sheet) counts first
  const pre = foodOn && long ? Math.min(need, char.foodSinceRest ?? 0) : 0
  // your own first, then the party's
  const autoPick = () => {
    const own = autoPickFood(mine, need - pre), got = mine.reduce((n, f) => n + f.food * Math.min(f.qty, own[f.uid] ?? 0), 0)
    return got >= need - pre || !theirs.length ? own : { ...own, ...autoPickFood(theirs.map((f) => ({ ...f, uid: f.key })), need - pre - got) }
  }
  const [eat, setEat] = useState<Record<string, number>>(() => had?.eat ?? autoPick())
  const picked = foods.reduce((n, f) => n + f.food * Math.min(f.qty, eat[f.uid] ?? 0), 0)
  const eaten = pre + picked
  const have = mine.reduce((n, f) => n + f.food * f.qty, 0), shared = theirs.reduce((n, f) => n + f.food * f.qty, 0)
  const share = !foodOn || fed ? 1 : Math.min(1, eaten / need)
  // a Full Rest is all or nothing: no partial Full Rests
  const isPartial = share < 1 && kind === 'long'
  // and so is a Short Rest
  const nothingBack = share < 1 && kind === 'short'

  // what this rest can give back, each in units (uses, dice, levels) with a point cost per unit for partial rests:
  // a Short Rest resource (any uses back on a Short Rest) ½ a use, a Long Rest one 1, a Full Rest one 2
  type Benefit = { k: string; label: React.ReactNode; max: number; cost: number; unit: string; note?: string }
  const costOf = (reset?: string) => ((reset ?? '').toLowerCase().includes('short') ? 0.5 : 1)
  const resources = comp.resources.map((r) => {
    const used = char.resourcesUsed[r.name] ?? 0, n = restRegain(r.reset, kind)
    return { r, used, max: n === null ? used : Math.min(n, used) }
  }).filter((x) => x.max > 0)
  const benefits: Benefit[] = [
    ...(long && cur < maxHp ? [{ k: 'hp', label: hpPct >= 100 ? 'Regain all lost Hit Points' : `Regain ${hpPct}% of your Hit Points`, max: 1, cost: 1, unit: '', note: `${cur} → ${Math.min(maxHp, cur + hpGain)}` }] : []),
    ...(long && hdBack > 0 ? [{ k: 'hd', label: 'Regain spent Hit Point Dice', max: hdBack, cost: 1, unit: 'die', note: `up to ${hdBack} of ${hdSpent} spent${recoverHalf ? ' (half your level, by the Rules setting)' : hdPct !== null && hdPct < 100 ? ` (${hdPct}% of your level)` : ''}` }] : []),
    ...(exhBack > 0 ? [{ k: 'exh', label: 'Exhaustion level decreases', max: exhBack, cost: 1, unit: 'level', note: `now ${char.exhaustion}` }] : []),
    ...resources.map(({ r, used, max }) => ({ k: `res:${r.name}`, label: r.name, max, cost: kind === 'short' ? 0 : costOf(r.reset), unit: 'use', note: `${used} spent` })),
  ]
  const points = benefits.reduce((n, b) => n + b.cost * b.max, 0)
  const budget = Math.floor(points * share * 2) / 2
  // picks: how many units of each to take back. Full food: everything; short: filled in order until the points run out
  const fillPicks = (sh: number) => {
    const out: Record<string, number> = {}
    let left = Math.floor(points * sh * 2) / 2
    for (const b of benefits) {
      const n = sh >= 1 ? b.max : b.cost ? Math.min(b.max, Math.floor(left / b.cost)) : b.max
      out[b.k] = n; left -= n * b.cost
    }
    return out
  }
  const [picks, setPicks] = useState<Record<string, number>>(() => had?.picks ?? fillPicks(kind === 'long' ? share : 1))
  const pick = (k: string) => picks[k] ?? 0
  const setPick = (k: string, n: number) => setPicks((p) => ({ ...p, [k]: n }))
  const spentPts = benefits.reduce((n, b) => n + b.cost * Math.min(b.max, pick(b.k)), 0)
  // re-fill the picks when the food changes
  const refill = (nextEat: Record<string, number>, nextFed: boolean) => {
    const e = pre + foods.reduce((n, f) => n + f.food * Math.min(f.qty, nextEat[f.uid] ?? 0), 0)
    setPicks(fillPicks(!foodOn || nextFed || kind !== 'long' ? 1 : Math.min(1, e / need)))
  }

  const ending = given ? [] : effectsEnding(char, reg, kind, len * 600)
  // effects the rest doesn't end: you can still end them, and the rest counts them down
  const lasting = given ? [] : (char.activeEffects ?? []).filter((id) => !ending.includes(id) && !id.startsWith('curse:')) // a rest doesn't lift a curse
  const allEff = [...ending, ...lasting]
  const restRounds = len * 600
  const mods = handMods(char, reg)
  const temps = (char.hp.tempSources ?? []).filter((x) => x.amount > 0)
  // removing hand-set modifiers and temporary HP is offered (free); ticked to start: temp HP on a Long Rest, and the
  // reductions a Long Rest ends (Hit Point maximum, ability scores)
  const defaultOff = () => new Set([...lasting.map((id) => `eff:${id}`), ...mods.filter((m) => !(long && m.reduction && m.dur)).map((m) => m.k), ...(kind === 'short' ? ['temp', ...temps.map((t) => `temp:${t.name}`)] : [])])
  const [skip, setSkip] = useState<Set<string>>(() => (had ? new Set(had.skip) : defaultOff()))
  const [autoHeal, setAutoHeal] = useState(had?.autoHeal ?? true)
  const [rolls, setRolls] = useState<DieRoll[]>(had?.rolls ?? [])
  const [counts, setCounts] = useState(had?.counts ?? !given) // uses one of the limited rests
  // the hours that aren't slept can go into projects: all of them for someone who stays up while the others rest
  const [awake, setAwake] = useState(had?.awake ?? false), [workPicked, setWork] = useState<Work[]>(had?.work ?? []), projects = openProjects(char).length > 0
  const [attuning, setAttuning] = useState<string[]>(had?.attune ?? busyWith(char).map(pickOf))
  const hourly = together ? together.hourly : party ? !!partOf(party.rest!) : opts.restHourly === true && long && !still
  const room = given ? { inside: 0, spare: 0, read: 0 } : restWorkHours(char, reg, kind, length), inside = Math.floor(room.inside), spare = Math.floor((withParty || (quick && !hourly)) ? room.spare : 0), workMax = awake ? Math.floor(length) : inside + spare
  // attuning takes all of a Short Rest
  const read = kind === 'short' && attuning.length ? 0 : Math.floor(room.read), hoursFree = awake ? { all: workMax, other: workMax } : { all: read + spare, other: workMax }
  const work = fitWork(char, reg, workPicked, hoursFree)
  const form: Form = { eat, picks, skip: [...skip], rolls, autoHeal, counts, fed, work: workPicked, awake, attune: attuning }
  useEffect(() => { if (together) drafts.set(draft, form) })
  const on = (k: string) => !skip.has(k)
  const toggle = (k: string) => setSkip((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  // Hit Point Dice: on a Short Rest, and on a Long Rest with Full Rests (it can spend the dice it gives back)
  const canSpendHd = kind === 'short' || (fullOn && opts.longRestSpendHd !== false)
  const back = long ? Math.min(hdBack, pick('hd')) : 0
  const base = long && pick('hp') > 0 ? Math.min(maxHp, cur + hpGain) : cur
  const pendingHeal = autoHeal ? rolls.reduce((n, x) => n + x.total, 0) : 0
  const after = Math.min(maxHp, base + pendingHeal)

  const diceNow = giveBack(dice, back)
  const spendHitDie = (hd: number) => {
    const r = hdRoll(hd, con, comp)
    roller.push(r)
    setRolls((x) => [...x, { id: r.id, total: Math.max(1, r.total), detail: r.detail, die: hd }])
  }

  const canBrew = long && !awake ? brews(char, reg) : [], brewing = canBrew.filter((b) => on(`brew:${b.by}`))
  // hour by hour (Rules option): recovery comes in as the hours pass
  const plan = (): RestPlan => {
    const attune = attuning.length ? { attune: attuning } : {}
    if (awake) return { kind, hours: length, awake, work, ...attune, hp: 0, back: 0, spent: 0, exh: 0, res: [], mods: [], effects: [], temps: null, partial: false, counts: false, maxHp }
    const late = withParty ? 0 : workAfter(char, { inside, read }, work)
    const lHp = Math.ceil((maxHp * (fullOn ? num('longRestHpPct', 50) : 100)) / 100)
    const lHd = Math.min(hdSpent, Math.max(1, Math.floor((hdMax * (fullOn ? num('longRestHdPct', 50) : 100)) / 100)))
    return {
      ...attune, ...(brewing.length ? { brew: brewing } : {}), kind, hours: len, hp: nothingBack ? 0 : Math.max(0, after - cur), back: nothingBack ? 0 : back, spent: nothingBack ? 0 : rolls.length, ...(!nothingBack && dice.length > 1 && rolls.length ? { spentBy: Object.fromEntries(dice.map((p) => [p.die, rolled(rolls, p, dice)])) } : {}), exh: nothingBack ? 0 : pick('exh'),
      res: nothingBack ? [] : resources.map(({ r, used }) => ({ name: r.name, n: Math.min(pick(`res:${r.name}`), used), cost: costOf(r.reset) })).filter((x) => x.n > 0),
      mods: mods.map((m) => m.k).filter(on), effects: allEff.filter((id) => on(`eff:${id}`)),
      temps: temps.length ? temps.filter((t) => on(`temp:${t.name}`)).map((t) => t.name) : char.hp.temp > 0 && on('temp') ? 'all' : null,
      ...(work ? { work, ...(late ? { after: late } : {}) } : {}), food: foodOn && !nothingBack ? meal() : undefined, partial: isPartial, counts: counts && !nothingBack, maxHp,
      asLong: kind === 'full' ? { hours: ownRestHours(char, reg, 'long'), hpGain: Math.min(Math.max(0, maxHp - cur), lHp), hdBack: lHd, resources: comp.resources.filter((x) => restRegain(x.reset, 'long') === null).map((x) => x.name) } : undefined,
    }
  }
  /** What's eaten: all of it now, or for a Full Rest half now and half at hour 24. */
  const meal = (): RestPlan['food'] => {
    const first = kind === 'full' ? Math.max(0, need / 2 - pre) : Infinity
    if (fed) { const all = Math.max(0, need - pre), now = Math.min(all, first); return { eat: {}, value: now, ...(all > now ? { laterValue: all - now } : {}) } }
    const now: Record<string, number> = {}, later: Record<string, number> = {}, isMine = new Set(mine.map((f) => f.uid))
    let left = first, value = 0, laterValue = 0
    for (const f of foods) {
      const n = Math.min(f.qty, eat[f.uid] ?? 0), a = Math.min(n, Math.max(0, Math.ceil(left / f.food)))
      left -= a * f.food; value += a * f.food; laterValue += (n - a) * f.food
      if (a && isMine.has(f.uid)) now[f.uid] = a
      if (n - a && isMine.has(f.uid)) later[f.uid] = n - a
    }
    return { eat: now, value, ...(laterValue ? { later, laterValue } : {}) }
  }
  const take = async () => {
    const p = plan()
    if (together) {
      setBusy(true); setError('')
      const from = fed ? [] : theirs.filter((f) => (eat[f.key] ?? 0) > 0)
      try { await together.ready({ ...p, form }, nothingBack || awake ? [] : from, eat); onClose() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
      return
    }
    update((c0) => (party ? restWith(c0, party, p, reg, !reg.campaign?.time) : hourly ? startRest(begin(c0), p, reg) : given ? skipGivenRest(takeRest(c0, p, reg, true)) : takeRest(begin(c0), p, reg, still)))
    if (party || !hourly) onClose()
  }

  const t = TEXT[kind]
  // the wait since the last Long (or Full) Rest ended, measured to when this one would start. Putting the clock right doesn't change it
  const waitH = opts.longRestWait === true ? num('longRestWaitHours', 16) : 0
  const startsAt = nowOf(char) + lead
  const waitLeft = waitH && char.lastRestEnd !== undefined ? char.lastRestEnd + waitH * 3600 - startsAt : 0
  const blocked = awake ? [] : [
    kind === 'long' && waitLeft > 0 && `It's too soon for another Long Rest: ${waitH} hours must pass after one ends. ${Math.floor(waitLeft / 3600)} h ${Math.ceil((waitLeft % 3600) / 60)} min to go.`,
    cur < 1 && `You need at least 1 Hit Point to start a ${t.title}.`,
    kind === 'short' && counts && shortLeft <= 0 && `You've taken all ${num('shortRestsPerLong', 2)} Short Rests allowed before a Long Rest.`,
    kind === 'long' && counts && longLeft <= 0 && `You've taken all ${num('longRestsPerFull', 5)} Long Rests allowed before a Full Rest.`,
    kind === 'full' && foodOn && !fed && eaten < need && `A Full Rest needs all ${need} food: you've picked ${eaten}. There's no partial Full Rest.`,
    nothingBack && `This Short Rest takes ${need} food and you've picked ${eaten}. Without it, the rest gives you nothing.`,
    isPartial && spentPts > budget && `You've picked ${spentPts} points of benefits, but your food only covers ${budget}.`,
  ].filter(Boolean) as string[]
  const row = (k: string, label: React.ReactNode, note?: React.ReactNode) => (
    <div key={k} className="rest-row"><button type="button" className={`act-box ${on(k) ? 'on' : ''}`} aria-pressed={on(k)} onClick={() => toggle(k)} />
      <span onClick={() => toggle(k)}>{label}{note && <small className="muted"> · {note}</small>}</span></div>
  )
  // a benefit: a tickbox when it's all or nothing, a stepper when you can take back part of it
  const benefitRow = (b: Benefit) => {
    const n = Math.min(b.max, pick(b.k))
    return (
      <div key={b.k} className="rest-row">
        {isPartial && b.cost > 0 && <span className="rest-cost" title="Points per unit on a partial rest">{b.cost === 0.5 ? '½' : b.cost}</span>}
        {b.max > 1
          ? <span className="qty small-qty">
            <button onClick={() => setPick(b.k, Math.max(0, n - 1))} disabled={n <= 0}>−</button>
            <b className="rest-n">{n}/{b.max}</b>
            <button onClick={() => setPick(b.k, Math.min(b.max, n + 1))} disabled={n >= b.max}>+</button>
          </span>
          : <button type="button" className={`act-box ${n ? 'on' : ''}`} aria-pressed={!!n} onClick={() => setPick(b.k, n ? 0 : 1)} />}
        <span>{b.label}{b.max > 1 && b.unit ? <small className="muted"> ({b.unit === 'die' ? 'dice' : `${b.unit}s`})</small> : null}{b.note && <small className="muted"> · {b.note}</small>}</span>
      </div>
    )
  }
  const tempRows = temps.length
    ? temps.map((t) => row(`temp:${t.name}`, <>Lose Temporary Hit Points from <span style={t.color ? { color: t.color } : undefined}>{t.name}</span></>, `${t.amount}`))
    : char.hp.temp > 0 ? [row('temp', 'Lose Temporary Hit Points', `${char.hp.temp}`)] : []
  const nothing = !benefits.length && !allEff.length && !tempRows.length && !mods.length
  const limited = !given && (kind === 'short' && shortLeft !== Infinity) || (kind === 'long' && longLeft !== Infinity)
  const setEatN = (uid: string, n: number) => { const e = { ...eat, [uid]: n }; setEat(e); refill(e, fed) }
  const pct = Math.min(100, Math.round((eaten / need) * 100))

  return inBody(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel rest-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t.title}>
        <header><h3>{t.title}</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        {given ? <p className="muted small">From {given}. It takes no time{opts.shortRestLimit === true ? ' and isn’t one of your Short Rests' : ''}.</p> : t.body.map((p, i) => <p key={i} className="muted small">{p}</p>)}
        {withParty && projects && <div className="seg rest-awake"><button className={awake ? '' : 'on'} aria-pressed={!awake} onClick={() => setAwake(false)}>Rest</button><button className={awake ? 'on' : ''} aria-pressed={awake} onClick={() => setAwake(true)}>Stay up and work</button></div>}
        {projects && (workMax > 0 || (hoursFree.all > 0 && openProjects(char).some((p) => p.kind === 'study'))) && <><h4>Projects</h4><WorkPicker {...{ char, reg, update }} work={workPicked} set={setWork} room={hoursFree} /></>}
        {!given && <AttunePicker {...{ char, reg, comp }} picked={attuning} set={setAttuning} />}
        {!awake && <>{limited && <>
          <RestUses char={char} update={update} reg={reg} />
          <div className="rest-row"><button type="button" className={`act-box ${counts ? 'on' : ''}`} aria-pressed={counts} onClick={() => setCounts(!counts)} />
            <span onClick={() => setCounts(!counts)}>Use a {t.title}</span></div>
        </>}

        {foodOn && (
          <div className="rest-food">
            <h4>Food <small className="muted">{need} needed{kind === 'full' ? ' (2 days)' : ''} · you carry {have}{shared > 0 ? ` · the party has ${shared}` : ''}</small></h4>
            <div className="rest-row"><button type="button" className={`act-box ${fed ? 'on' : ''}`} aria-pressed={fed} onClick={() => { setFed(!fed); refill(eat, !fed) }} />
              <span onClick={() => { setFed(!fed); refill(eat, !fed) }}>Food is provided</span></div>
            {!fed && <>
              {pre > 0 && <p className="small muted">Already eaten since your last rest: <b>{pre}</b></p>}
              <div className={`food-meter ${eaten >= need ? 'full' : ''}`} title={`${eaten} of ${need}`}>
                <div className="food-fill" style={{ width: `${pct}%` }} />
                <span>{eaten} / {need}{eaten > need ? ` (+${eaten - need} over)` : ''}</span>
              </div>
              <div className="row food-btns">
                <button onClick={() => { const e = autoPick(); setEat(e); refill(e, fed) }}>Auto pick</button>
                <button onClick={() => { setEat({}); refill({}, fed) }}>Clear</button>
              </div>
              {foods.length === 0 && <p className="small muted">{together ? 'Neither you nor the party has any food within reach.' : 'You carry no food.'} Any item can be given a food value under Customize.</p>}
              <div className="food-list">
                {foods.map((f) => (
                  <div key={f.uid} className={`food-item ${(eat[f.uid] ?? 0) > 0 ? 'on' : ''}`}>
                    <span className="qty small-qty">
                      <button onClick={() => setEatN(f.uid, Math.max(0, (eat[f.uid] ?? 0) - 1))} disabled={!(eat[f.uid] ?? 0)}>−</button>
                      <b className="rest-n">{eat[f.uid] ?? 0}/{f.qty}</b>
                      <button onClick={() => setEatN(f.uid, Math.min(f.qty, (eat[f.uid] ?? 0) + 1))} disabled={(eat[f.uid] ?? 0) >= f.qty}>+</button>
                    </span>
                    <span className="food-name">{f.name} <small className="tag food-tag">{f.food}</small>{f.where && <small className="muted"> · {f.where}</small>}</span>
                    {!f.where && <button className={`linkish small food-excl ${f.excluded ? 'on' : ''}`} title={f.excluded ? 'Left out of Auto pick: click to include it again' : 'Leave this out of Auto pick'}
                      onClick={() => update((c) => ({ ...c, inventory: c.inventory.map((e) => (e.uid === f.uid ? { ...e, noAutoFood: !e.noAutoFood || undefined } : e)) }))}>
                      {f.excluded ? 'kept out of auto pick' : 'keep out'}</button>}
                  </div>
                ))}
              </div>
            </>}
          </div>
        )}

        <h4>Recover</h4>
        {nothing && !nothingBack && <p className="muted small">Nothing to recover right now.</p>}
        {isPartial && benefits.length > 0 && <div className={`small rest-budget ${spentPts > budget ? 'over' : ''}`}>
          <div className="rb-head">
            <span className="rb-stat rtip" tabIndex={0}><b>{fmtPts(budget)}</b> points to spend<span className="tip"><strong>How your points are worked out</strong>
              <span className="tip-body">Everything you could get back, in points:</span>
              <ul className="tip-list">{benefits.filter((x) => x.cost > 0).map((x) => <li key={x.k}>{x.label}: {x.max > 1 ? `${x.max} ${x.unit === 'die' ? 'dice' : x.unit + 's'} × ${fmtPts(x.cost)}` : fmtPts(x.cost)} = {fmtPts(x.max * x.cost)}</li>)}</ul>
              <span className="tip-body">Total {fmtPts(points)} × {Math.round(share * 100)}% food ({eaten} of {need}) = {Math.round(points * share * 100) / 100}, rounded down to the half point: <b>{fmtPts(budget)}</b>.</span>
              <span className="tip-body">Each use or Hit Point Die back costs ½ for a Short Rest resource and 1 for a Long Rest one. Your Short Rests don't come back without enough food.</span></span></span>
            <span className="rb-stat"><b>{fmtPts(spentPts)}</b> picked</span>
            <span className={`rb-stat ${spentPts > budget ? 'bad' : ''}`}><b>{fmtPts(Math.max(0, budget - spentPts))}</b> left</span>
          </div>
          <div className="muted">Partial rest: {Math.round(share * 100)}% food</div></div>}
        {!nothingBack && benefits.map(benefitRow)}
        {nothingBack && <p className="muted small">Nothing, without the food.</p>}
        {tempRows}
        {ending.map((id) => {
          const d = effectDef(reg, id)
          const n = char.effectRounds?.[id]
          return row(`eff:${id}`, <>End <span className="effect-text">{d?.name ?? id}</span></>, d?.untilTurn ? 'lasts until your next turn' : n ? `${roundsText(n, 2)} left` : undefined)
        })}
        {lasting.map((id) => {
          const d = effectDef(reg, id)
          const n = char.effectRounds?.[id]
          return row(`eff:${id}`, <>End <span className="effect-text">{d?.name ?? id}</span></>,
            n != null && n > 0 ? <>{roundsText(n, 2)} → {roundsText(n - restRounds, 2)} left</> : 'until removed')
        })}

        {mods.length > 0 && <>
          <h4>Remove modifiers</h4>
          {mods.map((m) => row(m.k, m.label, m.dur ? durLeft(m.dur) : 'until removed'))}
        </>}

        {canBrew.length > 0 && <><h4>When it ends</h4>{canBrew.map((b) => row(`brew:${b.by}`, <>Brew a {b.name}</>, `lasts ${b.hours} hours`))}</>}

        {canSpendHd && !nothingBack && (
          <HitDiceBlock pools={diceNow} con={con} pending rolls={rolls} autoHeal={autoHeal} setAutoHeal={setAutoHeal}
            onRoll={spendHitDie} canRoll={!(after >= maxHp && autoHeal)}
            note={<>Hit Points: {cur}{after !== cur ? <> → <b>{after}</b> when you take the rest</> : ''} / {maxHp}{long && back > 0 ? <> · you can spend the {back} Hit Point Dice this rest gives back</> : ''}</>} />
        )}

        </>}
        {withParty && !awake && ownLen < length && <p className="small">You only need {ownLen} hours, so you're done before the others.</p>}
        {!withParty && !given && ownLen < length && <div className="rest-start"><span>You only need {ownLen} hours</span><span className="seg">
          <button className={quick ? 'on' : ''} aria-pressed={quick} onClick={() => setQuick(true)}>Rest {ownLen} hours</button>
          <button className={quick ? '' : 'on'} aria-pressed={!quick} onClick={() => setQuick(false)}>Rest all {length}</button></span></div>}
        {still && !given && <p className="muted small">Party time doesn't move for this rest.</p>}
        {!withParty && !still && <div className="rest-start">
          <label className="row tight"><span>Rest starts at</span>
            <ClockInput value={startSec} len={dayLen} set={setStartSec} /></label>
          {earlier && <span className="row tight">
            <button className={earlierIs === 'today' ? 'on' : ''} onClick={() => setEarlierIs('today')}>Earlier today</button>
            <button className={earlierIs === 'tomorrow' ? 'on' : ''} onClick={() => setEarlierIs('tomorrow')}>Tomorrow</button></span>}
          {!sameMinute && <small className="muted">{lead > 0 ? `${fmtLead(lead)} pass first.` : "Puts the clock back. Durations aren't given back."}</small>}
        </div>}
        {blocked.map((b) => <p key={b} className="warn small">{b}</p>)}
        {error && <p className="err small" role="alert">{error}</p>}
        <div className="row mt">
          <button className="primary" disabled={busy} onClick={() => void take()}>{busy ? 'One moment…' : together ? (blocked.length ? 'Ready anyway' : 'Ready') : blocked.length ? 'Rest anyway' : hourly ? (party ? `Take ${t.title}` : `Start ${t.title}`) : `Take ${t.title}`}</button>
          <button onClick={() => { const s = start.current; update((c) => (JSON.stringify(projectsOf(c)) === JSON.stringify(projectsOf(s)) ? s : { ...s, projects: c.projects, currency: c.currency, inventory: c.inventory })); setRolls([]); setSkip(defaultOff()); setWork([]); setAwake(false); setFed(together?.fed ?? false); const e = autoPick(); setEat(e); refill(e, together?.fed ?? false) }}>Reset</button>
        </div>
        {t.page && <p className="small"><SourceSuffix book="Player's Handbook (2024)" page={t.page} link={`rules-glossary#${kind === 'short' ? 'ShortRest' : 'LongRest'}`} /></p>}
      </aside>
    </div>)
}

/** A Long or Full Rest under way: rest an hour (or eight) at a time, change the order, be interrupted, stop. */
function RestProgressPanel({ char, update, reg, onClose, led }: { char: Character; update: (fn: (c: Character) => Character) => void; reg: Registry; onClose: () => void; led?: string }) {
  const rp = char.restProgress!
  const o = settingsOf(char, reg).options
  const title = rp.kind === 'full' ? 'Full Rest' : 'Long Rest'
  const longLeft = longRestLeft(char, o)
  // with party time on, a rest begun before it started doesn't move the party's clock
  const go = (h: number) => update((c) => { const n = restHours(c, h, dropMods, dayOpts(c, reg), reg); return reg.campaign?.time ? { ...n, clock: c.clock, lastRestEnd: Math.min(n.lastRestEnd ?? nowOf(c), nowOf(c)) } : n })
  const next = allotted(rp, rp.hours + 1)
  const pts = totalPoints(rp)
  const asLong = rp.kind === 'full' && rp.hours >= (rp.longAt ?? 8) && longLeft
  const move = (k: string, by: -1 | 1) => update((c) => {
    const nrp = moveItem(c.restProgress!, k, by)
    return { ...c, restProgress: nrp, restOrder: nrp.items.map((x) => x.k) }
  })
  const unitText = (x: RestItem) => (x.k === 'hp' ? 'HP' : x.k === 'hd' ? (x.units === 1 ? 'die' : 'dice') : x.units === 1 ? 'use' : 'uses')
  return inBody(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel rest-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header><h3>{title} <small className="muted">{rp.paused ? 'interrupted' : 'in progress'}</small></h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        <div className="rp-time">
          <div className="rp-bar"><div style={{ width: `${(rp.hours / rp.total) * 100}%` }} />{rp.kind === 'full' && <span className="rp-mark" style={{ left: `${((rp.longAt ?? 8) / rp.total) * 100}%` }} title={`After ${rp.longAt ?? 8} hours, stopping counts as a Long Rest`} />}</div>
          <span><b>{rp.hours}</b> of {rp.total} hours{rp.interruptions ? <small className="muted"> · {rp.interruptions} interruption{rp.interruptions === 1 ? '' : 's'}{o.restInterruptHour !== false ? ` (+${rp.interruptions} h)` : ''}</small> : null}</span>
        </div>
        <h4>Recovery <small className="muted">about {Math.round((pts / rp.total) * 10) / 10} points an hour</small></h4>
        {rp.items.length === 0 && <p className="muted small">Nothing to recover.</p>}
        {rp.items.map((x, i) => (
          <div key={x.k} className="rp-item">
            <span className="rp-move">
              <button className="linkish" disabled={i === 0} onClick={() => move(x.k, -1)} aria-label="Earlier">▲</button>
              <button className="linkish" disabled={i === rp.items.length - 1} onClick={() => move(x.k, 1)} aria-label="Later">▼</button>
            </span>
            <span className="rp-name">{x.label}</span>
            <span className="rp-fill"><span style={{ width: `${(x.given / x.units) * 100}%` }} /></span>
            <span className="rp-n">{x.given}/{x.units} {unitText(x)}{!rp.paused && rp.hours < rp.total && (next[x.k] ?? 0) > x.given ? <small className="good"> +{(next[x.k] ?? 0) - x.given} next hour</small> : null}</span>
          </div>
        ))}
        <p className="muted small">When the rest finishes: {[rp.finish.exhaustion > 0 && `Exhaustion −${rp.finish.exhaustion}`, rp.kind === 'full' ? 'your Long Rests come back' : !rp.finish.partial && 'your Short Rests come back', rp.finish.endEffects.length > 0 && 'timed effects end', ...(rp.finish.brew ?? []).map((b) => `you brew a ${b.name}`), rp.finish.dropMods.length > 0 && 'the modifiers you picked are removed'].filter(Boolean).join(', ') || 'nothing more'}.</p>
        {led ? <><p className="small">{led} moves this rest on for everyone.</p>
          <div className="row mt"><button onClick={() => { update((c) => stopRest(c, longLeft, dropMods, reg)); onClose() }} title="The hours still pass for you">{asLong ? 'Stop resting: counts as a Long Rest' : 'Stop resting, and keep what you recovered'}</button></div></> : rp.paused ? (
          <div className="row mt">
            <button className="primary" onClick={() => update((c) => resumeRest(c, o.restInterruptHour !== false))}>Resume{o.restInterruptHour !== false ? ' (+1 hour)' : ''}</button>
            <button onClick={() => { update((c) => stopRest(c, longLeft, dropMods, reg)); onClose() }}>{asLong ? 'Stop: counts as a Long Rest' : 'Stop: keep what you recovered'}</button>
          </div>
        ) : (
          <div className="rest-acts mt">
            <HourButtons left={rp.total - rp.hours} go={(h) => { go(h ?? rp.total); if (h === null) onClose() }} />
            <button onClick={() => update((c) => ({ ...c, restProgress: { ...c.restProgress!, paused: true } }))}>Interrupted</button>
            <button className="link danger" onClick={() => { update((c) => stopRest(c, longLeft, dropMods, reg)); onClose() }}>{asLong ? 'Stop (counts as a Long Rest)' : 'Stop here'}</button>
          </div>
        )}
      </aside>
    </div>)
}
