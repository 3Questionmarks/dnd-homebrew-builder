import { useState, type ReactNode } from 'react'
import { blockedKind, KIND_NAME, type Kind } from '../engine/actions'
import { SPEED_KINDS, SPEED_NAMES, type Computed } from '../engine/compute'
import type { Character, Registry } from '../engine/types'
import { settingsOf } from '../engine/settings'
import { newTurn } from '../engine/turns'
import { effectDef, effectName } from '../engine/effects'
import { turnStarted } from '../online/party'
import { Icon } from './Icon'
import { refUrl } from './RichText'
import { TurnButtons, useFight, useTurnMode } from './Fight'

const PHB = "Player's Handbook (2024)"
const OBJECT_TIP = `Free object interaction

When time is short, such as in combat, interactions with objects are limited: one free interaction per turn. That interaction must occur during a creature’s movement or action. Any additional interactions require the Utilize action.

Each attack of the Attack action also lets you equip or unequip one weapon, before or after it. That doesn't use your free interaction.`

/** One thing a turn has. Only what's used can be clicked, to get it back. */
function Pip({ className, label, tip, back, href, source, children }: { className: string; label: string; tip: string; back?: () => void; href?: string; source?: string; children: ReactNode }) {
  const props = { className: `econ-pip ${className}`, title: back ? `${tip}\n\nUsed. Click to get it back.` : tip, 'aria-label': label, 'data-tip-href': href, 'data-tip-label': source }
  return back ? <button {...props} onClick={back}>{children}</button> : <span role="img" {...props}>{children}</span>
}

type Props = { char: Character; comp: Computed; reg: Registry; update: (fn: (c: Character) => Character) => void }
/** The speeds to move at and what's left of this turn's movement. */
export function moveOf(char: Character, comp: Computed, update: Props['update']) {
  const used = char.turnUsed ?? {}
  // several speeds: pick which you're using; distance already moved this turn comes off any of them
  const kinds = [{ k: 'walk', v: comp.stat('speed') }, ...SPEED_KINDS.map((k) => ({ k, v: comp.stat(`speed.${k}`) })).filter((x) => x.v > 0)]
  const kind = kinds.some((x) => x.k === char.moveKind) ? char.moveKind! : 'walk'
  const speed = kinds.find((x) => x.k === kind)!.v, moved = Math.max(0, used.moved ?? 0)
  const perFt = comp.units.system === 'metric' ? 0.3 : comp.units.system === 'squares' ? 0.2 : 1
  const unit = comp.units.system === 'metric' ? 'm' : comp.units.system === 'squares' ? 'sq' : 'ft'
  const left = Math.round(Math.max(0, speed - moved) * perFt * 10) / 10
  const move = (ft: number) => update((c) => ({ ...c, turnUsed: { ...(c.turnUsed ?? {}), moved: Math.max(0, Math.min(speed, ft)) } }))
  return { kinds, kind, speed, moved, perFt, unit, left, move }
}

/** What's left of each kind of action this turn. */
export function EconPips({ char, comp, update, names }: Omit<Props, 'reg'> & { names?: boolean }) {
  const used = char.turnUsed ?? {}, back = (id: string) => update((c) => ({ ...c, turnUsed: { ...(c.turnUsed ?? {}), [id]: 0 } }))
  return <>
      {(['action', 'bonus', 'reaction'] as Kind[]).map((k) => (
        <div key={k} className={`econ-group ${blockedKind(comp, k) ? 'blocked' : ''}`} title={blockedKind(comp, k) ? `No ${KIND_NAME[k]}s: ${blockedKind(comp, k)}` : undefined}>
          {(() => {
            const slots = comp.economy.filter((s) => s.kind === k)
            // up to 4: a 2x2 grid like BG3; 5 or more: one pip with how many are left
            if (slots.length >= 5) {
              const free = slots.filter((s) => !used[s.id]), last = slots.filter((s) => used[s.id]).pop()
              const specials = slots.filter((s) => s.source)
              return (
                <Pip className={`econ-${k} ${free.length ? '' : 'spent'} ${specials.length ? 'special' : ''}`} label={`${free.length} of ${slots.length} ${KIND_NAME[k]}s left`}
                  tip={`${free.length} of ${slots.length} ${KIND_NAME[k]}s left${specials.length ? `\nExtras: ${specials.map((s) => `${s.source!.replace(/^(Effect|Condition): /, '')}${s.note ? ` (${s.note})` : ''}`).join('; ')}` : ''}`}
                  back={last && !blockedKind(comp, k) ? () => back(last.id) : undefined}>
                  <span className="econ-shape" /><span className="econ-count">{free.length}</span>
                </Pip>
              )
            }
            return (
              <div className={`econ-stack n${slots.length}`}>
                {slots.map((s) => {
                  const spent = !!used[s.id]
                  return (
                    <Pip key={s.id} className={`econ-${k} ${s.source ? 'special' : ''} ${spent ? 'spent' : ''}`} label={`${KIND_NAME[k]}${spent ? ', used' : ''}`}
                      tip={s.source ? `Extra ${KIND_NAME[k]} from ${s.source.replace(/^(Effect|Condition): /, '')}${s.note ? `\n${s.note}` : ''}` : KIND_NAME[k]} back={spent && !blockedKind(comp, k) ? () => back(s.id) : undefined}>
                      <span className="econ-shape" />{s.source && <span className="econ-mark">★</span>}
                    </Pip>
                  )
                })}
              </div>
            )
          })()}
          {names && <small className={char.economyBase?.[k] != null ? 'ovr' : ''}>{KIND_NAME[k]}{comp.economy.filter((s) => s.kind === k).length > 1 ? 's' : ''}{char.economyBase?.[k] != null ? '*' : ''}</small>}
        </div>
      ))}
  </>
}

