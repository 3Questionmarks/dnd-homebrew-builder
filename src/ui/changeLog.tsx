import { settleAlone } from '../engine/attunement'
import { settleExtras } from '../engine/extras'
import { settleCards } from '../engine/cardFeatures'
import { settleCurses } from '../engine/curses'
import { overPowers, settlePowers } from '../engine/powers'
import { nowOf } from '../engine/clock'
import { overItemSpells, settleItemSpells } from '../engine/itemSpells'
import { tidyLong } from '../engine/longCast'
import { settingsOf } from '../engine/settings'
import { tidyDied } from '../engine/restore'
import { tidyMelded } from '../engine/shape'
import { tidyCasts } from '../engine/casts'
import { effectDef, endedByRoll } from '../engine/effects'
import { settleMade } from '../engine/ongoing'
import { settleShape } from '../engine/shape'
import { endNotices } from '../engine/timed'
import { reasons } from '../engine/why'
import { notify } from '../notices'
import { fromOtherTab } from '../state'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Campaign } from '../online/campaigns'
import { ItemText } from './ItemText'
import { PartyHistory } from './PartyHistory'
import { DiceDetail, RollTotal, SplitTotals } from './DiceDetail'
import type { Computed } from '../engine/compute'
import type { Character, Registry } from '../engine/types'

/** What the character's clock says, for an entry. */
const gameNow = (c: Character): Pick<LogEntry, 'game' | 'day'> => ({ game: nowOf(c), ...(c.clock?.len ? { day: c.clock.len } : {}) })

/** One condition/effect change: added or removed, by you or by the sheet. */
/** One entry in the history: a condition/effect change (by you or the sheet), damage, healing, temp HP, a death save, or a roll. */
/** a roll's detail is the formula, then the dice as rolled: show just the rolled line(s) */
const rolledLines = (d: string) => { const ls = d.split('\n'); return ls.length > 1 ? ls.slice(1) : ls }

export interface LogEntry {
  time: number; text: string; auto: boolean
  kind: 'add' | 'remove' | 'damage' | 'heal' | 'temp' | 'death' | 'roll'
  /** sent to the DM only (private death saves) */
  dmOnly?: boolean
  /** in-game time (seconds since day 1 began), shown when the entry is opened */
  game?: number
  /** how many seconds the days it's counted in had, when that isn't 24 hours */
  day?: number
  /** roll total, shown on the right */
  result?: number
  /** full calculation, shown on hover */
  detail?: string
  /** what caused it, in lines, shown when the entry is opened */
  why?: string[]
  /** who did it, when it was someone else */
  by?: string
  /** damage totals by type */
  split?: { type: string; total: number }[]
}
interface Stored { active?: string[]; manual?: string[]; hp?: { current: number; temp: number; max?: number }; /** the last cause that's been looked at (Why.id) */ why?: number; ds?: { success: number; fail: number }; log: LogEntry[] }

const KEY = (id: string) => `dnd.history.${id}`
const load = (id: string): Stored => { try { return JSON.parse(localStorage.getItem(KEY(id)) ?? '') } catch { return { log: [] } } }
const save = (id: string, s: Stored) => {
  localStorage.setItem(KEY(id), JSON.stringify({ ...s, log: s.log.slice(0, 150) }))
  window.dispatchEvent(new CustomEvent('dnd-history-saved', { detail: id }))
}
/** New entries, for the party's history. */
const announce = (id: string, entries: LogEntry[]) => window.dispatchEvent(new CustomEvent('dnd-history-entry', { detail: { id, entries } }))
export const readLog = (id: string): LogEntry[] => load(id).log ?? []
/** Replace the history with one merged from another computer. */
export function replaceLog(id: string, log: LogEntry[]) {
  localStorage.setItem(KEY(id), JSON.stringify({ ...load(id), log: log.slice(0, 150) }))
  window.dispatchEvent(new CustomEvent('dnd-history-replaced', { detail: id }))
}
/** The character changed on another computer, which logged why: start comparing afresh rather than log it again here. */
export function forgetSnapshot(id: string) { localStorage.setItem(KEY(id), JSON.stringify({ log: readLog(id) })) }
export const dropLog = (id: string) => localStorage.removeItem(KEY(id))

