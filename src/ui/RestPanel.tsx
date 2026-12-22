import { exhRestLevels } from '../engine/exhaustion'
import { advanceClock, clockOf, nowOf, passTime } from '../engine/clock'
import { SECONDS_PER_DAY, timeText } from '../engine/calendar'
import { eatFood, markRest } from '../engine/daily'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Computed } from '../engine/compute'
import { roll } from '../engine/dice'
import { settingsOf } from '../engine/settings'
import { itemOf } from '../engine/compute'
import type { Character, Registry } from '../engine/types'
import type { Roller } from '../App'
import { DiceDetail } from './DiceDetail'
import { roundsText } from './SheetTab'
import { SourceSuffix } from './RichText'
import { setSources } from '../engine/temphp'
import { restLength, restTick, tickEffectRounds, tickTimed, durLeft, noteEnded, type Dur } from '../engine/timed'
import { allotted, moveItem, restHours, resumeRest, stopRest, totalPoints, type RestItem, type RestProgress } from '../engine/restProgress'

export type RestKind = 'short' | 'long' | 'full'
type Kind = RestKind

/** How many uses of a resource a rest gives back (null: all of them, 0: none). "short rest (1) / long rest" = 1 on a Short Rest. */
export function restRegain(reset: string | undefined, kind: Kind): number | null {
  const r = (reset ?? '').toLowerCase()
  if (kind === 'full') return r.includes('full') || r.includes('long') || r.includes('short') ? null : 0
  if (kind === 'long') return r.includes('long') || r.includes('short') ? null : 0
  if (!r.includes('short')) return 0
  const n = r.match(/short rest\s*\((\d+)\)/)
  return n ? +n[1] : null
}