/** The free object interaction, with the equipment slots rule. Only drawing and stowing use it, so not when they take nothing. */
export function ObjectPip({ char, comp, reg, update }: Props) {
  const spent = !!char.turnUsed?.object
  return comp.gear && !comp.gear.freeDrawing && <div className="econ-group">
    <Pip className={`econ-object ${spent ? 'spent' : ''}`} label={`Free object interaction${spent ? ', used' : ''}`} tip={OBJECT_TIP} back={spent ? () => update((c) => ({ ...c, turnUsed: { ...(c.turnUsed ?? {}), object: 0 } })) : undefined}
      href={refUrl(reg, PHB, 'playing-the-game#TimeLimitedObjectInteractions')} source="PHB p. 34"><Icon name="slotSide" className="econ-shape" /></Pip></div>
}

/** How many of each a turn has, over what the rules give. */
export function EconEdit({ char, comp, update }: Omit<Props, 'reg'>) {
  return <>
    <strong>Each turn you get</strong>
    {(['action', 'bonus', 'reaction'] as Kind[]).map((k) => {
      const v = char.economyBase?.[k]
      return (
        <label key={k}>
          <span>{KIND_NAME[k]}s</span>
          <input type="number" min={0} max={9} value={v ?? ''} placeholder={String(comp.economy.filter((s) => s.kind === k && !s.source).length)}
            className={v != null ? 'ovr-num' : ''}
            onChange={(e) => update((c) => { const b = { ...(c.economyBase ?? {}) }; if (e.target.value === '') delete b[k]; else b[k] = Math.max(0, Math.min(9, +e.target.value)); return { ...c, economyBase: b } })} />
        </label>
      )
    })}
    <small className="muted">Blank uses the rules. Extras from Haste or Action Surge come on top.</small>
  </>
}

/** Starting and ending turns, on its own or in a fight. */
export function TurnControl({ char, comp, reg, update }: Props) {
  const used = char.turnUsed ?? {}, tbm = !!char.turnBased, fight = useFight(char.id), mode = useTurnMode(char, update)
  const turnly = [...new Set(comp.activeEffects.map((id) => effectDef(reg, id)).filter((d) => d?.untilTurn).map((d) => d!.name))]
  const resets = [
    ...comp.economy.filter((x) => used[x.id]).map((x) => `${x.source ? `Extra ${KIND_NAME[x.kind]} (${x.source.replace(/^(Effect|Condition): /, '')})` : KIND_NAME[x.kind]} back`),
    ...(used.object ? ['Object interaction back'] : []),
    ...((used.moved ?? 0) > 0 ? ['Movement back'] : []),
    ...turnly.map((n) => `${n} ends`),
    ...Object.entries(char.effectRounds ?? {}).filter(([id, n]) => n > 0 && comp.activeEffects.includes(id)).map(([id, n]) => {
      const nm = effectName(reg, id)
      return n <= 1 ? `${nm} ends (duration over)` : `${nm}: ${n - 1} rounds left`
    }),
  ]
  const [shown, setShown] = useState<string[] | null>(null)
  const turn = () => {
    setShown(resets.length ? resets : ['Nothing to reset'])
    window.setTimeout(() => setShown(null), 3500)
    update((c) => newTurn(c, reg))
    void turnStarted(char.id, reg)
  }
  return (
      <div className="econ-turn-wrap">
        {!tbm ? <button className="econ-turn" disabled={mode.busy} onClick={mode.toggle}>Start turn-based mode</button> : fight.f ? <TurnButtons campaign={fight.campaign!} fight={fight.f} entry={fight.e!} /> : char.fight ? null : <>
        <button className="econ-turn" title={['Starts a new turn:', ...(resets.length ? resets : ['Nothing used yet'])].join('\n• ').replace(':\n• ', ':\n• ')} onClick={turn}>New turn</button>
        {shown && <ul className="econ-reset" onClick={() => setShown(null)}><li className="muted">New turn</li>{shown.map((x) => <li key={x}>{x}</li>)}</ul>}
        <button className="econ-end" onClick={mode.toggle}>End turn-based mode</button></>}
        {mode.error && <span className="err small" role="alert">{mode.error}</span>}
      </div>
  )
}

