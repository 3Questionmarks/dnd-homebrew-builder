import { tempStarted } from '../engine/tempGiven'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Roller } from '../App'
import { setCurrencies } from '../engine/coins'
import { compute } from '../engine/compute'
import { handSet } from '../engine/handSet'
import { settingsOf, viewFor } from '../engine/settings'
import { lookOnTheme, paintSheet } from './uiColours'
import { getStandard, pick } from '../engine/standard'
import type { Character, Registry } from '../engine/types'
import { campaignRegistry, cardOf, sheetRegistry, type Campaign } from '../online/campaigns'
import { FORMAT } from '../online/config'
import { merge, same } from '../online/merge'
import { NotesAbout } from './DmNotes'
import { showPicture } from '../online/pictures'
import { editPartySheet, getPartySheet, publishDmCard, sayError, type PartySheet as Sheet } from '../online/party'
import { changes, fieldName, SECTIONS, sectionOf } from '../online/sections'
import { sheetSeen } from '../online/view'
import { newCharacter } from '../state'
import { AccessCtx } from './access'
import { BuildTab } from './BuildTab'
import { ItemNamesCtx, useItemNames } from './ItemText'
import { RichCtx } from './RichText'
import { SheetTab } from './SheetTab'

type Data = Omit<Character, 'id'>
const plain = (c: Data): Data => { const { id: _id, ...rest } = c as Character; void _id; return JSON.parse(JSON.stringify(rest)) }

/** Another player's sheet as the database sends it. The DM can change it; their changes are merged with the player's. */
function useSheet(character: string, version: number, campaign: Campaign) {
  const [char, setChar] = useState<Character | null>(null), [sheet, setSheet] = useState<Sheet | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'saving' | 'gone'>('loading'), [error, setError] = useState('')
  const at = useRef<{ base: Data; mine: Data; version: number; sheet: Sheet } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), chain = useRef<Promise<void>>(Promise.resolve())
  const id = `party-${character}`

  const regOf = useCallback((s: Sheet): Registry => ({ ...sheetRegistry(campaign, character), standard: { ...pick(getStandard(), 'display'), ...(s.rules ?? {}) } }), [campaign, character])
  const show = useCallback(() => { const a = at.current; if (a) { setChar({ ...a.mine, id }); setSheet(a.sheet) } }, [id])

  const load = useCallback(async () => {
    const got = await getPartySheet(character), s = got && sheetSeen(got, character, campaign)
    if (!s) { at.current = null; setChar(null); setStatus('gone'); return }
    // hidden parts are missing, so the sheet gets an empty one of each to work with. Their display choices aren't used.
    const abilities = campaignRegistry(campaign).rules.abilities.map((a) => a.id)
    const data = plain({ ...newCharacter(abilities), ...s.data, ownDisplay: false })
    const a = at.current
    let max = Infinity
    try { max = cardOf({ ...data, id }, regOf(s)).max } catch { /* leave it uncapped */ }
    at.current = { base: data, mine: a && !same(a.base, a.mine) ? merge(a.base, a.mine, data, 'here', max).value : data, version: s.version, sheet: s }
    for (const [pic, file] of Object.entries(s.pictures)) showPicture(pic, `${s.owner}/${character}/${file}`)
    setStatus('ready'); show()
  }, [character, campaign, id, regOf, show])

  const save = useCallback(async () => {
    for (let tries = 0; tries < 5; tries++) {
      const a = at.current
      if (!a) return
      const sent = a.mine, ch = changes(a.base, sent, same)
      // something the DM did may touch a part they can't see, such as coins when selling: that part stays as it was
      const kept = [...Object.keys(ch.set), ...ch.unset].filter((k) => { const s = sectionOf(k); return (s !== null && a.sheet.hidden.includes(s)) || k === 'ownDisplay' || k === 'ownRules' })
      for (const k of kept) delete ch.set[k]
      ch.unset = ch.unset.filter((k) => !kept.includes(k))
      const paths = [...Object.keys(ch.set), ...ch.unset]
      if (kept.length) {
        a.mine = { ...a.mine, ...Object.fromEntries(kept.filter((k) => !k.includes('.')).map((k) => [k, (a.base as unknown as Record<string, unknown>)[k]])) } as Data
        setError(`${[...new Set(kept.map(fieldName))].join(', ')}: kept private by the player, so that part wasn't changed.`)
        show()
      }
      if (!paths.length) { setStatus('ready'); return }
      const after = a.mine
      setStatus('saving')
      const hp = (d: Data) => d.hp.current ?? 'full'
      const what = [...new Set(paths.filter((k) => k !== 'hp').map(fieldName))]
      const summary = [ch.set.hp && hp(a.base) !== hp(after) ? `HP ${hp(a.base)} → ${hp(after)}` : ch.set.hp ? 'Changed temporary hit points' : '', what.length ? `Changed ${what.slice(0, 6).join(', ')}${what.length > 6 ? ' and more' : ''}` : ''].filter(Boolean).join('. ')
      const r = await editPartySheet(character, a.version, ch, summary, FORMAT)
      if (r.newer_format) throw new Error('This page is out of date. Refresh it to change this sheet.')
      if (r.conflict) { await load(); continue }
      if (at.current !== a) return
      a.base = after; a.version = r.version!
      if (same(a.mine, after)) { setStatus('ready'); void publishDmCard(character, a.version, cardOf({ ...after, id }, regOf(a.sheet))).catch(() => {}); return }
    }
    throw new Error("The player is changing this sheet too quickly to save. It'll try again when you change something else.")
  }, [character, id, load, regOf, show])

  // one thing at a time, so a load never lands in the middle of a save
  const queue = useCallback((fn: () => Promise<void>) => {
    chain.current = chain.current.then(fn).catch((e) => { setError(sayError(e)); setStatus((s) => (s === 'saving' ? 'ready' : s)) })
  }, [])
  const queueSave = useCallback((ms: number) => { clearTimeout(timer.current); timer.current = setTimeout(() => queue(save), ms) }, [queue, save])

  useEffect(() => { queue(async () => { if (!at.current || at.current.version < version || at.current.sheet.campaign !== campaign.id) await load() }) }, [version, campaign.id, queue, load])
  // what the player hides can change without the sheet changing
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) queue(load) }, 30_000); return () => clearInterval(t) }, [queue, load])
  useEffect(() => () => { clearTimeout(timer.current); queue(save) }, [queue, save])

  const update = useCallback((fn: (c: Character) => Character) => {
    const a = at.current
    if (!a?.sheet.can_edit) return
    setError('')
    const was = { ...a.mine, id }, r = regRef.current
    a.mine = plain(r ? tempStarted(was, fn(structuredClone(was)), r) : fn(structuredClone(was)))
    show(); queueSave(800)
  }, [id, queueSave, show])
  const reg = useMemo(() => (sheet ? regOf(sheet) : null), [sheet, regOf]), regRef = useRef(reg)
  regRef.current = reg
  return { char, reg, sheet, status, error, update }
}

