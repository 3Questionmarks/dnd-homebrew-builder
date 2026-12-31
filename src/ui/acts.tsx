import { because } from '../engine/why'
import { useState, type ReactNode } from 'react'
import type { Roller } from '../App'
import { blockedKind, KIND_NAME, slotLeft, spendSlot, takeAction, tookIt, type Kind } from '../engine/actions'
import { roll as rollDice } from '../engine/dice'
import { effectDef, effectName, oneMore, timesOn } from '../engine/effects'
import { withReadied, type Readied } from '../engine/readied'
import { holdSpell, spellsOf } from '../engine/spells'
import { settingsOf } from '../engine/settings'
import { gainTemp, tempModeOf } from '../engine/temphp'
import type { Character, TargetUse } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { blockedEffects } from './changeLog'
import type { TabProps } from './common'
import { ReadyAsk } from './ReadyAsk'
import { d20Test, K } from './rolls'
import { reachable, UseOn, usesOf, waysFor } from './UseOn'
import { standUp } from '../engine/standUp'
import { leaveForm } from '../engine/shape'

// What a character can do besides attacking and using items, and what doing it does. The sheet's Actions and the
// hotbar both work from this, so an action does the same wherever it's taken from.

/** The actions everyone has (PHB Rules Glossary), listed like D&D Beyond's "Actions in Combat". */
/** Standing up from Prone, which takes movement rather than an action */
export const STAND = 'Stand Up'
/** Going back to your own shape, where the spell lets whoever is in the form end it (Animal Shapes) */
export const END_FORM = 'End Form'
export const STD_ACTIONS = ['Attack', 'Dash', 'Disengage', 'Dodge', 'Help', 'Hide', 'Influence', 'Magic', 'Ready', 'Search', 'Study', 'Utilize']

type Res = TabProps['comp']['resources'][number]
export type OwnAction = TabProps['comp']['actions'][number]
export interface ActDoing { roller: Roller; onRoll: (keys: string[], what: string) => void; say: (text: string, quiet?: boolean) => void; campaign?: Campaign }

export interface Act {
  name: string
  kind?: Kind
  /** what using it does now that its text doesn't say, or '' */
  tip: string
  /** what stops it, or '' */
  why: string
  /** its uses are spent */
  none: boolean
  /** its effect is on, and how many times */
  on: boolean
  times: number
  /** using it switches its effect on, and using it again switches it off */
  toggles: boolean
  /** taken this turn */
  did: boolean
  /** the effect it puts on you */
  effect?: string
  /** it spends uses of this */
  res?: Res
  left: number
  /** it can be used on others now */
  others: boolean
  /** Take it. One whose effect is on ends it, unless it can be taken again. */
  use: () => void
  /** End its effect once. Only for one that `use` takes again. */
  end?: () => void
}

