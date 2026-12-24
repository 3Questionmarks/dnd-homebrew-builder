import { useEffect, useState } from 'react'
import type { Campaign } from '../online/campaigns'
import { noteError, notesUnsent, saveNote, useNotes, type DmNote, type LinkKind, type NoteLink, type SavedNote } from '../online/notes'
import { sayError } from '../online/party'
import { showPictures } from '../online/pictures'
import { partyQuests, useQuestDrafts } from '../online/quests'
import { stashOf } from '../online/stash'
import { go } from '../route'
import { uid } from '../state'
import { ask } from './Ask'
import { RichEditor } from './RichEditor'

const KINDS: { id: LinkKind; name: string }[] = [{ id: 'character', name: 'Characters' }, { id: 'quest', name: 'Quests' }, { id: 'storage', name: 'Storage' }, { id: 'loot', name: 'Loot' }, { id: 'note', name: 'Notes' }]
/** Everything in the campaign a note can be linked to. */
function targets(c: Campaign, notes: SavedNote[]): Record<LinkKind, { id: string; name: string }[]> {
  return {
    character: c.members.map((m) => ({ id: m.character, name: m.name })), quest: partyQuests(c).map((q) => ({ id: q.id, name: q.name || 'Untitled quest' })),
    storage: stashOf(c).bases, loot: stashOf(c).loot ?? [], note: notes.map((n) => ({ id: n.id, name: n.title || 'Untitled' })),
  }
}
const open = (c: Campaign, l: NoteLink) => (l.kind === 'storage' || l.kind === 'loot' ? go('campaigns', c.id, 'inventory') : go('campaigns', c.id, { character: 'party', quest: 'quests', note: 'notes' }[l.kind], l.id))
const points = (n: DmNote, l: NoteLink) => !!n.links?.some((x) => x.kind === l.kind && x.id === l.id)
const plain = (html: string) => new DOMParser().parseFromString(html.replace(/<(br|\/p|\/li|\/h\d)/g, ' <$1'), 'text/html').body.textContent ?? ''
function newNote(c: Campaign, more: Partial<DmNote> = {}) {
  const id = `n${uid()}`
  saveNote(c.id, id, { title: '', html: '', ...more })
  go('campaigns', c.id, 'notes', id)
}

/** The DM's notes about one thing, beside it, and a way to write another. */
export function NotesAbout({ campaign: c, link, add = true }: { campaign: Campaign; link: NoteLink; add?: boolean }) {
  const list = useNotes(c)?.filter((n) => points(n, link) && !(link.kind === 'note' && n.id === link.id))
  if (!list || (!add && !list.length)) return null
  return <div className="notes-about"><span className="field-label">{link.kind === 'note' ? 'Linked from' : 'Your notes'}</span>
    {list.map((n) => <button key={n.id} className="linkish" onClick={() => go('campaigns', c.id, 'notes', n.id)}>{n.title || 'Untitled'}</button>)}
    {add && <button className="small" onClick={() => newNote(c, { links: [link] })}>+ Note</button>}</div>
}

