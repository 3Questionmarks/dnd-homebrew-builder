import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { NoAccounts } from './HostPage'
import { Link } from './Link'
import type { Character, Registry } from '../engine/types'
import { useCampaigns } from '../online/campaigns'
import { ask } from './Ask'
import { whatOf } from './CharactersPage'
import { useTask } from './useTask'
import { ACCOUNT_PICTURE_LIMIT, AUTO_BACKUP_LIMIT, BACKUP_LIMIT, HAS_ACCOUNTS, PICTURE_LIMIT } from '../online/config'
import { clearJoinCode, joinCode } from '../online/join'
import { conflictName } from '../online/merge'
import { CELLS, makePassword, makeSteps, MIN_PASSWORD, STEPS } from '../online/password'
import { backUp, changePassword, deleteAccount, deleteBackup, dismissNotice, linked, pictureUse, restoreVersion, saveOnline, signIn, signOut, signUp, stopOnline, syncNow, useOnline, versions, type OnlineState, type PictureUse, type Version } from '../online/session'

export function AccountPage({ chars, regFor }: { chars: Character[]; regFor: (c: Character) => Registry }) {
  const online = useOnline()
  if (!HAS_ACCOUNTS) return <NoAccounts title="Profile & online saves" />
  if (online.phase === 'starting') return <section className="card account"><h2>Profile & online saves</h2><p className="muted">Signing you in…</p></section>
  return online.user ? <SignedIn chars={chars} regFor={regFor} online={online} /> : <SignedOut />
}

// ---------- signed out ----------

function SignedOut() {
  const [mode, setMode] = useState<'in' | 'up'>(joinCode() ? 'up' : 'in')
  return (
    <section className="card account">
      <h2>Profile & online saves</h2>
      <p>With an account you can open your characters on any computer. Without one everything works as before, saved in this browser only.</p>
      <div className="seg mt">
        <button className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>Sign in</button>
        <button className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>Create an account</button>
      </div>
      {mode === 'in' ? <SignInForm /> : <SignUpForm />}
    </section>
  )
}

function SignInForm() {
  const [name, setName] = useState(''), [password, setPassword] = useState('')
  const t = useTask()
  return (
    <form className="account-form" onSubmit={(e) => { e.preventDefault(); void t.run(() => signIn(name, password)) }}>
      <label>Username<input autoComplete="username" autoCapitalize="none" spellCheck={false} required value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {t.error && <p className="err" role="alert">{t.error}</p>}
      <button className="on" disabled={t.busy}>{t.busy ? 'Signing in…' : 'Sign in'}</button>
      <p className="muted small">Forgotten your password? Ask whoever runs the site to reset it. There's no automatic way.</p>
    </form>
  )
}

function SignUpForm() {
  const [name, setName] = useState(''), [code, setCode] = useState(joinCode)
  const [password, setPassword] = useState(makePassword), [saved, setSaved] = useState(false)
  const t = useTask()
  return (
    <form className="account-form" onSubmit={(e) => {
      e.preventDefault()
      if (!saved) { t.setError('Save your password somewhere first, then switch on "I\'ve saved it".'); return }
      void t.run(async () => { await signUp(name, password, code); clearJoinCode() })
    }}>
      <label>Username
        <input autoComplete="username" autoCapitalize="none" spellCheck={false} required pattern="[A-Za-z0-9_\-]{3,20}" title="3 to 20 letters, numbers, dashes or underscores" value={name} onChange={(e) => setName(e.target.value)} />
        <small>Make one up. Don't use your real name or your email.</small>
      </label>
      <PasswordChoice password={password} onChange={(p) => { setPassword(p); setSaved(false) }} />
      <div className="row"><button type="button" className={`switch ${saved ? 'on' : ''}`} aria-pressed={saved} aria-label="I've saved it" onClick={() => setSaved(!saved)}><span /></button><span>I've saved it</span></div>
      <label>Sign-up code<input required autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} /><small>From whoever runs the site. Online saves use a free database with limited space, so the code keeps it from being overwhelmed.</small></label>
      <p className="muted small">No code? You can use everything except online saves and campaigns without an account, or <Link to={['host']}>host your own copy</Link> to have those too.</p>
      {t.error && <p className="err" role="alert">{t.error}</p>}
      <button className="on" disabled={t.busy}>{t.busy ? 'Creating…' : 'Create account'}</button>
      <p className="muted small">What's stored: your username, your characters, general settings, homebrew and rule templates. The service that hosts it also records sign-in times and IP addresses.</p>
    </form>
  )
}

