import { useEffect, useRef, useState, type ClipboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { MAX_PICTURES, MAX_TEXT, reportInfo, sendReport, type ReportInfo, type ReportKind } from '../online/reports'
import { useOnline } from '../online/session'
import { Crop, cropImage } from './Crop'
import { Link } from './Link'
import { Paint } from './Paint'
import { canCapture, capture, packPicture } from './screenshot'
import { useTask } from './useTask'

const newId = () => crypto.randomUUID()

/** The button in the top bar, and its form. What's written is kept while the form is closed. */
export function Feedback() {
  const online = useOnline(), t = useTask()
  // aim: the form is out of the way while the player gets something on screen; shoot: so is everything of ours
  const [step, setStep] = useState<'shut' | 'form' | 'aim' | 'shoot' | 'sent'>('shut'), [edit, setEdit] = useState<{ i: number; how: 'crop' | 'draw' }>()
  const [id, setId] = useState(newId), [kind, setKind] = useState<ReportKind>('bug'), [text, setText] = useState(''), [pics, setPics] = useState<string[]>([])
  const [info, setInfo] = useState<ReportInfo>({}), file = useRef<HTMLInputElement>(null), bar = useRef<HTMLDivElement>(null)
  const room = MAX_PICTURES - pics.length, change = (i: number, url?: string) => setPics((ps) => ps.flatMap((p, j) => (j !== i ? [p] : url ? [url] : [])))
  const shut = () => setStep('shut')

  useEffect(() => {
    if (step !== 'form' && step !== 'sent') return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (edit) setEdit(undefined); else setStep('shut') } }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [step, edit])
  // pressing the bar mustn't close a menu the player opened to show: those close on a press anywhere else
  useEffect(() => {
    const el = bar.current
    if (step !== 'aim' || !el) return
    const stop = (e: Event) => e.stopPropagation()
    for (const n of ['pointerdown', 'mousedown']) el.addEventListener(n, stop)
    return () => { for (const n of ['pointerdown', 'mousedown']) el.removeEventListener(n, stop) }
  }, [step])

  const open = () => { t.setError(''); setInfo(reportInfo()); setStep('form') }
  const add = (files: Iterable<File>) => void t.run(async () => {
    const some = [...files].filter((f) => f.type.startsWith('image/')).slice(0, room)
    for (const f of some) { const url = await packPicture(f); setPics((ps) => [...ps, url].slice(0, MAX_PICTURES)) }
  })
  const paste = (e: ClipboardEvent) => { const fs = [...e.clipboardData.files]; if (fs.some((f) => f.type.startsWith('image/'))) { e.preventDefault(); add(fs) } }
  const shoot = async () => {
    const at = reportInfo()
    setStep('shoot')
    await t.run(async () => { const url = await capture(); if (url) { setPics((ps) => [...ps, url]); setInfo(at) } })
    setStep('form')
  }
  const send = () => void t.run(async () => {
    await sendReport(id, { kind, text, info, pictures: pics })
    setId(newId()); setText(''); setPics([]); setStep('sent')
  })

  const form = (
    <form onSubmit={(e) => { e.preventDefault(); send() }} onPaste={paste}>
      <div className="seg">
        {([['bug', 'Bug'], ['idea', 'Suggestion']] as const).map(([k, name]) => <button type="button" key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{name}</button>)}
      </div>
      <label>{kind === 'bug' ? 'What went wrong, and what were you doing?' : 'What would you like?'}
        <textarea autoFocus required rows={6} maxLength={MAX_TEXT} value={text} onChange={(e) => setText(e.target.value)} /></label>
      {pics.length > 0 && <div className="fb-pics">{pics.map((p, i) => (
        <figure key={i}><img src={p} alt={`Picture ${i + 1}`} />
          <figcaption><button type="button" onClick={() => setEdit({ i, how: 'crop' })}>Crop</button><button type="button" onClick={() => setEdit({ i, how: 'draw' })}>Draw on it</button>
            <button type="button" className="danger" aria-label={`Remove picture ${i + 1}`} onClick={() => change(i)}>✕</button></figcaption></figure>
      ))}</div>}
      <div className="row wrap">
        {canCapture() && <button type="button" disabled={!room || t.busy} onClick={() => { t.setError(''); setStep('aim') }}>Take a screenshot</button>}
        <button type="button" disabled={!room || t.busy} onClick={() => file.current?.click()}>Upload a picture</button>
        <span className="muted small">{room ? 'or paste one' : `${MAX_PICTURES} at most`}</span>
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { add([...e.target.files!]); e.target.value = '' }} />
      </div>
      {t.error && <p className="err" role="alert">{t.error}</p>}
      <p className="muted small">Your username, the page you're on, your browser and window size, and any recent errors are sent too. Only the site's owner can read it.</p>
      <div className="ask-acts"><button type="button" onClick={shut}>Close</button><button className="on" disabled={t.busy || !text.trim()}>{t.busy ? 'Working…' : 'Send'}</button></div>
    </form>
  )
  const box = (step === 'form' || step === 'sent') && !edit && (
    <div className="sd-backdrop acct-backdrop">
      <div className="acct-dialog fb" role="dialog" aria-modal="true" aria-label="Report a bug or suggest something">
        {step === 'sent' ? <><h3>Sent</h3><p>Thank you!</p><div className="ask-acts"><button onClick={open}>Send another</button><button className="on" autoFocus onClick={shut}>Close</button></div></>
          : <><h3>Report a bug or suggest something</h3>
            {online.phase === 'in' ? form : online.phase === 'starting' ? <p className="muted">Signing you in…</p>
              : <><p>Sign in to send a report.</p><div className="ask-acts"><button onClick={shut}>Close</button><Link to={['profile']} className="button on" onGo={shut}>Sign in</Link></div></>}</>}
      </div>
    </div>
  )
  return <>
    <button type="button" className="fb-open" onClick={open}>Feedback</button>
    {createPortal(<>
      {box}
      {step === 'aim' && <div className="fb-aim" ref={bar} role="dialog" aria-label="Take a screenshot"><span>Get what you want to show on screen.</span><button className="on" onClick={() => void shoot()}>Take it</button><button onClick={() => setStep('form')}>Cancel</button></div>}
    </>, document.body)}
    {step === 'form' && edit?.how === 'crop' && <Crop src={pics[edit.i]} onClose={() => setEdit(undefined)} onApply={(b) => { const { i } = edit; setEdit(undefined); void t.run(async () => change(i, await packPicture(await cropImage(pics[i], b)))) }} />}
    {step === 'form' && edit?.how === 'draw' && <Paint marking start={pics[edit.i]} onClose={() => setEdit(undefined)} onSave={(url) => { const { i } = edit; setEdit(undefined); void t.run(async () => change(i, await packPicture(url))) }} />}
  </>
}
