import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Campaign } from '../online/campaigns'
import { MAX_MUSIC, mb, musicUse, SOUND_FILES, uploadSong, type Playlist, type Song } from '../online/music'
import { deletePlaylist, playMusic, queueMusic, savePlaylist } from '../online/party'
import { may } from '../online/stash'
import { nameOf, newSongId, readLinks, songsFrom, timeOf, titleOf, type Found } from '../music/links'
import { videosIn } from '../music/players'
import { exactTime, type Loop } from '../music/loop'
import { ask } from './Ask'
import { Icon } from './Icon'
import { LoopEditor } from './LoopEditor'
import { useTask } from './useTask'

/** The campaign's playlists, for those who may change them. */
export function Music({ campaign: c }: { campaign: Campaign }) {
  const lists = c.tunes?.lists, [at, setAt] = useState<string>()
  if (!lists) return <section className="card"><p className="muted">Loading…</p></section>
  const list = lists.find((l) => l.id === (at ?? c.tunes!.now?.list)) ?? lists[0]
  return (
    <div className="music-page">
      <section className="card"><h2>Playlists</h2>
        <div className="mu-lists">{lists.map((l) => <button key={l.id} className={l === list ? 'on' : ''} aria-pressed={l === list} onClick={() => setAt(l.id)}><span>{l.name}</span><small>{l.songs.length}</small></button>)}</div>
        <NewList c={c} made={setAt} />
        <Room c={c} lists={lists} />
      </section>
      {list && <OneList key={list.id} c={c} list={list} />}
    </div>
  )
}

/** What the uploads take up. */
function Room({ c, lists }: { c: Campaign; lists: Playlist[] }) {
  const [used, setUsed] = useState(0), now = c.tunes?.now
  useEffect(() => { let over = false; musicUse(c.id, lists, [...(now?.song ? [now.song] : []), ...(now?.up ?? [])]).then((n) => { if (!over) setUsed(n) }).catch(() => {}); return () => { over = true } }, [c.id, lists, now])
  return used > 0 ? <p className="muted small mt">Uploads: {mb(used)} of {mb(MAX_MUSIC)} MB</p> : null
}

/** Songs from links, with a YouTube playlist opened out into its videos. */
function useGather() {
  const box = useRef<HTMLDivElement>(null), [say, setSay] = useState(''), [reading, setReading] = useState(false)
  const gather = async (found: Found[], whole: boolean) => {
    const links: Pick<Song, 'kind' | 'ref'>[] = [], notes: string[] = []
    try {
      for (const f of found) {
        if (f.list && (whole || !f.song)) {
          setReading(true); setSay('Opening the playlist…')
          await new Promise((r) => setTimeout(r, 50)) // until its box is on the page
          const ids = await videosIn(box.current!, f.list).finally(() => setReading(false))
          if (ids.length >= 200) notes.push('YouTube only gives the first 200 videos of a playlist.')
          links.push(...ids.map((ref) => ({ kind: 'youtube' as const, ref })))
        } else if (f.song) links.push(f.song)
      }
      const { songs, left } = await songsFrom(links, (n) => setSay(links.length > 1 ? `Finding titles, ${n} of ${links.length}…` : 'Finding the title…'))
      if (left) notes.push(links.length === 1 ? "That can't be played here: it's private, removed, or its owner doesn't let it play on other sites." : `${left} left out: private, removed, or their owners don't let them play on other sites.`)
      setSay(notes.join(' '))
      return songs
    } catch (e) { setSay(''); throw e }
  }
  return { gather, setSay, status: <>{reading && <div ref={box} className="mu-reading" />}{say && <p className="muted small" role="status">{say}</p>}</> }
}

function NewList({ c, made }: { c: Campaign; made: (id: string) => void }) {
  const [text, setText] = useState(''), t = useTask(), { gather, status } = useGather()
  const f = readLinks(text).found[0], whole = f?.list ? f : null
  const create = async () => {
    const id = crypto.randomUUID()
    if (!whole) await savePlaylist(c.id, id, null, text.trim().slice(0, 80), [])
    else {
      const name = await titleOf(`https://www.youtube.com/playlist?list=${whole.list}`)
      const songs = await gather([whole], true)
      if (!songs.length) return
      await savePlaylist(c.id, id, null, (name || 'New playlist').slice(0, 80), songs)
    }
    setText(''); made(id)
  }
  return (
    <form className="mu-new" onSubmit={(e) => { e.preventDefault(); void t.run(create) }}>
      <label>New playlist<input value={text} disabled={t.busy} placeholder="A name, or a YouTube playlist link to import" onChange={(e) => setText(e.target.value)} /></label>
      <button className="on" disabled={t.busy || !text.trim()}>{t.busy ? 'One moment…' : whole ? 'Import' : 'Create'}</button>
      {status}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </form>
  )
}