/** Effects that something active rules out (`ends`), with what blocks each: { concentrating: "Incapacitated" } */
export function blockedEffects(comp: Computed, reg: Registry) {
  const effDef = (id: string) => effectDef(reg, id)
  const out = new Map<string, string>()
  for (const c of comp.conditions) for (const e of reg.rules.conditionRules?.[c.id]?.ends ?? []) out.set(e, reg.glossary[`condition:${c.id}`]?.name ?? c.id)
  for (const id of comp.activeEffects) for (const e of effDef(id)?.ends ?? []) out.set(e, effDef(id)!.name)
  for (const d of reg.rules.effects ?? []) for (const b of d.blockedWhen ?? []) if (!out.has(d.id) && comp.evalF(b.when)) out.set(d.id, b.why)
  return out
}

/** Ids of what's on now ("c:prone", "e:hasted") and which of those you put on yourself. */
function snapshot(char: Character, comp: Computed) {
  const active = [...comp.conditions.map((c) => `c:${c.id}`), ...comp.activeEffects.map((e) => `e:${e}`)]
  const manual = [
    ...comp.conditions.filter((c) => c.manual).map((c) => `c:${c.id}`),
    ...(char.activeEffects ?? []).map((e) => `e:${e}`),
  ]
  return { active, manual, hp: { current: char.hp.current ?? comp.stat('hp'), temp: char.hp.temp ?? 0, max: comp.stat('hp') }, why: char.why?.at(-1)?.id ?? 0, ds: { success: char.deathSaves?.success ?? 0, fail: char.deathSaves?.fail ?? 0 } }
}

/**
 * Watches the character's conditions and effects:
 * - applies `ends` rules (Incapacitated switches off Concentrating, Raging switches off Concentrating…)
 * - records every change in a per-character history, and pops up a notice for the ones the sheet made itself
 */