/** Effects a rest outlasts: a Short Rest is an hour (600 rounds), a Long Rest ends every timed effect. */
function effectsEnding(char: Character, reg: Registry, kind: Kind, restRounds = 600) {
  return (char.activeEffects ?? []).filter((id) => {
    const d = reg.rules.effects?.find((x) => x.id === id)
    if (d?.untilTurn) return true
    const n = char.effectRounds?.[id]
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

/** The character without the hand-set modifiers whose keys are in `drop`. */
function dropMods(c: Character, drop: Set<string>): Character {
  if (!drop.size) return c
  const keep = <T,>(rec: Record<string, T[]> | undefined, tag: string) => rec && Object.fromEntries(Object.entries(rec).map(([k, l]) => [k, l.filter((_, i) => !drop.has(`mod:${tag}:${k}:${i}`))]).filter(([, l]) => (l as T[]).length))
  const keepSet = <T,>(rec: Record<string, T> | undefined, tag: string) => rec && Object.fromEntries(Object.entries(rec).filter(([k]) => !drop.has(`mod:${tag}:${k}`)))
  const sa = c.statAdjust, aa = c.abilityAdjust
  return {
    ...c,
    statAdjust: sa && { ...sa, others: keep(sa.others, 's'), override: keepSet(sa.override, 'so') },
    abilityAdjust: aa && { ...aa, others: keep(aa.others, 'a'), maxOthers: keep(aa.maxOthers, 'am'), override: keepSet(aa.override, 'ao'), maxOverride: keepSet(aa.maxOverride, 'amo') },
  }
}

/** Food you carry: one entry per inventory stack with a food value. */
const fmtLead = (s: number) => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min' }

export function foodsOf(char: Character, reg: Registry) {
  return char.inventory.map((e) => ({ e, it: itemOf(reg, e) })).filter((x) => (x.it?.food ?? 0) > 0)
    .map(({ e, it }) => ({ uid: e.uid, name: it!.name, food: it!.food!, qty: e.qty, excluded: !!e.noAutoFood }))
}

/**
 * Auto pick: the combination of food (left-out items aside) whose total is closest to the need without falling short,
 * using as few items as possible. Short of food: everything that's allowed.
 */
export function autoPickFood(foods: { uid: string; food: number; qty: number; excluded?: boolean }[], need: number): Record<string, number> {
  const pool = foods.filter((f) => !f.excluded && f.food > 0)
  const total = pool.reduce((n, f) => n + f.food * f.qty, 0)
  if (total <= need) return Object.fromEntries(pool.map((f) => [f.uid, f.qty]))
  const cap = need + Math.max(...pool.map((f) => f.food))
  // best[s]: fewest items reaching exactly s, with the counts used
  let best: (null | { n: number; use: Record<string, number> })[] = Array(cap + 1).fill(null)
  best[0] = { n: 0, use: {} }
  for (const f of pool) {
    const next = best.slice()
    for (let s = 0; s <= cap; s++) {
      const b = best[s]
      if (!b) continue
      for (let k = 1; k <= f.qty; k++) {
        const t = s + k * f.food
        if (t > cap) break
        if (!next[t] || next[t]!.n > b.n + k) next[t] = { n: b.n + k, use: { ...b.use, [f.uid]: k } }
      }
    }
    best = next
  }
  for (let s = need; s <= cap; s++) if (best[s]) return best[s]!.use
  return Object.fromEntries(pool.map((f) => [f.uid, f.qty]))
}

/** Hit Point Dice: boxes (spent / about to be spent), a roll button and what each roll healed. */
function HitDiceBlock({ hd, con, max, spent, pending, rolls, autoHeal, setAutoHeal, onRoll, canRoll, note, onBox }: {
  hd: number; con: number; max: number; spent: number; pending: number; rolls: { id: number; total: number; detail: string }[]
  autoHeal: boolean; setAutoHeal: (v: boolean) => void; onRoll: () => void; canRoll: boolean; note?: React.ReactNode; onBox?: (i: number) => void
}) {
  const left = max - spent - pending
  return (
    <div className="rest-hd">
      <h4>Hit Point Dice <small className="muted">d{hd}{con ? `${con > 0 ? '+' : ''}${con}` : ''} each · {Math.max(0, left)} of {max} left</small></h4>
      <div className="hd-boxes">{Array.from({ length: max }, (_, i) => {
        const cls = `hd-box ${i < spent ? 'used' : i < spent + pending ? 'pending' : ''}`
        return onBox ? <button key={i} className={cls} title={i < spent ? 'Spent: click to recover it' : 'Click to mark it spent'} onClick={() => onBox(i)} /> : <span key={i} className={cls} />
      })}</div>
      <div className="row">
        <button className="primary" disabled={!canRoll} onClick={onRoll}>Roll Hit Point Die</button>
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
    o.shortRestLimit === true && { k: 'shortRestsTaken' as const, name: 'Short Rests', per: 'before a Long Rest', max: n('shortRestsPerLong', 2) },
    o.fullRests === true && { k: 'longRestsTaken' as const, name: 'Long Rests', per: 'before a Full Rest', max: n('longRestsPerFull', 5) },
  ].filter(Boolean) as { k: 'shortRestsTaken' | 'longRestsTaken'; name: string; per: string; max: number }[]
  if (!rows.length) return null
  return (
    <div className="rest-uses">
      {rows.map((x) => {
        const used = Math.min(x.max, char[x.k] ?? 0)
        const set = (v: number) => update((c) => ({ ...c, [x.k]: Math.max(0, Math.min(x.max, v)) || undefined }))
        return (
          <div key={x.k} className="rest-use-row">
            <span className="small"><b>{x.name}</b> <span className="muted">{x.max - used} of {x.max} left {x.per}</span></span>
            <div className="hd-boxes">{Array.from({ length: x.max }, (_, i) => (
              <button key={i} className={`hd-box ${i < used ? 'used' : ''}`} title={i < used ? 'Used: click to get it back' : 'Click to mark it used'} onClick={() => set(i < used ? i : i + 1)} />
            ))}</div>
          </div>
        )
      })}
    </div>
  )
}

const hdRoll = (hd: number, con: number) => roll(`1d${hd}${con ? `${con > 0 ? '+' : ''}${con}` : ''}`, `Hit Point Die (d${hd})`)

/** The Hit Dice button on the sheet: see them, spend one to heal now, or mark them spent / recovered by hand. */
export function HitDicePanel({ char, update, comp, reg, roller, onClose }: { char: Character; update: (fn: (c: Character) => Character) => void; comp: Computed; reg?: Registry; roller: Roller; onClose: () => void }) {
  const maxHp = comp.stat('hp'), cur = char.hp.current ?? maxHp
  const hd = comp.stat('hitDie'), con = comp.stat('con'), max = char.level
  const spent = Math.min(max, char.hitDiceUsed ?? 0)
  const [autoHeal, setAutoHeal] = useState(true)
  const [rolls, setRolls] = useState<{ id: number; total: number; detail: string }[]>([])
  const setSpent = (n: number) => update((c) => ({ ...c, hitDiceUsed: Math.max(0, Math.min(max, n)) || undefined }))
  return createPortal(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel rest-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Hit Point Dice">
        <header><h3>Hit Point Dice</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        <p className="muted small">You have one Hit Point Die per level. Spend them on a Short Rest to heal (roll the die and add your Constitution modifier, minimum 1); a Long Rest gives them back. Rolling here spends one and heals you straight away.</p>
        <HitDiceBlock hd={hd} con={con} max={max} spent={spent} pending={0} rolls={rolls} autoHeal={autoHeal} setAutoHeal={setAutoHeal}
          canRoll={spent < max} onBox={(i) => setSpent(i < spent ? i : i + 1)}
          onRoll={() => {
            const r = hdRoll(hd, con), heal = Math.max(1, r.total)
            roller.push(r); setRolls((x) => [...x, { id: r.id, total: heal, detail: r.detail }])
            update((c) => {
              const now = c.hp.current ?? maxHp, hp = Math.min(maxHp, now + (autoHeal ? heal : 0))
              return { ...c, hitDiceUsed: Math.min(max, (c.hitDiceUsed ?? 0) + 1), hp: { ...c.hp, current: hp >= maxHp ? null : hp } }
            })
          }}
          note={<>Hit Points: {cur} / {maxHp}</>} />
        <div className="row mt">
          <button disabled={spent === 0} onClick={() => setSpent(spent - 1)}>Recover one</button>
          <button disabled={spent === 0} onClick={() => setSpent(0)}>Recover all</button>
        </div>
        {reg && (settingsOf(char, reg).options.shortRestLimit === true || settingsOf(char, reg).options.fullRests === true) && <><h4>Rests</h4><RestUses char={char} update={update} reg={reg} /></>}
      </aside>
    </div>, document.body)
}

const fmtPts = (n: number) => (n % 1 ? `${Math.floor(n) || ''}½` : `${n}`)

export function RestPanel({ kind, char, update, comp, reg, roller, onClose }: {
  kind: Kind; char: Character; update: (fn: (c: Character) => Character) => void; comp: Computed; reg: Registry; roller: Roller; onClose: () => void
}) {
  if (char.restProgress) return <RestProgressPanel {...{ char, update, reg, onClose }} />
  return <RestSetup {...{ kind, char, update, comp, reg, roller, onClose }} />
}

function RestSetup({ kind, char, update, comp, reg, roller, onClose }: {
  kind: Kind; char: Character; update: (fn: (c: Character) => Character) => void; comp: Computed; reg: Registry; roller: Roller; onClose: () => void
}) {
  const st = settingsOf(char, reg)
  const opts = st.options
  const num = (k: string, d: number) => (typeof opts[k] === 'number' ? (opts[k] as number) : d)
  const fullOn = opts.fullRests === true
  const long = kind !== 'short'
  const start = useRef(char) // for Reset: the sheet as it was when the panel opened
  // when the rest started: players rarely keep the clock exact, so they can say "it's actually 10 PM"
  const clockSec = clockOf(char).sec
  const [startAt, setStartAt] = useState(() => timeText(clockSec))
  const [earlierIs, setEarlierIs] = useState<'today' | 'tomorrow'>('today')
  const startSec = (() => { const [h, m] = startAt.split(':').map(Number); return Number.isFinite(h) ? (h * 60 + (m || 0)) * 60 : clockSec })()
  const sameMinute = Math.floor(startSec / 60) === Math.floor(clockSec / 60)
  const earlier = !sameMinute && startSec < clockSec
  const lead = sameMinute ? 0 : earlier ? (earlierIs === 'tomorrow' ? startSec + SECONDS_PER_DAY - clockSec : 0) : startSec - clockSec
  /** Put the clock at the rest's start: later times let the time pass (durations count down); an earlier time today just corrects the clock. */
  const begin = (c: Character): Character => {
    if (sameMinute) return c
    if (lead > 0) return passTime(c, lead, reg)
    const k = clockOf(c)
    return { ...c, clock: { day: k.day, sec: startSec } }
  }
  const maxHp = comp.stat('hp')
  const cur = char.hp.current ?? maxHp
  const hd = comp.stat('hitDie')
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
  const foodOn = opts.foodRule === true && long
  const need = num('foodPerRest', 10) * (kind === 'full' ? 2 : 1)
  const foods = foodsOf(char, reg)
  const [fed, setFed] = useState(false)
  // food already eaten since the last rest (eaten by hand on the sheet) counts first
  const pre = foodOn ? Math.min(need, char.foodSinceRest ?? 0) : 0
  const [eat, setEat] = useState<Record<string, number>>(() => autoPickFood(foods, need - pre))
  const picked = foods.reduce((n, f) => n + f.food * Math.min(f.qty, eat[f.uid] ?? 0), 0)
  const eaten = pre + picked
  const have = foods.reduce((n, f) => n + f.food * f.qty, 0)
  const share = !foodOn || fed ? 1 : Math.min(1, eaten / need)
  // a Full Rest is all or nothing: no partial Full Rests
  const isPartial = share < 1 && kind !== 'full'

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
  const [picks, setPicks] = useState<Record<string, number>>(() => fillPicks(kind === 'full' ? 1 : share))
  const pick = (k: string) => picks[k] ?? 0
  const setPick = (k: string, n: number) => setPicks((p) => ({ ...p, [k]: n }))
  const spentPts = benefits.reduce((n, b) => n + b.cost * Math.min(b.max, pick(b.k)), 0)
  // re-fill the picks when the food changes
  const refill = (nextEat: Record<string, number>, nextFed: boolean) => {
    const e = pre + foods.reduce((n, f) => n + f.food * Math.min(f.qty, nextEat[f.uid] ?? 0), 0)
    setPicks(fillPicks(!foodOn || nextFed || kind === 'full' ? 1 : Math.min(1, e / need)))
  }

  const ending = effectsEnding(char, reg, kind, restLength(kind, opts) * 600)
  // effects the rest doesn't end: you can still end them, and the rest counts them down
  const lasting = (char.activeEffects ?? []).filter((id) => !ending.includes(id))
  const allEff = [...ending, ...lasting]
  const restRounds = restLength(kind, opts) * 600
  const mods = handMods(char, reg)
  const temps = (char.hp.tempSources ?? []).filter((x) => x.amount > 0)
  // removing hand-set modifiers and temporary HP is offered (free); ticked to start: temp HP on a Long Rest, and the
  // reductions a Long Rest ends (Hit Point maximum, ability scores)
  const defaultOff = () => new Set([...lasting.map((id) => `eff:${id}`), ...mods.filter((m) => !(long && m.reduction && m.dur)).map((m) => m.k), ...(kind === 'short' ? ['temp', ...temps.map((t) => `temp:${t.name}`)] : [])])
  const [skip, setSkip] = useState<Set<string>>(defaultOff)
  const [autoHeal, setAutoHeal] = useState(true)
  const [rolls, setRolls] = useState<{ id: number; total: number; detail: string }[]>([])
  const [counts, setCounts] = useState(true) // uses one of the limited rests
  const on = (k: string) => !skip.has(k)
  const toggle = (k: string) => setSkip((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  // Hit Point Dice: on a Short Rest, and on a Long Rest with Full Rests (it can spend the dice it gives back)
  const canSpendHd = kind === 'short' || (fullOn && opts.longRestSpendHd !== false)
  const back = long ? Math.min(hdBack, pick('hd')) : 0
  const spentBase = hdSpent - back
  const base = long && pick('hp') > 0 ? Math.min(maxHp, cur + hpGain) : cur
  const pendingHeal = autoHeal ? rolls.reduce((n, x) => n + x.total, 0) : 0
  const after = Math.min(maxHp, base + pendingHeal)

  const spendHitDie = () => {
    if (spentBase + rolls.length >= hdMax) return
    const r = hdRoll(hd, con)
    roller.push(r)
    setRolls((x) => [...x, { id: r.id, total: Math.max(1, r.total), detail: r.detail }])
  }

  // hour by hour (Rules option): write the plan down and start; recovery comes in as the hours pass
  const hourly = opts.restHourly === true && long
  const startRest = () => {
    update((c0) => {
      const c = begin(c0)
      const itemsRaw: RestItem[] = []
      const hpUnits = Math.max(0, after - cur)
      // Hit Points: 1 point for each quarter of your maximum, coming back a few at a time
      if (hpUnits > 0) itemsRaw.push({ k: 'hp', label: 'Hit Points', units: hpUnits, cost: 4 / Math.max(1, maxHp), given: 0 })
      if (pick('hd') > 0) itemsRaw.push({ k: 'hd', label: 'Hit Point Dice', units: Math.min(hdBack, pick('hd')), cost: 1, given: 0 })
      for (const { r } of resources) {
        const n = Math.min(pick(`res:${r.name}`), char.resourcesUsed[r.name] ?? 0)
        if (n > 0) itemsRaw.push({ k: `res:${r.name}`, label: r.name, units: n, cost: costOf(r.reset), given: 0 })
      }
      const order = c.restOrder ?? ['hp']
      const rank = (k: string) => { const i = order.indexOf(k); return i < 0 ? order.length : i }
      const items = itemsRaw.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x.k) - rank(b.x.k) || a.i - b.i).map(({ x }) => x)
      // food: all of a Long Rest's now; a Full Rest's half now and half at hour 24
      let next: Character = { ...c, hitDiceUsed: Math.max(0, Math.min(hdMax, hdSpent + rolls.length)) || undefined }
      let foodLater: Record<string, number> | undefined
      if (foodOn && !fed) {
        let now = eat
        if (kind === 'full') {
          now = {}; foodLater = {}
          let half = need / 2 - pre
          for (const f of foods) {
            const n = Math.min(f.qty, eat[f.uid] ?? 0)
            const a = Math.min(n, Math.max(0, Math.ceil(half / f.food)))
            if (a) now[f.uid] = a
            if (n - a) foodLater[f.uid] = n - a
            half -= a * f.food
          }
        }
        next = { ...next, inventory: next.inventory.map((e) => (now[e.uid] ? { ...e, qty: e.qty - Math.min(e.qty, now[e.uid]) } : e)).filter((e) => e.qty > 0) }
        next = eatFood(next, foods.reduce((n, f) => n + f.food * (now[f.uid] ?? 0), 0))
      } else if (foodOn) next = eatFood(next, Math.max(0, (kind === 'full' ? need / 2 : need) - pre))
      if (foodOn) next = { ...next, foodSinceRest: undefined }
      next = markRest(next, nowOf(next) + restLength(kind, opts) * 3600)
      // a Long Rest uses one of your limited Long Rests when it starts
      if (kind === 'long' && fullOn && counts) next = { ...next, longRestsTaken: (c.longRestsTaken ?? 0) + 1 }
      const lHp = Math.ceil((maxHp * (fullOn ? num('longRestHpPct', 50) : 100)) / 100)
      const lHd = Math.min(hdSpent, Math.max(1, Math.floor((hdMax * (fullOn ? num('longRestHdPct', 50) : 100)) / 100)))
      const rp: RestProgress = {
        kind: kind as 'long' | 'full', hours: 0, total: restLength(kind, opts), longAt: kind === 'full' ? restLength('long', opts) : undefined, foodAt: kind === 'full' ? Math.max(1, Math.floor(restLength('full', opts) / 2)) : undefined, items, interruptions: 0, maxHp, foodLater,
        prevRestEnd: c.lastRestEnd,
        foodLaterValue: kind === 'full' && foodOn ? (fed ? need / 2 : foods.reduce((n, f) => n + f.food * (foodLater?.[f.uid] ?? 0), 0)) : undefined,
        finish: {
          exhaustion: pick('exh'), exhAsLong: Math.min(pick('exh'), exhRestLevels(opts, 'long')), partial: isPartial,
          dropMods: mods.map((m) => m.k).filter(on), endEffects: allEff.filter((id) => on(`eff:${id}`)),
          temps: temps.length ? temps.filter((t) => on(`temp:${t.name}`)).map((t) => t.name) : char.hp.temp > 0 && on('temp') ? 'all' : null,
        },
        asLong: kind === 'full' ? { hpGain: Math.min(Math.max(0, maxHp - cur), lHp), hdBack: lHd, resources: comp.resources.filter((x) => restRegain(x.reset, 'long') === null).map((x) => x.name) } : undefined,
      }
      return { ...next, restProgress: rp }
    })
  }

  const take = () => {
    if (hourly) { startRest(); return }
    update((c0) => {
      const c = begin(c0)
      const used = { ...c.resourcesUsed }
      for (const { r } of resources) {
        const n = Math.min(pick(`res:${r.name}`), used[r.name] ?? 0)
        const left = (used[r.name] ?? 0) - n
        if (left > 0) used[r.name] = left; else delete used[r.name]
      }
      let next: Character = dropMods({ ...c, resourcesUsed: used }, new Set(mods.map((m) => m.k).filter(on)))
      const end = allEff.filter((id) => on(`eff:${id}`))
      noteEnded(end, `ended with the ${t.title}`)
      if (end.length) {
        const er = { ...(c.effectRounds ?? {}) }
        for (const id of end) delete er[id]
        next = { ...next, activeEffects: (c.activeEffects ?? []).filter((x) => !end.includes(x)), effectRounds: er }
      }
      // the rest's time passes for hand-set modifiers with a duration (1 hour, 8 hours / 1 day, 2 days)
      const hrs = restLength(kind, opts)
      if (long) {
        // the days this rest covers count as rested, and the food eaten feeds them
        next = markRest(next, nowOf(next) + hrs * 3600)
        if (foodOn) next = { ...eatFood(next, fed ? Math.max(0, need - pre) : picked), foodSinceRest: undefined }
      }
      next = advanceClock(tickEffectRounds(tickTimed(next, restTick(kind, hrs)).char, hrs * 600), hrs * 3600, opts)
      next = { ...next, hp: { ...next.hp, current: after >= maxHp ? null : after }, hitDiceUsed: Math.max(0, Math.min(hdMax, spentBase + rolls.length)) || undefined }
      if (long && after > 0) next = { ...next, deathSaves: undefined }
      if (pick('exh') > 0) next = { ...next, exhaustion: Math.max(0, (next.exhaustion ?? 0) - pick('exh')) || undefined }
      if (foodOn && !fed) {
        const inv = next.inventory.map((e) => (eat[e.uid] ? { ...e, qty: e.qty - Math.min(e.qty, eat[e.uid]) } : e)).filter((e) => e.qty > 0)
        next = { ...next, inventory: inv }
      }
      // rest counters for the limits; without enough food your Short Rests don't come back
      if (kind === 'short' && counts) next = { ...next, shortRestsTaken: (c.shortRestsTaken ?? 0) + 1 }
      if (kind === 'long') next = { ...next, shortRestsTaken: isPartial ? c.shortRestsTaken : undefined, longRestsTaken: fullOn && counts ? (c.longRestsTaken ?? 0) + 1 : c.longRestsTaken }
      if (kind === 'full') next = { ...next, shortRestsTaken: isPartial ? c.shortRestsTaken : undefined, longRestsTaken: undefined }
      // temporary HP: all of it, or source by source when there are several
      if (temps.length) {
        const srcs = (next.hp.tempSources ?? []).map((t) => (on(`temp:${t.name}`) ? { ...t, amount: 0 } : t))
        next = { ...next, hp: setSources(next.hp, srcs) }
      } else if (char.hp.temp > 0 && on('temp')) next = { ...next, hp: { ...next.hp, temp: 0 } }
      return next
    })
    onClose()
  }

  const t = TEXT[kind]
  // the wait since the last Long (or Full) Rest ended, measured to when this one would start
  const waitH = opts.longRestWait === true ? num('longRestWaitHours', 16) : 0
  const startsAt = nowOf(char) + lead - (earlier && earlierIs === 'today' ? clockSec - startSec : 0)
  const waitLeft = waitH && char.lastRestEnd !== undefined ? char.lastRestEnd + waitH * 3600 - startsAt : 0
  const blocked = [
    kind === 'long' && waitLeft > 0 && `It's too soon for another Long Rest: ${waitH} hours must pass after one ends. ${Math.floor(waitLeft / 3600)} h ${Math.ceil((waitLeft % 3600) / 60)} min to go.`,
    cur < 1 && `You need at least 1 Hit Point to start a ${t.title}.`,
    kind === 'short' && counts && shortLeft <= 0 && `You've taken all ${num('shortRestsPerLong', 2)} Short Rests allowed before a Long Rest.`,
    kind === 'long' && counts && longLeft <= 0 && `You've taken all ${num('longRestsPerFull', 5)} Long Rests allowed before a Full Rest.`,
    kind === 'full' && foodOn && !fed && eaten < need && `A Full Rest needs all ${need} food: you've picked ${eaten}. There's no partial Full Rest.`,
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
  const limitNote = kind === 'short' && shortLeft !== Infinity ? `${Math.max(0, shortLeft)} of ${num('shortRestsPerLong', 2)} Short Rests left before a Long Rest`
    : kind === 'long' && longLeft !== Infinity ? `${Math.max(0, longLeft)} of ${num('longRestsPerFull', 5)} Long Rests left before a Full Rest` : ''
  const setEatN = (uid: string, n: number) => { const e = { ...eat, [uid]: n }; setEat(e); refill(e, fed) }
  const pct = Math.min(100, Math.round((eaten / need) * 100))

  return createPortal(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel rest-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t.title}>
        <header><h3>{t.title}</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        {t.body.map((p, i) => <p key={i} className="muted small">{p}</p>)}
        {limitNote && <>
          <p className="small rest-limit">{limitNote}</p>
          <RestUses char={char} update={update} reg={reg} />
          <div className="rest-row"><button type="button" className={`act-box ${counts ? 'on' : ''}`} aria-pressed={counts} onClick={() => setCounts(!counts)} />
            <span onClick={() => setCounts(!counts)}>This rest uses one up <small className="muted">· untick to rest without using one</small></span></div>
        </>}

        {foodOn && (
          <div className="rest-food">
            <h4>Food <small className="muted">{need} needed{kind === 'full' ? ' (2 days)' : ''} · you carry {have}</small></h4>
            <div className="rest-row"><button type="button" className={`act-box ${fed ? 'on' : ''}`} aria-pressed={fed} onClick={() => { setFed(!fed); refill(eat, !fed) }} />
              <span onClick={() => { setFed(!fed); refill(eat, !fed) }}>Food is provided <small className="muted">· an inn, a host… nothing comes from your supplies</small></span></div>
            {!fed && <>
              {pre > 0 && <p className="small muted">Already eaten since your last rest: <b>{pre}</b> (counts first).</p>}
              <div className={`food-meter ${eaten >= need ? 'full' : ''}`} title={`${eaten} of ${need}`}>
                <div className="food-fill" style={{ width: `${pct}%` }} />
                <span>{eaten} / {need}{eaten > need ? ` (+${eaten - need} over)` : ''}</span>
              </div>
              <div className="row food-btns">
                <button onClick={() => { const e = autoPickFood(foods, need - pre); setEat(e); refill(e, fed) }}>Auto pick</button>
                <button onClick={() => { setEat({}); refill({}, fed) }}>Clear</button>
              </div>
              {foods.length === 0 && <p className="small muted">You carry no food. Items with a food value (Rations: 10) count; give any item one under Customize.</p>}
              <div className="food-list">
                {foods.map((f) => (
                  <div key={f.uid} className={`food-item ${(eat[f.uid] ?? 0) > 0 ? 'on' : ''}`}>
                    <span className="qty small-qty">
                      <button onClick={() => setEatN(f.uid, Math.max(0, (eat[f.uid] ?? 0) - 1))} disabled={!(eat[f.uid] ?? 0)}>−</button>
                      <b className="rest-n">{eat[f.uid] ?? 0}/{f.qty}</b>
                      <button onClick={() => setEatN(f.uid, Math.min(f.qty, (eat[f.uid] ?? 0) + 1))} disabled={(eat[f.uid] ?? 0) >= f.qty}>+</button>
                    </span>
                    <span className="food-name">{f.name} <small className="tag food-tag">{f.food}</small></span>
                    <button className={`linkish small food-excl ${f.excluded ? 'on' : ''}`} title={f.excluded ? 'Left out of Auto pick: click to include it again' : 'Leave this out of Auto pick'}
                      onClick={() => update((c) => ({ ...c, inventory: c.inventory.map((e) => (e.uid === f.uid ? { ...e, noAutoFood: !e.noAutoFood || undefined } : e)) }))}>
                      {f.excluded ? 'kept out of auto pick' : 'keep out'}</button>
                  </div>
                ))}
              </div>
            </>}
          </div>
        )}

        <h4>Recover</h4>
        {nothing && <p className="muted small">Nothing to recover right now.</p>}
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
          <div className="muted">Partial rest: {Math.round(share * 100)}% food, so {fmtPts(budget)} of {fmtPts(points)} points.</div></div>}
        {benefits.map(benefitRow)}
        {tempRows}
        {ending.map((id) => {
          const d = reg.rules.effects?.find((x) => x.id === id)
          const n = char.effectRounds?.[id]
          return row(`eff:${id}`, <>End <span className="effect-text">{d?.name ?? id}</span></>, d?.untilTurn ? 'lasts until your next turn' : n ? `${roundsText(n, 2)} left` : undefined)
        })}
        {lasting.map((id) => {
          const d = reg.rules.effects?.find((x) => x.id === id)
          const n = char.effectRounds?.[id]
          return row(`eff:${id}`, <>End <span className="effect-text">{d?.name ?? id}</span></>,
            n != null && n > 0 ? <>{roundsText(n, 2)} → {roundsText(n - restRounds, 2)} left{on(`eff:${id}`) ? '' : ', counts down as normal'}</> : on(`eff:${id}`) ? 'until removed' : 'until removed · kept')
        })}

        {mods.length > 0 && <>
          <h4>Remove modifiers</h4>
          {mods.map((m) => row(m.k, m.label, m.dur
            ? <>{durLeft(m.dur)} · {on(m.k) ? <b>removed now</b> : 'counts down as normal'}</>
            : <>until removed · {on(m.k) ? <b>removed now</b> : 'kept'}</>))}
        </>}

        {canSpendHd && (
          <HitDiceBlock hd={hd} con={con} max={hdMax} spent={Math.max(0, spentBase)} pending={rolls.length} rolls={rolls} autoHeal={autoHeal} setAutoHeal={setAutoHeal}
            onRoll={spendHitDie} canRoll={spentBase + rolls.length < hdMax && !(after >= maxHp && autoHeal)}
            note={<>Hit Points: {cur}{after !== cur ? <> → <b>{after}</b> when you take the rest</> : ''} / {maxHp}{long && back > 0 ? <> · you can spend the {back} Hit Point Dice this rest gives back</> : ''}</>} />
        )}

        <div className="rest-start">
          <label className="row tight"><span>Rest starts at</span>
            <input type="time" value={startAt} onChange={(e) => setStartAt(e.target.value || timeText(clockSec))} /></label>
          {earlier && <span className="row tight">
            <button className={earlierIs === 'today' ? 'on' : ''} onClick={() => setEarlierIs('today')}>Earlier today</button>
            <button className={earlierIs === 'tomorrow' ? 'on' : ''} onClick={() => setEarlierIs('tomorrow')}>Tomorrow</button></span>}
          <small className="muted">{sameMinute ? `Now (${timeText(clockSec)}).`
            : lead > 0 ? `The clock moves on ${fmtLead(lead)} first, and durations count down.`
            : `Puts the clock back to ${startAt}. Durations aren't given back.`}</small>
        </div>
        {blocked.map((b) => <p key={b} className="warn small">{b}</p>)}
        <div className="row mt">
          <button className="primary" onClick={take}>{blocked.length ? 'Rest anyway' : hourly ? `Start ${t.title}` : `Take ${t.title}`}</button>
          <button onClick={() => { const s = start.current; update(() => s); setRolls([]); setSkip(defaultOff()); setFed(false); const e = autoPickFood(foods, need - pre); setEat(e); refill(e, false) }}>Reset</button>
        </div>
        {t.page && <p className="small"><SourceSuffix book="Player's Handbook (2024)" page={t.page} link={`rules-glossary#${kind === 'short' ? 'ShortRest' : 'LongRest'}`} /></p>}
      </aside>
    </div>, document.body)
}

/** A Long or Full Rest under way: rest an hour (or eight) at a time, change the order, be interrupted, stop. */
function RestProgressPanel({ char, update, reg, onClose }: { char: Character; update: (fn: (c: Character) => Character) => void; reg: Registry; onClose: () => void }) {
  const rp = char.restProgress!
  const o = settingsOf(char, reg).options
  const title = rp.kind === 'full' ? 'Full Rest' : 'Long Rest'
  const longLeft = o.fullRests !== true || (char.longRestsTaken ?? 0) < (typeof o.longRestsPerFull === 'number' ? o.longRestsPerFull : 5)
  const go = (h: number) => update((c) => restHours(c, h, dropMods, o))
  const next = allotted(rp, rp.hours + 1)
  const pts = totalPoints(rp)
  const asLong = rp.kind === 'full' && rp.hours >= 8 && longLeft
  const move = (k: string, by: -1 | 1) => update((c) => {
    const nrp = moveItem(c.restProgress!, k, by)
    return { ...c, restProgress: nrp, restOrder: nrp.items.map((x) => x.k) }
  })
  const unitText = (x: RestItem) => (x.k === 'hp' ? 'HP' : x.k === 'hd' ? (x.units === 1 ? 'die' : 'dice') : x.units === 1 ? 'use' : 'uses')
  return createPortal(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel rest-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header><h3>{title} <small className="muted">{rp.paused ? 'interrupted' : 'in progress'}</small></h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        <div className="rp-time">
          <div className="rp-bar"><div style={{ width: `${(rp.hours / rp.total) * 100}%` }} />{rp.kind === 'full' && <span className="rp-mark" style={{ left: `${((rp.longAt ?? 8) / rp.total) * 100}%` }} title={`After ${rp.longAt ?? 8} hours, stopping counts as a Long Rest`} />}</div>
          <span><b>{rp.hours}</b> of {rp.total} hours{rp.interruptions ? <small className="muted"> · {rp.interruptions} interruption{rp.interruptions === 1 ? '' : 's'}{o.restInterruptHour !== false ? ` (+${rp.interruptions} h)` : ''}</small> : null}</span>
        </div>
        <h4>Recovery <small className="muted">in this order · about {Math.round((pts / rp.total) * 10) / 10} points an hour</small></h4>
        {rp.items.length === 0 && <p className="muted small">Nothing to recover: the rest still ends Exhaustion and the rest's other effects when it finishes.</p>}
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
        <p className="muted small">When the rest finishes: {[rp.finish.exhaustion > 0 && `Exhaustion −${rp.finish.exhaustion}`, rp.kind === 'full' ? 'your Long Rests come back' : !rp.finish.partial && 'your Short Rests come back', rp.finish.endEffects.length > 0 && 'timed effects end', rp.finish.dropMods.length > 0 && 'the modifiers you picked are removed'].filter(Boolean).join(', ') || 'nothing more'}.</p>
        {rp.paused ? (
          <div className="row mt">
            <button className="primary" onClick={() => update((c) => resumeRest(c, o.restInterruptHour !== false))}>Resume{o.restInterruptHour !== false ? ' (+1 hour)' : ''}</button>
            <button onClick={() => { update((c) => stopRest(c, longLeft, dropMods)); onClose() }}>{asLong ? 'Stop: counts as a Long Rest' : 'Stop: keep what you recovered'}</button>
          </div>
        ) : (
          <div className="row mt">
            <button className="primary" onClick={() => go(1)}>+1 hour</button>
            <button onClick={() => go(8)}>+8 hours</button>
            <button onClick={() => { go(rp.total); onClose() }}>Finish</button>
            <button onClick={() => update((c) => ({ ...c, restProgress: { ...c.restProgress!, paused: true } }))}>Interrupted</button>
            <button className="link danger" onClick={() => { update((c) => stopRest(c, longLeft, dropMods)); onClose() }}>{asLong ? 'Stop (counts as a Long Rest)' : 'Stop here'}</button>
          </div>
        )}
      </aside>
    </div>, document.body)
}
