import { useState } from 'react'
import type { Campaign } from '../online/campaigns'
import { assignRole, deleteRole, resetRoles, saveRole } from '../online/party'
import { may, PERM_GROUPS, stashOf, whoMay, type Perm, type Role } from '../online/stash'
import { ask } from './Ask'
import { useTask } from './useTask'

const nameIn = (c: Campaign, id: string) => c.members.find((m) => m.character === id)?.name ?? 'Someone'
const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

/** The party's roles: who has them, and what they allow. */
export function PartyRoles({ campaign: c }: { campaign: Campaign }) {
  const roles = stashOf(c).roles.filter((r) => !r.everyone), t = useTask(), [name, setName] = useState('')
  return (
    <>
      <section className="card"><h2>Who has which role</h2>
        <p className="muted small">A character can have several roles, and a role can be shared. {c.is_dm ? 'These are a starting point: rename or remove them, or add your own.' : `${c.dm} decides what each role allows.`}</p>
        {roles.length === 0 && <p className="muted">No roles besides Everyone.</p>}
        {roles.map((r) => <OneRole key={r.id} campaign={c} role={r} />)}
        {c.is_dm && <form className="row wrap" onSubmit={(e) => { e.preventDefault(); void t.run(() => saveRole(c.id, null, name.trim(), [])).then((ok) => { if (ok) setName('') }) }}>
          <input className="grow" aria-label="New role" placeholder="A new role, such as Navigator" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /><button disabled={t.busy || !name.trim()}>Add a role</button></form>}
        {t.error && <p className="err" role="alert">{t.error}</p>}
      </section>
      <Allows campaign={c} />
    </>
  )
}

/** Every permission, and the roles that give it. */
function Allows({ campaign: c }: { campaign: Campaign }) {
  const roles = stashOf(c).roles, t = useTask()
  const set = (r: Role, p: Perm) => void t.run(() => saveRole(c.id, r.id, r.name, flip(r.perms, p)))
  const reset = async () => {
    if (await ask({ title: 'Go back to the starting roles?', yes: 'Use the starting roles', body: <p>Everyone and the starting roles allow what they do in a new campaign, and any you removed come back. Who holds each role stays the same, and so do roles you made yourself.</p> })) void t.run(() => resetRoles(c.id))
  }
  return (
    <section className="card"><h2>What each role allows</h2>
      <p className="muted small">Every character always has <b>Everyone</b>, so what it allows, all players can do. The other roles add to it. {c.is_dm ? 'You' : c.dm} can always do everything, and whoever carries something for the party can always take it back.</p>
      <div className="role-table"><table>
        <thead><tr><th scope="col">Permission</th>{roles.map((r) => <th key={r.id} scope="col">{r.name}</th>)}</tr></thead>
        {PERM_GROUPS.map((g) => (
          <tbody key={g.name}><tr className="role-group"><th colSpan={roles.length + 1} scope="rowgroup">{g.name}</th></tr>
            {g.perms.map((p) => {
              const open = roles.some((r) => r.everyone && r.perms.includes(p.id))
              return (
                <tr key={p.id}><th scope="row"><strong>{p.name}</strong><small className="muted block">{p.what}. <span className="role-now">Now: {whoMay(c, p.id)}</span></small></th>
                  {roles.map((r) => {
                    const on = r.perms.includes(p.id), say = `${r.name}: ${g.name}, ${p.name}`
                    if (r.everyone && p.id === 'roles') return <td key={r.id} title="Otherwise anyone could give themselves any role"><span className="muted">—</span></td>
                    return <td key={r.id} className={open && !r.everyone ? 'role-moot' : undefined} title={open && !r.everyone ? 'Everyone already allows this' : undefined}>
                      {c.is_dm ? <button className={`act-box ${on ? 'on' : ''}`} aria-pressed={on} aria-label={say} disabled={t.busy} onClick={() => set(r, p.id)} /> : <span aria-label={`${say}, ${on ? 'yes' : 'no'}`}>{on ? '✓' : ''}</span>}</td>
                  })}</tr>
              )
            })}</tbody>
        ))}
      </table></div>
      {t.error && <p className="err" role="alert">{t.error}</p>}
      {c.is_dm && <p><button disabled={t.busy} onClick={() => void reset()}>Go back to the starting roles…</button></p>}
    </section>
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
        {c.is_dm && name === undefined && <><button className="small" onClick={() => setName(r.name)}>Rename</button>
          <button className="small danger" disabled={t.busy} onClick={() => void remove()}>Remove</button></>}
      </div>
      <div className="role-line"><span className="muted small">Held by</span>
        {able ? c.members.map((m) => { const on = r.holders.includes(m.character); return <button key={m.character} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} disabled={t.busy} onClick={() => void t.run(() => assignRole(r.id, m.character, !on))}>{m.name}</button> })
          : <span>{r.holders.map((h) => nameIn(c, h)).join(', ') || 'Nobody'}</span>}
        {able && !c.members.length && <span className="muted small">Nobody has joined yet</span>}</div>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </div>
  )
}