export function useChangeLog(char: Character, comp: Computed, reg: Registry, update: (fn: (c: Character) => Character) => void, off = false) {
  const [stored, setStored] = useState<Stored>(() => load(char.id))
  const endedBy = useRef(new Map<string, string>())
  const charRef = useRef(char)
  charRef.current = char

  useEffect(() => {
    const show = () => setStored(load(char.id))
    show()
    const replaced = (e: Event) => { if ((e as CustomEvent<string>).detail === char.id) show() }
    const otherTab = (e: StorageEvent) => { if (e.key === KEY(char.id)) show() }
    window.addEventListener('dnd-history-replaced', replaced); window.addEventListener('storage', otherTab)
    return () => { window.removeEventListener('dnd-history-replaced', replaced); window.removeEventListener('storage', otherTab) }
  }, [char.id])

  useEffect(() => {
    if (off) return
    const condName = (id: string) => reg.glossary[`condition:${id}`]?.name ?? id
    const effDef = (id: string) => effectDef(reg, id)
    const nameOf = (k: string) => (k.startsWith('c:') ? condName(k.slice(2)) : effDef(k.slice(2))?.name ?? k.slice(2))

    // 1. `ends` rules: switch off effects that something active rules out
    const enders = blockedEffects(comp, reg)
    const toEnd = (char.activeEffects ?? []).filter((e) => enders.has(e))
    if (toEnd.length) {
      for (const e of toEnd) endedBy.current.set(`e:${e}`, enders.get(e)!)
      update((c) => ({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => !toEnd.includes(x)) }))
      return
    }

    // what items do ends once they're out of use, and leaves something to put right
    const settle = (c: Character) => settleShape(settleMade(settleExtras(settleCards(settleAlone(settleCurses(c, reg), reg), reg))), reg)
    if (settle(char) !== char) { update(settle); return }
    const over = new Map([...overPowers(char, comp, reg), ...overItemSpells(char, comp, reg)])
    if (over.size) {
      for (const [e, why] of over) endNotices.ended.set(`e:${e}`, why)
      update((c) => ({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => !over.has(x)) }))
      return
    }
    const placed = settleItemSpells(char, comp, reg)
    if (placed !== char) { update((c) => settleItemSpells(c, comp, reg)); return }
    const settled = settlePowers(char, comp)
    if (settled !== char) { update((c) => ({ ...c, inventory: settled.inventory })); return }

    // durations: effects you switch on start their count (rounds); ones that end lose theirs
    if (tidyCasts(char) !== char) { update(tidyCasts); return }
    if (tidyLong(char) !== char) { update(tidyLong); return }
    if (tidyDied(char, reg) !== char) { update((c) => tidyDied(c, reg)); return }
    if (tidyMelded(char, reg) !== char) { update((c) => tidyMelded(c, reg)); return }
    // kept on the sheet for the database, which only sees the sheet
    const hidden = settingsOf(char, reg).options.privateDeathSaves === true
    if (hidden !== !!char.settings?.deathSavesHidden) { update((c) => ({ ...c, settings: { ...c.settings, deathSavesHidden: hidden || undefined } })); return }
    const on = char.activeEffects ?? [], rounds = char.effectRounds ?? {}
    const start = on.filter((id) => effDef(id)?.duration && rounds[id] == null)
    const stale = Object.keys(rounds).filter((id) => !on.includes(id))
    if (start.length || stale.length) {
      update((c) => {
        const r = { ...(c.effectRounds ?? {}) }
        for (const id of start) r[id] = effDef(id)!.duration!
        for (const id of stale) delete r[id]
        return { ...c, effectRounds: r }
      })
      return
    }

    // 2. compare with what was on last time
    const now = snapshot(char, comp)
    const prev = load(char.id)
    if (!prev.active) { save(char.id, { ...prev, ...now, log: prev.log ?? [] }); return }
    if (fromOtherTab.has(char)) return // the tab it was changed in logs it
    const added = now.active.filter((k) => !prev.active!.includes(k))
    const removed = prev.active.filter((k) => !now.active.includes(k))
    // what comes of one that ended (Haste), while turns are being counted
    const left = removed.flatMap((k) => { const id = k.slice(2), then = k.startsWith('e:') && !endNotices.undone.delete(id) ? effDef(id)?.after : undefined; return then && (char.turnBased || char.fight) && now.hp.current > 0 && !now.active.includes(`e:${then}`) ? [then] : [] })
    if (left.length) update((c) => ({ ...c, activeEffects: [...new Set([...(c.activeEffects ?? []), ...left])] }))
    const whys = (char.why ?? []).filter((w) => w.id > (prev.why ?? 0))
    const t = Date.now()
    const entries: LogEntry[] = []
    // hit points, temp HP and death saves
    const ph = prev.hp, pd = prev.ds
    if (ph) {
      const d = now.hp.current - ph.current, dt = now.hp.temp - ph.temp
      if (d < 0 || (d === 0 && dt < 0 && now.hp.current < (ph.current + 1))) {
        // damage: temp HP soak first, so one entry covers both
        const soaked = dt < 0 ? -dt : 0
        if (d < 0 || soaked) entries.push({ time: t, kind: 'damage', auto: false,
          text: `Took ${-d + soaked} damage (${soaked ? `${soaked} temp, ` : ''}HP ${ph.current} → ${now.hp.current})` })
        if (dt > 0) entries.push({ time: t, kind: 'temp', auto: false, text: `Temporary HP ${ph.temp} → ${now.hp.temp}` })
      } else {
        if (d > 0) entries.push({ time: t, kind: 'heal', auto: false, text: `Healed ${d} (HP ${ph.current} → ${now.hp.current})` })
        if (dt !== 0) entries.push({ time: t, kind: 'temp', auto: false, text: `Temporary HP ${ph.temp} → ${now.hp.temp}` })
      }
    }
    if (pd && now.hp.current === 0) {
      if (now.ds.success > pd.success) entries.push({ time: t, kind: 'death', auto: false, text: `Death save success (${now.ds.success}/3)${now.ds.success >= 3 ? ': Stable' : ''}` })
      if (now.ds.fail > pd.fail) entries.push({ time: t, kind: 'death', auto: false, text: `Death save failure${now.ds.fail - pd.fail > 1 ? 's' : ''} (${now.ds.fail}/3)${now.ds.fail >= 3 ? ': Dead' : ''}` })
    }
    for (const e of entries) {
      if (e.kind === 'death' && char.settings?.deathSavesHidden) e.dmOnly = true
      Object.assign(e, reasons(whys, e.kind))
      // nothing did it: the maximum itself moved
      if (!e.why && ph?.max !== undefined && ph.max !== now.hp.max && (e.kind === 'heal' || e.kind === 'damage')) e.why = [`Hit Point maximum ${ph.max} → ${now.hp.max}`]
    }
    // timed modifiers that ran out
    if (endNotices.say.size) {
      for (const g of endNotices.say) entries.push({ time: t, kind: 'add', auto: true, text: g })
      endNotices.say.clear()
    }
    if (endNotices.gone.size) {
      for (const g of endNotices.gone) entries.push({ time: t, kind: 'remove', auto: true, text: `${g[0].toUpperCase()}${g.slice(1)} ended: its time ran out` })
      endNotices.gone.clear()
    }
    if (!added.length && !removed.length && !entries.length) {
      if (JSON.stringify(now) !== JSON.stringify({ active: prev.active, manual: prev.manual, hp: prev.hp, why: prev.why, ds: prev.ds })) save(char.id, { ...prev, ...now })
      return
    }
    for (const k of added) {
      const from = char.effectFrom?.findLast((f) => f.on === k && f.by), auto = !now.manual.includes(k) || !!from
      let why = ''
      if (from) why = ` (from ${from.by})`
      else if (auto && k.startsWith('c:')) why = ` (from ${comp.conditions.find((c) => `c:${c.id}` === k)?.from.join(', ')})`
      else if (auto) why = ` (${effDef(k.slice(2))?.autoWhy ?? 'automatically'})`
      entries.push({ time: t, kind: 'add', auto, text: `${nameOf(k)} on${why}`, ...reasons(whys, `+${k}`) })
    }
    for (const k of removed) {
      if (char.customFeatures.some((f) => `e:${f.card}` === k)) continue // it's a feature now
      const by = endedBy.current.get(k), why = endNotices.ended.get(k)
      endedBy.current.delete(k); endNotices.ended.delete(k)
      if (why && !by) { entries.push({ time: t, kind: 'remove', auto: true, text: `${nameOf(k)} ${why}` }); continue }
      const byYou = !by && (prev.manual ?? []).includes(k) && !now.manual.includes(k)
      entries.push({ time: t, kind: 'remove', auto: !byYou, text: by ? `${nameOf(k)} ended by ${by}` : `${nameOf(k)} off${byYou ? '' : ' (automatically)'}`, ...(by ? {} : reasons(whys, `-${k}`)) })
    }
    const g = gameNow(char)
    for (const e of entries) Object.assign(e, g)
    const next = { ...now, log: [...entries.reverse(), ...(prev.log ?? [])] }
    save(char.id, next)
    announce(char.id, entries)
    setStored(next)
    const autos = entries.filter((e) => e.auto && (e.kind === 'add' || e.kind === 'remove'))
    notify(autos.map((e) => ({ tray: 'sheet', kind: e.kind === 'add' ? 'on' : 'off', text: e.text, group: 'sheet' })), 5000)
  }, [char, comp, reg, update, off])

  // rolls made while this character is open
  useEffect(() => {
    if (off) return
    const on = (e: Event) => {
      const r = (e as CustomEvent<{ label: string; total: number; detail: string; expr: string; split?: { type: string; total: number }[] }>).detail
      const cur = load(char.id)
      const entry: LogEntry = { time: Date.now(), ...gameNow(charRef.current), kind: 'roll', auto: false, text: r.label || r.expr, result: r.total, detail: `${r.expr}\n${r.detail}`, split: r.split }
      const next = { ...cur, log: [entry, ...(cur.log ?? [])] }
      save(char.id, next); announce(char.id, [entry]); setStored(next)
    }
    window.addEventListener('dnd-roll', on)
    return () => window.removeEventListener('dnd-roll', on)
  }, [char.id, off])

  const clear = () => { const s = { ...load(char.id), log: [] }; save(char.id, s); setStored(s) }
  /** Something you did (e.g. 'attack'): end the effects that it ends, unless something keeps them. */
  const onEvent = (event: string, what: string) => {
    end((char.activeEffects ?? []).filter((id) => effectDef(reg, id)?.endsOn?.includes(event) && !comp.keptBy(id).length), what)
  }
  /** You made a D20 Test with these keys: end what it uses up (Help on that skill). */
  const onRoll = (keys: string[], what: string) => end(endedByRoll(reg, char.activeEffects ?? [], keys), what)
  /** Switch effects off, saying what ended them. */
  const end = (ending: string[], what: string) => {
    if (!ending.length) return
    for (const e of ending) endedBy.current.set(`e:${e}`, what)
    update((c) => ({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => !ending.includes(x)) }))
  }
  /** Something you did that changes nothing else, such as taking the Search action. `quiet`: only say it, it didn't happen. */
  const say = (text: string, quiet = false) => {
    const entry: LogEntry = { time: Date.now(), ...gameNow(char), kind: 'add', auto: false, text }
    notify([{ tray: 'sheet', kind: 'on', text, group: 'sheet' }], 5000)
    if (quiet || off) return
    const cur = load(char.id), next = { ...cur, log: [entry, ...(cur.log ?? [])] }
    save(char.id, next); announce(char.id, [entry]); setStored(next)
  }
  return { log: stored.log ?? [], clear, onEvent, onRoll, end, say }
}