/** The app's password by default; one of your own only after the disclaimer. */
function PasswordChoice({ password, onChange }: { password: string; onChange: (p: string) => void }) {
  const [own, setOwn] = useState(false), [asking, setAsking] = useState(false), [copied, setCopied] = useState(false)
  return (
    <div className="pw-choice">
      <label>{own ? 'Your password' : 'Your password, made by the app'}
        <span className="pw-row">
          <input className="pw" name="new-password" autoComplete="new-password" spellCheck={false} autoCapitalize="none" required minLength={MIN_PASSWORD} readOnly={!own} value={password} onChange={(e) => onChange(e.target.value)} onFocus={(e) => { if (!own) e.target.select() }} />
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(password).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }) }}>{copied ? 'Copied' : 'Copy'}</button>
        </span>
      </label>
      {own ? <small className="muted">At least {MIN_PASSWORD} characters, and not one you use anywhere else. <button type="button" className="linkish" onClick={() => { setOwn(false); onChange(makePassword()) }}>Use one made by the app</button></small>
        : <button type="button" className="linkish" onClick={() => setAsking(true)}>Set my own</button>}
      <p className="pw-note"><strong>There is no "forgot password".</strong> Write it down or keep it in a password manager. If you lose it, whoever runs the site has to reset it for you by hand.</p>
      {asking && <Disclaimer onClose={() => setAsking(false)} onDone={() => { setAsking(false); setOwn(true); onChange('') }} />}
    </div>
  )
}

const SAY: ((word: string) => string)[] = [
  (w) => `This site was made by a friend, not a company. Don't give it a password you use for anything else: not your email, not Discord, not a game, nothing. If this site were ever broken into, that password would be in someone else's hands. The button to press this time is ${w}, and any other takes you back to the start.`,
  (w) => `A password that's nearly the same as one you use elsewhere is just as bad, so no adding a 1 to the end. Press ${w} if you'll make up something new. It shouldn't have your name, your birthday or anything else about you in it either.`,
  (w) => `Nobody can look your password up, and there's no "forgot password" email. If you forget it, whoever runs the site has to reset it by hand, when they get round to it. The app's own password is safer than one you make up. If you still want your own, ${w} is the one to press.`,
]