/** Someone else's sheet, opened from the campaign page. */
export function PartySheet({ campaign, character, roller, onClose }: { campaign: Campaign; character: string; roller: Roller; onClose: () => void }) {
  const member = campaign.members.find((m) => m.character === character)
  const s = useSheet(character, member?.version ?? 0, campaign)
  if (!member || s.status === 'gone') return <section className="card"><p>This character isn't in the campaign any more.</p><button onClick={onClose}>Back to the party</button></section>
  if (!s.char || !s.reg || !s.sheet) return <section className="card"><p className={s.error ? 'err' : 'muted'}>{s.error || `Opening ${member.name}…`}</p><button onClick={onClose}>Back to the party</button></section>
  return <Open {...s} notes={campaign.is_dm ? <NotesAbout campaign={campaign} link={{ kind: 'character', id: character }} /> : null} viewer={campaign.view?.name} char={s.char} reg={s.reg} sheet={s.sheet} roller={roller} onClose={onClose} />
}

function Open({ char, reg, sheet, status, error, update, roller, onClose, viewer, notes }: { notes: React.ReactNode; /** the player the DM is viewing as */ viewer?: string; char: Character; reg: Registry; sheet: Sheet; status: string; error: string; update: (fn: (c: Character) => Character) => void; roller: Roller; onClose: () => void }) {
  const [tab, setTab] = useState<'sheet' | 'build'>('sheet')
  const st = settingsOf(char, reg)
  const view = useMemo(() => viewFor(reg, settingsOf(char, reg)), [char, reg]), comp = useMemo(() => paintSheet(compute(char, view), settingsOf(char, view)), [char, view])
  setCurrencies(st.currencyDefs, lookOnTheme(st).currencyLook) // the coin table is shared with the player's own sheet
  const names = useItemNames(view, char), dm = sheet.can_edit
  const hand = dm ? handSet(char, view) : []
  const hidden = SECTIONS.filter((s) => sheet.hidden.includes(s.id)).map((s) => s.name)
  return (
    <AccessCtx.Provider value={{ readOnly: !dm, hidden: sheet.hidden }}>
    <ItemNamesCtx.Provider value={names}>
    <RichCtx.Provider value={{ reg: view, comp, roll: roller.roll, bookText: !st.liveValues }}>
      <section className="card party-open">
        <div className="row wrap">
          <button onClick={onClose}>← Back to the party</button>
          <span><strong>{char.name}</strong> <span className="muted">played by {sheet.player}</span></span>
          <span className="muted small" role="status">{dm ? (status === 'saving' ? 'Saving…' : "The player is told about your changes.") : viewer === sheet.player ? `${viewer}'s own sheet. You're only looking.` : "You're only looking."}</span>
          <span className="spacer" />
          {dm && <div className="seg"><button className={tab === 'sheet' ? 'on' : ''} onClick={() => setTab('sheet')}>Sheet</button><button className={tab === 'build' ? 'on' : ''} onClick={() => setTab('build')}>Build</button></div>}
        </div>
        {notes}
        {error && <p className="err" role="alert">{error}</p>}
        {hidden.length > 0 && <p className="muted small">Kept private from {viewer && viewer !== sheet.player ? viewer : 'you'}: {hidden.join(', ')}.</p>}
        {dm && <details><summary>{hand.length ? `${hand.length} thing${hand.length === 1 ? '' : 's'} set by hand` : 'Nothing set by hand'}</summary>{hand.length > 0 && <ul className="hand-set">{hand.map((h, i) => <li key={i}>{h}</li>)}</ul>}</details>}
      </section>
      <div className={dm ? undefined : 'only-looking'} onBeforeInputCapture={dm ? undefined : (e) => { if ((e.target as HTMLElement).isContentEditable) e.preventDefault() }}>
        {tab === 'build' && dm
          ? <BuildTab char={char} update={update} reg={view} comp={comp} rulesDirty={false} rulesPage={<section className="card"><p>Rules are set for the whole campaign, on its Rules page. Anything you don't require there is the player's choice.</p></section>} />
          : <SheetTab key={char.id} char={char} update={update} reg={view} comp={comp} roller={roller} />}
      </div>
    </RichCtx.Provider>
    </ItemNamesCtx.Provider>
    </AccessCtx.Provider>
  )
}