const ICON: Record<LogEntry['kind'], string> = { add: '+', remove: '−', damage: '−', heal: '+', temp: '◆', death: '☠', roll: '⚄' }
const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

export const HISTORY_KINDS: { id: LogEntry['kind']; name: string; color: string }[] = [
  { id: 'roll', name: 'Rolls', color: '#9aa3b5' },
  { id: 'damage', name: 'Damage', color: '#e0524c' },
  { id: 'heal', name: 'Healing', color: '#4cb86a' },
  { id: 'temp', name: 'Temp HP', color: '#5aaee8' },
  { id: 'death', name: 'Death saves', color: '#a46be0' },
  { id: 'add', name: 'Condition / effect on', color: '#e3c43c' },
  { id: 'remove', name: 'Condition / effect off', color: '#ea8f35' },
]
const FILTERS: { id: string; name: string; kinds: LogEntry['kind'][] }[] = [
  { id: 'roll', name: 'Rolls', kinds: ['roll'] },
  { id: 'hp', name: 'Damage & healing', kinds: ['damage', 'heal', 'temp'] },
  { id: 'death', name: 'Death saves', kinds: ['death'] },
  { id: 'cond', name: 'Conditions & effects', kinds: ['add', 'remove'] },
]

/** History widget (top right, opens and closes like the Rolls one): every roll, hit point change, death save and condition change. */
export function HistoryWidget({ log, clear, colors, gameText, campaign }: { campaign?: Campaign; log: LogEntry[]; clear: () => void; colors: Record<string, string>; gameText?: (sec: number, len?: number) => string }) {
  const [open, setOpenState] = useState(() => localStorage.getItem('dnd.historyOpen') === '1')
  const setOpen = (v: boolean) => { setOpenState(v); localStorage.setItem('dnd.historyOpen', v ? '1' : '0') }
  const [off, setOff] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('dnd.historyFilters') ?? '[]') } catch { return [] } })
  const toggle = (id: string) => { const n = off.includes(id) ? off.filter((x) => x !== id) : [...off, id]; setOff(n); localStorage.setItem('dnd.historyFilters', JSON.stringify(n)) }
  const hidden = new Set(FILTERS.filter((f) => off.includes(f.id)).flatMap((f) => f.kinds))
  const shown = log.filter((e) => !hidden.has(e.kind))
  const [whole, setWhole] = useState(false)
  const [openRow, setOpenRow] = useState<string | null>(null)
  const color = (k: string) => colors[k] ?? HISTORY_KINDS.find((x) => x.id === k)?.color
  const last = log[0]
  return createPortal(
    <aside className={`history-widget ${open ? 'open' : ''}`}>
      <div className="hw-head" onClick={() => setOpen(!open)}>
        <strong>History</strong>
        {!open && last && <span className="hw-dot" style={{ '--hc': color(last.kind) } as React.CSSProperties} title={`Latest: ${last.text}${last.result !== undefined ? ` (${last.result})` : ''}`} />}
        {open && <span className="spacer" />}
        <span>{open ? '▴' : '▾'}</span>
      </div>
      {open && campaign && <div className="seg hw-who"><button className={whole ? '' : 'on'} onClick={() => setWhole(false)}>This character</button><button className={whole ? 'on' : ''} onClick={() => setWhole(true)}>The party</button></div>}
      {open && campaign && whole && <PartyHistory campaign={campaign} compact />}
      {open && !(campaign && whole) && <>
        <div className="hw-filters">
          {FILTERS.map((f) => (
            <button key={f.id} className={`hw-filter ${off.includes(f.id) ? '' : 'on'}`} aria-pressed={!off.includes(f.id)} onClick={() => toggle(f.id)}
              style={{ '--hc': color(f.kinds[0]) } as React.CSSProperties}>{f.name}</button>
          ))}
          {log.length > 0 && <button className="linkish small hw-clear" onClick={clear}>Clear</button>}
        </div>
        {shown.length === 0 ? <p className="muted small">{log.length ? 'Nothing matches the filters.' : 'Nothing yet. Rolls, damage, healing, death saves and condition changes show up here.'}</p> : (
          <ul className="hw-list">
            {shown.map((e, i) => { const rk = `${e.time}|${i}|${e.text}`, isOpen = openRow === rk, canOpen = !!e.detail || !!e.why || e.game !== undefined; return (
              <li key={i} className={`${e.kind} ${canOpen ? 'has-detail' : ''} ${e.detail ? 'rtip' : ''}`} style={{ '--hc': color(e.kind) } as React.CSSProperties}
                onClick={canOpen ? () => setOpenRow(isOpen ? null : rk) : undefined}>
                <span className="ct-icon">{ICON[e.kind]}</span>
                <span className="ch-text"><ItemText text={e.text} /></span>
                {e.kind === 'roll' ? (e.detail ? <RollTotal className="ch-result" expr={e.detail.split('\n')[0]} total={e.result ?? 0} label={e.text} /> : <b className="ch-result">{e.result}</b>) : <span className={`ch-by ${e.auto ? 'auto' : ''}`}>{e.auto ? 'sheet' : e.by ?? 'you'}</span>}
                <span className="ch-time">{hhmm(e.time)}</span>
                {e.split && e.split.length > 1 && <span className="ch-split"><SplitTotals split={e.split} /></span>}
                {isOpen && canOpen && <span className="ch-detail">
                  {e.detail && rolledLines(e.detail).map((l, j) => <span key={j}><DiceDetail text={l} /></span>)}
                  {e.why?.map((l, j) => <span key={`w${j}`} className={j ? '' : 'ch-why'}>{l}</span>)}
                  {e.game !== undefined && gameText && <span className="ch-game muted small">In game: {gameText(e.game, e.day)}</span>}</span>}
                {e.detail && !isOpen && (
                  <span className="tip"><strong><ItemText text={e.text} /></strong>
                    {rolledLines(e.detail).map((l, j) => <span key={j} className="tip-body"><DiceDetail text={l} /></span>)}</span>
                )}
              </li>) })}
          </ul>
        )}
      </>}
    </aside>, document.body)
}
