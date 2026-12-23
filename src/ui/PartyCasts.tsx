import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Roller } from '../App'
import { castable, type CastWhat } from '../engine/casts'
import type { Computed } from '../engine/compute'
import { rollStrict } from '../engine/dice'
import type { Character, Registry } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { dismissCast, toAnswer, useReceived } from '../online/casts'
import { may } from '../online/stash'
import { acceptCast, castOn, declineCast, endCast, undoCastOn } from '../online/party'
import { blockedEffects } from './changeLog'
import { roundsText } from './SheetTab'
import { useTask } from './useTask'

const DICE = [4, 6, 8, 10, 12]
/** What a cast does, in a few words. */
export function castText(w: CastWhat, reg: Registry) {
  const on = w.effect ? reg.rules.effects?.find((e) => e.id === w.effect)?.name ?? w.effect : w.condition ? reg.glossary[`condition:${w.condition}`]?.name ?? w.condition : ''
  return [w.heal && `${w.heal} healing`, w.temp && `${w.temp} temporary hit points`, on && on !== w.name && on, w.die && `a d${w.die}`, w.rounds && `for ${roundsText(w.rounds, 2)}`].filter(Boolean).join(', ')
}

/** Who's casting: a character with its sheet, or the DM. */
export interface Caster { char: Character; comp: Computed }

