import { useEffect, useState, type ReactNode } from 'react'
import type { Roller } from '../App'
import { blockedKind, slotLeft, spendSlot } from '../engine/actions'
import { findEntry } from '../engine/hotbar'
import { endReadied, MOVE, readiedOf } from '../engine/readied'
import type { Campaign } from '../online/campaigns'
import { useActs } from './acts'
import { AttackMenu } from './AttackMenu'
import type { TabProps } from './common'
import type { Entry } from './hotbar/book'
import type { IconName } from './Icon'
import { inBody } from './InBody'
import { ItemPowers } from './ItemPowers'
import { useReadyable } from './ReadyAsk'
import { CastDialog } from './spells/SpellsTab'
import type { SheetHistory } from './useDamage'
import { useGrip } from './useGrip'
import { useHurt } from './useHurt'

export type ReadiedProps = TabProps & { roller: Roller; history: SheetHistory; campaign?: Campaign; onAct: (event: string, what: string) => void; onRoll: (keys: string[], what: string) => void; say: (text: string, quiet?: boolean) => void }
export interface ReadiedNow {
  name: string
  /** what sets it off, in the player's words */
  when?: string
  icon: IconName
  tint?: string
  /** what stops it now, or '' */
  why: string
  /** Do it, with a Reaction. An attack or an item opens its own menu first. */
  use: () => void
  /** Let it go. */
  end: () => void
}

/** What's readied, if anything is, for wherever it's shown. `dialogs` has to be shown even when nothing is: an attack's menu stays open after its roll. */
export function useReadied(props: ReadiedProps): { now?: ReadiedNow; dialogs: ReactNode } {
  const { char, comp, reg, update, roller, onAct, onRoll, say, campaign } = props, r = readiedOf(char, reg)
  const over = (c: typeof char) => endReadied(c, reg)
  // whatever taking it changes, it's over with that
  const acts = useActs({ ...props, update: (f) => update((c) => over(f(c))) }), list = useReadyable(props, !!r), { gripOf, setTwoH } = useGrip(props), harm = useHurt(props)
  const [open, setOpen] = useState<Entry | null>(null), [foes, setFoes] = useState<Set<string>>(new Set())
  const e = r && r.id !== MOVE ? findEntry(list, r) : undefined
  const act = e?.about && 'rule' in e.about && e.act ? acts.common(e.about.rule, 'reaction') : e?.feature ? (() => { const a = comp.actions.find((x) => x.feature.key === e.feature!.key); return a && acts.own(a, 'reaction') })() : undefined

  // an item's menu goes once it's used, so it isn't there the next time something is readied
  const used = !r && !!open?.powers
  useEffect(() => { if (used) setOpen(null) }, [used])
  const stopped = blockedKind(comp, 'reaction'), noSlot = stopped ? `no Reactions (${stopped})` : slotLeft(char, comp, 'reaction') ? '' : 'no Reactions left this turn'
  const why = !r ? '' : noSlot || (r.id === MOVE ? '' : !e ? "you don't have this now" : e.spell ? '' : act ? act.why || (act.none ? 'no uses left' : act.on && !act.end ? "it's already on" : '') : e.why)
  const use = () => {
    if (!r || why) return
    // moving again, with all of your Speed
    if (r.id === MOVE) { update((c) => { const n = spendSlot(over(c), comp, 'reaction'); return n.turnBased ? { ...n, turnUsed: { ...n.turnUsed, moved: 0 } } : n }); say(`Readied: move up to ${comp.units.distance(comp.stat('speed'))}`) }
    else if (act) act.use()
    else setOpen(e!)
  }
  const now = r && { name: r.name, when: r.when, icon: e?.icon ?? (r.id === MOVE ? 'speed' : 'time') as IconName, tint: e?.tint, why, use, end: () => update(over) }
  const shut = () => setOpen(null), powers = open?.powers?.map((x) => ({ ...x, p: { ...x.p, action: 'reaction' as const } }))
  const dialogs = <>
    {acts.dialog}{harm.dialogs}
    {open?.attack && <AttackMenu {...{ char, update, comp, reg, roller, onAct, gripOf, foes, setFoes }} only={open.attack.name ? { name: open.attack.name, two: open.attack.two } : undefined} initialUses="reaction" onClose={shut}
      onAttacked={() => { update(over); const { uid, two } = open.attack!; if (uid && two !== undefined && gripOf(uid).two !== two) setTwoH(uid, two) }} />}
    {open?.spell && r?.cast && <CastDialog {...{ char, update, comp, reg, roller, onAct, onRoll, say, campaign }} s={open.spell} held={{ pay: r.cast.pay, level: r.cast.level, over }} onClose={shut} />}
    {powers && r && inBody(<div className="trig-back" onClick={shut} onKeyDown={(ev) => ev.key === 'Escape' && shut()}>
      <div className="trig-card cast-card" role="dialog" aria-label={open!.name} onClick={(ev) => ev.stopPropagation()}>
        <ItemPowers {...{ char, comp, reg, update, roller, say, onRoll, campaign }} hurt={harm.hurt} onItem={() => {}} list={powers} paid={over} />
        <div className="row"><button type="button" onClick={shut}>Close</button></div>
      </div>
    </div>)}
  </>
  return { now, dialogs }
}