function OneList({ c, list }: { c: Campaign; list: Playlist }) {
  const t = useTask(), [name, setName] = useState<string>(), now = c.tunes?.now, picks = may(c, 'music_pick'), queues = may(c, 'music_queue')
  const save = (songs: Song[], as = list.name, fade?: number) => t.run(() => savePlaylist(c.id, list.id, list.version, as, songs, fade))
  const [looping, setLooping] = useState<string>()
  const setLoop = (s: Song, loop?: Loop) => { const { loop: _, ...rest } = s; void save(list.songs.map((x) => (x === s ? { ...rest, ...(loop ? { loop } : {}) } : x))).then((ok) => { if (ok) setLooping(undefined) }) }
  const move = (i: number, by: number) => { const s = [...list.songs]; s.splice(i + by, 0, ...s.splice(i, 1)); void save(s) }
  const remove = async () => {
    if (await ask({ title: `Delete ${list.name}?`, yes: 'Delete playlist', danger: true, body: <p>{list.songs.some((s) => s.kind === 'file') ? "Its uploaded songs are deleted too, unless they're in another playlist." : "This can't be undone."}</p> })) void t.run(() => deletePlaylist(c.id, list.id))
  }
  return (
    <section className="card">
      {name === undefined ? <div className="row wrap mu-head"><h2>{list.name}</h2><span className="spacer" />
        {picks && <button className="on" disabled={t.busy || !list.songs.length} onClick={() => void t.run(() => playMusic(c.id, list.id))}><Icon name="play" /> Play</button>}
        <button onClick={() => setName(list.name)}>Rename</button><button className="danger" disabled={t.busy} onClick={() => void remove()}>Delete</button></div>
        : <form className="row wrap mu-head" onSubmit={(e) => { e.preventDefault(); void save(list.songs, name.trim()).then((ok) => { if (ok) setName(undefined) }) }}>
          <input autoFocus className="grow" aria-label="Playlist name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /><button className="on" disabled={t.busy || !name.trim()}>Save</button><button type="button" onClick={() => setName(undefined)}>Cancel</button></form>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      {list.fade !== undefined && <label className="mu-fade">Fade between songs<select value={list.fade} disabled={t.busy} onChange={(e) => void save(list.songs, list.name, +e.target.value)}>{[...new Set([...FADES, list.fade])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n ? `${n} second${n === 1 ? '' : 's'}` : 'None'}</option>)}</select></label>}
      {list.songs.length === 0 && <p className="muted">No songs yet.</p>}
      <ol className="mu-songs">{list.songs.map((s, i) => (
        <SongRow key={s.id} s={s} cur={now?.song?.id === s.id && now.list === list.id} busy={t.busy} play={picks ? () => void t.run(() => playMusic(c.id, list.id, s.id)) : undefined} queue={queues ? () => void t.run(() => queueMusic(c.id, { add: [{ ...s, id: newSongId() }] })) : undefined}
          up={i > 0 ? () => move(i, -1) : undefined} down={i < list.songs.length - 1 ? () => move(i, 1) : undefined}
          rename={(title) => save(list.songs.map((x) => (x === s ? { ...x, title } : x)))} remove={() => void save(list.songs.filter((x) => x !== s))}
          loop={list.fade === undefined ? undefined : () => setLooping(looping === s.id ? undefined : s.id)} editor={looping === s.id && <LoopEditor campaign={c.id} song={s} busy={t.busy} save={(l) => setLoop(s, l)} close={() => setLooping(undefined)} />} />
      ))}</ol>
      <AddSongs c={c} list={list} />
    </section>
  )
}

const FADES = [0, 1, 2, 3, 5, 8, 12]
const FROM = { youtube: 'YouTube', file: 'Upload' }
function SongRow({ s, cur, busy, play, queue, up, down, rename, remove, loop, editor }: { s: Song; cur: boolean; busy: boolean; play?: () => void; queue?: () => void; up?: () => void; down?: () => void; rename: (title: string) => Promise<boolean>; remove: () => void; loop?: () => void; editor?: ReactNode }) {
  const [title, setTitle] = useState<string>()
  if (title !== undefined) return (
    <li><form className="row mu-rename" onSubmit={(e) => { e.preventDefault(); void rename(title.trim()).then((ok) => { if (ok) setTitle(undefined) }) }}>
      <input autoFocus className="grow" aria-label="Song title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /><button className="on" disabled={busy || !title.trim()}>Save</button><button type="button" onClick={() => setTitle(undefined)}>Cancel</button></form></li>
  )
  return (
    <li className={cur ? 'cur' : ''}>
      {play && <button className="mu-play" aria-label={`Play ${nameOf(s)}`} title="Play" disabled={busy} onClick={play}><Icon name="play" /></button>}
      <span className="mu-name">{nameOf(s)}</span><small className="muted">{FROM[s.kind]}{s.secs ? ` · ${timeOf(s.secs)}` : ''}{s.loop && <span title={`Goes back to ${exactTime(s.loop.start)} at ${exactTime(s.loop.end)}${s.loop.fade ? `, with a ${s.loop.fade} second fade` : ''}`}> · Loops</span>}</small>
      <span className="mu-acts"><button className="small" aria-label={`Move ${nameOf(s)} up`} title="Move up" disabled={busy || !up} onClick={up}>↑</button><button className="small" aria-label={`Move ${nameOf(s)} down`} title="Move down" disabled={busy || !down} onClick={down}>↓</button>
        {queue && <button className="small" aria-label={`Queue ${nameOf(s)}`} title="Add to the queue" disabled={busy} onClick={queue}>Queue</button>}
        {loop && <button className={`small ${editor ? 'on' : ''}`} aria-label={`Loop ${nameOf(s)}`} aria-expanded={!!editor} onClick={loop}>Loop</button>}
        <button className="small" onClick={() => setTitle(s.title)}>Rename</button><button className="small danger" disabled={busy} onClick={remove}>Remove</button></span>
      {editor}
    </li>
  )
}

const lengthOf = (f: File) => new Promise<number | undefined>((done) => {
  const a = new Audio(), url = URL.createObjectURL(f), end = (n?: number) => { URL.revokeObjectURL(url); done(n && Number.isFinite(n) ? Math.round(n) : undefined) }
  a.preload = 'metadata'; a.onloadedmetadata = () => end(a.duration); a.onerror = () => end(); a.src = url
})

function AddSongs({ c, list }: { c: Campaign; list: Playlist }) {
  const [text, setText] = useState(''), t = useTask(), { gather, setSay, status } = useGather(), file = useRef<HTMLInputElement>(null)
  const { found, bad } = readLinks(text), both = found.some((f) => f.list && f.song), only = found.length > 0 && found.every((f) => f.list && !f.song)
  // the playlist as it is by then: finding titles and uploading take a while
  const latest = useRef(list)
  useEffect(() => { latest.current = list }, [list])
  const add = (songs: Song[]) => { const l = latest.current; return savePlaylist(c.id, l.id, l.version, l.name, [...l.songs, ...songs]) }
  const links = (whole: boolean) => void t.run(async () => {
    const songs = await gather(found, whole)
    if (songs.length) { await add(songs); setText('') }
  })
  const upload = (files: File[]) => void t.run(async () => {
    try {
      for (const [i, f] of files.entries()) {
        setSay(`Uploading ${f.name}${files.length > 1 ? `, ${i + 1} of ${files.length}` : ''}…`)
        const secs = await lengthOf(f), ref = await uploadSong(c.id, f)
        await add([{ id: newSongId(), kind: 'file', ref, title: f.name.replace(/\.\w+$/, '').slice(0, 200), ...(secs ? { secs } : {}) }])
      }
    } finally { setSay('') }
  })
  return (
    <form className="mu-add" onSubmit={(e) => { e.preventDefault(); if (found.length) links(false) }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const fs = [...e.dataTransfer.files]; if (fs.length) { e.preventDefault(); if (!t.busy) upload(fs) } }}>
      <label>Add songs<input value={text} disabled={t.busy} placeholder="YouTube links" onChange={(e) => setText(e.target.value)} /></label>
      <button className="on" disabled={t.busy || !found.length}>{only ? 'Import playlist' : 'Add'}</button>
      {both && <button type="button" className="on" disabled={t.busy} onClick={() => links(true)}>Add the whole playlist</button>}
      <button type="button" disabled={t.busy} onClick={() => file.current!.click()}>Upload files</button>
      <input ref={file} type="file" accept={SOUND_FILES} multiple hidden onChange={(e) => { const fs = [...e.target.files ?? []]; e.target.value = ''; if (fs.length) upload(fs) }} />
      {text.trim() && !!bad.length && <p className="warn-text small">Not a YouTube link: {bad.slice(0, 3).join(', ')}</p>}
      {status}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </form>
  )
}
