import { useEffect, useState } from 'react'
import { deleteReport, listReports, markReport, refreshNew, reportPicture, useNewReports, type Report } from '../online/reports'
import { useOnline } from '../online/session'
import { ask } from './Ask'
import { Link } from './Link'
import { useTask } from './useTask'

/** What players have sent, for the site's owner. */
export function ReportsPage() {
  const online = useOnline(), owner = useNewReports() !== null, user = online.user?.id
  const [list, setList] = useState<Report[]>(), [show, setShow] = useState<'open' | 'done'>('open'), t = useTask(), { run } = t
  useEffect(() => {
    if (!owner || !user) return
    let live = true
    void run(async () => {
      const all = await listReports()
      if (!live) return
      setList(all)
      // still marked as new until the page is left
      for (const r of all) if (!r.seen) await markReport(r.id, { seen: true })
      void refreshNew()
    })
    return () => { live = false }
  }, [owner, user])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!owner) return <section className="card empty"><p>{online.phase === 'starting' ? 'Signing you in…' : "Only the site's owner can read reports."}</p>{online.phase === 'out' && <Link to={['profile']}>Sign in</Link>}</section>
  const shown = list?.filter((r) => r.done === (show === 'done')) ?? []
  const done = (r: Report) => void run(async () => { await markReport(r.id, { done: !r.done }); setList((l) => l?.map((x) => (x.id === r.id ? { ...x, done: !r.done } : x))) })
  const remove = async (r: Report) => {
    if (await ask({ title: 'Delete this report?', yes: 'Delete report', danger: true, body: <p>{r.pictures.length ? 'It and its pictures' : 'It'} can't be brought back.</p> })) void run(async () => { await deleteReport(r); setList((l) => l?.filter((x) => x.id !== r.id)) })
  }
  return (
    <div className="reports">
      <div className="page-head"><h1>Reports</h1><span className="spacer" />
        <div className="seg">{(['open', 'done'] as const).map((s) => <button key={s} className={show === s ? 'on' : ''} onClick={() => setShow(s)}>{s === 'open' ? 'Open' : 'Done'} ({list?.filter((r) => r.done === (s === 'done')).length ?? '…'})</button>)}</div></div>
      {t.error && <p className="err" role="alert">{t.error}</p>}
      {list && !shown.length && <section className="card empty"><p className="muted">{show === 'open' ? 'Nothing to look at.' : 'None yet.'}</p></section>}
      {shown.map((r) => (
        <section className="card" key={r.id}>
          <div className="row wrap report-head"><span className="tag">{r.kind === 'bug' ? 'Bug' : 'Suggestion'}</span><strong>{r.from}</strong>
            <span className="muted small">{new Date(r.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>{!r.seen && <span className="badge">New</span>}<span className="spacer" />
            <button disabled={t.busy} onClick={() => done(r)}>{r.done ? 'Open again' : 'Mark as done'}</button><button className="danger" disabled={t.busy} onClick={() => void remove(r)}>Delete</button></div>
          <p className="report-text">{r.text}</p>
          {r.pictures.length > 0 && <div className="report-pics">{r.pictures.map((p) => <Picture key={p} path={p} />)}</div>}
          <details className="small muted"><summary>Details{!!r.info.errors?.length && ` (${r.info.errors.length} error${r.info.errors.length > 1 ? 's' : ''})`}</summary>
            <dl>{([['Page', [r.info.title, r.info.page].filter(Boolean).join(' · ')], ['Browser', r.info.browser], ['Window', r.info.window], ['Version', r.info.build]] as const).map(([k, v]) => v && <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            {r.info.errors?.map((e, i) => <pre key={i}>{e}</pre>)}</details>
        </section>
      ))}
    </div>
  )
}

function Picture({ path }: { path: string }) {
  const [src, setSrc] = useState<string | null>(), [big, setBig] = useState(false)
  useEffect(() => {
    let live = true
    reportPicture(path).then((u) => live && setSrc(u ?? null)).catch(() => live && setSrc(null))
    return () => { live = false }
  }, [path])
  if (src === null) return <p className="muted small">This picture couldn't be opened.</p>
  return <button className={big ? 'big' : ''} aria-label={big ? 'Make the picture smaller' : 'Make the picture bigger'} onClick={() => setBig(!big)}>{src && <img src={src} alt="Sent with the report" />}</button>
}
