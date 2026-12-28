import { useState } from 'react'
import type { Roller } from '../App'
import type { CastWhat } from '../engine/casts'
import { atOnce, restoring } from '../engine/restore'
import type { Computed } from '../engine/compute'
import { rollStrict } from '../engine/dice'
import { effectDef, withPick } from '../engine/effects'
import type { Character, EffectDef, Registry } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { dismissCast, toAnswer, useReceived } from '../online/casts'
import { acceptCast, castOn, declineCast, endCast, undoCastOn } from '../online/party'
import { RichDoc } from './RichText'
import { roundsText } from './SheetTab'
import { PickSkill, PickTargets } from './UseOn'
import { useTask } from './useTask'
import { inBody } from './InBody'

const DICE = [4, 6, 8, 10, 12]
/** What a cast does, in a few words. */
export function castText(w: CastWhat, reg: Registry) {
  const def = w.effect ? effectDef(reg, w.effect) : undefined, on = w.effect ? def?.name ?? w.effect : w.condition ? reg.glossary[`condition:${w.condition}`]?.name ?? w.condition : ''
  return [w.heal && `${w.heal} healing`, w.temp && `${w.temp} temporary hit points`, on && on !== w.name && on, w.die && `a d${w.die}`, w.rounds && !def?.untilCasterTurn && `for ${roundsText(w.rounds, 2)}`].filter(Boolean).join(', ')
}

/** Who's casting: a character with its sheet, or the DM. */
export interface Caster { char: Character; comp: Computed }

/** What a character has on others and what they gave it. Using something on others starts from the action or feature itself
 * (UseOn); the DM gives things from here. */
