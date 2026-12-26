import { useEffect, useState } from 'react'
import { fileToDataUrl, newImageId, putImage, shrinkImage } from '../engine/images'
import type { Campaign } from '../online/campaigns'
import { assignRole, deleteRole, resetRoles, saveRole, setRoleIcon } from '../online/party'
import { sendPictures, showPicture } from '../online/pictures'
import { may, PERM_GROUPS, stashOf, whoMay, type Perm, type Role, type RoleIcon as RoleIconData } from '../online/stash'
import { ask } from './Ask'
import { isPicture } from './DiceTemplates'
import { Icon, iconPath, type IconName } from './Icon'
import { ICON_CREDITS } from './iconCredits'
import { usePicture } from './usePicture'
import { useTask } from './useTask'

const nameIn = (c: Campaign, id: string) => c.members.find((m) => m.character === id)?.name ?? 'Someone'
const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

/** The app's icons a role can have. */
const ROLE_ICONS: IconName[] = ['dm', 'roleFlag', 'roleHorn', 'attack', 'ac', 'roleBow', 'roleSpy', 'roleHood', 'roleStaff', 'roleHoly', 'roleHealer', 'rolePotion', 'roleCompass', 'roleSpyglass', 'roleWheel', 'roleAnchor', 'roleHorse', 'rolePaw', 'roleLantern', 'speed', 'roleCoins', 'roleScales', 'roleChest', 'roleKey', 'bag', 'backpack', 'gift', 'rolePot', 'roleChef', 'hungry', 'dieBeer', 'roleLeaves', 'long', 'short', 'time', 'quests', 'roleQuill', 'roleBook', 'roleTalk', 'inspired', 'anvil', 'dice', 'party', 'dieStar', 'dieSun', 'dieMoon', 'dieFlame', 'dieLightning', 'dieDragon', 'dieWolf', 'dieRaven', 'dieCat', 'dieSkull', 'dieEye']
/** Icons are small on screen, and count towards what a campaign can keep online. */
const PICTURE = 256

export function RoleIcon({ icon }: { icon?: RoleIconData | null }) {
  const { img, file } = icon && 'img' in icon ? icon : {}, src = usePicture(img)
  useEffect(() => { if (img && file) showPicture(img, file) }, [img, file])
  if (icon && 'icon' in icon) return iconPath(icon.icon) ? <Icon name={icon.icon as IconName} /> : null
  return src ? <img className="icon role-pic" src={src} alt="" /> : null
}

/** The party's roles: who has them, and what they allow. */
export function PartyRoles({ campaign: c }: { campaign: Campaign }) {
  const roles = stashOf(c).roles.filter((r) => !r.everyone), t = useTask(), [name, setName] = useState('')
  return (
    <>
      <section className="card"><h2>Who has which role</h2>
        {!c.is_dm && <p className="muted small">{c.dm} decides what each role allows.</p>}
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
      <p className="muted small">{c.is_dm ? 'You' : c.dm} can always do everything, and whoever carries something for the party can always take it back.</p>
      <div className="role-table"><table>
        <thead><tr><th scope="col">Permission</th>{roles.map((r) => <th key={r.id} scope="col"><RoleIcon icon={r.icon} />{r.name}</th>)}</tr></thead>
        {PERM_GROUPS.filter((g) => g.name !== 'Music' || c.music !== undefined).map((g) => (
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
      {c.is_dm && <p><button disabled={t.busy} onClick={() => void reset()}>Go back to the starting roles</button></p>}
    </section>
  )
}

function OneRole({ campaign: c, role: r }: { campaign: Campaign; role: Role }) {
  const t = useTask(), [name, setName] = useState<string>(), [picking, setPicking] = useState(false)
  const able = c.is_dm || (may(c, 'roles') && !r.perms.includes('roles'))
  const pick = (icon: RoleIconData | null) => void t.run(() => setRoleIcon(c.id, r.id, icon)).then((ok) => { if (ok) setPicking(false) })
  const upload = (f?: File) => f && void t.run(async () => {
    const src = await fileToDataUrl(f)
    if (!await isPicture(src)) throw new Error("That file can't be read as a picture.")
    const img = newImageId()
    await putImage(img, await shrinkImage(src, PICTURE))
    await setRoleIcon(c.id, r.id, { img, file: (await sendPictures(c.id, [img], {}))[img] })
  }).then((ok) => { if (ok) setPicking(false) })
  const remove = async () => {
    if (await ask({ title: `Remove the ${r.name} role?`, yes: 'Remove role', danger: true, body: <p>Whoever holds it loses what it lets them do.</p> })) void t.run(() => deleteRole(c.id, r.id))
  }
  return (
    <div className="hb-row role-row">
      <div className="row wrap">
        {c.is_dm && r.icon !== undefined ? <button className="role-icon-pick" aria-label={`Change the icon of ${r.name}`} title="Change the icon" aria-expanded={picking} onClick={() => setPicking(!picking)}>{r.icon ? <RoleIcon icon={r.icon} /> : '+'}</button> : <RoleIcon icon={r.icon} />}
        {name === undefined ? <strong>{r.name}</strong> : <form className="row" onSubmit={(e) => { e.preventDefault(); void t.run(() => saveRole(c.id, r.id, name.trim(), r.perms)).then((ok) => { if (ok) setName(undefined) }) }}>
          <input autoFocus aria-label="Role name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /><button disabled={t.busy || !name.trim()}>Save</button><button type="button" onClick={() => setName(undefined)}>Cancel</button></form>}
        <span className="spacer" />
        {c.is_dm && name === undefined && <><button className="small" onClick={() => setName(r.name)}>Rename</button>
          <button className="small danger" disabled={t.busy} onClick={() => void remove()}>Remove</button></>}
      </div>
      {picking && <div className="role-icon-menu">
        <div className="die-icons">{ROLE_ICONS.map((n) => { const on = !!r.icon && 'icon' in r.icon && r.icon.icon === n; return <button key={n} className={on ? 'on' : ''} aria-pressed={on} aria-label={ICON_CREDITS[n].title} title={ICON_CREDITS[n].title} disabled={t.busy} onClick={() => pick({ icon: n })}><Icon name={n} /></button> })}</div>
        <div className="row"><label className="button">Upload a picture<input type="file" accept="image/*" hidden disabled={t.busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} /></label>
          {r.icon && <button disabled={t.busy} onClick={() => pick(null)}>Remove icon</button>}</div>
      </div>}
      <div className="role-line"><span className="muted small">Held by</span>
        {able ? c.members.map((m) => { const on = r.holders.includes(m.character); return <button key={m.character} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} disabled={t.busy} onClick={() => void t.run(() => assignRole(r.id, m.character, !on))}>{m.name}</button> })
          : <span>{r.holders.map((h) => nameIn(c, h)).join(', ') || 'Nobody'}</span>}
        {able && !c.members.length && <span className="muted small">Nobody has joined yet</span>}</div>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </div>
  )
}
