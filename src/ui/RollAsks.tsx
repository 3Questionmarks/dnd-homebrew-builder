import { useState } from 'react'
import type { Roller } from '../App'
import { DAMAGE_TYPES } from '../engine/compute'
import { rollStrict } from '../engine/dice'
import { pickChoices } from '../engine/effects'
import { campaignRegistry, type Campaign, type RollAsk } from '../online/campaigns'
import { answerRoll, askRoll, clearRoll } from '../online/party'
import { NumBox } from './Fight'
import { Icon } from './Icon'
import { askName, DamageText } from './RollAsked'
import { PickTargets } from './UseOn'
import { useTask } from './useTask'
import { inBody } from './InBody'

/** The DM's side of asking for rolls: the button, and how each one is going. */
export function RollAsks({ campaign: c, roller }: { campaign: Campaign; roller: Roller }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="roll-asks">
      <button className="cast-open" onClick={() => setOpen(true)}><Icon name="dice" /> Ask for a roll</button>
      {c.checks!.length > 0 && <div className="roll-ask-cards">{c.checks!.toReversed().map((k) => <Going key={k.id} campaign={c} ask={k} />)}</div>}
      {open && <AskDialog campaign={c} roller={roller} onClose={() => setOpen(false)} />}
    </div>
  )
}

function Going({ campaign: c, ask: k }: { campaign: Campaign; ask: RollAsk }) {
  const t = useTask(), rolled = k.answers.filter((a) => a.state === 'rolled'), passed = rolled.filter((a) => a.passed).length
  return (
    <section className="card roll-ask" aria-label={askName(k)}>
      <div className="roll-ask-head"><strong>{askName(k)}</strong>{k.dc && <span>DC {k.dc}{!k.show_dc && <small className="muted"> hidden</small>}</span>}
        {k.mode !== 'normal' && <span className={`adv-tag ${k.mode === 'disadvantage' ? 'dis' : ''}`}>{k.mode === 'advantage' ? 'ADV' : 'DIS'}</span>}
        <span className="spacer" />{k.dc && rolled.length > 0 && <b>{passed} of {k.answers.length} passed</b>}
        <button aria-label={`Clear ${askName(k)}`} title="Clear" disabled={t.busy} onClick={() => void t.run(() => clearRoll(k.id))}>✕</button></div>
      {(k.note || k.damage || k.conditions) && <div className="small muted roll-ask-sub">{k.note && <span>{k.note}</span>}{k.damage && <span><DamageText damage={k.damage} />{k.half ? ', half on a success' : ', none on a success'}</span>}{k.conditions && <span>{k.conditions.map((x) => x.name).join(', ')} on a failure</span>}</div>}
      <table className="fight-table"><tbody>{k.answers.map((a) => {
        const name = c.members.find((m) => m.character === a.character)?.name ?? 'Someone', which = k.what.length > 1 && k.what.find((w) => w.key === a.what)?.name
        return (
          <tr key={a.character}>
            <td>{name}</td>
            <td>{a.state === 'rolled' ? <><b className={a.passed === undefined ? '' : a.passed ? 'roll-pass' : 'roll-fail'}>{a.total}</b>{which && <small className="muted"> {which}</small>}{(a.natural === 20 || a.natural === 1) && <small className="muted"> natural {a.natural}</small>}</>
              : <><NumBox label={`${name}'s total`} placeholder="Total" value={null} set={(total) => { if (total !== null) void t.run(() => answerRoll(k.id, a.character, { state: 'rolled', what: k.what[0].key, total })) }} />{a.state === 'skipped' && <small className="muted"> not rolling</small>}</>}</td>
            <td className="small">{a.passed !== undefined && (a.passed ? 'Passed' : 'Failed')}</td>
            <td className="small">{a.took !== null ? [a.due && `${a.took} damage`, a.got].filter(Boolean).join(', ') || 'Nothing taken' : (a.due || a.conditions) && <span className="muted">Not applied yet</span>}</td>
          </tr>
        )
      })}</tbody></table>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </section>
  )
}

