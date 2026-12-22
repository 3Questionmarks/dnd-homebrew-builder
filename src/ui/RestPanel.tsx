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

export type RestKind = 'short' | 'long' | 'full'
type Kind = RestKind

/** How many uses of a resource a rest gives back (null: all of them, 0: none). "short rest (1) / long rest" = 1 on a Short Rest. */
export function restRegain(reset: string | undefined, kind: Kind): number | null {
  const r = (reset ?? '').toLowerCase()
  if (kind !== 'short') return r.includes('long') || r.includes('short') ? null : 0
  if (!r.includes('short')) return 0
  const n = r.match(/short rest\s*\((\d+)\)/)
  return n ? +n[1] : null
}

/** Effects a rest outlasts: a Short Rest is an hour (600 rounds), a Long Rest ends every timed effect. */
function effectsEnding(char: Character, reg: Registry, kind: Kind) {
  return (char.activeEffects ?? []).filter((id) => {
    const d = reg.rules.effects?.find((x) => x.id === id)
    if (d?.untilTurn) return true
    const n = char.effectRounds?.[id]
    return n != null && n > 0 && (kind !== 'short' || n <= 600)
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
  const out: { k: string; label: string; note: string; reduction?: boolean }[] = []
  const sa = char.statAdjust ?? {}, aa = char.abilityAdjust ?? {}
  const sg = (n: number) => (n >= 0 ? `+${n}` : `${n}`)
  for (const [key, list] of Object.entries(sa.others ?? {})) list.forEach((m, i) => out.push({ k: `mod:s:${key}:${i}`, label: `${statName(key, reg)} ${sg(m.amount)}`, note: m.note || 'added by hand', reduction: key === 'hp' && m.amount < 0 }))
  for (const [key, v] of Object.entries(sa.override ?? {})) if (v != null) out.push({ k: `mod:so:${key}`, label: `${statName(key, reg)} set to ${v}`, note: 'set by hand' })
  for (const [key, list] of Object.entries(aa.others ?? {})) list.forEach((m, i) => out.push({ k: `mod:a:${key}:${i}`, label: `${statName(key, reg)} score ${sg(m.amount)}`, note: m.note || 'added by hand', reduction: m.amount < 0 }))
  for (const [key, list] of Object.entries(aa.maxOthers ?? {})) list.forEach((m, i) => out.push({ k: `mod:am:${key}:${i}`, label: `${statName(key, reg)} maximum ${sg(m.amount)}`, note: m.note || 'added by hand' }))
  for (const [key, v] of Object.entries(aa.override ?? {})) if (v != null) out.push({ k: `mod:ao:${key}`, label: `${statName(key, reg)} score set to ${v}`, note: 'set by hand' })
  for (const [key, v] of Object.entries(aa.maxOverride ?? {})) if (v != null) out.push({ k: `mod:amo:${key}`, label: `${statName(key, reg)} maximum set to ${v}`, note: 'set by hand' })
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

/** Food in your inventory, used up smallest first until the need is met. */
function foodPlan(char: Character, reg: Registry, need: number) {
  const items = char.inventory.map((e) => ({ e, it: itemOf(reg, e) })).filter((x) => (x.it?.food ?? 0) > 0 && !x.e.in || (x.it?.food ?? 0) > 0)
    .sort((a, b) => (a.it!.food! - b.it!.food!))
  const have = items.reduce((n, x) => n + x.it!.food! * x.e.qty, 0)
  const use: { uid: string; name: string; qty: number; food: number }[] = []
  let got = 0
  for (const { e, it } of items) {
    if (got >= need) break
    const q = Math.min(e.qty, Math.ceil((need - got) / it!.food!))
    use.push({ uid: e.uid, name: it!.name, qty: q, food: q * it!.food! }); got += q * it!.food!
  }
  return { have, use, enough: have >= need }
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

const hdRoll = (hd: number, con: number) => roll(`1d${hd}${con ? `${con > 0 ? '+' : ''}${con}` : ''}`, `Hit Point Die (d${hd})`)

/** The Hit Dice button on the sheet: see them, spend one to heal now, or mark them spent / recovered by hand. */
export function HitDicePanel({ char, update, comp, roller, onClose }: { char: Character; update: (fn: (c: Character) => Character) => void; comp: Computed; roller: Roller; onClose: () => void }) {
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
      </aside>
    </div>, document.body)
}

export function RestPanel({ kind, char, update, comp, reg, roller, onClose }: {
  kind: Kind; char: Character; update: (fn: (c: Character) => Character) => void; comp: Computed; reg: Registry; roller: Roller; onClose: () => void
}) {
  const st = settingsOf(char, reg)
  const opts = st.options
  const num = (k: string, d: number) => (typeof opts[k] === 'number' ? (opts[k] as number) : d)
  const fullOn = opts.fullRests === true
  const long = kind !== 'short'
  const start = useRef(char) // for Reset: the sheet as it was when the panel opened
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

  // limits
  const shortLeft = opts.shortRestLimit === true ? num('shortRestsPerLong', 2) - (char.shortRestsTaken ?? 0) : Infinity
  const longLeft = fullOn ? num('longRestsPerFull', 5) - (char.longRestsTaken ?? 0) : Infinity
  // food
  const foodOn = opts.foodRule === true && long
  const need = num('foodPerRest', 10) * (kind === 'full' ? 2 : 1)
  const [fed, setFed] = useState(false)
  const food = foodPlan(char, reg, need)

  const recover = comp.resources.map((r) => ({ r, n: restRegain(r.reset, kind), used: char.resourcesUsed[r.name] ?? 0 }))
    .filter((x) => x.n !== 0 && x.used > 0)
  const ending = effectsEnding(char, reg, kind)
  const mods = handMods(char, reg)
  const temps = (char.hp.tempSources ?? []).filter((x) => x.amount > 0)
  // short on food: a partial rest. Each benefit costs points (a Long Rest benefit 1, a Short Rest one ½), and the food you
  // have buys that share of all of them (50% of the food → 50% of the points). Picked in order to start; change the picks.
  const partial = foodOn && !food.enough
  const benefits: { k: string; cost: number }[] = long ? [
    ...(cur < maxHp ? [{ k: 'hp', cost: 1 }] : []),
    ...(hdBack > 0 ? [{ k: 'hd', cost: 1 }] : []),
    ...((char.exhaustion ?? 0) > 0 ? [{ k: 'exh', cost: 1 }] : []),
    ...recover.map(({ r }) => ({ k: `res:${r.name}`, cost: restRegain(r.reset, 'short') === 0 ? 1 : 0.5 })),
  ] : []
  const points = benefits.reduce((n, b) => n + b.cost, 0)
  const budget = Math.floor(points * Math.min(1, food.have / need) * 2) / 2
  const startPicks = () => { const out = new Set<string>(); let n = 0; for (const b of benefits) { if (n + b.cost <= budget) n += b.cost; else out.add(b.k) } return out }
  // removing hand-set modifiers and temporary HP is offered, but only ticked to start for temp HP on a Long Rest
  // a Long Rest restores a reduced Hit Point maximum and reduced ability scores, so those start ticked
  const defaultOff = (fedNow = false) => new Set([...(partial && !fedNow ? startPicks() : []), ...mods.filter((m) => !(long && m.reduction)).map((m) => m.k), ...(kind === 'short' ? ['temp', ...temps.map((t) => `temp:${t.name}`)] : [])])
  const [skip, setSkip] = useState<Set<string>>(() => defaultOff())
  const [autoHeal, setAutoHeal] = useState(true)
  const [rolls, setRolls] = useState<{ id: number; total: number; detail: string }[]>([])
  const on = (k: string) => !skip.has(k)
  const isPartial = partial && !fed
  const spentPts = isPartial ? benefits.filter((b) => on(b.k)).reduce((n, b) => n + b.cost, 0) : 0
  const toggle = (k: string) => setSkip((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  // Hit Point Dice: on a Short Rest, and on a Long Rest with Full Rests (it can spend the dice it gives back)
  const canSpendHd = kind === 'short' || (fullOn && opts.longRestSpendHd !== false)
  const back = long && on('hd') ? hdBack : 0
  const spentBase = hdSpent - back
  const base = long && on('hp') ? Math.min(maxHp, cur + hpGain) : cur
  const pendingHeal = autoHeal ? rolls.reduce((n, x) => n + x.total, 0) : 0
  const after = Math.min(maxHp, base + pendingHeal)

  const spendHitDie = () => {
    if (spentBase + rolls.length >= hdMax) return
    const r = hdRoll(hd, con)
    roller.push(r)
    setRolls((x) => [...x, { id: r.id, total: Math.max(1, r.total), detail: r.detail }])
  }

  const take = () => {
    update((c) => {
      const used = { ...c.resourcesUsed }
      for (const { r, n } of recover) {
        if (!on(`res:${r.name}`)) continue
        if (n === null) delete used[r.name]
        else { const left = (used[r.name] ?? 0) - n; if (left > 0) used[r.name] = left; else delete used[r.name] }
      }
      let next: Character = dropMods({ ...c, resourcesUsed: used }, new Set(mods.map((m) => m.k).filter(on)))
      const end = ending.filter((id) => on(`eff:${id}`))
      if (end.length) {
        const er = { ...(c.effectRounds ?? {}) }
        for (const id of end) delete er[id]
        next = { ...next, activeEffects: (c.activeEffects ?? []).filter((x) => !end.includes(x)), effectRounds: er }
      }
      const hp = after
      next = { ...next, hp: { ...next.hp, current: hp >= maxHp ? null : hp }, hitDiceUsed: Math.max(0, Math.min(hdMax, spentBase + rolls.length)) || undefined }
      if (long) {
        if (on('hp') && hp > 0) next = { ...next, deathSaves: undefined }
        const exh = kind === 'full' ? 2 : 1
        if (on('exh') && (c.exhaustion ?? 0) > 0) next = { ...next, exhaustion: Math.max(0, (c.exhaustion ?? 0) - exh) }
        if (foodOn && !fed) {
          const inv = next.inventory.map((e) => { const u = food.use.find((x) => x.uid === e.uid); return u ? { ...e, qty: e.qty - u.qty } : e }).filter((e) => e.qty > 0)
          next = { ...next, inventory: inv }
        }
      }
      // rest counters for the limits
      if (kind === 'short') next = { ...next, shortRestsTaken: (c.shortRestsTaken ?? 0) + 1 }
      // without enough food your Short Rests don't come back
      if (kind === 'long') next = { ...next, shortRestsTaken: isPartial ? c.shortRestsTaken : undefined, longRestsTaken: fullOn ? (c.longRestsTaken ?? 0) + 1 : undefined }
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
  const blocked = [
    cur < 1 && `You need at least 1 Hit Point to start a ${t.title}.`,
    kind === 'short' && shortLeft <= 0 && `You've taken all ${num('shortRestsPerLong', 2)} Short Rests allowed before a Long Rest.`,
    kind === 'long' && longLeft <= 0 && `You've taken all ${num('longRestsPerFull', 5)} Long Rests allowed before a Full Rest.`,
    isPartial && spentPts > budget && `You've picked ${spentPts} points of benefits, but your food only covers ${budget}.`,
  ].filter(Boolean) as string[]
  const costOf = (k: string) => benefits.find((b) => b.k === k)?.cost
  const row = (k: string, label: React.ReactNode, note?: React.ReactNode) => (
    <div key={k} className="rest-row">{isPartial && costOf(k) !== undefined && <span className="rest-cost" title="Points this costs on a partial rest">{costOf(k) === 0.5 ? '½' : costOf(k)}</span>}<button type="button" className={`act-box ${on(k) ? 'on' : ''}`} aria-pressed={on(k)} onClick={() => toggle(k)} />
      <span onClick={() => toggle(k)}>{label}{note && <small className="muted"> · {note}</small>}</span></div>
  )
  const longRows = long ? [
    cur < maxHp && row('hp', hpPct >= 100 ? 'Regain all lost Hit Points' : `Regain ${hpPct}% of your Hit Points`, `${cur} → ${Math.min(maxHp, cur + hpGain)}`),
    hdBack > 0 && row('hd', `Regain ${hdBack === hdSpent ? 'all' : hdBack} spent Hit Point Dice`, `${hdMax - hdSpent} → ${hdMax - hdSpent + hdBack} of ${hdMax}${recoverHalf ? ' (half your level, by the Rules setting)' : hdPct !== null && hdPct < 100 ? ` (${hdPct}% of your level)` : ''}`),
    (char.exhaustion ?? 0) > 0 && row('exh', `Exhaustion level decreases by ${kind === 'full' ? 2 : 1}`, `${char.exhaustion} → ${Math.max(0, (char.exhaustion ?? 0) - (kind === 'full' ? 2 : 1))}`),
  ].filter(Boolean) : []
  const tempRows = temps.length
    ? temps.map((t) => row(`temp:${t.name}`, <>Lose Temporary Hit Points from <span style={t.color ? { color: t.color } : undefined}>{t.name}</span></>, `${t.amount}`))
    : char.hp.temp > 0 ? [row('temp', 'Lose Temporary Hit Points', `${char.hp.temp}`)] : []
  const nothing = !recover.length && !ending.length && !longRows.length && !tempRows.length && !mods.length
  const limitNote = kind === 'short' && shortLeft !== Infinity ? `${Math.max(0, shortLeft)} of ${num('shortRestsPerLong', 2)} Short Rests left before a Long Rest`
    : kind === 'long' && longLeft !== Infinity ? `${Math.max(0, longLeft)} of ${num('longRestsPerFull', 5)} Long Rests left before a Full Rest` : ''

  return createPortal(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel rest-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t.title}>
        <header><h3>{t.title}</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        {t.body.map((p, i) => <p key={i} className="muted small">{p}</p>)}
        {limitNote && <p className="small rest-limit">{limitNote}</p>}

        <h4>Recover</h4>
        {nothing && <p className="muted small">Nothing to recover right now.</p>}
        {longRows}
        {recover.map(({ r, n, used }) => row(`res:${r.name}`, r.name, n === null ? `all ${used} spent use${used === 1 ? '' : 's'}` : `${Math.min(n, used)} use${Math.min(n, used) === 1 ? '' : 's'} back (${used} spent)`))}
        {tempRows}
        {ending.map((id) => {
          const d = reg.rules.effects?.find((x) => x.id === id)
          const n = char.effectRounds?.[id]
          return row(`eff:${id}`, <>End <span className="effect-text">{d?.name ?? id}</span></>, d?.untilTurn ? 'lasts until your next turn' : n ? `${roundsText(n, 2)} left` : undefined)
        })}

        {mods.length > 0 && <>
          <h4>Remove modifiers <small className="muted">set by hand on the sheet{long ? ' · reductions to your Hit Point maximum and ability scores end on a Long Rest' : ''}</small></h4>
          {mods.map((m) => row(m.k, m.label, m.note))}
        </>}

        {foodOn && (
          <div className="rest-food">
            <h4>Food <small className="muted">{need} needed{kind === 'full' ? ' (2 days)' : ''} · you have {food.have}</small></h4>
            <div className="rest-row"><button type="button" className={`act-box ${fed ? 'on' : ''}`} aria-pressed={fed} onClick={() => { setFed(!fed); setSkip(defaultOff(!fed)) }} /><span onClick={() => { setFed(!fed); setSkip(defaultOff(!fed)) }}>Food is provided <small className="muted">· an inn, a host… nothing comes from your supplies</small></span></div>
            {!fed && (food.use.length
              ? <div className="small">Uses {food.use.map((u) => `${u.qty} × ${u.name} (${u.food})`).join(', ')}{food.enough ? '' : ' (all you have)'}</div>
              : <div className="small muted">You have no food. Items with a food value (Rations: 10) count; you can give any item one under Customize.</div>)}
            {isPartial && benefits.length > 0 && <div className={`small rest-budget ${spentPts > budget ? 'over' : ''}`}>
              Partial rest: your food covers <b>{budget}</b> of {points} points of benefits ({Math.round((food.have / need) * 100)}%). Pick what you recover above: each Long Rest benefit costs 1, each Short Rest one ½. Picked: {spentPts}. Your Short Rests don't come back without enough food.</div>}
          </div>
        )}

        {canSpendHd && (
          <HitDiceBlock hd={hd} con={con} max={hdMax} spent={Math.max(0, spentBase)} pending={rolls.length} rolls={rolls} autoHeal={autoHeal} setAutoHeal={setAutoHeal}
            onRoll={spendHitDie} canRoll={spentBase + rolls.length < hdMax && !(after >= maxHp && autoHeal)}
            note={<>Hit Points: {cur}{after !== cur ? <> → <b>{after}</b> when you take the rest</> : ''} / {maxHp}{long && back > 0 ? <> · you can spend the {back} Hit Point Dice this rest gives back</> : ''}</>} />
        )}

        {blocked.map((b) => <p key={b} className="warn small">{b}</p>)}
        <div className="row mt">
          <button className="primary" onClick={take}>{blocked.length ? 'Rest anyway' : `Take ${t.title}`}</button>
          <button onClick={() => { const s = start.current; update(() => s); setRolls([]); setSkip(defaultOff()); setFed(false) }}>Reset</button>
        </div>
        {t.page && <p className="small"><SourceSuffix book="Player's Handbook (2024)" page={t.page} link={`rules-glossary#${kind === 'short' ? 'ShortRest' : 'LongRest'}`} /></p>}
      </aside>
    </div>, document.body)
}
