import { useState } from 'react'
import type { Campaign } from '../online/campaigns'
import { assignRole, deleteRole, saveRole, setDmOnly } from '../online/party'
import { may, PERMS, stashOf, whoMay, type Perm, type Role } from '../online/stash'
import { ask } from './Ask'
import { useTask } from './useTask'

const nameIn = (c: Campaign, id: string) => c.members.find((m) => m.character === id)?.name ?? 'Someone'
const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

/** The party's roles: who has them, and what they allow. */
export function PartyRoles({ campaign: c }: { campaign: Campaign }) {
  const s = stashOf(c), t = useTask(), [name, setName] = useState('')
  const say = (p: Perm) => { const w = whoMay(s, p); return w === 'all' ? 'Everyone, as nobody has a role for it' : w === 'dm' ? 'Only the DM' : `${w.map((x) => nameIn(c, x)).join(', ')} and the DM` }
  return (
    <>
      <section className="card"><h2>Roles</h2>
        <p className="muted small">A character can have several roles, and a role can be shared. {c.is_dm ? 'These are a starting point: rename, change or remove them, or add your own.' : `${c.dm} decides what each role allows.`}</p>
        {s.roles.length === 0 && <p className="muted">No roles.</p>}
        {s.roles.map((r) => <OneRole key={r.id} campaign={c} role={r} />)}
        {c.is_dm && <form className="row wrap" onSubmit={(e) => { e.preventDefault(); void t.run(() => saveRole(c.id, null, name.trim(), [])).then((ok) => { if (ok) setName('') }) }}>
          <input className="grow" aria-label="New role" placeholder="A new role, such as Quartermaster" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /><button disabled={t.busy || !name.trim()}>Add a role</button></form>}
      </section>
      <section className="card"><h2>Who can do what now</h2>
        <p className="muted small">If nobody has a role for something, everyone can do it, except handing out roles. Anyone can always add items and gold.</p>
        {PERMS.map((p) => (
          <div key={p.id} className="setting-row"><span><strong>{p.name}</strong><small className="muted block">{p.what}</small></span>
            <span className="row wrap base-acts"><span>{say(p.id)}</span>
              {c.is_dm && <button disabled={t.busy} aria-pressed={s.dm_only.includes(p.id)} className={s.dm_only.includes(p.id) ? 'on' : ''} onClick={() => void t.run(() => setDmOnly(c.id, flip(s.dm_only, p.id)))}>Only me</button>}</span></div>
        ))}
        {t.error && <p className="err" role="alert">{t.error}</p>}
      </section>
    </>
  )
}

function OneRole({ campaign: c, role: r }: { campaign: Campaign; role: Role }) {
  const t = useTask(), [name, setName] = useState<string>()
  const able = c.is_dm || (may(c, 'roles') && !r.perms.includes('roles'))
  const remove = async () => {
    if (await ask({ title: `Remove the ${r.name} role?`, yes: 'Remove role', danger: true, body: <p>Whoever holds it loses what it lets them do.</p> })) void t.run(() => deleteRole(c.id, r.id))
  }
  return (
    <div className="hb-row role-row">
      <div className="row wrap">
        {name === undefined ? <strong>{r.name}</strong> : <form className="row" onSubmit={(e) => { e.preventDefault(); void t.run(() => saveRole(c.id, r.id, name.trim(), r.perms)).then((ok) => { if (ok) setName(undefined) }) }}>
          <input autoFocus aria-label="Role name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /><button disabled={t.busy || !name.trim()}>Save</button><button type="button" onClick={() => setName(undefined)}>Cancel</button></form>}
        <span className="spacer" />
        {c.is_dm && name === undefined && <><button className="linkish small" onClick={() => setName(r.name)}>Rename</button>
          <button className="linkish small danger" disabled={t.busy} onClick={() => void remove()}>Remove</button></>}
      </div>
      <div className="role-line"><span className="muted small">Held by</span>
        {able ? c.members.map((m) => { const on = r.holders.includes(m.character); return <button key={m.character} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} disabled={t.busy} onClick={() => void t.run(() => assignRole(r.id, m.character, !on))}>{m.name}</button> })
          : <span>{r.holders.map((h) => nameIn(c, h)).join(', ') || 'Nobody'}</span>}
        {able && !c.members.length && <span className="muted small">Nobody has joined yet</span>}</div>
      <div className="role-line"><span className="muted small">Allows</span>
        {c.is_dm ? PERMS.map((p) => { const on = r.perms.includes(p.id); return <button key={p.id} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} title={p.what} disabled={t.busy} onClick={() => void t.run(() => saveRole(c.id, r.id, r.name, flip(r.perms, p.id)))}>{p.name}</button> })
          : <span>{PERMS.filter((p) => r.perms.includes(p.id)).map((p) => p.what).join('. ') || 'Nothing special'}</span>}</div>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </div>
  )
}