function AskDialog({ campaign: c, roller, onClose }: { campaign: Campaign; roller: Roller; onClose: () => void }) {
  const reg = campaignRegistry(c), abilities = reg.rules.abilities, all = pickChoices(reg)
  const skills = all.filter((x) => x.key.startsWith('skill.')), tools = all.filter((x) => x.key.startsWith('tool.'))
  const [kind, setKind] = useState<RollAsk['kind']>('save'), [keys, setKeys] = useState<string[]>([]), [to, setTo] = useState(c.members.map((m) => m.character))
  const [dc, setDc] = useState(''), [showDc, setShowDc] = useState(false), [mode, setMode] = useState<RollAsk['mode']>('normal'), [note, setNote] = useState('')
  const [rows, setRows] = useState<{ id: number; amount: string; type: string; magical?: boolean }[]>([]), [half, setHalf] = useState(true), [id] = useState(() => crypto.randomUUID()), t = useTask()
  const conds = Object.values(reg.glossary).filter((g) => g.category === 'condition' && !g.switchedOff && g.id !== 'condition:exhaustion').map((g) => ({ id: g.id.replace(/^condition:/, ''), name: g.name })).sort((a, b) => a.name.localeCompare(b.name))
  const [fail, setFail] = useState<string[]>([])
  const nameOf = (key: string) => {
    const x = key.slice(key.indexOf('.') + 1)
    return key.startsWith('save.') ? `${abilities.find((a) => a.id === x)?.name} save` : `${key.startsWith('check.') ? abilities.find((a) => a.id === x)?.name : all.find((s) => s.key === key)?.name} check`
  }
  const flip = (key: string) => setKeys((l) => (l.includes(key) ? l.filter((x) => x !== key) : [...l, key]))
  const chip = (key: string, name: string) => <button type="button" key={key} className={`role-chip ${keys.includes(key) ? 'on' : ''}`} aria-pressed={keys.includes(key)} disabled={!keys.includes(key) && keys.length >= 6} onClick={() => flip(key)}>{name}</button>
  const setRow = (row: number, p: Partial<(typeof rows)[number]>) => setRows((l) => l.map((x) => (x.id === row ? { ...x, ...p } : x)))
  const n = parseInt(dc, 10) || null, due = n ? rows.filter((r) => r.amount.trim()) : []
  const send = () => t.run(async () => {
    const amounts = due.map((r) => {
      if (/^\d+$/.test(r.amount.trim())) return +r.amount
      let x
      try { x = rollStrict(r.amount, `${note.trim() || 'Damage'}${r.type ? ` (${r.type})` : ''}`) } catch { throw new Error("That damage isn't a number or dice, such as 8d6.") }
      return x
    })
    const damage = amounts.map((x, i) => {
      const amount = typeof x === 'number' ? x : Math.max(0, Math.floor(x.total))
      if (typeof x !== 'number') { roller.push(x); setRow(due[i].id, { amount: String(amount) }) } // trying again doesn't roll again
      return { amount, ...(due[i].type ? { type: due[i].type } : {}), ...(due[i].magical ? { magical: true } : {}) }
    })
    await askRoll(c.id, id, { kind, what: keys.map((key) => ({ key, name: nameOf(key) })), note: note.trim(), mode, dc: n, show_dc: showDc, damage: damage.length ? damage : null, half: kind === 'save' && half,
      conditions: n && fail.length ? conds.filter((x) => fail.includes(x.id)) : null }, to)
  }).then((ok) => { if (ok) onClose() })
  return inBody(
    <div className="trig-back" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className="trig-card cast-card" role="dialog" aria-modal="true" aria-label="Ask for a roll" onSubmit={(e) => { e.preventDefault(); void send() }}>
        <h3>Ask for a roll</h3>
        <div className="cast-kinds">{([['save', 'Saving throw'], ['check', 'Check']] as const).map(([k, name]) => <button type="button" key={k} className={`role-chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => { if (k !== kind) { setKind(k); setKeys([]) } }}>{name}</button>)}</div>
        <div className="cast-line"><span>{kind === 'save' ? 'Save' : 'Ability'}</span><div className="cast-kinds">{abilities.map((a) => chip(`${kind}.${a.id}`, a.name))}</div></div>
        {kind === 'check' && <>
          <div className="cast-line"><span>Skill</span><div className="cast-kinds">{skills.map((s) => chip(s.key, s.name))}</div></div>
          <div className="cast-line"><span>Tool</span><div className="cast-kinds">{keys.filter((k) => k.startsWith('tool.')).map((k) => chip(k, all.find((x) => x.key === k)?.name ?? k))}
            <select aria-label="Tool" value="" onChange={(e) => flip(e.target.value)}><option value="">Choose one…</option>{tools.filter((x) => !keys.includes(x.key)).map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></div></div></>}
        {keys.length > 1 && <p className="muted small">Each player picks one of these.</p>}
        <div className="cast-line"><span>From</span><PickTargets members={c.members} to={to} setTo={setTo} everyone /></div>
        <label className="cast-line"><span>DC</span><input type="number" min={1} max={99} value={dc} onChange={(e) => setDc(e.target.value)} />
          <button type="button" className={`role-chip ${showDc ? 'on' : ''}`} aria-pressed={showDc} disabled={!n} onClick={() => setShowDc(!showDc)}>Players see it</button></label>
        <div className="cast-line"><span>Roll with</span><div className="cast-kinds">{([['disadvantage', 'Disadvantage'], ['normal', 'Normal'], ['advantage', 'Advantage']] as const).map(([m, name]) => <button type="button" key={m} className={`role-chip ${mode === m ? 'on' : ''}`} aria-pressed={mode === m} onClick={() => setMode(m)}>{name}</button>)}</div></div>
        <div className="cast-line"><span>Damage if they fail</span><div className="dmg-rows">
          {rows.map((r) => <div key={r.id} className="dmg-row ask-dmg"><input autoFocus value={r.amount} placeholder="28 or 8d6" aria-label="Damage" onChange={(e) => setRow(r.id, { amount: e.target.value })} />
            <select value={r.type} aria-label="Damage type" className={r.type ? `dmg-${r.type}` : ''} onChange={(e) => setRow(r.id, { type: e.target.value })}><option value="">No type</option>{DAMAGE_TYPES.map((x) => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}</select>
            <button type="button" className={`chip dmg-magic ${r.magical ? 'on' : ''}`} aria-pressed={!!r.magical} title="It comes from magic: a spell, a magic weapon" onClick={() => setRow(r.id, { magical: !r.magical })}>Magical</button>
            <button type="button" className="linkish" aria-label="Remove" onClick={() => setRows((l) => l.filter((x) => x.id !== r.id))}>✕</button></div>)}
          <button type="button" className="dmg-add" disabled={!n || rows.length >= 10} title={n ? undefined : 'Set a DC first'} onClick={() => setRows((l) => [...l, { id: (l.at(-1)?.id ?? 0) + 1, amount: '', type: '' }])}>+ Add {rows.length ? 'a type' : 'damage'}</button></div></div>
        {kind === 'save' && rows.length > 0 && <div className="cast-line"><span>On a success</span><div className="cast-kinds">{([[true, 'Half damage'], [false, 'No damage']] as const).map(([h, name]) => <button type="button" key={name} className={`role-chip ${half === h ? 'on' : ''}`} aria-pressed={half === h} onClick={() => setHalf(h)}>{name}</button>)}</div></div>}
        <div className="cast-line"><span>Condition if they fail</span><div className="cast-kinds">
          {fail.map((x) => <button type="button" key={x} className="role-chip on" title="Remove" onClick={() => setFail(fail.filter((y) => y !== x))}>{conds.find((y) => y.id === x)?.name} ✕</button>)}
          {fail.length < 5 && <select aria-label="Condition if they fail" value="" disabled={!n} title={n ? undefined : 'Set a DC first'} onChange={(e) => setFail([...fail, e.target.value])}><option value="">{fail.length ? 'Another…' : 'None'}</option>{conds.filter((x) => !fail.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</div></div>
        <label className="cast-line"><span>What for</span><input maxLength={100} value={note} placeholder="Fireball, a hidden door" onChange={(e) => setNote(e.target.value)} /></label>
        {t.error && <p className="err small" role="alert">{t.error}</p>}
        <div className="row"><button className="on" disabled={t.busy || !keys.length || !to.length}>{t.busy ? 'Asking…' : 'Ask'}</button><button type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </div>)
}
