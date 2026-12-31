import { because, BY_HAND } from '../engine/why'
import { slotLeft, takeAction } from '../engine/actions'
import { fireTrigger } from '../engine/triggers'
import type { Character } from '../engine/types'
import type { Cause } from './DamageMenu'
import { useEffect, useState } from 'react'
import type { Roller } from '../App'
import { curseSaves, giveIn } from '../engine/curses'
import { effectDef } from '../engine/effects'
import { isDead, kill } from '../engine/restore'
import { settingsOf } from '../engine/settings'
import { endNotices } from '../engine/timed'
import { damageTemp, tempModeOf } from '../engine/temphp'
import type { useChangeLog } from './changeLog'
import type { TabProps } from './common'
import { ConcentrationCheck, rollConcentration, type Check } from './Concentration'
import { CurseSave } from './CurseSave'
import { K } from './rolls'
import { inBody } from './InBody'

export type SheetHistory = Pick<ReturnType<typeof useChangeLog>, 'onRoll' | 'end'>

/** Damage to a character: temporary hit points first, then whatever it calls for (a feature at 0 HP, the Concentration save). */
export function useDamage({ char, update, comp, reg, roller, history }: TabProps & { roller: Roller; history: SheetHistory }) {
  const mode = tempModeOf(settingsOf(char, reg).options), maxHp = comp.stat('hp'), cur = char.hp.current ?? maxHp
  const noted = (was: Character, now: Character, { what, by, more }: Cause) => because(was, now, what, { by, more, max: maxHp })
  const reactionLeft = slotLeft(char, comp, 'reaction')
  // a feature that reacts to this damage (Relentless Endurance) waits for your answer
  const [pending, setPending] = useState<{ d: number; r: ReturnType<typeof damageTemp>; why: Cause; options: { name: string; setHp: number; resource?: string; reaction?: boolean }[] } | null>(null)
  const damage = (d: number, why: Cause = { what: BY_HAND }) => {
    if (!d || isDead(char, reg)) return
    // already down: it's a failed death save
    if (cur <= 0 && d >= maxHp) { update((c) => noted(c, kill(c), why)); return }
    if (cur <= 0) { update((c) => noted(c, { ...c, deathSaves: { success: c.deathSaves?.success ?? 0, fail: Math.min(3, (c.deathSaves?.fail ?? 0) + 1) } }, why)); return }
    const r = damageTemp(char.hp, mode, d)
    const after = cur - r.left
    // Death Ward and such: at 1 instead, whatever was left over
    const ward = after <= 0 && char.activeEffects?.find((id) => effectDef(reg, id)?.effects?.some((e) => e.wards))
    if (ward) { endNotices.ended.set(`e:${ward}`, 'ended: 1 Hit Point instead of 0'); return finish(d, r, why, { name: effectDef(reg, ward)?.name ?? '', setHp: 1, ends: ward }) }
    // reduced to 0 but not killed outright (damage left over is less than your HP maximum)
    if (after <= 0 && r.left - cur < maxHp && settingsOf(char, reg).featurePrompts) {
      const options = comp.features.filter((f) => f.feature.trigger?.on === 'drop-to-0' && (f.feature.action !== 'reaction' || f.feature.trigger.setHp !== undefined) && !(char.promptsOff ?? []).includes(f.feature.name)).flatMap((f) => {
        const own = comp.resources.find((x) => x.feature?.key === f.key), res = f.feature.use?.resource ? comp.resources.find((x) => x.name === f.feature.use!.resource) : own
        if (res && res.max - (char.resourcesUsed[res.name] ?? 0) <= 0) return []
        const reaction = f.feature.action === 'reaction'
        if (reaction && !reactionLeft) return []
        return [{ name: f.feature.name, setHp: f.feature.trigger!.setHp ?? 1, resource: res?.name, reaction }]
      })
      if (options.length) { setPending({ d, r, why, options }); return }
    }
    finish(d, r, why)
  }
  // the Concentration save this damage calls for; there's nothing to save once it has ended some other way
  const [check, setCheck] = useState<Check | null>(null), concentrating = comp.activeEffects.includes('concentrating')
  useEffect(() => { if (!concentrating) setCheck(null) }, [concentrating])
  const saveRolled = () => history.onRoll(K.concentration, 'your Concentration save')
  const finish = (d: number, r: ReturnType<typeof damageTemp>, why: Cause, saved?: { name: string; setHp: number; resource?: string; ends?: string; reaction?: boolean }) => {
    const after = saved ? saved.setHp : Math.max(0, cur - r.left)
    // what's left over is as much as your whole maximum: dead at once
    const outright = !saved && r.left - cur >= maxHp
    update((c) => noted(c, { ...c, hp: { ...r.hp, current: after }, deathSaves: after <= 0 ? { success: 0, fail: outright ? 3 : 0 } : c.deathSaves, ...(c.turnBased ? { turnUsed: { ...c.turnUsed, hurt: 1 } } : {}),
      resourcesUsed: saved?.resource ? { ...c.resourcesUsed, [saved.resource]: (c.resourcesUsed[saved.resource] ?? 0) + 1 } : c.resourcesUsed }, saved ? { ...why, more: [...(why.more ?? []), `${saved.name}: ${saved.setHp} HP instead of 0`] } : why))
    if (saved?.ends) update((c) => ({ ...c, activeEffects: c.activeEffects?.filter((x) => x !== saved.ends) }))
    if (saved?.reaction) update((c) => takeAction(c, comp, 'reaction', saved.name))
    // the Reactions this can call for
    const parts = why.parts?.length ? why.parts : [{ amount: d }]
    if (r.left > 0 || d > 0) fireTrigger(char.id, { on: 'damaged', parts })
    if (why.from === 'attack') fireTrigger(char.id, { on: 'was-hit', parts })
    if (after <= 0 && !saved) fireTrigger(char.id, { on: 'drop-to-0', parts })
    setPending(null)
    if (after > 0 && settingsOf(char, reg).featurePrompts) setCurses(curseSaves(char, reg))
    // Concentrating: ask for the Constitution save (dropping to 0 HP ends Concentration anyway)
    const opts = settingsOf(char, reg).options
    const prompt = String(opts.concentrationPrompt ?? 'prepare')
    const counted = opts.concentrationDamage === 'hp' ? r.left : d
    if (opts.concentrationBreaks !== false && prompt !== 'off' && counted > 0 && after > 0 && comp.activeEffects.includes('concentrating')) {
      const def = String(reg.rules.formulas.concentrationDC ?? 'min(30, max(10, floor(damage / 2)))')
      const dcOf = (f: string) => { try { const v = comp.evalF(f.replace(/\bdamage\b/g, `(${counted})`)); return Number.isFinite(v) ? Math.floor(v) : null } catch { return null } }
      const dc = (typeof opts.concentrationDC === 'string' && opts.concentrationDC.trim() ? dcOf(opts.concentrationDC) : null) ?? dcOf(def) ?? 10
      const rolled = prompt === 'roll' ? rollConcentration(comp, roller.mode, dc) : undefined
      if (rolled) { roller.push(rolled); saveRolled() }
      setCheck({ dc, damage: counted, rolled })
    }
  }
  const [curses, setCurses] = useState<ReturnType<typeof curseSaves>>([]), curse = curses[0], next = () => setCurses((l) => l.slice(1))
  const dialogs = <>
      {curse && !(check && concentrating) && !pending && <CurseSave key={curse.id} on={curse} {...{ reg, char, comp, update, roller }} onRolled={(keys) => history.onRoll(keys, `your ${curse.it.name} save`)}
        onFail={() => { update((c) => giveIn(c, curse)); next() }} onClose={next} />}
      {check && concentrating && <ConcentrationCheck check={check} char={char} comp={comp} update={update} roller={roller} onRolled={saveRolled}
        onEnd={() => { history.end(['concentrating'], 'a failed save'); setCheck(null) }} onClose={() => setCheck(null)} />}
      {pending && inBody(
        <div className="trig-back" onClick={(e) => e.stopPropagation()}>
          <div className="trig-card" role="dialog" aria-label="Feature prompt">
            <h3>Dropping to 0 Hit Points</h3>
            <p>You'd take {pending.d} damage and drop to 0 HP. You can use:</p>
            {pending.options.map((o) => (
              <div key={o.name} className="trig-opt">
                <button className="primary" onClick={() => finish(pending.d, pending.r, pending.why, o)}>Use {o.name}: drop to {o.setHp} HP instead</button>
                <label className="muted small"><input type="checkbox" checked={(char.promptsOff ?? []).includes(o.name)}
                  onChange={(e) => update((c) => ({ ...c, promptsOff: e.target.checked ? [...(c.promptsOff ?? []), o.name] : (c.promptsOff ?? []).filter((x) => x !== o.name) }))} /> Don't ask again for {o.name}</label>
              </div>
            ))}
            <button onClick={() => finish(pending.d, pending.r, pending.why)}>Take the damage (0 HP)</button>
          </div>
        </div>)}
  </>
  return { damage, dialogs }
}