/** Cast something on people, what you have on them, and what they cast on you. */
export function PartyCasts({ campaign: c, reg, caster, roller }: { campaign: Campaign; reg: Registry; caster?: Caster; roller: Roller }) {
  const [open, setOpen] = useState(false), t = useTask(), got = useReceived()
  const mine = c.members.filter((m) => m.mine), nameOf = (id: string) => c.members.find((m) => m.character === id)?.name ?? 'someone'
  const casts = (c.casts ?? []).filter((x) => x.mine && (caster ? !!x.from && mine.some((m) => m.character === x.from) : !x.from))
  const groups = [...new Set(casts.map((x) => x.group))].map((g) => casts.filter((x) => x.group === g))
  const ask = caster ? toAnswer(c.casts).filter((x) => x.char.id === caster.char.id) : []
  // an effect's row goes once it's off, and one the player put on themselves is in their own list already
  const still = (id: string) => caster?.char.effectFrom?.some((f) => f.uid === id) && !casts.some((x) => x.id === id)
  const news = caster ? got.filter((g) => !g.seen && g.char === caster.char.id && (g.cast.what.heal || g.cast.what.temp || still(g.cast.id))) : []
  return (
    <div className="party-casts">
      {ask.map((x) => (
        <div key={x.id} className="cast-row cast-ask" role="alert"><span><b>{x.by}</b> casts <b>{x.what.name}</b> on you{castText(x.what, reg) && `: ${castText(x.what, reg)}`}. Apply it?</span>
          <button className="on" disabled={t.busy} onClick={() => void t.run(() => acceptCast(x.id))}>Apply</button><button disabled={t.busy} onClick={() => void t.run(() => declineCast(x.id))}>Turn down</button></div>
      ))}
      {news.map((g) => (
        <div key={g.cast.id} className="cast-row"><span><b>{g.cast.by}</b> cast <b>{g.cast.what.name}</b> on you{castText(g.cast.what, reg) && `: ${castText(g.cast.what, reg)}`}</span>
          <button onClick={() => void t.run(() => undoCastOn(g.cast.id))}>Undo</button><button aria-label="Dismiss" onClick={() => dismissCast(g.cast.id)}>×</button></div>
      ))}
      {groups.map((g) => (
        <div key={g[0].group} className="cast-row"><span>{caster ? 'You have ' : 'On now: '}<b>{g[0].what.name}</b> on</span>
          {g.map((x) => <button key={x.id} className="role-chip" disabled={t.busy} title={`${x.status === 'waiting' ? "It hasn't reached them yet: they get it when they next open the app.\n" : ''}Click to end it on ${nameOf(x.to)}`} onClick={() => void t.run(() => endCast(x.group, x.to))}>{nameOf(x.to)}{x.status === 'waiting' && <small> waiting</small>} ×</button>)}
          {g[0].concentration && <span className="muted small">while you concentrate</span>}
          {g.length > 1 && <button className="linkish small" disabled={t.busy} onClick={() => void t.run(() => endCast(g[0].group))}>End it for everyone</button>}</div>
      ))}
      {c.members.length > 0 && may(c, 'casts') && <button className="cast-open" onClick={() => setOpen(true)}>Cast on {caster ? 'an ally' : 'the party'}…</button>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      {open && <CastDialog {...{ campaign: c, reg, caster, roller }} onClose={() => setOpen(false)} />}
    </div>
  )
}

function CastDialog({ campaign: c, reg, caster, roller, onClose }: { campaign: Campaign; reg: Registry; caster?: Caster; roller: Roller; onClose: () => void }) {
  const buffs = castable(reg), conds = Object.values(reg.glossary).filter((g) => g.category === 'condition' && !g.switchedOff && g.id !== 'condition:exhaustion').sort((a, b) => a.name.localeCompare(b.name))
  const [kind, setKind] = useState(buffs[0]?.id ?? 'heal'), def = buffs.find((e) => e.id === kind)
  const [name, setName] = useState(''), [amount, setAmount] = useState(''), [die, setDie] = useState(6), [cond, setCond] = useState('')
  const [rounds, setRounds] = useState<number | null>(def?.duration ?? null), [conc, setConc] = useState(!!def?.cast?.concentration), [to, setTo] = useState<string[]>([])
  const [id] = useState(() => crypto.randomUUID()), t = useTask(), points = kind === 'heal' || kind === 'temp', me = caster && c.members.find((m) => m.mine && m.character === reg.party?.character)
  const pick = (k: string) => { const d = buffs.find((e) => e.id === k); setKind(k); setRounds(d?.duration ?? null); setConc(!!d?.cast?.concentration) }
  const standard = def?.cast?.name ?? { heal: 'Healing', temp: 'Temporary hit points', cond: conds.find((g) => g.id === cond)?.name }[kind] ?? ''
  const uses = !!caster && !points && conc, blocked = uses ? blockedEffects(caster.comp, reg).get('concentrating') : undefined, now = uses ? caster.char.concentratingOn?.name : undefined
  const ready = to.length > 0 && !blocked && (points ? amount.trim() !== '' : kind !== 'cond' || !!cond)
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
    const what: CastWhat = { name: name.trim() || standard, ...(def ? { effect: def.id } : kind === 'cond' ? { condition: cond.replace(/^condition:/, '') } : { [kind]: n }), ...(def && rounds ? { rounds } : {}), ...(def?.cast?.die ? { die } : {}) }
    await castOn(c.id, caster?.char.id ?? null, to, what, uses, id)
  }).then((ok) => { if (ok) onClose() })
  return createPortal(
    <div className="trig-back" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className="trig-card cast-card" role="dialog" aria-label="Cast" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void send() }}>
        <h3>Cast on {caster ? 'an ally' : 'the party'}</h3>
        <div className="cast-kinds">{[...buffs.map((e) => [e.id, e.cast!.name]), ['heal', 'Healing'], ['temp', 'Temporary HP'], ['cond', 'A condition']].map(([id, n]) => <button type="button" key={id} className={`role-chip ${kind === id ? 'on' : ''}`} aria-pressed={kind === id} onClick={() => pick(id)}>{n}</button>)}</div>
        {def?.description && <p className="muted small">{def.description}</p>}
        {points && <label className="cast-line"><span>Amount</span><input autoFocus value={amount} placeholder="7 or 2d8+3" onChange={(e) => setAmount(e.target.value)} /></label>}
        {kind === 'cond' && <label className="cast-line"><span>Condition</span><select value={cond} onChange={(e) => setCond(e.target.value)}><option value="">Choose one…</option>{conds.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
        {!def && <label className="cast-line"><span>From</span><input maxLength={80} value={name} placeholder={points ? 'The spell or feature, such as Cure Wounds' : 'The spell or feature'} onChange={(e) => setName(e.target.value)} /></label>}
        {def?.cast?.die && <label className="cast-line"><span>Your die</span><select value={die} onChange={(e) => setDie(+e.target.value)}>{DICE.map((d) => <option key={d} value={d}>d{d}</option>)}</select></label>}
        {def && <label className="cast-line"><span>Lasts</span><input type="number" min={1} value={rounds ?? ''} placeholder="no limit" onChange={(e) => setRounds(e.target.value === '' ? null : Math.max(1, Math.floor(+e.target.value)))} /><span className="muted small">rounds{rounds && rounds >= 10 ? ` (${roundsText(rounds, 3)})` : ''}</span></label>}
        {caster && !points && <label className="cast-line"><span>Concentration</span><input type="checkbox" checked={conc} onChange={(e) => setConc(e.target.checked)} /><span className="muted small">it ends for everyone when yours does</span></label>}
        {blocked && <p className="err small">You can't concentrate now: {blocked}.</p>}
        {now && !blocked && <p className="small">This ends your concentration on {now}.</p>}
        <div className="cast-line"><span>On</span><span className="cast-kinds">{c.members.map((m) => { const on = to.includes(m.character); return <button type="button" key={m.character} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setTo(on ? to.filter((x) => x !== m.character) : [...to, m.character])}>{m.name}{m.character === me?.character && ' (you)'}</button> })}</span></div>
        {def?.cast?.targets && to.length > def.cast.targets && <p className="small">{def.cast.name} usually reaches {def.cast.targets === 1 ? 'one creature' : `up to ${def.cast.targets} creatures`}.</p>}
        <p className="muted small">{kind === 'cond' || def?.cast?.harmful ? 'They have to accept it before it goes on their sheet.' : 'It goes straight on their sheet, or when they next open the app. They can undo it.'}</p>
        {t.error && <p className="err small" role="alert">{t.error}</p>}
        <div className="row"><button className="on" disabled={!ready || t.busy}>{t.busy ? 'Casting…' : 'Cast'}</button><button type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </div>, document.body)
}
