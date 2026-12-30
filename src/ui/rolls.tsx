import { useSyncExternalStore } from 'react'
import type { Computed } from '../engine/compute'
import { d20, type RollMode } from '../engine/dice'
import { inEachWindow } from '../popout'

/** Roll keys for each kind of D20 Test (matched against Effect.advantage / disadvantage / rollBonus / autoFail). */
export const K = {
  check: (ab: string) => ['d20', 'check', `check.${ab}`],
  save: (ab: string) => ['d20', 'save', `save.${ab}`],
  skill: (id: string, ab: string) => ['d20', 'check', `check.${ab}`, 'skills', `skill.${id}`],
  tool: (id: string, ab?: string) => ['d20', 'check', ...(ab ? [`check.${ab}`] : []), `tool.${id}`],
  initiative: ['d20', 'check', 'check.dex', 'initiative'],
  attack: (ranged?: boolean, ab?: string) => ['d20', 'attack', ranged ? 'attack.ranged' : 'attack.melee', ...(ab ? [`attack.${ab}`] : [])],
  /** an attack in the list, with its own keys (the weapon, its kind and properties) */
  attackOf: (a: { ranged?: boolean; ability?: string; keys?: string[] }) => ['d20', 'attack', a.ranged ? 'attack.ranged' : 'attack.melee', ...(a.ability ? [`attack.${a.ability}`] : []), ...(a.keys ?? [])],
  deathSave: ['d20', 'save', 'deathSave'],
  concentration: ['d20', 'save', 'save.con', 'concentration'],
}

// the modifier keys held for the click being handled (read by roller.mode)
let held: RollMode | null = null
function watchClicks(win: Window) {
  win.addEventListener('click', (e) => { held = e.shiftKey ? 'advantage' : e.ctrlKey || e.metaKey || e.altKey ? 'disadvantage' : null; setTimeout(() => { held = null }, 0) }, { capture: true })
  // keep Shift-click from selecting text on buttons
  win.addEventListener('mousedown', (e) => { if (e.shiftKey && (e.target as Element).closest?.('button, [role=button]')) e.preventDefault() }, { capture: true })
}
export const heldMode = () => held
// the key being held right now (Shift = advantage, Ctrl/⌘/Alt = disadvantage), for the top bar's toggle
let holding: RollMode | null = null
const holdSubs = new Set<() => void>()
export const useHolding = () => useSyncExternalStore((f) => { holdSubs.add(f); return () => holdSubs.delete(f) }, () => holding)
const setHolding = (m: RollMode | null) => { if (m !== holding) { holding = m; holdSubs.forEach((f) => f()) } }
// while Shift / Ctrl is held, D20 roll buttons ([data-d20]) show that the click will roll with Advantage / Disadvantage
function watchHeld(win: Window) {
  const mark = (e: KeyboardEvent | MouseEvent) => {
    const b = win.document.body.classList
    b.toggle('hold-adv', e.shiftKey)
    b.toggle('hold-dis', !e.shiftKey && (e.ctrlKey || e.metaKey || e.altKey))
    // typing capitals in a text box isn't asking for Advantage
    const typing = e.type === 'keydown' && (e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]')
    setHolding(typing ? null : e.shiftKey ? 'advantage' : e.ctrlKey || e.metaKey || e.altKey ? 'disadvantage' : null)
  }
  win.addEventListener('keydown', mark)
  win.addEventListener('keyup', mark)
  win.addEventListener('mousemove', mark, { passive: true })
  win.addEventListener('blur', () => { win.document.body.classList.remove('hold-adv', 'hold-dis'); setHolding(null) })
}
if (typeof window !== 'undefined') inEachWindow((w) => { watchClicks(w); watchHeld(w) })

export const short = (s: string) => s.replace(/^(Effect|Condition): /, '')

/**
 * Everything that applies to one D20 Test: Advantage/Disadvantage from effects (plus any extra sources, and the
 * roll-mode toggle), bonus dice, automatic failure. Advantage and Disadvantage cancel, as in the rules.
 */
/** How Advantage and Disadvantage sources combine: any of each cancels (the rule), or by count when stacking is on. */
export function resolveAdv(adv: number, dis: number, stacking: boolean): RollMode {
  if (stacking) return adv > dis ? 'advantage' : dis > adv ? 'disadvantage' : 'normal'
  return adv && dis ? 'normal' : adv ? 'advantage' : dis ? 'disadvantage' : 'normal'
}