/** `dialog` has to be shown: it asks who an action is used on. */
export function useActs({ char, update, reg, comp, roller, onRoll, say, campaign }: TabProps & ActDoing): { common: (name: string, kind: Kind) => Act; own: (a: OwnAction, kind?: Kind) => Act; stand: () => Act; unform: () => (Act & { kind: Kind }) | undefined; dialog: ReactNode } {
  const [asking, setAsking] = useState<{ name: string; uses: TargetUse[]; kind?: Kind; key?: string; done: (on?: string) => void } | null>(null)
  const [readying, setReadying] = useState<{ name: string; done: (r: Readied) => void } | null>(null)
  const effName = (id: string) => effectName(reg, id)
  const isOn = (id: string) => comp.activeEffects.includes(id)
  const blocked = blockedEffects(comp, reg)
  const cant = (k?: Kind) => { const why = k && blockedKind(comp, k); return why ? `no ${KIND_NAME[k].toLowerCase()}s (${why})` : '' }
  const stacks = (id?: string) => !!id && !!effectDef(reg, id)?.stacks
  const readies = (id?: string) => !!id && !!effectDef(reg, id)?.readies
  const times = (id?: string) => (id ? timesOn(char.activeEffects ?? [], id).length || (isOn(id) ? 1 : 0) : 0)
  // taking the action switches its effect on (spending a use, granting Temporary HP); clicking again ends it, or
  // takes it again where that adds to it
  const toggle = (id: string, r?: Res, tempHp?: number, name = '', k?: Kind) => {
    if (!readies(id) || isOn(id)) return flip(id, r, tempHp, name, k)
    setReadying({ name, done: (readied) => { if (k && !slotLeft(char, comp, k)) say(`${name}: you had no ${KIND_NAME[k]}s left this turn`, true); flip(id, r, tempHp, name, k, readied) } })
  }
  const flip = (id: string, r?: Res, tempHp?: number, name = '', k?: Kind, readied?: Readied) => update((c) => {
    const on = c.activeEffects ?? [], more = stacks(id)
    if (on.includes(id) && !more) return { ...c, activeEffects: on.filter((x) => x !== id) }
    // taking it spends the action, Bonus Action or Reaction it needs
    const next = { ...(k ? spendSlot(c, comp, k) : c), activeEffects: [...on, more ? oneMore(on, id) : id], effectsOff: (c.effectsOff ?? []).filter((x) => x !== id) }
    if (readied) next.settings = withReadied(c, readied).settings
    if (readied?.cast) {
      const { id: cast, pay } = readied.cast, s = spellsOf(char, comp, reg).find((x) => `spell:${x.key}` === readied.id)
      if (s) return holdSpell(next, comp, reg, s, pay, cast, id)
    }
    if (r) next.resourcesUsed = { ...c.resourcesUsed, [r.name]: (c.resourcesUsed[r.name] ?? 0) + 1 }
    if (tempHp) next.hp = gainTemp(c.hp, tempModeOf(settingsOf(c, reg).options), tempHp, name)
    return because(c, next, name)
  })
  const endOnce = (id: string) => update((c) => { const last = timesOn(c.activeEffects ?? [], id).at(-1); return { ...c, activeEffects: (c.activeEffects ?? []).filter((x) => x !== last) } })
  /** An effect of what was used goes on this character. */
  const putOn = (id: string) => update((c) => ({ ...c, activeEffects: [...new Set([...(c.activeEffects ?? []), id])], effectsOff: (c.effectsOff ?? []).filter((x) => x !== id) }))
  /** Take something that changes nothing on this sheet but what it spends. `on`: who it was used on, which the party's history already says. */
  const take = (name: string, k: Kind | undefined, on?: string, r?: Res) => {
    const free = !k || slotLeft(char, comp, k), kn = k && KIND_NAME[k]
    if (free || r) update((c) => { const n = k ? takeAction(c, comp, k, name) : c; return r ? { ...n, resourcesUsed: { ...n.resourcesUsed, [r.name]: (n.resourcesUsed[r.name] ?? 0) + 1 } } : n })
    if (!free) say(`${name}${on ? ` on ${on}` : ''}: you had no ${kn}s left this turn`, true)
    else say(`${name}${on ? ` on ${on}` : ''}${k && char.turnBased ? `: ${kn} used` : ' used'}`, !!on)
  }
  /** Ask who it's used on, if it does something to others and there's anyone to choose. */
  const ask = (name: string, target: TargetUse | TargetUse[] | undefined, k: Kind | undefined, done: (on?: string) => void, key?: string) => {
    const uses = waysFor(campaign, reg, usesOf(target))
    if (uses.length) setAsking({ name, uses, kind: k, key, done })
    else done()
  }
  const left = (r?: Res) => (r ? r.max - (char.resourcesUsed[r.name] ?? 0) : Infinity)
  /** Taking it again needs another action to spend. */
  const noMore = (name: string, k?: Kind) => {
    if (!k || slotLeft(char, comp, k)) return false
    say(`${name}: you have no ${KIND_NAME[k]}s left this turn`, true)
    return true
  }

  const common = (n: string, k: Kind): Act => {
    const g = Object.values(reg.glossary).find((x) => x.name === n)
    const id = g?.applies, on = !!id && isOn(id), more = stacks(id), why = (!on || more) && ((id && blocked.get(id)) || cant(k)) || '', did = !id && tookIt(char, n), others = waysFor(campaign, reg, usesOf(g?.target)).length > 0
    const tip = why ? `Can't: ${why}` : did ? 'Taken this turn' : on && readies(id) ? 'Click to let it go' : ''
    const use = () => {
      if (!id) { ask(n, g?.target, k, (who) => take(n, k, who)); return }
      if (on && more && noMore(n, k)) return
      if (!on && g.check) {
        // roll the check now; with the setting on, a failed check doesn't give the effect (the action is still spent)
        const keys = K.skill(g.check.skill, g.check.ability), t = d20Test(comp, roller.mode, comp.stat(`skill.${g.check.skill}`), keys)
        const res = rollDice(t.expr, '')
        const pass = !g.check.dc || res.total >= g.check.dc
        res.label = `${n}: ${reg.rules.skills.find((s) => s.id === g.check!.skill)?.name ?? g.check.skill}${g.check.dc ? ` (DC ${g.check.dc}${pass ? ', success' : ', failed'})` : ''}${t.suffix}`
        roller.push(res)
        onRoll(keys, `your ${n} roll`)
        if (!pass && settingsOf(char, reg).options.checkGates !== false) { update((c) => spendSlot(c, comp, k)); return }
      }
      toggle(id, undefined, undefined, n, k)
    }
    return { name: n, kind: k, tip, why, none: false, on, times: times(id), toggles: !!id && !more && !readies(id), did, effect: id, left: Infinity, others, use, end: on && more ? () => endOnce(id) : undefined }
  }

  const own = ({ feature: f, resource }: OwnAction, kind?: Kind): Act => {
    const ft = f.feature, mine = comp.at(f.key), id = ft.applies, on = !!id && isOn(id), more = stacks(id), again = on && more, u = ft.use
    const res = u?.resource ? comp.resources.find((x) => x.name === u.resource) : resource
    const none = (!on || more) && left(res) <= 0, why = (!on || more) && ((id && blocked.get(id)) || cant(kind)) || ''
    const others = !!reachable(campaign, reg, usesOf(ft.target))
    // features that add to this one, which happen when it's used (Tactical Shift with Second Wind)
    const followers = comp.features.filter((x) => x.feature.trigger?.on === 'use' && x.feature.trigger.of === ft.name)
    const follow = (n: Character) => {
      const on = followers.map((x) => x.feature.applies).filter((x): x is string => !!x)
      if (on.length) n = { ...n, activeEffects: [...new Set([...(n.activeEffects ?? []), ...on])] }
      for (const x of followers.filter((y) => y.feature.tempHp)) {
        const t = Math.floor(comp.at(x.key).evalF(x.feature.tempHp!))
        if (t > 0) n = because(n, { ...n, hp: gainTemp(n.hp, tempModeOf(settingsOf(n, reg).options), t, x.feature.name) }, x.feature.name)
      }
      return n
    }
    const done = (who?: string) => {
      if (id) { if (!(again && noMore(ft.name, kind))) { toggle(id, res, ft.tempHp ? mine.evalF(ft.tempHp) : undefined, ft.name, kind); if (followers.length) update(follow) } return }
      // its own Temporary Hit Points, when it switches nothing on that would give them
      const temp = (n: Character) => { const t = ft.tempHp ? Math.floor(mine.evalF(ft.tempHp)) : 0; return t > 0 ? because(n, { ...n, hp: gainTemp(n.hp, tempModeOf(settingsOf(n, reg).options), t, ft.name) }, ft.name) : n }
      if (!u) { take(ft.name, kind, who, res); if (followers.length || ft.tempHp) update((c) => follow(temp(c))); return }
      const out = u.roll ? rollDice(mine.interp(u.roll), u.label ?? ft.name) : null
      if (out) roller.push(out)
      update((c) => {
        let n = kind ? spendSlot(c, comp, kind) : c
        if (res) n = { ...n, resourcesUsed: { ...n.resourcesUsed, [res.name]: (n.resourcesUsed[res.name] ?? 0) + 1 } }
        if (u.heal && out) { const max = comp.stat('hp'); n = because(n, { ...n, hp: { ...n.hp, current: Math.min(max, (n.hp.current ?? max) + out.total) } }, ft.name, { max }) }
        return follow(temp(n))
      })
    }
    const spent = [kind && char.turnBased && `your ${KIND_NAME[kind]}`, res && `one use of ${res.name}`].filter(Boolean).join(' and ')
    const tip = on && !more ? `End ${effName(id)}` : why ? `Can't use it: ${why}` : none ? `No ${u?.resource ? `${res!.name} ` : ''}uses left`
      : [u?.roll && `Roll ${mine.interp(u.roll)}${u.heal ? ' and regain that many Hit Points' : ''}`, ft.tempHp && 'You gain its Temporary Hit Points', others && 'You choose who it works on', followers.length > 0 && `With it: ${followers.map((x) => x.feature.name).join(', ')}`, spent && `Uses ${spent}`, id && !more && !readies(id) && 'Toggleable'].filter(Boolean).join('\n')
    return { name: ft.name, kind, tip, why, none, on, times: times(id), toggles: !!id && !more && !readies(id), did: tookIt(char, ft.name), effect: id, res, left: left(res), others, use: () => (on ? done() : ask(ft.name, ft.target, kind, done, f.key)), end: again ? () => endOnce(id) : undefined }
  }

  const dialog = readying ? <ReadyAsk {...{ char, update, reg, comp }} name={readying.name} onReady={readying.done} onClose={() => setReadying(null)} />
    : asking && <UseOn {...{ campaign, reg, char, roller }} comp={comp.at(asking.key)} name={asking.name} uses={asking.uses} spends={asking.kind && KIND_NAME[asking.kind]} onUse={(on, self) => { asking.done(on); if (self) putOn(self) }} onClose={() => setAsking(null)} />
  /** Getting up from Prone, with half your Speed. */
  const stand = (): Act => {
    const s = standUp(char, comp, reg), why = s ? s.why : "you aren't Prone"
    const tip = why ? `Can't: ${why}` : char.turnBased ? `Uses ${comp.units.distance(s!.cost)} of movement and ends Prone` : 'Ends Prone'
    return { name: STAND, tip, why, none: false, on: false, times: 0, toggles: false, did: false, left: Infinity, others: false, use: () => { if (s && !why) update(s.stand) } }
  }

  /** Ending the form you're in, where its spell lets you. Undefined when it doesn't. */
  const unform = (): (Act & { kind: Kind }) | undefined => {
    const s = comp.shape, kind = s?.rule.endAs
    if (!s || !kind) return undefined
    const why = slotLeft(char, comp, kind) ? '' : `no ${KIND_NAME[kind]} left`
    const tip = why ? `Can't: ${why}` : [`Back to your own shape, ending ${s.spell.name} on you`, char.turnBased && `Uses your ${KIND_NAME[kind]}`].filter(Boolean).join('\n')
    return { name: END_FORM, kind, tip, why, none: false, on: false, times: 0, toggles: false, did: false, left: Infinity, others: false,
      use: () => { if (!why) update((c) => because(c, leaveForm(takeAction(c, comp, kind, END_FORM), s.spell), `${END_FORM}: ${s.block.name}`)) } }
  }

  return { common, own, stand, unform, dialog }
}

/** Whether a feature gets a button: it takes an action, does something or has uses. What only adds to something else doesn't. */
export const usable = ({ feature: { feature: ft } }: OwnAction, kind?: Kind) => !ft.takes && !!(ft.applies || ft.use || ft.target || kind)