export function PartyCasts({ campaign: c, reg, caster, roller }: { campaign: Campaign; reg: Registry; caster?: Caster; roller: Roller }) {
  const [open, setOpen] = useState(false), t = useTask(), got = useReceived(), dm = !caster && c.is_dm
  const mine = c.members.filter((m) => m.mine), nameOf = (id: string) => c.members.find((m) => m.character === id)?.name ?? 'someone'
  // what acts at once isn't on them after
  const over = (x: { what: CastWhat }) => { const s = restoring(reg, x.what.effect); return !!s && atOnce(s.def) }
  const casts = (c.casts ?? []).filter((x) => x.mine && !over(x) && (caster ? !!x.from && mine.some((m) => m.character === x.from) : !x.from))
  const groups = [...new Set(casts.map((x) => x.group))].map((g) => casts.filter((x) => x.group === g))
  const ask = caster ? toAnswer(c.casts).filter((x) => x.char.id === caster.char.id) : []
  // an effect's row goes once it's off, and one the player put on themselves is in their own list already
  const still = (id: string) => caster?.char.effectFrom?.some((f) => f.uid === id) && !casts.some((x) => x.id === id)
  const news = caster ? got.filter((g) => !g.seen && g.char === caster.char.id && (g.cast.what.heal || g.cast.what.temp || over(g.cast) || still(g.cast.id))) : []
  if (!dm && !ask.length && !news.length && !groups.length && !t.error) return null
  return (
    <div className="party-casts">
      {ask.map((x) => (
        <div key={x.id} className="cast-row cast-ask" role="alert"><span><b>{x.by}</b> uses <b>{x.what.name}</b> on you{castText(x.what, reg) && `: ${castText(x.what, reg)}`}. Apply it?</span>
          <button className="on" disabled={t.busy} onClick={() => void t.run(() => acceptCast(x.id))}>Apply</button><button disabled={t.busy} onClick={() => void t.run(() => declineCast(x.id))}>Turn down</button></div>
      ))}
      {news.map((g) => (
        <div key={g.cast.id} className="cast-row"><span><b>{g.cast.by}</b> {g.cast.by === 'The DM' ? 'gave you' : 'used'} <b>{g.cast.what.name}</b>{g.cast.by !== 'The DM' && ' on you'}{castText(g.cast.what, reg) && `: ${castText(g.cast.what, reg)}`}</span>
          <button onClick={() => void t.run(() => undoCastOn(g.cast.id))}>Undo</button><button aria-label="Dismiss" onClick={() => dismissCast(g.cast.id)}>×</button></div>
      ))}
      {groups.map((g) => (
        <div key={g[0].group} className="cast-row"><span>{caster ? 'You have ' : 'On now: '}<b>{g[0].what.name}</b> on</span>
          {g.map((x) => <button key={x.id} className="role-chip" disabled={t.busy} title={`${x.status === 'waiting' ? "It hasn't reached them yet: they get it when they next open the app.\n" : ''}Click to end it on ${nameOf(x.to)}`} onClick={() => void t.run(() => endCast(x.group, x.to))}>{nameOf(x.to)}{x.status === 'waiting' && <small> waiting</small>} ×</button>)}
          {g[0].concentration && <span className="muted small">while you concentrate</span>}
          {g.length > 1 && <button className="linkish small" disabled={t.busy} onClick={() => void t.run(() => endCast(g[0].group))}>End it for everyone</button>}</div>
      ))}
      {dm && c.members.length > 0 && <button className="cast-open" onClick={() => setOpen(true)}>Give effects or healing</button>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      {open && <GiveDialog {...{ campaign: c, reg, roller }} onClose={() => setOpen(false)} />}
    </div>
  )
}

/** Effects nobody would give someone: what the sheet works out by itself, and what only makes sense with something of your own. */
const NOT_GIVEN = ['concentrating']

/** The DM gives an effect, a condition, healing or temporary hit points to one character, some, or everyone. */
function GiveDialog({ campaign: c, reg, roller, onClose }: { campaign: Campaign; reg: Registry; roller: Roller; onClose: () => void }) {
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
  const effects = (reg.rules.effects ?? []).filter((e) => !e.auto && !e.readies && !NOT_GIVEN.includes(e.id)).sort(byName)
  const conds = Object.values(reg.glossary).filter((g) => g.category === 'condition' && !g.switchedOff && g.id !== 'condition:exhaustion').sort(byName)
  const [kind, setKind] = useState<'effect' | 'cond' | 'heal' | 'temp'>('effect'), [eff, setEff] = useState(''), [skill, setSkill] = useState('')
  const [name, setName] = useState(''), [amount, setAmount] = useState(''), [die, setDie] = useState(6), [cond, setCond] = useState('')
  const [rounds, setRounds] = useState<number | null>(null), [to, setTo] = useState<string[]>([])
  const [id] = useState(() => crypto.randomUUID()), t = useTask(), points = kind === 'heal' || kind === 'temp'
  const def = kind === 'effect' ? effects.find((e) => e.id === eff) : undefined
  const pick = (k: string) => { setEff(k); setRounds(effects.find((e) => e.id === k)?.duration ?? null) }
  const standard = { effect: def?.cast?.name ?? def?.name, heal: 'Healing', temp: 'Temporary hit points', cond: conds.find((g) => g.id === cond)?.name }[kind] ?? ''
  const ready = to.length > 0 && (points ? amount.trim() !== '' : kind === 'cond' ? !!cond : !!def && (!def.pick || !!skill))
  const send = () => t.run(async () => {
    let n = 0
    if (points) {
      if (/^\d+$/.test(amount.trim())) n = +amount
      else {
        let r
        try { r = rollStrict(amount, name.trim() || standard) } catch { throw new Error("That amount isn't a number or dice, such as 2d8+3.") }
        roller.push(r); n = Math.max(0, Math.floor(r.total)); setAmount(String(n)) // trying again doesn't roll again
      }
      if (!n) throw new Error('That comes to nothing.')
    }
    const what: CastWhat = { name: name.trim() || standard, ...(def ? { effect: withPick(def.id, def.pick && skill) } : kind === 'cond' ? { condition: cond.replace(/^condition:/, '') } : { [kind]: n }), ...(def && rounds ? { rounds } : {}), ...(def?.cast?.die ? { die } : {}) }
    await castOn(c.id, null, to, what, false, id)
  }).then((ok) => { if (ok) onClose() })
  const list = (l: EffectDef[]) => l.map((e) => <option key={e.id} value={e.id}>{e.cast && e.cast.name !== e.name ? `${e.name} (${e.cast.name})` : e.name}</option>)
  return inBody(
    <div className="trig-back" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className="trig-card cast-card" role="dialog" aria-label="Give to the party" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void send() }}>
        <h3>Give to the party</h3>
        <div className="cast-kinds">{([['effect', 'An effect'], ['cond', 'A condition'], ['heal', 'Healing'], ['temp', 'Temporary HP']] as const).map(([k, n]) => <button type="button" key={k} className={`role-chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{n}</button>)}</div>
        <div className="cast-line"><span>To</span><PickTargets members={c.members} to={to} setTo={setTo} everyone /></div>
        {kind === 'effect' && <label className="cast-line"><span>Effect</span><select value={eff} onChange={(e) => pick(e.target.value)}><option value="">Choose one…</option>
          <optgroup label="Given by others">{list(effects.filter((e) => e.cast))}</optgroup><optgroup label="Everything else">{list(effects.filter((e) => !e.cast))}</optgroup></select></label>}
        {def?.pick && <label className="cast-line"><span>Skill or tool</span><PickSkill reg={reg} value={skill} onChange={setSkill} label="Skill or tool" /></label>}
        {def?.description && <div className="muted small"><b>Effect</b><RichDoc text={def.description.replaceAll('{pickName}', 'the chosen skill or tool')} /></div>}
        {points && <label className="cast-line"><span>Amount</span><input value={amount} placeholder="7 or 2d8+3" onChange={(e) => setAmount(e.target.value)} /></label>}
        {kind === 'cond' && <label className="cast-line"><span>Condition</span><select value={cond} onChange={(e) => setCond(e.target.value)}><option value="">Choose one…</option>{conds.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
        {def?.cast?.die && <label className="cast-line"><span>Die</span><select value={die} onChange={(e) => setDie(+e.target.value)}>{DICE.map((d) => <option key={d} value={d}>d{d}</option>)}</select></label>}
        {def && !def.untilTurn && <label className="cast-line"><span>Lasts</span><input type="number" min={1} value={rounds ?? ''} placeholder="no limit" onChange={(e) => setRounds(e.target.value === '' ? null : Math.max(1, Math.floor(+e.target.value)))} /><span className="muted small">rounds{rounds && rounds >= 10 ? ` (${roundsText(rounds, 3)})` : ''}</span></label>}
        <label className="cast-line"><span>Called</span><input maxLength={80} value={name} placeholder={standard || 'The spell, trap or feature'} onChange={(e) => setName(e.target.value)} /></label>
        {t.error && <p className="err small" role="alert">{t.error}</p>}
        <div className="row"><button className="on" disabled={!ready || t.busy}>{t.busy ? 'Giving…' : 'Give'}</button><button type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </div>)
}