export function d20Test(comp: Computed, globalMode: RollMode, mod: number, keys: string[], extraAdv: string[] = [], extraDis: string[] = []) {
  const m = comp.rollMods(keys)
  const adv = [...m.adv.map(short), ...extraAdv], dis = [...m.dis.map(short), ...extraDis]
  // the roll mode toggle and Shift/Ctrl-click give Advantage/Disadvantage without naming a source in the label
  if (globalMode === 'advantage') adv.push('')
  if (globalMode === 'disadvantage') dis.push('')
  const mode = resolveAdv(adv.length, dis.length, comp.advStacking)
  const expr = (m.is ? `${m.is.n}${mod < 0 ? '-' : '+'}${Math.abs(mod)}` : d20(mod, mode, { min: m.min?.n, reroll: m.reroll?.n })) + m.bonus.map((b) => (/^[-+]/.test(b.expr) ? b.expr : `+${b.expr}`)).join('')
  const notes: string[] = []
  if (m.is) notes.push(`the d20 counts as a ${m.is.n}: ${short(m.is.source)}`)
  else {
    if (m.min) notes.push(`the d20 counts as at least ${m.min.n}: ${short(m.min.source)}`)
    if (m.reroll) notes.push(`${m.reroll.n === 1 ? 'a 1' : `${m.reroll.n} or lower`} is rolled again: ${short(m.reroll.source)}`)
  }
  if (m.autoFail.length) notes.push(`automatic failure: ${m.autoFail.map(short).join(', ')}`)
  const named = (l: string[]) => l.filter(Boolean).join(', ')
  const both = `Advantage${named(adv) ? ` (${named(adv)})` : ''} and Disadvantage${named(dis) ? ` (${named(dis)})` : ''}`
  if (adv.length && dis.length) notes.push(mode === 'normal' ? `${both} cancel` : `${both}: ${mode === 'advantage' ? 'Advantage' : 'Disadvantage'} wins ${Math.max(adv.length, dis.length)}–${Math.min(adv.length, dis.length)}`)
  else if (adv.length) notes.push(named(adv) ? `Advantage: ${named(adv)}` : 'Advantage')
  else if (dis.length) notes.push(named(dis) ? `Disadvantage: ${named(dis)}` : 'Disadvantage')
  // the bonus dice are in the roll itself; the label just says where they came from
  const bonusFrom = [...new Set(m.bonus.map((b) => short(b.source)))].filter((n) => !adv.includes(n) && !dis.includes(n))
  if (bonusFrom.length) notes.push(bonusFrom.join(', '))
  return { expr, mode, suffix: notes.length ? ` (${notes.join('; ')})` : '', autoFail: m.autoFail.length > 0 }
}

/**
 * Small tags showing what effects do to a roll: ADV / DIS (or both, cancelling), bonus dice, FAIL.
 * `corner`: on a roll button's corner, where only one tag fits, so several modifiers become one MOD tag whose tip lists them.
 */