/** Only the text says which button to press; they move every time, and a wrong one starts it again. */
function Disclaimer({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [steps, setSteps] = useState(() => makeSteps()), [at, setAt] = useState(0), [wrong, setWrong] = useState(false)
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  const step = steps[at]
  const press = (label: string) => {
    if (label !== step.word) { setSteps(makeSteps()); setAt(0); setWrong(true) }
    else if (at + 1 === STEPS) onDone()
    else { setAt(at + 1); setWrong(false) }
  }
  return createPortal(
    <div className="sd-backdrop acct-backdrop">
      <div className="acct-dialog" role="dialog" aria-modal="true" aria-label="Before you set your own password">
        <h3>Before you set your own password <span className="muted small">{at + 1} of {STEPS}</span></h3>
        {wrong && <p className="err" role="alert">That wasn't the right button, so it's back to the start. The answer is in the text.</p>}
        <p aria-live="polite">{SAY[at](step.word)}</p>
        <div className="dis-buttons" style={{ gridTemplateRows: `repeat(${CELLS / 3}, 1fr)` }}>
          {step.buttons.map((b) => <button type="button" key={`${at}${b.label}`} style={{ gridColumn: (b.cell % 3) + 1, gridRow: Math.floor(b.cell / 3) + 1 }} onClick={() => press(b.label)}>{b.label}</button>)}
        </div>
        <button type="button" className="linkish" onClick={onClose}>Keep the app's password</button>
      </div>
    </div>, document.body)
}

// ---------- signed in ----------

function status(o: OnlineState): string {
  switch (o.sync) {
    case 'saved': return 'Everything is saved online.'
    case 'offline': return "You're offline. Changes are saved on this computer and go online when you're back."
    case 'update': return 'This page is out of date. Refresh it to carry on saving online.'
    case 'error': return `Not saving online: ${o.error}`
    default: return 'Saving…'
  }
}

function SignedIn({ chars, regFor, online }: { chars: Character[]; regFor: (c: Character) => Registry; online: OnlineState }) {
  const [part, setPart] = useState<'password' | 'delete' | 'out' | null>(null)
  const bad = online.sync === 'error' || online.sync === 'update'
  const use = usePictureUse(online), saved = chars.filter((c) => online.links?.chars[c.id])
  const total = use && saved.reduce((n, c) => n + (use.chars[c.id] ?? 0), use.account)
  const some = online.sync === 'saved' && saved.length < chars.length
  return (
    <>
      <section className="card account saves">
        <h2>Profile & online saves</h2>
        <p>Signed in as <strong>{online.user!.name}</strong>. <span className={bad ? 'err' : 'muted'}>{some ? `${saved.length} of ${chars.length} characters ${saved.length === 1 ? 'is' : 'are'} saved online.` : status(online)}</span> {(bad || online.sync === 'offline') && <button className="linkish" onClick={() => (online.sync === 'update' ? location.reload() : void syncNow())}>{online.sync === 'update' ? 'Refresh' : 'Try again'}</button>}</p>
        <div className="saves-list">
          <div className="saves-row saves-head" aria-hidden="true"><span>Character</span><span>Save online</span><span>Pictures online</span><span /></div>
          {chars.length === 0 && <p className="muted">No characters yet.</p>}
          {chars.map((c) => <CharacterRow key={c.id} char={c} reg={regFor(c)} online={online} use={use?.chars[c.id]} />)}
          <div className="saves-item">
            <div className="saves-row">
              <span className="saves-name"><strong>General settings, homebrew and rule templates</strong></span>
              <span className="muted">Always on</span>
              <Space use={use?.account} limit={ACCOUNT_PICTURE_LIMIT} />
            </div>
            {online.accountFull && <p className="err small">Some of these pictures, such as the general background, don't fit online. They're still on this computer. A smaller picture may fit.</p>}
          </div>
          <div className="saves-row saves-total">
            <strong>All pictures online</strong><span /><strong>{total === undefined ? '…' : `${mb(total)} MB`}</strong>
          </div>
        </div>
        <p className="muted small">Each character has its own {PICTURE_LIMIT / MB} MB for pictures, including those in its backups. Pictures that don't belong to a character have {ACCOUNT_PICTURE_LIMIT / MB} MB.</p>
      </section>
      <section className="card account saves">
        <h2>Your account</h2>
        <div className="row wrap">
          <button className={part === 'out' ? 'on' : ''} onClick={() => setPart(part === 'out' ? null : 'out')}>Sign out</button>
          <button className={part === 'password' ? 'on' : ''} onClick={() => setPart(part === 'password' ? null : 'password')}>Change password</button>
          <button className="danger" onClick={() => setPart(part === 'delete' ? null : 'delete')}>Delete my account</button>
        </div>
        {part === 'out' && <SignOut />}
        {part === 'password' && <NewPassword onDone={() => setPart(null)} />}
        {part === 'delete' && <DeleteAccount name={online.user!.name} />}
      </section>
    </>
  )
}

const MB = 1024 * 1024
const mb = (n: number) => (n === 0 ? '0' : n < 0.1 * MB ? 'under 0.1' : (n / MB).toFixed(1))

/** How much room pictures take online, looked up again after each save. */
function usePictureUse({ sync, links }: OnlineState) {
  const [use, setUse] = useState<PictureUse>()
  useEffect(() => {
    let live = true
    if (sync === 'saved') pictureUse().then((u) => live && setUse(u)).catch(() => {})
    return () => { live = false }
  }, [sync, links])
  return use
}

function Space({ use, limit }: { use?: number; limit: number }) {
  if (use === undefined) return <span className="muted">…</span>
  return (
    <span className="saves-space">
      <span><span className="saves-label">Pictures: </span>{mb(use)} of {limit / MB} MB</span>
      <span className="saves-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (use / limit) * 100)}%` }} /></span>
    </span>
  )
}

const SAVING: Record<OnlineState['sync'], string> = { waiting: 'Saving…', syncing: 'Saving…', saved: 'Saved online', offline: 'Offline', error: 'Not saving', update: 'Not saving' }

function CharacterRow({ char, reg, online, use }: { char: Character; reg: Registry; online: OnlineState; use?: number }) {
  const on = !!online.links?.chars[char.id], full = online.full.includes(char.id)
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false)
  const flip = async () => {
    if (on && !await ask({ title: `Stop saving ${char.name} online?`, yes: 'Stop saving online', danger: true, body: <p>The online copy and its backups are deleted. The copy on this computer stays, and so does any on your other computers.</p> })) return
    setBusy(true)
    await (on ? stopOnline(char.id) : saveOnline(char.id))
    setBusy(false)
  }
  return (
    <div className="saves-item">
      <div className="saves-row">
        <span className="saves-name"><strong>{char.name || 'No name'}</strong><small>{[`Level ${char.level}`, whatOf(char, reg) || 'No class yet'].join(' | ')}</small></span>
        <button className="saves-toggle" role="switch" disabled={busy} aria-checked={on} aria-label={`Save ${char.name} online`} onClick={flip}>
          <span className={`switch ${on ? 'on' : ''}`}><span /></span>{busy ? 'Working…' : on ? SAVING[online.sync] : 'This computer only'}
        </button>
        {on ? <Space use={use} limit={PICTURE_LIMIT} /> : <span className="muted saves-none">None</span>}
        {on && <button className="saves-older" onClick={() => setOpen(!open)} aria-expanded={open}>Backups</button>}
      </div>
      {full && <p className="err small">Not all of its pictures fit online. They're still on this computer. Remove some, or delete a backup of your own that has old ones, then the rest will follow.</p>}
      {on && open && <Backups char={char} sync={online.sync} />}
    </div>
  )
}

const WHY: Record<Version['reason'], string> = { earlier: '', manual: '', conflict: 'not chosen when two computers disagreed', restore: 'before going back to a backup', dm: 'before the DM changed it' }

function Backups({ char, sync }: { char: Character; sync: OnlineState['sync'] }) {
  const [list, setList] = useState<Version[]>(), [changes, setChanges] = useState(0)
  const t = useTask(), { run } = t
  useEffect(() => {
    let live = true
    versions(char.id).then((l) => live && setList(l)).catch(() => live && setList((l) => l ?? []))
    return () => { live = false }
  }, [char.id, sync, changes])
  if (!list) return <p className="muted small">Loading…</p>
  const mine = list.filter((v) => v.reason === 'manual'), auto = list.filter((v) => v.reason !== 'manual')
  const full = mine.length >= BACKUP_LIMIT
  const when = (v: Version) => new Date(v.saved_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
  const change = (fn: () => Promise<void>) => void run(async () => { try { await fn() } finally { setChanges((n) => n + 1) } })
  const make = () => change(async () => { if (!await backUp(char.id)) throw new Error(`${char.name} already has ${BACKUP_LIMIT} backups of your own. Delete one to make room.`) })
  const goBack = async (v: Version) => {
    if (await ask({ title: `Go back to this backup of ${char.name}?`, yes: 'Go back to it', body: <p>{char.name} as it is now is kept as an automatic backup.</p> })) change(() => restoreVersion(char.id, v.id))
  }
  const remove = async (v: Version) => {
    if (await ask({ title: 'Delete this backup?', yes: 'Delete backup', danger: true, body: <p>Your backup of {char.name} from {when(v)} is deleted. {char.name} itself doesn't change.</p> })) change(() => deleteBackup(char.id, v.id))
  }
  const row = (v: Version) => (
    <div className="row" key={v.id}>
      <span>{when(v)}</span>
      <span className="muted small">{v.name}, level {v.level}{WHY[v.reason] && ` (${WHY[v.reason]})`}</span>
      <span className="spacer" />
      <button disabled={t.busy} onClick={() => void goBack(v)}>Go back to this</button>
      {v.reason === 'manual' && <button className="danger" disabled={t.busy} aria-label={`Delete the backup from ${when(v)}`} onClick={() => void remove(v)}>Delete</button>}
    </div>
  )
  return (
    <div className="acct-backups">
      <div className="row">
        <h3>Your backups <span className="muted small">{mine.length} of {BACKUP_LIMIT}</span></h3>
        <span className="spacer" />
        <button className="on" disabled={t.busy || full} onClick={make}>{t.busy ? 'Working…' : 'Back up now'}</button>
      </div>
      {t.error && <p className="err" role="alert">{t.error}</p>}
      <p className="muted small">{full ? 'Delete one to make room for another.' : 'Kept until you delete them.'}</p>
      {mine.map(row)}
      <h3>Automatic backups <span className="muted small">{auto.length} of {AUTO_BACKUP_LIMIT}</span></h3>
      <p className="muted small">Made at most once an hour while you play. The oldest makes room for the newest.</p>
      {auto.map(row)}
    </div>
  )
}

function SignOut() {
  const t = useTask()
  return (
    <div className="acct-part">
      <p>On your own computer, keep your characters here. On a shared one, remove them: they stay online and come back when you sign in.</p>
      <div className="row wrap">
        <button className="on" disabled={t.busy} onClick={() => t.run(() => signOut(false))}>Sign out, keep them here</button>
        <button disabled={t.busy} onClick={() => t.run(() => signOut(true))}>Sign out and remove online characters from this computer</button>
      </div>
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </div>
  )
}

function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState(makePassword), [saved, setSaved] = useState(false)
  const t = useTask()
  return (
    <form className="account-form" onSubmit={async (e) => {
      e.preventDefault()
      if (!saved) { t.setError('Save your new password somewhere first, then switch on "I\'ve saved it".'); return }
      if (await t.run(() => changePassword(password))) onDone()
    }}>
      <PasswordChoice password={password} onChange={(p) => { setPassword(p); setSaved(false) }} />
      <div className="row"><button type="button" className={`switch ${saved ? 'on' : ''}`} aria-pressed={saved} aria-label="I've saved it" onClick={() => setSaved(!saved)}><span /></button><span>I've saved it</span></div>
      {t.error && <p className="err" role="alert">{t.error}</p>}
      <button className="on" disabled={t.busy}>Change password</button>
    </form>
  )
}

function DeleteAccount({ name }: { name: string }) {
  const [typed, setTyped] = useState(''), { campaigns } = useCampaigns()
  const t = useTask()
  return (
    <form className="account-form" onSubmit={(e) => { e.preventDefault(); void t.run(deleteAccount) }}>
      {campaigns.some((c) => c.is_dm) && <p className="err">You're the DM of {campaigns.filter((c) => c.is_dm).map((c) => c.name).join(', ')}. That goes too, for everyone in it. Other players keep their characters.</p>}
      <p>This deletes your account and everything saved online: characters, pictures, backups, settings, homebrew and rule templates. It can't be undone. Copies on this computer, and any other you've used, stay.</p>
      <label>Type your username to confirm<input autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
      {t.error && <p className="err" role="alert">{t.error}</p>}
      <button className="danger" disabled={t.busy || typed.trim().toLowerCase() !== name.toLowerCase()}>{t.busy ? 'Deleting…' : 'Delete my account'}</button>
    </form>
  )
}

// ---------- on every page ----------

/** Beside the character's name: whether it's saved online. */
export function SavedChip({ id, open }: { id: string; open: () => void }) {
  const o = useOnline()
  const on = !!o.links?.chars[id]
  if (!on && (o.phase !== 'out' || linked(id) !== 'elsewhere')) return null
  const text = !on ? 'Signed out' : o.sync === 'saved' ? 'Saved online' : o.sync === 'offline' ? 'Offline' : o.sync === 'error' ? 'Not saving online' : o.sync === 'update' ? 'Refresh the page' : 'Saving…'
  const title = !on ? 'This character is saved online. Sign in to carry on: changes are only being saved on this computer.' : status(o)
  return <button className={`saved-chip ${!on || o.sync === 'offline' ? 'wait' : o.sync === 'error' || o.sync === 'update' ? 'bad' : ''}`} title={title} onClick={open}>{text}</button>
}

export function OnlineNotices() {
  const { notices, sync } = useOnline()
  return (
    <>
      {sync === 'update' && <div className="online-note" role="alert">Your characters were saved by a newer version of this page. Refresh to carry on saving online. <button className="linkish" onClick={() => location.reload()}>Refresh</button></div>}
      {notices.map((n, i) => <div className="online-note" role="status" key={i + n}>{n} <button className="linkish" onClick={() => dismissNotice(i)}>Dismiss</button></div>)}
    </>
  )
}

/** The same thing was changed on two computers: which to keep. Everything else is already combined. */
export function ConflictDialog() {
  const { ask } = useOnline()
  if (!ask) return null
  return createPortal(
    <div className="sd-backdrop acct-backdrop">
      <div className="acct-dialog" role="dialog" aria-modal="true" aria-label="Changed on two computers">
        <h3>{ask.name} was changed on two computers</h3>
        <p>These were changed on both, so one has to win:</p>
        <ul>{[...new Set(ask.conflicts.map(conflictName))].map((n) => <li key={n}>{n}</li>)}</ul>
        <p className="muted small">All other changes from both are kept. The one you don't pick stays under Backups on your profile page.</p>
        <div className="row wrap">
          <button className="on" autoFocus onClick={() => ask.answer('here')}>Keep this computer's</button>
          <button onClick={() => ask.answer('online')}>Keep the other computer's</button>
        </div>
      </div>
    </div>, document.body)
}