/** BG3-style action economy: a green circle per action, an orange triangle per Bonus Action, a purple diamond for the Reaction. */
export function Economy({ char, comp, reg, update }: Props) {
  const used = char.turnUsed ?? {}
  const [editing, setEditing] = useState(false)
  const tbm = !!char.turnBased
  const { kinds, kind, speed, moved, perFt, unit, left, move } = moveOf(char, comp, update)
  const bar = settingsOf(char, reg).actionBar
  if (bar === 'hidden') return null
  const fold = (on: boolean) => update((c) => ({ ...c, econCollapsed: on || undefined }))
  if (char.econCollapsed) {
    const left = (k: Kind) => comp.economy.filter((x) => x.kind === k && !used[x.id]).length
    return (
      <button className={`econ econ-mini ${bar === 'pinned' ? 'pinned' : ''} ${tbm ? '' : 'econ-off'}`} onClick={() => fold(false)} title="Show the action tracker">
        {tbm ? <>
          <span className="econ-action"><i className="econ-shape" /> {left('action')}</span>
          <span className="econ-bonus"><i className="econ-shape" /> {left('bonus')}</span>
          <span className="econ-reaction"><i className="econ-shape" /> {left('reaction')}</span>
          <span>{comp.units.distance(Math.max(0, speed - moved))} left</span>
        </> : <span className="muted">Not in turn-based mode</span>}
        <span className="econ-fold">▾</span>
      </button>
    )
  }
  return (
    <div className={`econ ${bar === 'pinned' ? 'pinned' : ''} ${tbm ? '' : 'econ-off'}`}>
      <div className="econ-main">
      {!tbm && <span className="econ-off-note">Not in turn-based mode: actions and movement aren't counted</span>}
      <div className="econ-body" inert={!tbm || undefined}>
      <EconPips {...{ char, comp, update }} names />
      <ObjectPip {...{ char, comp, reg, update }} />
      <div className="econ-move" title={`Movement this turn: ${comp.units.distance(moved)} moved. Switching to another speed takes off what you've already moved.`}>
        <div className="econ-move-bar"><div style={{ width: `${speed ? Math.min(100, (moved / speed) * 100) : 0}%` }} /></div>
        <div className="econ-move-ctl">
          <button onClick={() => move(moved - 5)} disabled={moved <= 0} aria-label="Get 5 ft of movement back" title="Get 5 ft back">+</button>
          <span className="econ-move-num">
            <input type="number" min={0} step={perFt === 1 ? 5 : perFt * 5} value={left} aria-label="Movement left"
              onChange={(e) => { if (e.target.value === '') return; move(speed - Math.round(+e.target.value / perFt)) }} />
            <small className="muted">{unit} left</small>
          </span>
          <button onClick={() => move(moved + 5)} disabled={moved >= speed} aria-label="Use 5 ft of movement" title="Use 5 ft">−</button>
        </div>
        {kinds.length > 1
          ? <select className="econ-move-kind" value={kind} aria-label="Movement type" onChange={(e) => update((c) => ({ ...c, moveKind: e.target.value }))}>
              {kinds.map((k) => <option key={k.k} value={k.k}>{SPEED_NAMES[k.k]} {comp.units.distance(k.v)}</option>)}
            </select>
          : <small>Movement</small>}
      </div>
      </div></div>
      <div className="econ-set-wrap">
        <button className="linkish econ-fold" title="Fold the tracker down" aria-label="Fold the tracker down" onClick={() => fold(true)}>▴</button>
        <button className="linkish econ-set" title="Set how many you get each turn" aria-label="Set how many you get each turn" onClick={() => setEditing(!editing)}>✎</button>
        {editing && (
          <div className="econ-edit">
            <EconEdit {...{ char, comp, update }} />
          </div>
        )}
      </div>
      <TurnControl {...{ char, comp, reg, update }} />
    </div>
  )
}