export function RollTags({ comp, keys, extraAdv = [], extraDis = [], except, noBonus, corner }: { comp: Computed; keys: string[]; extraAdv?: string[]; extraDis?: string[]; except?: string[]; noBonus?: boolean; corner?: boolean }) {
  const all = comp.rollMods(keys)
  // `except`: leave out what already applies to every roll of that kind (shown once in a summary instead)
  const g = except ? comp.rollMods(except) : undefined
  const m = !g ? all : {
    adv: all.adv.filter((s) => !g.adv.includes(s)), dis: all.dis.filter((s) => !g.dis.includes(s)),
    autoFail: all.autoFail.filter((s) => !g.autoFail.includes(s)),
    bonus: all.bonus.filter((b) => !g.bonus.some((x) => x.source === b.source && x.expr === b.expr)),
  }
  const adv = [...m.adv.map(short), ...extraAdv], dis = [...m.dis.map(short), ...extraDis]
  if (m.is) return <span className="roll-tags" onClick={(e) => e.stopPropagation()}><span className="adv-tag dis" title={`The d20 counts as a ${m.is.n}\nFrom ${short(m.is.source)}`}>{m.is.n}</span></span>
  if (!adv.length && !dis.length && !m.bonus.length && !m.autoFail.length) return null
  const bonus = noBonus ? [] : m.bonus
  if (corner && Number(m.autoFail.length > 0) + Number(adv.length + dis.length > 0) + bonus.length > 1) {
    const mode = resolveAdv(adv.length, dis.length, comp.advStacking)
    // a tab after the tag's name: the tip draws it as a tag (floatTips.ts)
    const lines = [
      m.autoFail.length > 0 && `FAIL\t${m.autoFail.map(short).join(', ')}`,
      adv.length > 0 && `ADV\t${adv.join(', ')}`,
      dis.length > 0 && `DIS\t${dis.join(', ')}`,
      adv.length > 0 && dis.length > 0 && (mode === 'normal' ? 'Advantage and Disadvantage cancel' : `${mode === 'advantage' ? 'Advantage' : 'Disadvantage'} wins (sources stack)`),
      ...bonus.map((b) => `${/^[-+]/.test(b.expr) ? b.expr : `+${b.expr}`}\t${short(b.source)}`),
    ].filter(Boolean)
    const cls = m.autoFail.length ? 'fail' : mode === 'advantage' ? '' : mode === 'disadvantage' ? 'dis' : bonus.length ? 'bonus' : 'both'
    return <span className="roll-tags" onClick={(e) => e.stopPropagation()}><span className={`adv-tag mod ${cls}`} title={`Modifiers\n${lines.join('\n')}`}>MOD</span></span>
  }
  return (
    <span className="roll-tags" onClick={(e) => e.stopPropagation()}>
      {m.autoFail.length > 0 && <span className="adv-tag fail" title={`Automatic failure\nFrom ${m.autoFail.map(short).join(', ')}`}>FAIL</span>}
      {adv.length > 0 && dis.length > 0 && resolveAdv(adv.length, dis.length, comp.advStacking) === 'normal'
        ? <span className="adv-tag both" title={`Advantage and Disadvantage cancel\nAdvantage from ${adv.join(', ')}\nDisadvantage from ${dis.join(', ')}`}>A/D</span>
        : adv.length > 0 && dis.length > 0
        ? <span className={`adv-tag ${resolveAdv(adv.length, dis.length, comp.advStacking) === 'disadvantage' ? 'dis' : ''}`} title={`${resolveAdv(adv.length, dis.length, comp.advStacking) === 'advantage' ? 'Advantage' : 'Disadvantage'} (sources stack, ${adv.length}–${dis.length})\nAdvantage from ${adv.join(', ')}\nDisadvantage from ${dis.join(', ')}`}>{resolveAdv(adv.length, dis.length, comp.advStacking) === 'advantage' ? 'ADV' : 'DIS'}</span>
        : <>
          {adv.length > 0 && <span className="adv-tag" title={`Advantage\nFrom ${adv.join(', ')}`}>ADV</span>}
          {dis.length > 0 && <span className="adv-tag dis" title={`Disadvantage\nFrom ${dis.join(', ')}`}>DIS</span>}
        </>}
      {!noBonus && m.bonus.length > 0 && (() => {
        const sg = (e: string) => (/^[-+]/.test(e) ? e : `+${e}`)
        const all = m.bonus.map((b) => sg(b.expr)).join('')
        // one tag: the dice themselves when short, otherwise how many bonuses there are; the tip lists each
        const text = m.bonus.length === 1 || all.length <= 7 ? all : `+${m.bonus.length} bonuses`
        return <span className="adv-tag bonus" title={`Added to the roll\n${m.bonus.map((b) => `${sg(b.expr)} from ${short(b.source)}`).join('\n')}`}>{text}</span>
      })()}
    </span>
  )
}

/** One line for what applies to every roll of a kind, e.g. "All checks: DIS (Poisoned) −4 (Exhaustion)". */
export function RollSummary({ comp, keys, label }: { comp: Computed; keys: string[]; label: string }) {
  const m = comp.rollMods(keys)
  if (!m.adv.length && !m.dis.length && !m.bonus.length && !m.autoFail.length) return null
  return <div className="roll-summary"><span className="muted">{label}</span><RollTags comp={comp} keys={keys} /></div>
}

/** Effect bonuses on a roll as one short text ('+1d4', '+1d4+1d6'), with each source for a tooltip. */
export function bonusText(comp: Computed, keys: string[]) {
  const m = comp.rollMods(keys)
  if (!m.bonus.length) return null
  const sg = (e: string) => (/^[-+]/.test(e) ? e : `+${e}`)
  const all = m.bonus.map((b) => sg(b.expr)).join('')
  return { text: m.bonus.length === 1 || all.length <= 7 ? all : `+${m.bonus.length}`, tip: m.bonus.map((b) => `${sg(b.expr)} from ${short(b.source)}`).join('\n') }
}
