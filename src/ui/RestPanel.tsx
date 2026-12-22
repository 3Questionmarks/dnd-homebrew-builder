import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Computed } from '../engine/compute'
import { roll } from '../engine/dice'
import { settingsOf } from '../engine/settings'
import type { Character, Registry } from '../engine/types'
import type { Roller } from '../App'
import { DiceDetail } from './DiceDetail'
import { roundsText } from './SheetTab'
import { SourceSuffix } from './RichText'

type Kind = 'short' | 'long'

/** How many uses of a resource a rest gives back (null: all of them, 0: none). "short rest (1) / long rest" = 1 on a Short Rest. */
export function restRegain(reset: string | undefined, kind: Kind): number | null {
  const r = (reset ?? '').toLowerCase()
  if (kind === 'long') return r.includes('long') || r.includes('short') ? null : 0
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
    return n != null && n > 0 && (kind === 'long' || n <= 600)
  })
}

const TEXT: Record<Kind, { title: string; page: number; body: string[] }> = {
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

export function RestPanel({ kind, char, update, comp, reg, roller, onClose }: {
  kind: Kind; char: Character; update: (fn: (c: Character) => Character) => void; comp: Computed; reg: Registry; roller: Roller; onClose: () => void
}) {
  const st = settingsOf(char, reg)
  const start = useRef(char) // for Reset: the sheet as it was when the panel opened
  const maxHp = comp.stat('hp')
  const cur = char.hp.current ?? maxHp
  const hd = comp.stat('hitDie')
  const hdMax = char.level
  const hdSpent = Math.min(hdMax, char.hitDiceUsed ?? 0)
  const con = comp.stat('con')
  const recoverHalf = st.options.hitDiceRecovery === 'half'
  const hdBack = recoverHalf ? Math.min(hdSpent, Math.max(1, Math.floor(hdMax / 2))) : hdSpent

  const recover = comp.resources.map((r) => ({ r, n: restRegain(r.reset, kind), used: char.resourcesUsed[r.name] ?? 0 }))
    .filter((x) => x.n !== 0 && x.used > 0)
  const ending = effectsEnding(char, reg, kind)
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const [autoHeal, setAutoHeal] = useState(true)
  const [rolls, setRolls] = useState<{ id: number; total: number; detail: string }[]>([])
  const on = (k: string) => !skip.has(k)
  // Hit Point Dice rolled here only count once you take the rest
  const hdUsed = Math.min(hdMax, hdSpent + rolls.length)
  const pendingHeal = autoHeal ? rolls.reduce((n, x) => n + x.total, 0) : 0
  const after = Math.min(maxHp, cur + pendingHeal)
  const toggle = (k: string) => setSkip((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  const spendHitDie = () => {
    if (hdUsed >= hdMax) return
    const r = roll(`1d${hd}${con ? `${con > 0 ? '+' : ''}${con}` : ''}`, `Hit Point Die (d${hd})`)
    const heal = Math.max(1, r.total)
    roller.push(r)
    setRolls((x) => [...x, { id: r.id, total: heal, detail: r.detail }])
  }

  const take = () => {
    update((c) => {
      const used = { ...c.resourcesUsed }
      for (const { r, n } of recover) {
        if (!on(`res:${r.name}`)) continue
        if (n === null) delete used[r.name]
        else { const left = (used[r.name] ?? 0) - n; if (left > 0) used[r.name] = left; else delete used[r.name] }
      }
      let next: Character = { ...c, resourcesUsed: used }
      if (rolls.length) {
        const now = c.hp.current ?? maxHp
        const hp = Math.min(maxHp, now + pendingHeal)
        next = { ...next, hitDiceUsed: Math.min(hdMax, (c.hitDiceUsed ?? 0) + rolls.length), hp: { ...c.hp, current: hp >= maxHp ? null : hp } }
      }
      const end = ending.filter((id) => on(`eff:${id}`))
      if (end.length) {
        const er = { ...(c.effectRounds ?? {}) }
        for (const id of end) delete er[id]
        next = { ...next, activeEffects: (c.activeEffects ?? []).filter((x) => !end.includes(x)), effectRounds: er }
      }
      if (kind === 'long') {
        if (on('hp')) next = { ...next, hp: { ...next.hp, current: null }, deathSaves: undefined }
        if (on('temp')) next = { ...next, hp: { ...next.hp, temp: 0, tempSources: next.hp.tempSources?.map((s) => ({ ...s, amount: 0 })) } }
        if (on('hd') && hdBack > 0) next = { ...next, hitDiceUsed: Math.max(0, (c.hitDiceUsed ?? 0) - hdBack) || undefined }
        if (on('exh') && (c.exhaustion ?? 0) > 0) next = { ...next, exhaustion: (c.exhaustion ?? 0) - 1 }
      }
      return next
    })
    onClose()
  }

  const t = TEXT[kind]
  const noHp = cur < 1
  const row = (k: string, label: React.ReactNode, note?: React.ReactNode) => (
    <div key={k} className="rest-row"><button type="button" className={`act-box ${on(k) ? 'on' : ''}`} aria-pressed={on(k)} onClick={() => toggle(k)} />
      <span onClick={() => toggle(k)}>{label}{note && <small className="muted"> · {note}</small>}</span></div>
  )
  const longRows = kind === 'long' ? [
    cur < maxHp && row('hp', 'Regain all lost Hit Points', `${cur} → ${maxHp}`),
    char.hp.temp > 0 && row('temp', 'Lose Temporary Hit Points', `${char.hp.temp}`),
    hdBack > 0 && row('hd', `Regain ${hdBack === hdUsed ? 'all' : hdBack} spent Hit Point Dice`, `${hdMax - hdUsed} → ${hdMax - hdUsed + hdBack} of ${hdMax}${recoverHalf ? ' (half your level, by the Rules setting)' : ''}`),
    (char.exhaustion ?? 0) > 0 && row('exh', 'Exhaustion level decreases by 1', `${char.exhaustion} → ${(char.exhaustion ?? 0) - 1}`),
  ].filter(Boolean) : []
  const nothing = !recover.length && !ending.length && !longRows.length

  return createPortal(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel rest-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t.title}>
        <header><h3>{t.title}</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        {t.body.map((p, i) => <p key={i} className="muted small">{p}</p>)}

        <h4>Recover</h4>
        {nothing && <p className="muted small">Nothing to recover right now.</p>}
        {longRows}
        {recover.map(({ r, n, used }) => row(`res:${r.name}`, r.name, n === null ? `all ${used} spent use${used === 1 ? '' : 's'}` : `${Math.min(n, used)} use${Math.min(n, used) === 1 ? '' : 's'} back (${used} spent)`))}
        {ending.map((id) => {
          const d = reg.rules.effects?.find((x) => x.id === id)
          const n = char.effectRounds?.[id]
          return row(`eff:${id}`, <>End <span className="effect-text">{d?.name ?? id}</span></>, d?.untilTurn ? 'lasts until your next turn' : n ? `${roundsText(n, 2)} left` : undefined)
        })}

        {kind === 'short' && (
          <div className="rest-hd">
            <h4>Hit Point Dice <small className="muted">d{hd}{con ? `${con > 0 ? '+' : ''}${con}` : ''} each · {hdMax - hdUsed} of {hdMax} left</small></h4>
            <div className="hd-boxes">{Array.from({ length: hdMax }, (_, i) => <span key={i} className={`hd-box ${i < hdSpent ? 'used' : i < hdUsed ? 'pending' : ''}`} />)}</div>
            <div className="row">
              <button className="primary" disabled={hdUsed >= hdMax || (after >= maxHp && autoHeal)} onClick={spendHitDie}>Roll Hit Point Die</button>
              <div className="rest-row inline"><button type="button" className={`act-box ${autoHeal ? 'on' : ''}`} aria-pressed={autoHeal} onClick={() => setAutoHeal(!autoHeal)} /><span onClick={() => setAutoHeal(!autoHeal)}>Heal by the result</span></div>
            </div>
            {rolls.map((r) => <div key={r.id} className="small">{autoHeal ? '+' : ''}{r.total}{autoHeal ? ' HP' : ''} <span className="muted"><DiceDetail text={r.detail.split('\n').pop() ?? ''} /></span></div>)}
            <div className="small muted">Hit Points: {cur}{after !== cur ? <> → <b>{after}</b> when you take the rest</> : ''} / {maxHp}</div>
          </div>
        )}

        {noHp && <p className="warn small">You need at least 1 Hit Point to start a {t.title}.</p>}
        <div className="row mt">
          <button className="primary" onClick={take}>{noHp ? 'Rest anyway' : `Take ${t.title}`}</button>
          <button onClick={() => { const s = start.current; update(() => s); setRolls([]); setSkip(new Set()) }}>Reset</button>
        </div>
        <p className="small"><SourceSuffix book="Player's Handbook (2024)" page={t.page} link={`rules-glossary#${kind === 'short' ? 'ShortRest' : 'LongRest'}`} /></p>
      </aside>
    </div>, document.body)
}