/** The campaign's Notes part: pages only the DM can see. */
export function DmNotes({ campaign: c, openId }: { campaign: Campaign; openId?: string }) {
  const notes = useNotes(c), [q, setQ] = useState(''), [shut, setShut] = useState<string[]>([]), error = noteError(c.id)
  useQuestDrafts()
  if (!notes) return <section className="card"><h2>Notes</h2><p className="muted">Opening your notes…</p></section>
  const all = targets(c, notes), names = (n: DmNote) => (n.links ?? []).map((l) => all[l.kind]?.find((x) => x.id === l.id)?.name ?? '')
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), found = notes.filter((n) => { const hay = words.length ? [n.title, n.folder, plain(n.html), ...names(n)].join(' ').toLowerCase() : ''; return words.every((w) => hay.includes(w)) })
  const folders = [...new Set(found.map((n) => n.folder ?? ''))].sort((a, b) => Number(!a) - Number(!b) || a.localeCompare(b)), note = notes.find((n) => n.id === openId)
  const page = (n: SavedNote) => <li key={n.id}><button className={n.id === openId ? 'on' : ''} aria-current={n.id === openId || undefined} onClick={() => go('campaigns', c.id, 'notes', n.id)}>{n.title || 'Untitled'}</button></li>
  return (
    <section className="card dm-notes">
      <div className="row wrap party-top"><h2>Notes</h2><span className="muted small" role="status">{notesUnsent(c.id) && !error && 'Saving…'}</span><span className="spacer" />
        <button className="primary" onClick={() => { setQ(''); newNote(c, note?.folder ? { folder: note.folder } : {}) }}>+ Page</button></div>
      {error && <p className="err small" role="alert">{sayError(new Error(error))} What you wrote is kept in this browser.</p>}
      {notes.length > 0 && <div className="dn-body">
        <nav className="dn-list">
          <input type="search" placeholder="Search your notes" value={q} onChange={(e) => setQ(e.target.value)} />
          {folders.map((f) => { const list = found.filter((n) => (n.folder ?? '') === f), closed = !q && shut.includes(f); return <div key={f}>
            {(f || folders.length > 1) && <button className="dn-folder" aria-expanded={!closed} onClick={() => setShut(closed ? shut.filter((x) => x !== f) : [...shut, f])}>{closed ? '▸' : '▾'} {f || 'No folder'} <small className="muted">{list.length}</small></button>}
            {!closed && <ul>{list.map(page)}</ul>}</div> })}
          {!found.length && <p className="muted small">Nothing matches.</p>}
        </nav>
        {note ? <Page key={note.id} campaign={c} note={note} all={all} folders={[...new Set(notes.flatMap((n) => n.folder ?? []))]} /> : <p className="muted small">Pick a page.</p>}
      </div>}
    </section>
  )
}

function Page({ campaign: c, note, all, folders }: { campaign: Campaign; note: SavedNote; all: ReturnType<typeof targets>; folders: string[] }) {
  const { id, ...data } = note, put = (p: Partial<DmNote>) => saveNote(c.id, id, { ...data, ...p }), links = data.links ?? [], pictures = JSON.stringify(data.pictures ?? {})
  const [folder, setFolder] = useState<string>()
  useEffect(() => showPictures(JSON.parse(pictures)), [pictures])
  const remove = async () => { if (await ask({ title: `Delete ${data.title || 'this page'}?`, yes: 'Delete', danger: true, body: <p>It can't be brought back.</p> })) { saveNote(c.id, id, null); go('campaigns', c.id, 'notes') } }
  const free = (k: LinkKind) => all[k].filter((x) => !(k === 'note' && x.id === id) && !links.some((l) => l.kind === k && l.id === x.id))
  return (
    <div className="jr-page">
      <div className="jr-title row tight"><input value={data.title} maxLength={120} aria-label="Title" placeholder="Title" onChange={(e) => put({ title: e.target.value })} />
        <input className="dn-in" list="dn-folders" maxLength={60} aria-label="Folder" placeholder="Folder" value={folder ?? data.folder ?? ''} onChange={(e) => setFolder(e.target.value)}
          onBlur={() => { if (folder !== undefined) { put({ folder: folder.trim() || undefined }); setFolder(undefined) } }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
        <datalist id="dn-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
        <button className="danger" onClick={() => void remove()}>Delete</button></div>
      <div className="dn-links">
        {links.map((l) => { const t = all[l.kind]?.find((x) => x.id === l.id); return <span key={`${l.kind}${l.id}`} className="q-link">{t ? <button className="linkish" onClick={() => open(c, l)}>{t.name}</button> : <span className="muted">No longer there</span>}
          <button className="linkish" aria-label={`Remove the link to ${t?.name ?? 'it'}`} onClick={() => put({ links: links.filter((x) => x !== l) })}>✕</button></span> })}
        <select aria-label="Link to" value="" onChange={(e) => { const [kind, ...rest] = e.target.value.split(':'); if (kind) put({ links: [...links, { kind: kind as LinkKind, id: rest.join(':') }] }) }}><option value="">+ Link to</option>
          {KINDS.map((k) => free(k.id).length > 0 && <optgroup key={k.id} label={k.name}>{free(k.id).map((x) => <option key={x.id} value={`${k.id}:${x.id}`}>{x.name}</option>)}</optgroup>)}</select>
      </div>
      <RichEditor id={id} value={data.html} minRows={14} alwaysTools onChange={(html) => put({ html })} />
      <NotesAbout campaign={c} link={{ kind: 'note', id }} add={false} />
    </div>
  )
}
